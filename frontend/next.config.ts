import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { PREFIXES } from "./i18n/languages";

const apiUrl = process.env.API_URL ?? "http://localhost:8000";

const dev = process.env.NODE_ENV === "development";
/** Pages may only load from and talk to this site. React's development tools need eval. */
const contentPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
/** An agent that asks for Markdown gets the Markdown version of a public page. */
const wantsMarkdown = [{ type: "header" as const, key: "accept", value: ".*text/markdown.*" }];
/** Files made for every language, such as /hi/privacy.md. The English ones have no prefix. */
const FILES =
  "index\\.md|privacy\\.md|terms\\.md|llms\\.txt|llms-full\\.txt|manifest\\.webmanifest";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  experimental: { globalNotFound: true },
  devIndicators: false,
  // Written into the build like the rewrite below, so both always ask the same API. Only
  // lib/shared-chat.ts reads it, and that runs on the server.
  env: { API_URL: apiUrl },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The browser talks to one origin, so the session cookie stays first-party and httpOnly.
  // A rewrite passes the chat stream straight through. It is not a serverless function.
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/", has: wantsMarkdown, destination: "/en/index.md" },
        { source: "/:page(privacy|terms)", has: wantsMarkdown, destination: "/en/:page.md" },
        {
          source: `/:language(${PREFIXES})`,
          has: wantsMarkdown,
          destination: "/:language/index.md",
        },
        {
          source: `/:language(${PREFIXES})/:page(privacy|terms)`,
          has: wantsMarkdown,
          destination: "/:language/:page.md",
        },
        { source: "/llm.txt", destination: "/en/llms.txt" },
        { source: `/:file(${FILES})`, destination: "/en/:file" },
      ],
      afterFiles: [{ source: "/api/v1/:path*", destination: `${apiUrl}/api/v1/:path*` }],
      fallback: [],
    };
  },
  // Pages do this in proxy.ts.
  async redirects() {
    return [{ source: `/en/:file(${FILES})`, destination: "/:file", permanent: true }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentPolicy },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(self), geolocation=()" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
      {
        // Search engines must not list a shared chat, and other sites must not learn its address.
        source: `/:language(${PREFIXES})?/share/:path*`,
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        source: `/:language(${PREFIXES})?/:page(privacy|terms)?`,
        headers: [{ key: "Vary", value: "Accept" }],
      },
      {
        // The version is in the path. scripts/pdf-assets.mjs puts these files there.
        source: "/pdfjs/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      {
        source: "/sw.js",
        headers: [{ key: "Cache-Control", value: "no-cache" }],
      },
    ];
  },
};

const withNextIntl = createNextIntlPlugin({
  // Makes messages/en.d.json.ts, so TypeScript knows every key and the values it needs.
  experimental: { createMessagesDeclaration: "./messages/en.json" },
});

export default withNextIntl(nextConfig);
