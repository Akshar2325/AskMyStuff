import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/browser";
import { useSyncExternalStore } from "react";
import { api } from "./api";
import type { Account } from "./types";

const never = () => () => {};

/** False on the server, in old browsers, and on addresses without https. */
export const usePasskeySupport = () =>
  useSyncExternalStore(never, browserSupportsWebAuthn, () => false);

/** What went wrong at the browser's own window, in words for the reader. */
export function passkeyProblem(error: unknown): string {
  switch ((error as Error).name) {
    case "NotAllowedError": // closed, refused or too slow: browsers do not say which
    case "AbortError":
      return "No passkey was used. Try again when you’re ready.";
    case "InvalidStateError":
      return "This device already has a passkey for your account.";
    case "ConstraintError":
    case "NotSupportedError":
      return "This device can’t keep passkeys. Set up a screen lock first, or use your phone.";
    case "SecurityError":
      return "Passkeys don’t work at this address.";
    default:
      return "The passkey didn’t work. Try again, or use another way.";
  }
}

async function ask<T>(window: () => Promise<T>): Promise<T> {
  try {
    return await window();
  } catch (error) {
    throw new Error(passkeyProblem(error), { cause: error });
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

export async function signInWithPasskey(path: string, waiting?: Waiting) {
  const credential = await askForPasskey(path, waiting);
  return api<Account>("/auth/passkey", { method: "POST", body: { credential } });
}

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
