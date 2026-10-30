import type { NextConfig } from "next";

/**
 * Where the signed-in product (login, business / accountant / admin
 * dashboards) is served from today. The marketing site owns the domain, so
 * these paths are served through it and stay on bookyouraccountant.com.
 * Override per environment with LEGACY_APP_ORIGIN.
 */
const APP_ORIGIN = (process.env.LEGACY_APP_ORIGIN ?? "https://accountant-on-call.web.app").replace(
  /\/+$/,
  "",
);

/** Every path the product app answers on. None of them is a marketing page. */
const APP_PATHS = [
  // screens
  "/start",
  "/signin",
  "/accountants",
  "/app",
  "/choose-role",
  "/business",
  "/business/:path*",
  "/accountant",
  "/accountant/:path*",
  "/admin",
  "/admin/:path*",
  // the app's own build output and static files
  "/assets/:path*",
  "/keiri-books.html",
  "/keiri-full.png",
  "/keiri-icon.png",
  "/dash-overview.png",
  "/dash-cash.png",
  "/dash-pl.png",
  "/dash-gst.png",
  "/dash-expenses.png",
  "/manifest.json",
  "/favicon.png",
  "/apple-touch-icon.png",
  "/icon-192.png",
  "/icon-512.png",
  "/icon-maskable-512.png",
  "/icon.svg",
];

const config: NextConfig = {
  reactStrictMode: true,
  images: { formats: ["image/avif", "image/webp"] },
  poweredByHeader: false,
  async rewrites() {
    return {
      beforeFiles: [],
      // afterFiles: a real marketing page with the same path always wins.
      afterFiles: APP_PATHS.map((source) => ({
        source,
        destination: `${APP_ORIGIN}${source}`,
      })),
      fallback: [],
    };
  },
};

// Deliberately no `transpilePackages` and no `experimental.extensionAlias`.
//
// Both existed because `@bya/ui` shipped raw TypeScript whose imports used
// NodeNext-style ".js" specifiers pointing at .tsx files ("./button.js" →
// button.tsx). Webpack only tries alternate extensions for specifiers that have
// none, so it needed the alias to resolve them.
//
// That workaround was webpack-only. Turbopack — the recommended dev bundler for
// Next 15 — ignores `experimental.extensionAlias` entirely and failed with
// "Can't resolve './button.js'". Configuring each bundler around a package that
// ships source is a losing game; the package now emits `dist/` like
// `@bya/shared` does, so every consumer just resolves plain JavaScript.
//
// This is the Phase 1 lesson a second time: `@bya/shared` published raw .ts,
// `pnpm build` was green and `pnpm start` crashed. `@bya/ui` was left as source
// and cost the same debt here.

export default config;
