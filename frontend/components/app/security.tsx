"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Fingerprint, LifeBuoy, MoreHorizontal, Pencil, Smartphone, Trash2 } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { createPasskey, passkeyName, usePasskeySupport } from "@/lib/passkeys";
import { keys, useAction, useSecurity } from "@/lib/queries";
import type { Account, Passkey, Security } from "@/lib/types";
import { AuthenticatorSetup, type AppSetup } from "./authenticator-setup";
import { BackupCodes } from "./backup-codes";
import { NameForm } from "./project-dialogs";
import { ProveIt, useProof } from "./prove-it";

/** Close enough to none to say so. */
const FEW_CODES = 3;
/** How many the API makes at once. */
const ALL_CODES = 10;

const refresh = [keys.security];
function useDay() {
  const format = useFormatter();
  return (date: string) => format.dateTime(new Date(date), { dateStyle: "medium" });
}

export function SecuritySettings({ account }: { account: Account }) {
  const errorText = useErrorText();
  const { data: security, error } = useSecurity();
  const loaded = security !== undefined;
  // The section grows once it is loaded, so the browser's own jump to #security comes too early.
  useEffect(() => {
    if (loaded && window.location.hash === "#security")
      document.getElementById("security")?.scrollIntoView();
  }, [loaded]);

  if (security) return <Methods account={account} security={security} />;
  if (error) return <p role="alert">{errorText(error)}</p>;
  return <Skeleton className="h-64" />;
}

function Methods({ account, security }: { account: Account; security: Security }) {
  const t = useTranslations("security");
  const day = useDay();
  const lost = useSearchParams().get("lost") === "device";
  const supported = usePasskeySupport();
  const client = useQueryClient();
  const { guard, proof } = useProof();
  const [setup, setSetup] = useState<AppSetup | null>(null);
  const [codes, setCodes] = useState<{ codes: string[]; first: boolean } | null>(null);
  const show = (fresh: string[] | null, first = true) => fresh && setCodes({ codes: fresh, first });

  const startApp = useAction(async () =>
    setSetup(await guard(() => api<AppSetup>("/security/app", { method: "POST" }))),
  );
  const removeApp = useAction(() => guard(() => api("/security/app", { method: "DELETE" })), {
    refresh,
    done: t("app.removed"),
  });
  const addPasskey = useAction(
    async () => {
      const options = await guard(() =>
        api<Parameters<typeof createPasskey>[0]>("/security/passkeys/options", { method: "POST" }),
      );
      const credential = await createPasskey(options);
      const name = passkeyName(credential, navigator.userAgent);
      const { backup_codes } = await api<{ backup_codes: string[] | null }>("/security/passkeys", {
        method: "POST",
        body: { name, credential },
      });
      show(backup_codes);
    },
    { refresh, done: t("passkeys.added") },
  );
  const removePasskey = useAction(
    (id: string) => guard(() => api(`/security/passkeys/${id}`, { method: "DELETE" })),
    { refresh, done: t("passkeys.removed") },
  );
  const newCodes = useAction(
    async () => {
      const made = await guard(() =>
        api<{ backup_codes: string[] }>("/security/backup-codes", { method: "POST" }),
      );
      show(made.backup_codes, false);
    },
    { refresh },
  );
  const turnOff = useAction(() => guard(() => api("/security/two-step", { method: "DELETE" })), {
    refresh,
    done: t("off.done"),
  });

  const { on, app, passkeys, backup_codes_left: left } = security;
  const last = passkeys.length + (app ? 1 : 0) === 1;

  return (
    <>
      <p className="leading-relaxed">
        {t(on ? "on" : account.has_password ? "offPassword" : "offGoogle")}
      </p>
      {lost && on && (
        <p role="status" className="enter mt-4 rounded-md bg-cream px-4 py-3 text-sm text-ink">
          {t("lost")}
        </p>
      )}

      <ul className="mt-5 divide-y divide-hairline rounded-md border border-hairline">
        <Method
          icon={Fingerprint}
          title={t("passkeys.title")}
          text={t("passkeys.text")}
          action={
            supported && (
              <Button
                variant="secondary"
                size="sm"
                disabled={addPasskey.isPending}
                onClick={() => addPasskey.mutate()}
              >
                {t(passkeys.length > 0 ? "passkeys.addAnother" : "passkeys.add")}
              </Button>
            )
          }
        >
          {!supported && <p className="mt-2 text-sm">{t("passkeys.unsupported")}</p>}
          {passkeys.length > 0 && (
            <ul aria-label={t("passkeys.list")} className="mt-3 border-t border-hairline">
              {passkeys.map((passkey) => (
                <PasskeyRow
                  key={passkey.id}
                  passkey={passkey}
                  last={last}
                  onRemove={() => removePasskey.mutate(passkey.id)}
                />
              ))}
            </ul>
          )}
        </Method>

        {(security.app_offered || app) && (
          <Method
            icon={Smartphone}
            title={t("app.title")}
            text={app ? t("app.textOn", { date: day(app.created_at) }) : t("app.text")}
            action={
              app ? (
                <AppMenu
                  last={last}
                  onReplace={security.app_offered ? () => startApp.mutate() : undefined}
                  onRemove={() => removeApp.mutate()}
                />
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={startApp.isPending}
                  onClick={() => startApp.mutate()}
                >
                  {t("app.setUp")}
                </Button>
              )
            }
          >
            {app && !app.works && (
              <p className="mt-2 text-sm font-medium text-danger">{t("app.broken")}</p>
            )}
          </Method>
        )}

        {on && (
          <Method
            icon={LifeBuoy}
            title={t("codes.title")}
            text={t("codes.text", { count: left, total: ALL_CODES })}
            action={
              <Confirm
                title={t("codes.newTitle")}
                description={t("codes.newText")}
                action={t("codes.newAction")}
                onConfirm={() => newCodes.mutate()}
              >
                <Button variant="secondary" size="sm" disabled={newCodes.isPending}>
                  {t("codes.open")}
                </Button>
              </Confirm>
            }
          >
            {left <= FEW_CODES && (
              <p className="mt-2 text-sm font-medium text-danger">{t("codes.few")}</p>
            )}
          </Method>
        )}
      </ul>

      {on && (
        <Confirm
          title={t("off.title")}
          description={t("off.text")}
          action={t("off.action")}
          onConfirm={() => turnOff.mutate()}
        >
          <Button
            variant="ghost"
            className="mt-3 -ml-4 text-danger hover:text-danger"
            disabled={turnOff.isPending}
          >
            {t("off.open")}
          </Button>
        </Confirm>
      )}

      {setup && (
        <AuthenticatorSetup
          app={setup}
          onClose={() => setSetup(null)}
          onDone={(fresh) => {
            setSetup(null);
            show(fresh);
            toast.success(t("app.added"));
            void client.invalidateQueries({ queryKey: keys.security });
          }}
        />
      )}
      {codes && <BackupCodes {...codes} email={account.email} onDone={() => setCodes(null)} />}
      <ProveIt account={account} security={security} proof={proof} />
    </>
  );
}

