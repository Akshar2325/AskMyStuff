"use client";

import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  addWebPage,
  api,
  ApiError,
  downloadData,
  downloadFile,
  savePicture,
  uploadFile,
  type Upload,
} from "./api";
import { useErrorText } from "./api-text";
import { rejection } from "./files";
import { rememberName } from "./known-name";
import type {
  DomainProvider,
  Account,
  Connections,
  ConnectWish,
  EmailCheck,
  FeedbackReport,
  FileDetail,
  FoundChat,
  LookPicture,
  Memory,
  MemoryChange,
  OwnDomain,
  OwnDomainSettings,
  OwnShare,
  Passage,
  Project,
  SecondStep,
  Security,
  Share,
  ShareLook,
  StoredFile,
  Thread,
  ThreadSummary,
  Usage,
} from "./types";

export const keys = {
  account: ["account"],
  files: ["files"],
  file: (id: string) => ["files", id],
  threads: ["threads"],
  // Not under "threads": refreshing the list must not load an open chat again and cut its answer.
  thread: (id: string) => ["thread", id],
  memories: ["memories"],
  projects: ["projects"],
  usage: ["usage"],
  emailCheck: ["email-check"],
  security: ["security"],
  secondStep: ["second-step"],
};

const isWorking = (file: StoredFile) => file.status !== "ready" && file.status !== "failed";

async function loadAccount() {
  try {
    const account = await api<Account>("/account");
    rememberName(account.name);
    return account;
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) rememberName(null);
    throw error;
  }
}

export const useAccount = () =>
  useQuery({ queryKey: keys.account, queryFn: loadAccount, retry: false });

export const useFiles = () =>
  useQuery({
    queryKey: keys.files,
    queryFn: () => api<StoredFile[]>("/documents"),
    // Poll only while something is being processed.
    refetchInterval: (query) => (query.state.data?.some(isWorking) ? 1200 : false),
  });

export const useFile = (id: string) =>
  useQuery({
    queryKey: keys.file(id),
    queryFn: () => api<FileDetail>(`/documents/${id}`),
    refetchInterval: ({ state: { data } }) =>
      data && isWorking(data) ? 1200 : data?.figures_waiting ? 4000 : false,
  });

export const useThreads = () =>
  useQuery({ queryKey: keys.threads, queryFn: () => api<ThreadSummary[]>("/threads") });

/** Under "threads", so a renamed or deleted chat is right here too. */
export const useFoundChats = (words: string) =>
  useQuery({
    queryKey: [...keys.threads, "search", words],
    queryFn: ({ signal }) =>
      api<FoundChat[]>(`/threads/search?q=${encodeURIComponent(words)}`, { signal }),
    enabled: words !== "",
    placeholderData: keepPreviousData,
  });

export const useThread = (id: string) =>
  useQuery({
    queryKey: keys.thread(id),
    queryFn: () => api<Thread>(`/threads/${id}`),
    // useChat owns the messages once they are loaded.
    staleTime: Infinity,
    gcTime: 0,
  });

export const usePassage = (documentId: string, chunkId: string) =>
  useQuery({
    queryKey: ["passages", chunkId],
    queryFn: () => api<Passage>(`/documents/${documentId}/passages/${chunkId}`),
    staleTime: Infinity,
  });

/** What to ask next. The API writes it once for an answer and then keeps it. */
export const useFollowUps = (threadId: string, messageId: string) =>
  useQuery({
    queryKey: ["follow-ups", messageId],
    queryFn: () => api<string[]>(`/chat/${threadId}/follow-ups`, { method: "POST" }),
    staleTime: Infinity,
    retry: false,
  });

export const useProjects = () =>
  useQuery({ queryKey: keys.projects, queryFn: () => api<Project[]>("/projects") });

export const useUsage = () =>
  useQuery({ queryKey: keys.usage, queryFn: () => api<Usage>("/usage") });

