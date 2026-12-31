import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@/i18n/navigation";
import { rememberName } from "./known-name";
import { keys } from "./queries";
import type { SignInAnswer } from "./types";

/** Goes where the answer to a sign-in leads: into the app, to the second step or a new password. */
export function useSignInAnswer(next: string) {
  const router = useRouter();
  const client = useQueryClient();
  return (answer: SignInAnswer) => {
    // Nothing of the person who was here before may stay in memory.
    client.clear();
    if ("new_password" in answer) return router.push("/reset-password");
    if ("second_step" in answer) {
      client.setQueryData(keys.secondStep, answer.second_step);
      return router.push(`/sign-in/two-step?next=${encodeURIComponent(next)}`);
    }
    client.setQueryData(keys.account, answer);
    rememberName(answer.name);
    router.push(answer.onboarded ? next : "/onboarding");
  };
}
