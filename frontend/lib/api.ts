import type { LookPicture, ShareLook, StoredFile } from "./types";

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Says which text of "errors" in messages/ to show. See lib/api-text.ts. */
    readonly code: string,
    /** In English, for a code that has no text. */
    message = code,
    /** What the text needs, such as a limit. */
    readonly values: Record<string, string | number> = {},
  ) {
    super(message);
  }
}

export function errorFrom(status: number, text: string): ApiError {
  try {
    const { error } = JSON.parse(text);
    return new ApiError(status, error.code, error.message, error.values);
  } catch {
    // The Next.js proxy answers with plain text when the API is down.
    return new ApiError(status, "unavailable");
  }
}

async function send(url: string, init: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new ApiError(0, "unavailable");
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

/** The bytes of an uploaded file, with the share that has arrived, or null if that is unknown. */
export async function downloadFile(
  id: string,
  onProgress: (share: number | null) => void,
  signal: AbortSignal,
): Promise<Uint8Array> {
  onProgress(0);
  const response = await send(`/api/v1/documents/${id}/file`, { signal });
  // A compressed reply is longer than it says once it is unpacked.
  const packed = response.headers.has("Content-Encoding");
  const size = packed ? 0 : Number(response.headers.get("Content-Length"));
  const parts: Uint8Array[] = [];
  let arrived = 0;
  try {
    for (const reader = response.body!.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      parts.push(value);
      arrived += value.length;
      onProgress(size ? Math.min(arrived / size, 1) : null);
    }
  } catch (error) {
    if (signal.aborted) throw error;
    throw new ApiError(0, "connection_broke");
  }
  const bytes = new Uint8Array(arrived);
  let position = 0;
  for (const part of parts) {
    bytes.set(part, position);
    position += part.length;
  }
  return bytes;
}

/** The last 22 bytes of every ZIP start with this. A download that was cut off does not have them. */
const ZIP_END = "PK\x05\x06";

/**
 * Saves everything the person has here as one ZIP. The page reads it itself, because a plain link
 * could not show how far it is or say what went wrong.
 */
export async function downloadData(onProgress: (bytes: number) => void) {
  const response = await send("/api/v1/account/export", {});
  let received = 0;
  const count = new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      onProgress((received += chunk.length));
      controller.enqueue(chunk);
    },
  });
  // The browser may keep a blob on disk, so 200 MB do not have to fit in this page's memory.
  const zip = await new Response(response.body!.pipeThrough(count)).blob().catch(() => null);
  if ((await zip?.slice(-22).text())?.startsWith(ZIP_END) !== true) {
    throw new ApiError(0, "cut_off");
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(zip!);
  link.download = `askmystuff-${new Date().toISOString().slice(0, 10)}.zip`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

export const savePicture = async (kind: LookPicture, file: File): Promise<ShareLook> =>
  (await send(`/api/v1/own-domain/pictures/${kind}`, { method: "PUT", body: file })).json();
