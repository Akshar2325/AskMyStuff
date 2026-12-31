"use client";

import { useQueryClient } from "@tanstack/react-query";
import { Fingerprint, LifeBuoy, MoreHorizontal, Pencil, Smartphone, Trash2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Confirm, Dialog, DialogClose, DialogContent } from "@/components/ui/dialog";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu";
import { Skeleton } from "@/components/ui/misc";
import { api } from "@/lib/api";
import { createPasskey, passkeyName, usePasskeySupport } from "@/lib/passkeys";
import { keys, useAction, useSecurity } from "@/lib/queries";
import type { Account, Passkey, Security } from "@/lib/types";
import { AuthenticatorSetup, type AppSetup } from "./authenticator-setup";
import { BackupCodes } from "./backup-codes";
import { NameForm } from "./project-dialogs";
import { ProveIt, useProof } from "./prove-it";

/** Close enough to none to say so. */
const FEW_CODES = 3;

const refresh = [keys.security];
const day = (date: string) => new Date(date).toLocaleDateString(undefined, { dateStyle: "medium" });

export function SecuritySettings({ account }: { account: Account }) {
  const { data: security, error } = useSecurity();
  const loaded = security !== undefined;
  // The section grows once it is loaded, so the browser's own jump to #security comes too early.
  useEffect(() => {
    if (loaded && window.location.hash === "#security")
      document.getElementById("security")?.scrollIntoView();
  }, [loaded]);

  if (security) return <Methods account={account} security={security} />;
  if (error) return <p role="alert">{error.message}</p>;
  return <Skeleton className="h-64" />;
}