export const useFeedback = () =>
  useQuery({ queryKey: ["feedback"], queryFn: () => api<FeedbackReport>("/admin/feedback") });

export const useMemories = () =>
  useQuery({ queryKey: keys.memories, queryFn: () => api<Memory[]>("/memories") });

/** A mutation that shows its error as a toast and refreshes the lists it changed. */
export function useAction<Input = void, Output = void>(
  run: (input: Input, client: QueryClient) => Promise<Output>,
  { refresh = [], done }: { refresh?: string[][]; done?: string } = {},
) {
  const client = useQueryClient();
  const errorText = useErrorText();
  return useMutation({
    mutationFn: (input: Input) => run(input, client),
    onSuccess: () => {
      if (done) toast.success(done);
    },
    onError: (error) => toast.error(errorText(error)),
    onSettled: () => Promise.all(refresh.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

const UPLOAD = ["upload"];

/** Uploads go into the project, if one is given. */
export function useUpload(projectId: string | null = null) {
  const client = useQueryClient();
  const errorText = useErrorText();
  const { mutateAsync } = useMutation({
    mutationKey: UPLOAD,
    // One after another. Many files at once are too much for a small server.
    scope: { id: "upload" },
    mutationFn: uploadFile,
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: keys.files }),
        client.invalidateQueries({ queryKey: keys.projects }),
        client.invalidateQueries({ queryKey: keys.usage }),
      ]),
  });
  /** Uploads each file by itself, so one bad file does not stop the others. */
  return async (files: File[]): Promise<StoredFile[]> => {
    const results = await Promise.all(
      files.map(async (file) => {
        try {
          const problem = rejection(file);
          if (problem) throw problem;
          return await mutateAsync({ file, projectId });
        } catch (error) {
          toast.error(file.name, { description: errorText(error as Error) });
          return null;
        }
      }),
    );
    return results.filter((file) => file !== null);
  };
}

/** Adds a public web page as a file. */
export function useWebPage(projectId: string | null = null, onDone?: (file: StoredFile) => void) {
  const t = useTranslations("files");
  return useAction(async (url: string) => onDone?.(await addWebPage(url, projectId)), {
    refresh: [keys.files, keys.projects, keys.usage],
    done: t("webAdded"),
  });
}

/** Names of files whose bytes are still on their way, for one project or for all of them. */
export const useUploading = (projectId?: string | null) =>
  useMutationState({
    filters: {
      mutationKey: UPLOAD,
      status: "pending",
      predicate: ({ state }) => !projectId || (state.variables as Upload).projectId === projectId,
    },
    select: (mutation) => (mutation.state.variables as Upload).file.name,
  });

/** The bytes of a file, kept for a moment so that the next source in it opens at once. Null for a
 *  file that is not needed. */
export const useOriginal = (id: string | null, onProgress: (share: number | null) => void) =>
  useQuery<Uint8Array, ApiError>({
    queryKey: ["original", id],
    queryFn: ({ signal }) => downloadFile(id!, onProgress, signal),
    enabled: id !== null,
    staleTime: Infinity,
    gcTime: 60_000,
    retry: false,
  });

/** The account while it waits for its email check, which may happen on another device. */
export const useWaitingAccount = () =>
  useQuery({
    queryKey: keys.account,
    queryFn: loadAccount,
    retry: false,
    refetchInterval: (query) => (query.state.data?.email_check_due ? 5000 : false),
  });

export const useEmailCheck = () =>
  useQuery({
    queryKey: keys.emailCheck,
    queryFn: () => api<EmailCheck>("/auth/verify-email"),
  });

export const useSecurity = () =>
  useQuery({ queryKey: keys.security, queryFn: () => api<Security>("/security") });

/** The sign-in this browser is in the middle of. The sign-in page fills it in after a password. */
export const useSecondStep = () =>
  useQuery({
    queryKey: keys.secondStep,
    queryFn: async () => (await api<{ second_step: SecondStep }>("/auth/second-step")).second_step,
    staleTime: Infinity,
    retry: false,
  });

