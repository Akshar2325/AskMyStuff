"use client";

import { useSearchParams } from "next/navigation";
import { EnterCode, OpenedLink } from "@/components/verify-email";

/** With a token someone pressed the button in the email. Without one they come from the sign-up. */
export default function VerifyEmailPage() {
  const token = useSearchParams().get("token");
  return token ? <OpenedLink token={token} /> : <EnterCode />;
}
