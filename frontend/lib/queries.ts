"use client";

import {
  keepPreviousData,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import {
  addWebPage,
  api,
  ApiError,
  downloadData,
  downloadFile,
  uploadFile,
  type Upload,
} from "./api";
import { rejectReason } from "./files";
import { rememberName } from "./known-name";
import type {
  Account,
  EmailCheck,
  FeedbackReport,
  FileDetail,
  FoundChat,
  Memory,
  OwnShare,
  Passage,
  Project,
  SecondStep,
  Security,
  Share,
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
    refetchInterval: (query) => (query.state.data && isWorking(query.state.data) ? 1200 : false),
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
  return useMutation({
    mutationFn: (input: Input) => run(input, client),
    onSuccess: () => {
      if (done) toast.success(done);
    },
    onError: (error) => toast.error(error.message),
    onSettled: () => Promise.all(refresh.map((queryKey) => client.invalidateQueries({ queryKey }))),
  });
}

const UPLOAD = ["upload"];

/** Uploads go into the project, if one is given. */
export function useUpload(projectId: string | null = null) {
  const client = useQueryClient();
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
          const reason = rejectReason(file);
          if (reason) throw new Error(reason);
          return await mutateAsync({ file, projectId });
        } catch (error) {
          toast.error(file.name, { description: (error as Error).message });
          return null;
        }
      }),
    );
    return results.filter((file) => file !== null);
  };
}

/** Adds a public web page as a file. */
export function useWebPage(projectId: string | null = null, onDone?: (file: StoredFile) => void) {
  return useAction(async (url: string) => onDone?.(await addWebPage(url, projectId)), {
    refresh: [keys.files, keys.projects, keys.usage],
    done: "Page added",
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
  const { mutate } = useMutation({
    mutationKey: EXPORT,
    mutationFn: () => {
      client.setQueryData(EXPORT, 0);
      return downloadData((bytes) => client.setQueryData(EXPORT, bytes));
    },
    onSuccess: () => toast.success("Your data is saved in your downloads"),
    onError: (error) => toast.error(error.message),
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

/** Makes the link of a chat, or puts the chat as it is now behind it. */
export const useShareChat = (threadId: string, done?: string) =>
  useAction(
    async (_: void, client) => {
      const share = await api<OwnShare>(`/threads/${threadId}/share`, { method: "PUT" });
      client.setQueryData([...SHARES, threadId], share);
    },
    { refresh: [SHARES], done },
  );

export const useTurnOffShare = (threadId: string) =>
  useAction(
    async (_: void, client) => {
      await api(`/threads/${threadId}/share`, { method: "DELETE" });
      client.setQueryData([...SHARES, threadId], null);
    },
    { refresh: [SHARES], done: "The link is off" },
  );

export const useTurnOffAllShares = () =>
  useAction(() => api("/shares", { method: "DELETE" }), {
    refresh: [SHARES],
    done: "All links are off",
  });