const EXPORT = ["export"];

/** The download of everything. It goes on when someone leaves the page, and so does its progress. */
export function useDownloadData() {
  const client = useQueryClient();
  const t = useTranslations("export");
  const errorText = useErrorText();
  const { mutate } = useMutation({
    mutationKey: EXPORT,
    mutationFn: () => {
      client.setQueryData(EXPORT, 0);
      return downloadData((bytes) => client.setQueryData(EXPORT, bytes));
    },
    onSuccess: () => toast.success(t("saved")),
    onError: (error) => toast.error(errorText(error)),
  });
  const { data: received = 0 } = useQuery<number>({ queryKey: EXPORT, enabled: false });
  const running = useMutationState({ filters: { mutationKey: EXPORT, status: "pending" } }).length;
  return { start: () => mutate(), running: running > 0, received };
}

const SHARES = ["shares"];

/** Every link that is on. */
export const useShares = () =>
  useQuery({ queryKey: SHARES, queryFn: () => api<Share[]>("/shares") });

/** The link of one chat, or null. Asked anew each time, because the chat may have gone on. */
export const useShare = (threadId: string) =>
  useQuery({
    queryKey: [...SHARES, threadId],
    queryFn: () => api<OwnShare | null>(`/threads/${threadId}/share`),
    staleTime: 0,
  });

/** How many links quote a file. Without any link there is nothing to ask. */
export function useLinksQuoting(fileId: string) {
  const { data: shares } = useShares();
  return useQuery({
    queryKey: [...SHARES, "quoting", fileId],
    queryFn: () => api<{ count: number }>(`/documents/${fileId}/links`),
    enabled: !!shares?.length,
    staleTime: 0,
  });
}

/** Makes the link of a chat, or puts the chat as it is now behind it. */
export const useShareChat = (threadId: string, done?: string) =>
  useAction(
    async (_: void, client) => {
      const share = await api<OwnShare>(`/threads/${threadId}/share`, { method: "PUT" });
      client.setQueryData([...SHARES, threadId], share);
    },
    { refresh: [SHARES], done },
  );

export function useTurnOffShare(threadId: string) {
  const t = useTranslations("share");
  return useAction(
    async (_: void, client) => {
      await api(`/threads/${threadId}/share`, { method: "DELETE" });
      client.setQueryData([...SHARES, threadId], null);
    },
    { refresh: [SHARES], done: t("isOff") },
  );
}

export function useTurnOffAllShares() {
  const t = useTranslations("share.list");
  return useAction(() => api("/shares", { method: "DELETE" }), {
    refresh: [SHARES],
    done: t("allOff"),
  });
}

const OWN_DOMAIN = ["own-domain"];
const saveOwn = (client: QueryClient, found: Partial<OwnDomainSettings>) =>
  client.setQueryData<OwnDomainSettings>(OWN_DOMAIN, (before) => before && { ...before, ...found });

export const useOwnDomain = () =>
  useQuery({ queryKey: OWN_DOMAIN, queryFn: () => api<OwnDomainSettings>("/own-domain") });

export function useConnectDomain() {
  return useAction(
    async (body: { name: string; provider: DomainProvider["id"] }, client) => {
      const domain = await api<OwnDomain>("/own-domain", { method: "POST", body });
      saveOwn(client, { domain });
    },
    { refresh: [OWN_DOMAIN] }, // the places have changed, also when someone else was faster
  );
}

/** Looks at once and then again and again until the domain works, while someone has the page open.
 *  DNS often needs a few minutes. After five of them it looks less often. */
