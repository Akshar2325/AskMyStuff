"use client";

import { useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { ConnectedApps } from "@/components/app/connections";
import { DownloadData } from "@/components/app/download-data";
import { DomainLook } from "@/components/app/domain-look";
import { OwnDomainSetup } from "@/components/app/own-domain";
import { SecuritySettings } from "@/components/app/security";
import { SharedLinks } from "@/components/app/shared-links";
import { Page } from "@/components/app/shell";
import { useSignOut } from "@/components/app/sidebar";
import { UsageBars } from "@/components/app/usage";
import { textLink } from "@/components/auth-form";
import { InstallButton } from "@/components/install-button";
import { LanguageList } from "@/components/language-switcher";
import { ThemePicker } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, PasswordField } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { api } from "@/lib/api";
import { rememberName } from "@/lib/known-name";
import { keys, useAccount, useAction, useOwnDomain } from "@/lib/queries";
import { readVoice, saveVoice, VOICES } from "@/lib/voice";
import type { Account } from "@/lib/types";

export default function SettingsPage() {
  const t = useTranslations("settings");
  const common = useTranslations("common");
  const connections = useTranslations("connections");
  const { data: account } = useAccount();
  const client = useQueryClient();
  const signOut = useSignOut();
  const own = useOwnDomain().data;
  const save = useAction(
    async (name: string) => {
      const updated = await api<Account>("/account", { method: "PATCH", body: { name } });
      client.setQueryData(keys.account, updated);
    },
    { done: t("profile.saved") },
  );
  const remove = useAction(async (password: string) => {
    await api("/account", { method: "DELETE", body: { password } });
    client.clear();
    rememberName(null);
    // A full page load, so nothing of this account stays in memory.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/");
  });
  if (!account) return null;

  return (
    <Page title={t("title")}>
      <Section title={t("profile.title")} text={t("profile.text", { email: account.email })}>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(String(new FormData(event.currentTarget).get("name")));
          }}
        >
          <div className="flex-1">
            <Field
              label={t("profile.name")}
              name="name"
              defaultValue={account.name}
              maxLength={80}
              required
            />
          </div>
          <Button type="submit" className="h-11" disabled={save.isPending}>
            {common("save")}
          </Button>
        </form>
        <Button variant="secondary" className="mt-6" onClick={signOut}>
          {t("signOut")}
        </Button>
      </Section>

      <div id="security">
        <Section title={t("security.title")} text={t("security.text")}>
          <SecuritySettings account={account} />
        </Section>
      </div>

      <Section title={t("usage.title")} text={t("usage.text")}>
        <UsageBars />
      </Section>

      <Section title={t("language.title")} text={t("language.text")}>
        <LanguageList
          className="gap-2"
          linkClassName="flex h-10 items-center rounded-[8px] border border-hairline px-4 text-sm font-medium text-ink transition-colors duration-150 not-aria-[current]:hover:border-border-strong aria-[current]:border-ink aria-[current]:bg-ink/5"
        />
      </Section>

      <Section title={t("theme.title")} text={t("theme.text")}>
        <ThemePicker />
      </Section>

      <Section title={t("speaking.title")} text={t("speaking.text")}>
        <select
          aria-label={t("speaking.label")}
          defaultValue={readVoice()}
          onChange={(event) => saveVoice(event.target.value)}
          className="h-11 w-full max-w-xs rounded-sm border border-hairline bg-canvas px-3 text-base text-ink hover:border-border-strong sm:text-sm"
        >
          <option value="">{t("speaking.same")}</option>
          {VOICES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Section>

      <Section title={t("app.title")} text={t("app.text")}>
        <InstallButton variant="secondary" />
      </Section>

      <Section title={t("ai.title")} text={t("ai.text")}>
        <p className="leading-relaxed">
          {account.ai_mode === "offline"
            ? t.rich("ai.offline", { code: (text) => <code>{text}</code> })
            : t.rich("ai.gemini", {
                link: (text) => (
                  <Link href="/privacy" className={textLink}>
                    {text}
                  </Link>
                ),
              })}
        </p>
        {account.chat_models.length > 1 && (
          <p className="mt-3 leading-relaxed">{t("ai.deepseek")}</p>
        )}
      </Section>

      <Section title={connections("title")} text={connections("text")}>
        <ConnectedApps account={account} />
      </Section>

      <Section title={t("shares.title")} text={t("shares.text")}>
        <SharedLinks />
      </Section>

      {own?.offered && (
        <div id="own-domain">
          <Section title={t("ownDomain.title")} text={t("ownDomain.text")}>
            <OwnDomainSetup domain={own.domain} providers={own.providers} />
            {own.domain && <DomainLook look={own.look} domain={own.domain.name} />}
          </Section>
        </div>
      )}

      <Section title={t("data.title")} text={t("data.text")}>
        <DownloadData />
      </Section>

      <Section title={t("delete.title")} text={t("delete.text")}>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary" className="text-danger">
              {t("delete.open")}
            </Button>
          </DialogTrigger>
          <DialogContent title={t("delete.confirm")} description={t("delete.confirmText")}>
            <form
              className="mt-6 grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                remove.mutate(String(new FormData(event.currentTarget).get("password") ?? ""));
              }}
            >
              {account.has_password && (
                <PasswordField
                  label={t("delete.password")}
                  name="password"
                  autoComplete="current-password"
                  required
                />
              )}
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">{common("cancel")}</Button>
                </DialogClose>
                <Button type="submit" variant="danger" disabled={remove.isPending}>
                  {t("delete.action")}
                </Button>
              </div>
            </form>
          </DialogContent>
        </Dialog>
      </Section>
    </Page>
  );
}

function Section({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <section className="grid gap-5 border-t border-hairline py-8 lg:grid-cols-[2fr_3fr]">
      <div>
        <h2 className="text-title-sm">{title}</h2>
        <p className="mt-1 text-sm break-words text-quiet">{text}</p>
      </div>
      <div>{children}</div>
    </section>
  );
}
