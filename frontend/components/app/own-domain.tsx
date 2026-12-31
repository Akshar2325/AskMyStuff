"use client";

import { Check, CircleAlert, CircleCheck, Clock, Copy, RefreshCw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { textLink } from "@/components/auth-form";
import { Button } from "@/components/ui/button";
import { Confirm } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Spinner } from "@/components/ui/misc";
import { Link } from "@/i18n/navigation";
import { useErrorText } from "@/lib/api-text";
import { useConnectDomain, useDomainCheck, useRemoveDomain } from "@/lib/queries";
import type { DnsRecord, OwnDomain } from "@/lib/types";
import { cn } from "@/lib/utils";

const EXAMPLE = "chat.example.com";

/** "Your own domain" in Settings: connecting it, the DNS records it needs, and how it is doing. */
export function OwnDomainSetup({ domain }: { domain: OwnDomain | null }) {
  return domain ? <Connected key={domain.name} domain={domain} /> : <Connect />;
}

function Guide() {
  const t = useTranslations("ownDomain");
  return (
    <Link href="/docs/own-domain" target="_blank" className={textLink}>
      {t("guide")}
    </Link>
  );
}

function Connect() {
  const t = useTranslations("ownDomain");
  const errorText = useErrorText();
  const connect = useConnectDomain();
  return (
    <>
      <p className="leading-relaxed">{t("intro")}</p>
      <form
        className="mt-5"
        onSubmit={(event) => {
          event.preventDefault();
          connect.mutate(String(new FormData(event.currentTarget).get("domain")));
        }}
      >
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1">
            <Field
              label={t("label")}
              name="domain"
              placeholder={EXAMPLE}
              required
              maxLength={300}
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              aria-invalid={connect.isError || undefined}
            />
          </div>
          <Button type="submit" className="h-11" disabled={connect.isPending}>
            {connect.isPending && <Spinner />}
            {t("connect")}
          </Button>
        </div>
        <p role="alert" className="mt-2 text-sm text-danger empty:hidden">
          {connect.error && errorText(connect.error)}
        </p>
      </form>
      <p className="mt-4 text-sm">
        <Guide />
      </p>
    </>
  );
}

function Connected({ domain }: { domain: OwnDomain }) {
  const t = useTranslations("ownDomain");
  const format = useFormatter();
  const errorText = useErrorText();
  const check = useDomainCheck(domain);
  const remove = useRemoveDomain(t("removed"));
  const { status, kept_until } = domain;
  const missing = domain.records.filter((record) => !record.found);
  const setUp = status === "waiting" || status === "broken";
  return (
    <div className="rounded-md border border-hairline">
      <div className="p-5">
        <p className="font-medium break-all text-ink">{domain.name}</p>
        <Status status={status} />
        <p className="mt-3 text-sm leading-relaxed">{t(`about.${status}`)}</p>
      </div>
      {setUp && missing.length > 0 && (
        <ol className="grid border-t border-hairline" aria-label={t("records")}>
          {missing.map((record) => (
            <Record key={record.type + record.name + record.value} record={record} />
          ))}
        </ol>
      )}
      <div className="border-t border-hairline p-5">
        {kept_until && (
          <p className="mb-4 text-sm text-quiet">
            {t("until", {
              date: format.dateTime(new Date(kept_until), { dateStyle: "long" }),
            })}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => check.refetch()}
            disabled={check.isFetching || remove.isPending}
          >
            {check.isFetching ? <Spinner /> : <RefreshCw strokeWidth={1.5} />}
            {t("check")}
          </Button>
          <Confirm
            title={t("removeTitle")}
            description={t("removeText", { domain: domain.name })}
            action={t("remove")}
            onConfirm={() => remove.mutate()}
          >
            <Button variant="ghost" className="text-danger" disabled={remove.isPending}>
              {t("remove")}
            </Button>
          </Confirm>
          <span className="text-sm sm:ml-auto">
            <Guide />
          </span>
        </div>
        <p role="status" className="mt-3 text-sm text-quiet">
          {check.error
            ? errorText(check.error)
            : t("checked", {
                time: format.dateTime(new Date(domain.checked_at), { timeStyle: "short" }),
              })}
        </p>
      </div>
    </div>
  );
}

function Status({ status }: { status: OwnDomain["status"] }) {
  const t = useTranslations("ownDomain.status");
  const Icon = { waiting: Clock, securing: Spinner, working: CircleCheck, broken: CircleAlert }[
    status
  ];
  return (
    <p
      role="status"
      className={cn(
        "mt-1.5 flex items-center gap-2 text-sm font-medium",
        status === "working" && "text-success",
        status === "broken" && "text-danger",
      )}
    >
      <Icon className="size-4 shrink-0" aria-hidden />
      {t(status)}
    </p>
  );
}

function Record({ record }: { record: DnsRecord }) {
  const t = useTranslations("ownDomain.record");
  const reason = record.type !== "TXT" ? "leads" : "proves";
  return (
    <li className="border-b border-hairline p-5 last:border-b-0">
      <p className="text-sm">{t(reason)}</p>
      <dl className="mt-3 grid gap-3 text-sm">
        <Value label={t("type")} value={record.type} />
        <Value label={t("name")} value={record.host} copy={t("copyName")}>
          {record.host !== record.name && (
            <span className="block text-quiet">{t("full", { name: record.name })}</span>
          )}
        </Value>
        <Value label={t("value")} value={record.value} copy={t("copyValue")} />
      </dl>
    </li>
  );
}

function Value({
  label,
  value,
  copy,
  children,
}: {
  label: string;
  value: string;
  /** The name of the button that copies the value. */
  copy?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="grid grid-cols-[4.5rem_1fr_auto] items-start gap-x-3">
      <dt className="text-quiet">{label}</dt>
      <dd className="min-w-0 break-words text-ink">
        <span className="font-medium">{value}</span>
        {children}
      </dd>
      {copy && <CopyValue value={value} label={copy} />}
    </div>
  );
}

function CopyValue({ value, label }: { value: string; label: string }) {
  const t = useTranslations("ownDomain.record");
  const [copied, setCopied] = useState(false);
  return (
    <dd className="-my-2">
      <Button
        variant="ghost"
        size="icon"
        aria-label={label}
        title={label}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1600);
          } catch {
            toast.error(t("copyFailed"));
          }
        }}
      >
        {copied ? (
          <Check key="done" className="pop text-success" strokeWidth={2} />
        ) : (
          <Copy strokeWidth={1.5} />
        )}
        <span role="status" className="sr-only">
          {copied && t("copied")}
        </span>
      </Button>
    </dd>
  );
}
