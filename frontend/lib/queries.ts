"use client";

import {
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { toast } from "sonner";
import { api, uploadFile } from "./api";
import { rejectReason } from "./files";
import type {
  Account,
  FileDetail,
  Memory,
  Passage,
  StoredFile,
  Thread,
  ThreadSummary,
} from "./types";

export const keys = {
  account: ["account"],
  files: ["files"],
  file: (id: string) => ["files", id],
  threads: ["threads"],
  thread: (id: string) => ["threads", id],
  memories: ["memories"],
};

const isWorking = (file: StoredFile) => file.status !== "ready" && file.status !== "failed";

export const useAccount = () =>
  useQuery({ queryKey: keys.account, queryFn: () => api<Account>("/account"), retry: false });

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

export function useUpload() {
  const client = useQueryClient();
  const { mutateAsync } = useMutation({
    mutationKey: UPLOAD,
    mutationFn: uploadFile,
    onSettled: () => client.invalidateQueries({ queryKey: keys.files }),
  });
  /** Uploads each file by itself, so one bad file does not stop the others. */
  return async (files: File[]): Promise<StoredFile[]> => {
    const results = await Promise.all(
      files.map(async (file) => {
        try {
          const reason = rejectReason(file);
          if (reason) throw new Error(reason);
          return await mutateAsync(file);
        } catch (error) {
          toast.error(file.name, { description: (error as Error).message });
          return null;
        }
      }),
    );
    return results.filter((file) => file !== null);
  };
}

/** Names of files whose bytes are still on their way. */
export const useUploading = () =>
  useMutationState({
    filters: { mutationKey: UPLOAD, status: "pending" },
    select: (mutation) => (mutation.state.variables as File).name,
  });