function Method({
  icon: Icon,
  title,
  text,
  action,
  children,
}: {
  icon: typeof Fingerprint;
  title: string;
  text: string;
  action: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="flex gap-4 p-4 sm:p-5">
      <Icon className="mt-0.5 size-5 shrink-0 text-ink" strokeWidth={1.5} aria-hidden />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="min-w-0 flex-[1_1_12rem]">
            <h3 className="font-medium text-ink">{title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-quiet">{text}</p>
          </div>
          {action}
        </div>
        {children}
      </div>
    </li>
  );
}

function PasskeyRow({
  passkey,
  last,
  onRemove,
}: {
  passkey: Passkey;
  last: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations("security");
  const common = useTranslations("common");
  const day = useDay();
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null);
  const rename = useAction(
    (name: string) => api(`/security/passkeys/${passkey.id}`, { method: "PATCH", body: { name } }),
    { refresh, done: t("passkeys.renamed") },
  );
  return (
    <li className="flex items-center gap-2 border-b border-hairline py-2 last:border-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{passkey.name}</p>
        <p className="text-sm text-quiet">
          {passkey.last_used_at
            ? t("passkeys.used", {
                added: day(passkey.created_at),
                used: day(passkey.last_used_at),
              })
            : t("passkeys.unused", { added: day(passkey.created_at) })}
        </p>
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("passkeys.options", { name: passkey.name })}
          >
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            {common("rename")}
          </MenuItem>
          <MenuItem danger onSelect={() => setDialog("remove")}>
            <Trash2 strokeWidth={1.5} />
            {t("remove")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog !== null} onOpenChange={() => setDialog(null)}>
        {dialog === "rename" ? (
          <DialogContent title={t("passkeys.renameTitle")}>
            <NameForm
              name={passkey.name}
              action={common("save")}
              placeholder={t("passkeys.example")}
              onSubmit={(name) => {
                rename.mutate(name);
                setDialog(null);
              }}
            />
          </DialogContent>
        ) : (
          <Removal
            title={t("passkeys.removeTitle", { name: passkey.name })}
            text={t("passkeys.removeText")}
            last={last}
            onRemove={onRemove}
          />
        )}
      </Dialog>
    </li>
  );
}

function AppMenu({
  last,
  onReplace,
  onRemove,
}: {
  last: boolean;
  /** Missing when this server cannot set up an app. */
  onReplace?: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations("security");
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={t("app.options")}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          {onReplace && (
            <MenuItem onSelect={onReplace}>
              <Smartphone strokeWidth={1.5} />
              {t("app.move")}
            </MenuItem>
          )}
          <MenuItem danger onSelect={() => setRemoving(true)}>
            <Trash2 strokeWidth={1.5} />
            {t("remove")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={removing} onOpenChange={setRemoving}>
        <Removal
          title={t("app.removeTitle")}
          text={t("app.removeText")}
          last={last}
          onRemove={onRemove}
        />
      </Dialog>
    </>
  );
}

function Removal({
  title,
  text,
  last,
  onRemove,
}: {
  title: string;
  text: string;
  last: boolean;
  onRemove: () => void;
}) {
  const t = useTranslations("security");
  const common = useTranslations("common");
  return (
    <DialogContent title={title} description={text}>
      {last && <p className="mt-3 text-sm leading-relaxed font-medium text-ink">{t("last")}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="secondary">{common("cancel")}</Button>
        </DialogClose>
        <DialogClose asChild>
          <Button variant="danger" onClick={onRemove}>
            {t("remove")}
          </Button>
        </DialogClose>
      </div>
    </DialogContent>
  );
}
