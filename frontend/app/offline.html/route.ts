import { LANGUAGE_CODES } from "@/i18n/languages";
import { translatorOf } from "@/i18n/messages";
import { routing } from "@/i18n/routing";
import { NAME } from "@/lib/content";

export const dynamic = "force-static";

const { name: COOKIE } = routing.localeCookie as { name: string };

/**
 * What public/sw.js shows without a connection. It is stored on the device before that, so it has no
 * other files and carries its few words in every language.
 */
export async function GET() {
  const words = Object.fromEntries(
    await Promise.all(
      LANGUAGE_CODES.map(async (language) => {
        const t = await translatorOf(language);
        const [title, text, action] = [t("offline.title"), t("offline.text"), t("offline.action")];
        return [language, { page: `${t("offline.pageTitle")} | ${NAME}`, title, text, action }];
      }),
    ),
  );
  return new Response(page(words), { headers: { "Content-Type": "text/html; charset=utf-8" } });
}

type Words = Record<string, { page: string; title: string; text: string; action: string }>;

const page = (words: Words) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="robots" content="noindex" />
    <title>${words.en.page}</title>
    <style>
      :root { color-scheme: light dark; --canvas: #fff; --ink: #181d26; --body: #333840; }
      @media (prefers-color-scheme: dark) { :root { --canvas: #11151c; --ink: #f0f2f6; --body: #c6cbd4; } }
      body { margin: 0; min-height: 100vh; display: grid; place-content: center; justify-items: start; padding: 24px; box-sizing: border-box; background: var(--canvas); color: var(--body); font: 18px/1.6 system-ui, sans-serif; }
      h1 { margin: 0; color: var(--ink); font-size: 2rem; font-weight: 500; line-height: 1.3; }
      a { padding: 12px 24px; border-radius: 12px; background: var(--ink); color: var(--canvas); text-decoration: none; }
      svg { height: 160px; margin-bottom: 24px; overflow: visible; }
      .page { transform-origin: bottom; animation: breathe 3.6s ease-in-out infinite; }
      .z { fill: var(--ink); font: 500 9px system-ui, sans-serif; opacity: 0; animation: snore 3.6s linear infinite; }
      .z + .z { animation-delay: 1.2s; }
      @keyframes breathe { 50% { transform: scale(1.03, 0.95); } }
      @keyframes snore { 20% { opacity: 1; } 80%, 100% { opacity: 0; transform: translate(12px, -18px); } }
      @media (prefers-reduced-motion: reduce) { .page, .z { animation: none; } .z { opacity: 1; } .z + .z { transform: translate(8px, -9px); } }
    </style>
  </head>
  <body>
    <svg viewBox="-20 -48 40 50" fill="#fff" stroke="#181d26" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <g class="page">
        <path d="M-17-46H6L17-35V0h-34z" />
        <path d="M6-46v11h11" fill="#a8d8c4" />
        <path d="M-12-15h24v6h-24z" fill="#f4d35e" stroke="none" />
        <path d="M-7-27q3 3 6 0M4-27q3 3 6 0" fill="none" />
      </g>
      <g stroke="none"><text class="z" x="20" y="-38">z</text><text class="z" x="20" y="-38">z</text></g>
    </svg>
    <h1>${words.en.title}</h1>
    <p>${words.en.text}</p>
    <a href="">${words.en.action}</a>
    <script>
      // The language of the address, or the one that was chosen before.
      const words = ${JSON.stringify(words).replace(/</g, "\\u003c")};
      const chosen = document.cookie.match(/(?:^|; )${COOKIE}=(\\w+)/)?.[1];
      const language = [location.pathname.split("/")[1], chosen, "en"].find((code) => Object.hasOwn(words, code));
      const { page, title, text, action } = words[language];
      document.documentElement.lang = language;
      document.title = page;
      document.querySelector("h1").textContent = title;
      document.querySelector("p").textContent = text;
      document.querySelector("a").textContent = action;
      // Ask the site itself. The browser's "online" event can come too early, or not at all.
      const wake = () => fetch(location.href, { method: "HEAD", cache: "no-store" }).then(() => location.reload(), () => {});
      addEventListener("online", wake);
      setInterval(wake, 3000);
    </script>
  </body>
</html>
`;
