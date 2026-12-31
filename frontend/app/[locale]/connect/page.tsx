"use client";

import { useSearchParams } from "next/navigation";
import { Gate } from "@/components/app/gate";
import { ConnectApp } from "@/components/connect-app";

/** An app sends people here to ask if it may read their files. */
export default function ConnectPage() {
  const wish = useSearchParams().toString();
  return (
    <Gate from={wish ? `/connect?${wish}` : "/connect"}>
      {(account) => <ConnectApp key={wish} account={account} wish={wish} />}
    </Gate>
  );
}
