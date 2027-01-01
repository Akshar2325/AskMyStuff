"use client";

import { KeyRound, Plug } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { textLink } from "@/components/auth-form";
import { CopyCode } from "@/components/copy-code";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Skeleton } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import {
  CONNECTIONS,
  useAction,
  useConnections,
  useDisconnect,
  useDisconnectAll,
  useSecurity,
} from "@/lib/queries";
import type { Account, Connection, McpScope } from "@/lib/types";
import { ProveIt, useProof } from "./prove-it";

const SCOPE_NAMES = { "files:read": "files", "chats:read": "chats", ask: "ask" } as const;
const DAYS = [30, 90, 365];

/** Apps and keys that may read this account, the address for a new one, and making a key. */
export function ConnectedApps({ account }: { account: Account }) {
  const t = useTranslations("connections");
  const errorText = useErrorText();
  const { data, error } = useConnections();
  const disconnectAll = useDisconnectAll();
  const [making, setMaking] = useState(false);
  if (error) return <p role="alert">{errorText(error)}</p>;
  if (!data) return <Skeleton className="h-40" />;
  const { url, connections } = data;
  return (
    <>
      <p className="mb-2 text-sm font-medium text-ink">{t("address")}</p>
      <CopyCode
        text={url}
        label={t("address")}
        copy={t("copy")}
        copied={t("copied")}
        onFailed={() => toast.error(t("copyFailed"))}
      />
      <p className="mt-3 text-sm">
        <Link href="/docs/mcp" className={textLink}>
          {t("guide")}
        </Link>
      </p>

      {connections.length > 0 ? (
        <ul aria-label={t("list")} className="mt-6 border-t border-hairline">
          {connections.map((connection) => (
            <Row key={connection.id} connection={connection} />
          ))}
        </ul>
      ) : (
        <p className="mt-6 leading-relaxed">{t("empty")}</p>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => setMaking(true)}>
          <KeyRound strokeWidth={1.5} />
          {t("make")}
        </Button>
        {connections.length > 1 && (
          <Confirm
            title={t("allConfirm")}
            description={t("allText")}
            action={t("all")}
            onConfirm={() => disconnectAll.mutate()}
          >
            <Button variant="secondary" className="text-danger" disabled={disconnectAll.isPending}>
              {t("all")}
            </Button>
          </Confirm>
        )}
      </div>
      {making && <NewKey account={account} onClose={() => setMaking(false)} />}
    </>
  );
}

function Row({ connection }: { connection: Connection }) {
  const t = useTranslations("connections");
  const format = useFormatter();
  const disconnect = useDisconnect();
  const day = (date: string) => format.dateTime(new Date(date), { dateStyle: "medium" });
  const { name, kind, place, hint, expires_at: end } = connection;
  // Compared once: a key does not run out while someone looks at it.
  const [over] = useState(() => end !== null && new Date(end) < new Date());
  const Icon = kind === "key" ? KeyRound : Plug;
  const what = [
    kind === "key" ? t("ending", { hint: hint ?? "" }) : (place ?? t("app")),
    format.list(
      connection.scopes.map((scope) => t(SCOPE_NAMES[scope])),
      { type: "unit" },
    ),
  ];
  return (
    <li className="flex items-start gap-4 border-b border-hairline py-4">
      <Icon className="mt-0.5 size-5 shrink-0 text-ink" strokeWidth={1.5} aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium text-ink" title={name}>
          {name}
        </p>
        <p className="mt-0.5 text-sm break-words">{what.join(" · ")}</p>
        <p className="mt-0.5 text-sm text-quiet">
          {connection.last_used_at
            ? t("used", {
                added: day(connection.created_at),
                used: day(connection.last_used_at),
              })
            : t("unused", { added: day(connection.created_at) })}
          {end && !over && ` ${t("until", { date: day(end) })}`}
        </p>
        {end && over && (
          <p className="mt-0.5 text-sm font-medium text-danger">{t("over", { date: day(end) })}</p>
        )}
      </div>
      <Confirm
        title={t("confirm", { name })}
        description={t("confirmText")}
        action={t("disconnect")}
        onConfirm={() => disconnect.mutate(connection.id)}
      >
        <Button
          variant="secondary"
          size="sm"
          aria-label={t("disconnectThis", { name })}
          disabled={disconnect.isPending}
        >
          {t("disconnect")}
        </Button>
      </Confirm>
    </li>
  );
}

function NewKey({ account, onClose }: { account: Account; onClose: () => void }) {
  const t = useTranslations("connections");
  const common = useTranslations("common");
  const { data: security } = useSecurity();
  const { guard, proof } = useProof();
  const [key, setKey] = useState<string | null>(null);
  const make = useAction(
    async (form: FormData) => {
      const days = Number(form.get("days"));
      const made = await guard(() =>
        api<{ key: string }>("/connections/keys", {
          method: "POST",
          body: { name: form.get("name"), days: days || null, scopes: form.getAll("scope") },
        }),
      );
      setKey(made.key);
    },
    { refresh: [CONNECTIONS] },
  );
  return (
    <>
      {/* With the key in it, only the button closes the window. A slip would lose the key. */}
      <Dialog open onOpenChange={key ? undefined : onClose}>
        {key ? (
          <DialogContent title={t("ready")} description={t("once")} locked>
            <CopyCode
              className="mt-6"
              text={key}
              label={t("yourKey")}
              copy={t("copyKey")}
              copied={t("copied")}
              onFailed={() => toast.error(t("copyFailed"))}
            />
            <div className="mt-6 flex justify-end">
              <Button onClick={onClose}>{t("finish")}</Button>
            </div>
          </DialogContent>
        ) : (
          <DialogContent title={t("make")} description={t("makeText")}>
            <form
              className="mt-6 grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                make.mutate(new FormData(event.currentTarget));
              }}
            >
              <Field
                label={t("name")}
                name="name"
                placeholder={t("example")}
                maxLength={60}
                autoComplete="off"
                required
                autoFocus
              />
              <label className="grid gap-2 text-sm font-medium text-ink">
                {t("life")}
                <select
                  name="days"
                  defaultValue={90}
                  className="h-11 w-full rounded-sm border border-hairline bg-canvas px-3 text-base font-normal text-ink hover:border-border-strong sm:text-sm"
                >
                  {DAYS.map((days) => (
                    <option key={days} value={days}>
                      {t("days", { days })}
                    </option>
                  ))}
                  <option value={0}>{t("forever")}</option>
                </select>
              </label>
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-ink">{t("may")}</legend>
                <div className="flex flex-wrap gap-x-6 gap-y-3">
                  {(Object.keys(SCOPE_NAMES) as McpScope[]).map((scope) => (
                    <label key={scope} className="flex min-h-6 items-center gap-2 text-sm text-ink">
                      <input
                        type="checkbox"
                        name="scope"
                        value={scope}
                        defaultChecked
                        disabled={scope === "files:read"}
                        className="size-4 accent-success"
                      />
                      {t(SCOPE_NAMES[scope])}
                    </label>
                  ))}
                </div>
              </fieldset>
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">{common("cancel")}</Button>
                </DialogClose>
                <Button type="submit" disabled={make.isPending || !security}>
                  {t("make")}
                </Button>
              </div>
            </form>
          </DialogContent>
        )}
      </Dialog>
      {security && <ProveIt account={account} security={security} proof={proof} />}
    </>
  );
}
