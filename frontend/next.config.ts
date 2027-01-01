import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";
import { OTHER_HOSTS } from "./lib/hosts";
import { NO_CHAT } from "./lib/shared-chat-address";

const apiUrl = process.env.API_URL ?? "http://localhost:8000";
const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000").replace(/\/$/, "");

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
  "index\\.md|tour\\.md|docs\\.md|privacy\\.md|terms\\.md|llms\\.txt|llms-full\\.txt|manifest\\.webmanifest";
/** The same for the guides, such as /docs/mcp.md. */
const GUIDES = "(?:mcp|own-domain)\\.md";
/** What other apps talk to: the MCP server, and where they learn how to sign in. */
const MCP = [
  "/mcp",
  "/mcp/.well-known/openid-configuration",
  "/.well-known/oauth-protected-resource/:path*",
  "/.well-known/oauth-authorization-server/:path*",
  "/.well-known/openid-configuration/:path*",
];
/** On a domain that someone connected for their shared chats. proxy.ts opens the chats there. */
const onOwnDomain = [{ type: "host" as const, value: OTHER_HOSTS }];
/** The only files such a page needs. Everything else with a dot in its name is closed. */
const OPEN =
  "_next/|_vercel/|\\.well-known/(?:acme-challenge|pki-validation|vercel)/|share/picture/|share/(?:awake|domain)\\.json$|\\.well-known/custom-domain-[a-z-]+$|icon\\.svg$|apple-icon\\.png$";
const closed = { has: onOwnDomain, destination: `/en/share/${NO_CHAT}` };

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
        { source: "/api/:path*", ...closed },
        { source: "/mcp/:path*", ...closed },
        { source: "/pdfjs/:path*", ...closed },
        { source: `/:file((?!${OPEN}).*\\..*)`, ...closed },
        { source: "/", has: wantsMarkdown, destination: "/en/index.md" },
        {
          source: "/:page(tour|docs|privacy|terms)",
          has: wantsMarkdown,
          destination: "/en/:page.md",
        },
        { source: "/docs/:page", has: wantsMarkdown, destination: "/en/docs/:page.md" },
        { source: `/docs/:file(${GUIDES})`, destination: "/en/docs/:file" },
        { source: "/llm.txt", destination: "/en/llms.txt" },
        { source: "/share/domain.json", destination: "/en/share/domain.json" },
        { source: `/:file(${FILES})`, destination: "/en/:file" },
      ],
      afterFiles: [
        ...["/api/v1/:path*", ...MCP].map((path) => ({ source: path, destination: apiUrl + path })),
        // For shared chats, which have to work where /api is closed.
        {
          source: "/share/picture/:file",
          destination: `${apiUrl}/api/v1/shares/pictures/:file`,
        },
        { source: "/share/awake.json", destination: `${apiUrl}/api/v1/health` },
      ],
      fallback: [],
    };
  },
  // Pages do this in proxy.ts.
  async redirects() {
    return [
      // The API follows this one too, to see whether a new domain leads here. See
      // app/domains/service.py. In proxy.ts, Next.js could shorten the address to "/", for ever.
      { source: "/", has: onOwnDomain, destination: `${siteUrl}/`, permanent: false },
      { source: `/en/:file(${FILES})`, destination: "/:file", permanent: true },
      { source: `/en/docs/:file(${GUIDES})`, destination: "/docs/:file", permanent: true },
    ];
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
        source: "/share/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      {
        // The domain belongs to someone else. Without "includeSubDomains", or their other websites
        // would have to use https as well, and for a day only, so they can take the name elsewhere.
        source: "/:path*",
        has: onOwnDomain,
        headers: [
          { key: "Strict-Transport-Security", value: "max-age=86400" },
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, noarchive" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
      ...["/:page(tour|privacy|terms)?", "/docs/:path*"].map((source) => ({
        source,
        headers: [{ key: "Vary", value: "Accept" }],
      })),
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
