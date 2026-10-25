import { fileURLToPath } from "node:url";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";
import {
  OPENER_POLICY,
  SITE_DOCUMENT_SOURCE,
  mediaOriginOf,
  siteContentSecurityPolicy,
  sitePermissionsPolicy,
} from "./src/shared/security/content-security-policy";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: [
    "@tensorflow/tfjs",
    "@tensorflow/tfjs-backend-wasm",
    "nsfwjs",
    "redis",
    "@aws-sdk/client-s3",
    "pg",
    "bcrypt",
    "@node-rs/argon2",
  ],
  outputFileTracingIncludes: {
    "/api/**": [
      "./node_modules/@tensorflow/tfjs-backend-wasm/dist/*.wasm",
      "./node_modules/@aws-sdk/**/*",
      "./node_modules/@smithy/**/*",
      "./node_modules/@aws-crypto/**/*",
      "./node_modules/bcrypt/prebuilds/linux-x64/*.node",
      "./node_modules/@node-rs/argon2-linux-x64-gnu/**/*",
    ],
    // The share cards' typeface, read from the working directory at their
    // first render (src/server/seo/og-fonts.ts); the deploy checks it arrived.
    "/**/opengraph-image*": ["./src/server/seo/fonts/*"],
    "/**/twitter-image*": ["./src/server/seo/fonts/*"],
  },
  /**
   * The data cache lives in memory, not on disk.
   *
   * Next writes every cached fetch to `.next/cache/fetch-cache` and never
   * removes one. IGDB formerly used that cache for every distinct query;
   * its public answers now have bounded, shared database storage.
   * On the host that ran out of container disk, and every render then failed
   * writing the next one.
   *
   * Absolute, because Next records this path relative to the build directory
   * and there is no one relative path that fits all three: `next dev` builds
   * into `.next/dev`, `next build` into `.next`, and the deploy runs from the
   * standalone tree. The packaging script rewrites the recorded value for the
   * server, which is also where the Windows separators are turned around.
   */
  cacheHandler: fileURLToPath(
    new URL("./src/server/cache/next-handler.js", import.meta.url),
  ),
  // Ours holds the memory, so Next's own copy would be a second one.
  cacheMaxMemorySize: 0,
  experimental: {
    // `app/global-not-found.tsx`: the 404 for a URL no route matches. The
    // site's layout lives under `[lang]`, so without this a dead address under
    // a real segment got Next's own unstyled fallback.
    globalNotFound: true,
    // Every /api request passes the proxy (src/proxy.ts), and Next buffers
    // its body for it up to this many bytes, then silently cuts the rest
    // (10 MiB by default): a 15 MiB picture reached its route truncated and
    // failed as an invalid form. 16 MiB holds the largest upload a route
    // accepts, a 15 MiB picture and its form (src/server/api/upload-size.ts,
    // which refuses a larger declared body before reading it), and a 7 MiB
    // clip with room to spare.
    proxyClientMaxBodySize: 16 * 1024 * 1024,
  },
  async redirects() {
    return [
      {
        source: "/:lang/publisher/:slug",
        destination: "/:lang/company/:slug",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        // Document and RSC requests use the same explicit browser connections.
        // No default/script directive is added: Next inline hydration remains intact.
        // Every locale page except the Arcade player documents, which get
        // their whole policy from the proxy: a second CSP header can only
        // narrow the first, so the site's frame-src must never reach them.
        // The builder holds both policies (arcade.md 4.2).
        source: SITE_DOCUMENT_SOURCE,
        headers: [
          {
            key: "Content-Security-Policy",
            value: siteContentSecurityPolicy(
              mediaOriginOf(process.env.NEXT_PUBLIC_MEDIA_BASE_URL),
            ),
          },
          {
            // Local Network Access denied on every page and every frame on
            // it, as defence in depth whose effect depends on Chrome's
            // version. An owner who lets uloggd.com reach their machine at
            // Chrome's prompt, to try a development URL on localhost, grants
            // it to the whole site; what keeps these pages from using it is
            // the CSP above, whose connect-src and frame-src name no loopback
            // origin (content-security-policy.ts, LOCAL_NETWORK_DENIALS).
            key: "Permissions-Policy",
            value: sitePermissionsPolicy(),
          },
        ],
      },
      {
        // Nothing under /api is a page, so nothing may frame it. A framed
        // JSON answer is how a page elsewhere would get one drawn with the
        // visitor's cookies.
        source: "/api/:path*",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "X-Frame-Options", value: "DENY" },
        ],
      },
      {
        // The Arcade directory and store pages, and signing in: a page on
        // another site that opened one of these keeps no handle to send the
        // tab to a look-alike later. No sign-in flow needs an opener (the
        // providers redirect the tab, passkeys and Turnstile run in it). The
        // player documents set the same value from the proxy, so this rule
        // stops at one segment after /arcade and never doubles their header.
        source: "/:lang(pt-BR|en|es)/arcade/:slug?",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: OPENER_POLICY }],
      },
      {
        source: "/:lang(pt-BR|en|es)/login",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: OPENER_POLICY }],
      },
      {
        source: "/:lang(pt-BR|en|es)/auth/:path*",
        headers: [{ key: "Cross-Origin-Opener-Policy", value: OPENER_POLICY }],
      },
      {
        // Served from `public/`, so the content type has to be stated: a
        // manifest delivered as application/json or text/plain is ignored, and
        // the only symptom is the install option quietly never appearing.
        source: "/manifest.json",
        headers: [
          {
            key: "Content-Type",
            value: "application/manifest+json; charset=utf-8",
          },
          { key: "Cache-Control", value: "public, max-age=0, must-revalidate" },
        ],
      },
      {
        // A stale service worker is the worst kind: it keeps serving its own
        // old rules and cannot be fixed by shipping a new one, because the
        // browser reuses the cached copy of this very file. Never caching it
        // is what makes a bad worker recoverable.
        source: "/sw.js",
        headers: [
          {
            key: "Content-Type",
            value: "application/javascript; charset=utf-8",
          },
          {
            key: "Cache-Control",
            value: "no-cache, no-store, must-revalidate",
          },
          {
            key: "Content-Security-Policy",
            value: "default-src 'self'; script-src 'self'",
          },
        ],
      },
    ];
  },
  images: {
    // Remote providers already serve correctly sized assets. Bypass the
    // hosted /_next/image optimizer so image delivery never depends on a
    // metered optimization quota.
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "media.uloggd.com", pathname: "/**" },
      {
        protocol: "https",
        hostname: "images.igdb.com",
        pathname: "/igdb/image/upload/**",
      },
      {
        protocol: "https",
        hostname: "backloggd.com",
        pathname: "/apple-touch-icon.png",
      },
    ],
  },
};

// The documentation is MDX compiled at build time. Wrapping here rather than
// keeping a second build is what lets one deploy carry both the site and its
// reference.
export default createMDX()(nextConfig);