function Methods({ account, security }: { account: Account; security: Security }) {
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
    done: "Authenticator app removed",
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
    { refresh, done: "Passkey added" },
  );
  const removePasskey = useAction(
    (id: string) => guard(() => api(`/security/passkeys/${id}`, { method: "DELETE" })),
    { refresh, done: "Passkey removed" },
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
    done: "Two-step login is off",
  });

  const { on, app, passkeys, backup_codes_left: left } = security;
  const last = passkeys.length + (app ? 1 : 0) === 1;

  return (
    <>
      <p className="leading-relaxed">
        {on
          ? "Two-step login is on. Signing in also takes something only you have."
          : account.has_password
            ? "Two-step login is off. Your password is all it takes to sign in."
            : "Two-step login is off. Your Google account is all it takes to sign in."}
      </p>
      {lost && on && (
        <p role="status" className="enter mt-4 rounded-md bg-cream px-4 py-3 text-sm text-ink">
          Did you lose a device? Remove it from this list, so nobody can sign in with it.
        </p>
      )}

      <ul className="mt-5 divide-y divide-hairline rounded-md border border-hairline">
        <Method
          icon={Fingerprint}
          title="Passkeys"
          text="Sign in with your fingerprint, your face or your screen lock. No code to type."
          action={
            supported && (
              <Button
                variant="secondary"
                size="sm"
                disabled={addPasskey.isPending}
                onClick={() => addPasskey.mutate()}
              >
                {passkeys.length > 0 ? "Add another" : "Add a passkey"}
              </Button>
            )
          }
        >
          {!supported && (
            <p className="mt-2 text-sm">
              This browser can’t make passkeys. Try another browser or your phone.
            </p>
          )}
          {passkeys.length > 0 && (
            <ul aria-label="Your passkeys" className="mt-3 border-t border-hairline">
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
            title="Authenticator app"
            text={
              app
                ? `Added ${day(app.created_at)}. It shows a new code every 30 seconds.`
                : "Type a six-digit code from Google Authenticator or another app."
            }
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
                  Set up
                </Button>
              )
            }
          >
            {app && !app.works && (
              <p className="mt-2 text-sm font-medium text-danger">
                This server can no longer check codes from your app. Remove the app here, then set
                it up again.
              </p>
            )}
          </Method>
        )}

        {on && (
          <Method
            icon={LifeBuoy}
            title="Backup codes"
            text={`${left} of 10 left. One of them lets you in if you lose your device.`}
            action={
              <Confirm
                title="Make new backup codes?"
                description="The codes you saved before stop working."
                action="Make new codes"
                onConfirm={() => newCodes.mutate()}
              >
                <Button variant="secondary" size="sm" disabled={newCodes.isPending}>
                  New codes
                </Button>
              </Confirm>
            }
          >
            {left <= FEW_CODES && (
              <p className="mt-2 text-sm font-medium text-danger">
                You’re running out. Make new codes now, or losing your device can lock you out.
              </p>
            )}
          </Method>
        )}
      </ul>

      {on && (
        <Confirm
          title="Turn off two-step login?"
          description="Your passkeys, your authenticator app and your backup codes are removed. After that, one step is enough to sign in."
          action="Turn off"
          onConfirm={() => turnOff.mutate()}
        >
          <Button
            variant="ghost"
            className="mt-3 -ml-4 text-danger hover:text-danger"
            disabled={turnOff.isPending}
          >
            Turn off two-step login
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
            toast.success("Authenticator app added");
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

const LAST =
  "It is your only method, so two-step login turns off and your backup codes stop working.";

function PasskeyRow({
  passkey,
  last,
  onRemove,
}: {
  passkey: Passkey;
  last: boolean;
  onRemove: () => void;
}) {
  const [dialog, setDialog] = useState<"rename" | "remove" | null>(null);
  const rename = useAction(
    (name: string) => api(`/security/passkeys/${passkey.id}`, { method: "PATCH", body: { name } }),
    { refresh, done: "Passkey renamed" },
  );
  return (
    <li className="flex items-center gap-2 border-b border-hairline py-2 last:border-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-ink">{passkey.name}</p>
        <p className="text-sm text-quiet">
          {passkey.last_used_at
            ? `Added ${day(passkey.created_at)}. Last used ${day(passkey.last_used_at)}.`
            : `Added ${day(passkey.created_at)}. Not used yet.`}
        </p>
      </div>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label={`Options for ${passkey.name}`}>
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          <MenuItem onSelect={() => setDialog("rename")}>
            <Pencil strokeWidth={1.5} />
            Rename
          </MenuItem>
          <MenuItem danger onSelect={() => setDialog("remove")}>
            <Trash2 strokeWidth={1.5} />
            Remove
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={dialog !== null} onOpenChange={() => setDialog(null)}>
        {dialog === "rename" ? (
          <DialogContent title="Rename passkey">
            <NameForm
              name={passkey.name}
              action="Save"
              placeholder="Work laptop"
              onSubmit={(name) => {
                rename.mutate(name);
                setDialog(null);
              }}
            />
          </DialogContent>
        ) : (
          <Removal
            title={`Remove ${passkey.name}?`}
            text="It can no longer sign you in. Your device may still offer it until you delete it there too."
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
  const [removing, setRemoving] = useState(false);
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="Options for the authenticator app">
            <MoreHorizontal />
          </Button>
        </MenuTrigger>
        <MenuContent align="end">
          {onReplace && (
            <MenuItem onSelect={onReplace}>
              <Smartphone strokeWidth={1.5} />
              Move to another phone
            </MenuItem>
          )}
          <MenuItem danger onSelect={() => setRemoving(true)}>
            <Trash2 strokeWidth={1.5} />
            Remove
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={removing} onOpenChange={setRemoving}>
        <Removal
          title="Remove the authenticator app?"
          text="Its codes can no longer sign you in. Delete AskMyStuff in the app too."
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
  return (
    <DialogContent title={title} description={text}>
      {last && <p className="mt-3 text-sm leading-relaxed font-medium text-ink">{LAST}</p>}
      <div className="mt-6 flex justify-end gap-2">
        <DialogClose asChild>
          <Button variant="secondary">Cancel</Button>
        </DialogClose>
        <DialogClose asChild>
          <Button variant="danger" onClick={onRemove}>
            Remove
          </Button>
        </DialogClose>
      </div>
    </DialogContent>
  );
}
