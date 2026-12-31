import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type AuthenticationResponseJSON,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { useSyncExternalStore } from "react";
import { api, ApiError } from "./api";
import type { Account } from "./types";

const never = () => () => {};

/** False on the server, in old browsers, and on addresses without https. */
export const usePasskeySupport = () =>
  useSyncExternalStore(never, browserSupportsWebAuthn, () => false);

/** What went wrong at the browser's own window, as a key of "errors" in messages/. */
export function passkeyProblem(error: unknown): string {
  switch ((error as Error).name) {
    case "NotAllowedError": // closed, refused or too slow: browsers do not say which
    case "AbortError":
      return "passkey_not_used";
    case "InvalidStateError":
      return "passkey_exists";
    case "ConstraintError":
    case "NotSupportedError":
      return "passkey_no_place";
    case "SecurityError":
      return "passkey_address";
    default:
      return "passkey_failed";
  }
}

async function ask<T>(window: () => Promise<T>): Promise<T> {
  try {
    return await window();
  } catch (error) {
    throw new ApiError(0, passkeyProblem(error));
  }
}

/** Without `autofill` the browser opens its window. With it, passkeys show up in the email field. */
type Waiting = { autofill?: AbortSignal };

export async function askForPasskey(path: string, { autofill }: Waiting = {}) {
  const optionsJSON = await api<PublicKeyCredentialRequestOptionsJSON>(path, {
    method: "POST",
    signal: autofill,
  });
  autofill?.throwIfAborted();
  return ask(() => startAuthentication({ optionsJSON, useBrowserAutofill: Boolean(autofill) }));
}

/** Signs in with the answer of the browser's window. */
export const checkPasskey = (credential: AuthenticationResponseJSON) =>
  api<Account>("/auth/passkey", { method: "POST", body: { credential } });

export const signInWithPasskey = async (path: string) => checkPasskey(await askForPasskey(path));

export const createPasskey = (optionsJSON: PublicKeyCredentialCreationOptionsJSON) =>
  ask(() => startRegistration({ optionsJSON }));

const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android device"],
  [/CrOS/, "Chromebook"],
  [/Windows/, "Windows computer"],
  [/Mac OS X/, "Mac"],
  [/Linux/, "Linux computer"],
];

/** A first name for a new passkey. People can change it. */
export function passkeyName(
  {
    authenticatorAttachment,
    response,
  }: Pick<RegistrationResponseJSON, "authenticatorAttachment" | "response">,
  userAgent: string,
): string {
  if (authenticatorAttachment === "cross-platform")
    return response.transports?.includes("hybrid") ? "Phone or tablet" : "Security key";
  return SYSTEMS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "This device";
}
