"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FolderOpen, MessageCircleQuestion, MessagesSquare, ShieldAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { FormError, textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Skeleton, Spinner, Switch } from "@/components/ui/misc";
import { Link, useRouter } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { useErrorText } from "@/lib/api-text";
import { rememberName } from "@/lib/known-name";
import { useConnectWish } from "@/lib/queries";
import type { Account, ConnectWish, McpScope } from "@/lib/types";

const SCOPES = [
  { scope: "files:read", name: "files", icon: FolderOpen },
  { scope: "chats:read", name: "chats", icon: MessagesSquare },
  { scope: "ask", name: "ask", icon: MessageCircleQuestion },
] as const;

const Title = ({ children }: { children: string }) => (
  <h1 className="text-title-lg break-words text-ink sm:text-display-md">{children}</h1>
);

/** Shows who is asking and for what. Nothing happens before the person presses a button. */
export function ConnectApp({ account, wish }: { account: Account; wish: string }) {
  const t = useTranslations("connect");
  const errorText = useErrorText();
  const { data: app, error } = useConnectWish(wish);
  if (!wish)
    return (
      <Notice title={t("empty")} text={t("emptyText")}>
        <Button asChild>
          <Link href="/docs/mcp">{t("guide")}</Link>
        </Button>
      </Notice>
    );
  if (error)
    return (
      <Notice title={t("failed")} text={errorText(error)}>
        <Button asChild variant="secondary">
          <Link href="/docs/mcp">{t("guide")}</Link>
        </Button>
      </Notice>
    );
  if (!app) return <Skeleton className="h-112" />;
  if (app.back)
    return (
      <Notice title={t("problem", { name: app.name })} text={t("problemText")}>
        <Button asChild variant="secondary">
          <a href={app.back}>{t("problemBack", { place: app.place })}</a>
        </Button>
      </Notice>
    );
  return <Ask account={account} app={app} wish={wish} />;
}

function Notice({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="enter">
      <Title>{title}</Title>
      <p className="mt-3 leading-relaxed">{text}</p>
      {children && <div className="mt-8">{children}</div>}
    </div>
  );
}

function Ask({ account, app, wish }: { account: Account; app: ConnectWish; wish: string }) {
  const t = useTranslations("connect");
  const common = useTranslations("common");
  const errorText = useErrorText();
  const [off, setOff] = useState<McpScope[]>([]);
  const { mutate, isPending, isSuccess, data, variables, error } = useMutation({
    mutationFn: (allow: boolean) =>
      api<{ back: string }>("/connect/request", {
        method: "POST",
        body: {
          wish: Object.fromEntries(new URLSearchParams(wish)),
          allow,
          scopes: app.scopes.filter((scope) => !off.includes(scope)),
        },
      }),
    // The API has checked this address. It can also open a program on this computer.
    onSuccess: ({ back }) => window.location.assign(back),
  });
  const place = app.on_this_computer ? t("thisComputer", { place: app.place }) : app.place;

  if (isSuccess)
    return (
      <Notice title={t("done", { name: app.name })} text={t("doneText")}>
        <a href={data.back} className={textLink}>
          {t("doneAgain", { name: app.name })}
        </a>
      </Notice>
    );

  return (
    <div className="enter">
      <Title>{t("title", { name: app.name })}</Title>
      <p className="mt-3 text-sm break-words">
        {t("signedIn", { email: account.email })} <OtherAccount wish={wish} />
      </p>

      <h2 className="mt-8 text-sm font-medium text-ink">{t("may")}</h2>
      <ul className="mt-3 divide-y divide-hairline rounded-md border border-hairline">
        {SCOPES.filter(({ scope }) => app.scopes.includes(scope)).map(({ scope, name, icon }) => (
          <Permission
            key={scope}
            name={name}
            icon={icon}
            on={!off.includes(scope)}
            onChange={
              name === "files"
                ? undefined
                : (on) => setOff(on ? off.filter((each) => each !== scope) : [...off, scope])
            }
          />
        ))}
      </ul>
      <p className="mt-4 text-sm leading-relaxed">
        {t("never")} {t("goes")}
      </p>

      <dl className="mt-6 rounded-md bg-surface-soft p-4 text-sm leading-relaxed">
        <dt className="text-quiet">{t("back")}</dt>
        <dd className="font-medium break-all text-ink">{place}</dd>
        <dd className="mt-2">
          {app.website
            ? t("namedFrom", { name: app.name, website: app.website })
            : t("named", { name: app.name })}
        </dd>
      </dl>
      {app.on_this_computer && (
        <p className="mt-3 flex gap-3 rounded-md bg-cream p-4 text-sm leading-relaxed text-ink">
          <ShieldAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
          {t("local")}
        </p>
      )}

      {error && (
        <div className="mt-6">
          <FormError key={error.message}>{errorText(error)}</FormError>
        </div>
      )}
      <div className="mt-8 grid gap-3 sm:grid-cols-2">
        <Button
          variant="secondary"
          size="lg"
          disabled={isPending}
          onClick={() => mutate(false)}
          className="max-sm:order-2"
        >
          {isPending && !variables && <Spinner />}
          {common("cancel")}
        </Button>
        <Button size="lg" disabled={isPending} onClick={() => mutate(true)}>
          {isPending && variables && <Spinner />}
          {t("allow")}
        </Button>
      </div>
      <p className="mt-5 text-sm text-quiet">{t("later")}</p>
    </div>
  );
}

function Permission({
  name,
  icon: Icon,
  on,
  onChange,
}: {
  name: (typeof SCOPES)[number]["name"];
  icon: typeof FolderOpen;
  on: boolean;
  /** Without it, this one is always on. */
  onChange?: (on: boolean) => void;
}) {
  const t = useTranslations("connect");
  const id = useId();
  return (
    <li className="flex gap-4 p-4">
      <Icon className="mt-0.5 size-5 shrink-0 text-ink" strokeWidth={1.5} aria-hidden />
      <div className="min-w-0 flex-1">
        <h3 id={id} className="font-medium text-ink">
          {t(`${name}.title`)}
        </h3>
        <p id={`${id}-text`} className="mt-1 text-sm leading-relaxed text-quiet">
          {t(`${name}.text`)}
        </p>
      </div>
      {onChange ? (
        <Switch
          checked={on}
          onCheckedChange={onChange}
          aria-labelledby={id}
          aria-describedby={`${id}-text`}
        />
      ) : (
        <span className="shrink-0 text-sm text-quiet">{t("always")}</span>
      )}
    </li>
  );
}

function OtherAccount({ wish }: { wish: string }) {
  const t = useTranslations("connect");
  const client = useQueryClient();
  const router = useRouter();
  const { mutate, isPending } = useMutation({
    mutationFn: () => api("/auth/sign-out", { method: "POST" }),
    onSettled: () => {
      client.clear();
      rememberName(null);
      router.push(`/sign-in?next=${encodeURIComponent(`/connect?${wish}`)}`);
    },
  });
  return (
    <button type="button" className={textLink} disabled={isPending} onClick={() => mutate()}>
      {t("other")}
    </button>
  );
}
