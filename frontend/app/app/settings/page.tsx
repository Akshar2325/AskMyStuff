"use client";

import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { DownloadData } from "@/components/app/download-data";
import { SecuritySettings } from "@/components/app/security";
import { SharedLinks } from "@/components/app/shared-links";
import { Page } from "@/components/app/shell";
import { useSignOut } from "@/components/app/sidebar";
import { UsageBars } from "@/components/app/usage";
import { textLink } from "@/components/auth-form";
import { InstallButton } from "@/components/install-button";
import { ThemePicker } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@/components/ui/dialog";
import { Field, PasswordField } from "@/components/ui/field";
import { api } from "@/lib/api";
import { rememberName } from "@/lib/known-name";
import { keys, useAccount, useAction } from "@/lib/queries";
import { readVoice, saveVoice, VOICES } from "@/lib/voice";
import type { Account } from "@/lib/types";

export default function SettingsPage() {
  const { data: account } = useAccount();
  const client = useQueryClient();
  const signOut = useSignOut();
  const save = useAction(
    async (name: string) => {
      const updated = await api<Account>("/account", { method: "PATCH", body: { name } });
      client.setQueryData(keys.account, updated);
    },
    { done: "Name saved" },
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
    <Page title="Settings">
      <Section title="Profile" text={`Signed in as ${account.email}`}>
        <form
          className="flex items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate(String(new FormData(event.currentTarget).get("name")));
          }}
        >
          <div className="flex-1">
            <Field label="Name" name="name" defaultValue={account.name} maxLength={80} required />
          </div>
          <Button type="submit" className="h-11" disabled={save.isPending}>
            Save
          </Button>
        </form>
        <Button variant="secondary" className="mt-6" onClick={signOut}>
          Sign out
        </Button>
      </Section>

      <div id="security">
        <Section title="Security" text="Two-step login keeps others out, even with your password">
          <SecuritySettings account={account} />
        </Section>
      </div>

      <Section title="Usage" text="What is left before you reach a limit">
        <UsageBars />
      </Section>

      <Section title="Theme" text="Kept in this browser">
        <ThemePicker />
      </Section>

      <Section
        title="Speaking"
        text="The language of the microphone button. Answers follow the language of your question."
      >
        <select
          aria-label="Language you speak"
          defaultValue={readVoice()}
          onChange={(event) => saveVoice(event.target.value)}
          className="h-11 w-full max-w-xs rounded-sm border border-hairline bg-canvas px-3 text-base text-ink hover:border-border-strong sm:text-sm"
        >
          {VOICES.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Section>

      <Section title="App" text="Open AskMyStuff from your home screen or dock">
        <InstallButton variant="secondary" />
      </Section>

      <Section title="AI provider" text="Where your questions and passages are sent">
        {account.ai_mode === "offline" ? (
          <p className="leading-relaxed">
            Offline mode. No API key is set, so nothing leaves this server and answers are sentences
            quoted from your files. Add <code>GEMINI_API_KEY</code> to the <code>.env</code> file
            and restart the API to get written answers. Then use “Process again” on your files.
          </p>
        ) : (
          <p className="leading-relaxed">
            Google Gemini. On its free tier, Google can use what you send to improve its products,
            so keep private and client documents out.{" "}
            <Link href="/privacy" className={textLink}>
              Read the privacy notice
            </Link>
          </p>
        )}
      </Section>

      <Section title="Shared links" text="Copies of chats that everyone with the link can read">
        <SharedLinks />
      </Section>

      <Section title="Your data" text="Take everything with you in one file">
        <DownloadData />
      </Section>

      <Section title="Delete account" text="This cannot be undone">
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="secondary" className="text-danger">
              Delete my account
            </Button>
          </DialogTrigger>
          <DialogContent
            title="Delete your account?"
            description="Your files, chats and memory will be removed for good."
          >
            <form
              className="mt-6 grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                remove.mutate(String(new FormData(event.currentTarget).get("password") ?? ""));
              }}
            >
              {account.has_password && (
                <PasswordField
                  label="Your password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              )}
              <div className="flex justify-end gap-2">
                <DialogClose asChild>
                  <Button variant="secondary">Cancel</Button>
                </DialogClose>
                <Button type="submit" variant="danger" disabled={remove.isPending}>
                  Delete account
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