export function useDomainCheck({ name, status }: OwnDomain) {
  const client = useQueryClient();
  return useQuery({
    queryKey: [...OWN_DOMAIN, "check", name],
    queryFn: async () => {
      const domain = await api<OwnDomain>("/own-domain/check", { method: "POST" }).catch(
        (error) => {
          // Taken off meanwhile, on another device or because it never worked.
          if (error instanceof ApiError && error.status === 404) saveOwn(client, { domain: null });
          throw error;
        },
      );
      saveOwn(client, { domain });
      if (domain.status !== status) client.invalidateQueries({ queryKey: SHARES });
      return domain;
    },
    refetchInterval: ({ state }) =>
      status === "working" ? false : state.dataUpdateCount < 20 ? 15_000 : 60_000,
    retry: false,
  });
}

export function useRemoveDomain(done: string) {
  return useAction(
    async (_: void, client) => {
      await api("/own-domain", { method: "DELETE" });
      saveOwn(client, { domain: null });
    },
    { refresh: [SHARES], done },
  );
}

export const useSaveLook = (done: string) =>
  useAction(
    async (body: Pick<ShareLook, "name" | "accent">, client) =>
      saveOwn(client, {
        look: await api<ShareLook>("/own-domain/look", { method: "PUT", body }),
      }),
    { done },
  );

/** Null takes the picture away. */
export const useLookPicture = (kind: LookPicture) =>
  useAction(async (file: File | null, client) =>
    saveOwn(client, {
      look: file
        ? await savePicture(kind, file)
        : await api<ShareLook>(`/own-domain/pictures/${kind}`, { method: "DELETE" }),
    }),
  );

/** A short name for the link on the own domain. An empty one takes it away. */
export const useNameShare = (threadId: string, done: string) =>
  useAction(
    async (name: string, client) => {
      const path = `/threads/${threadId}/share/name`;
      const share = await api<OwnShare>(path, { method: "PUT", body: { name } });
      client.setQueryData([...SHARES, threadId], share);
    },
    { refresh: [SHARES], done },
  );

const memoryChanges = (messageId: string | null) => ["memory-changes", messageId];

/** What an answer did to memory. The API waits for the note that is written after the answer. */
export function useMemoryChanges(messageId: string | null, enabled: boolean) {
  const client = useQueryClient();
  return useQuery({
    queryKey: memoryChanges(messageId),
    queryFn: async () => {
      const changes = await api<MemoryChange[]>(`/messages/${messageId}/memory`);
      if (changes.length) void client.invalidateQueries({ queryKey: keys.memories });
      return changes;
    },
    enabled: enabled && messageId !== null,
    staleTime: Infinity,
    retry: false,
  });
}

/** Puts one line back as it was before the answer. */
export const useUndoMemory = (messageId: string) =>
  useAction(
    async (index: number, client) => {
      const path = `/messages/${messageId}/memory/${index}/undo`;
      const changes = await api<MemoryChange[]>(path, { method: "POST" });
      client.setQueryData(memoryChanges(messageId), changes);
    },
    { refresh: [keys.memories] },
  );
export const CONNECTIONS = ["connections"];

/** Apps and keys that may read this account over MCP. */
export const useConnections = () =>
  useQuery({ queryKey: CONNECTIONS, queryFn: () => api<Connections>("/connections") });

export function useDisconnect() {
  const t = useTranslations("connections");
  return useAction((id: string) => api(`/connections/${id}`, { method: "DELETE" }), {
    refresh: [CONNECTIONS],
    done: t("done"),
  });
}

export function useDisconnectAll() {
  const t = useTranslations("connections");
  return useAction(() => api("/connections", { method: "DELETE" }), {
    refresh: [CONNECTIONS],
    done: t("done"),
  });
}

/** What an app asks for. `wish` is the query that the app put into the address of /connect. */
export const useConnectWish = (wish: string) =>
  useQuery({
    queryKey: ["connect", wish],
    queryFn: () => api<ConnectWish>(`/connect/request?${wish}`),
    enabled: wish !== "",
    staleTime: Infinity,
  });
