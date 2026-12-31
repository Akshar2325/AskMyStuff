import type { StoredFile } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const OFFLINE = "Can't reach the server. Check that the API is running, then try again.";

export function errorFrom(status: number, text: string): ApiError {
  try {
    const { error } = JSON.parse(text);
    return new ApiError(status, error.code, error.message);
  } catch {
    // The Next.js proxy answers with plain text when the API is down.
    return new ApiError(status, "unavailable", OFFLINE);
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, "unavailable", OFFLINE);
  }
  if (!response.ok) throw errorFrom(response.status, await response.text());
  return response;
}

export async function api<T = void>(
  path: string,
  { method = "GET", body, signal }: { method?: string; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const response = await send(`/api/v1${path}`, {
    method,
    signal,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return response.status === 204 ? (undefined as T) : response.json();
}

export type Upload = { file: File; projectId: string | null };

export async function uploadFile({ file, projectId }: Upload): Promise<StoredFile> {
  const { document, upload_url } = await api<{ document: StoredFile; upload_url: string }>(
    "/documents/upload-url",
    { method: "POST", body: { name: file.name, size: file.size, project_id: projectId } },
  );
  await send(upload_url, { method: "PUT", body: file });
  return api<StoredFile>(`/documents/${document.id}/complete`, { method: "POST" });
}

export const addWebPage = (url: string, projectId: string | null) =>
  api<StoredFile>("/documents/from-url", { method: "POST", body: { url, project_id: projectId } });
