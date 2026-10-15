import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import test from "node:test";
import {
  OPENER_POLICY,
  mediaOriginOf,
  siteContentSecurityPolicy,
  sitePermissionsPolicy,
} from "@/shared/security/content-security-policy";

/**
 * The static headers in `next.config.ts`, matched by Next's own code.
 *
 * The site rule must leave out exactly the three Arcade player documents,
 * whose policy comes from the proxy: a second CSP header could only narrow
 * the first, so a player document that also got the site's `frame-src`
 * would admit every embed origin the site uses. Hand-written regexes would
 * prove nothing about how Next reads a `source`, so this loads the real
 * config, validates it with `loadCustomRoutes` (what `next build` runs) and
 * matches with `buildCustomRoute` (what the router runs on every request),
 * including the header-value compilation Next applies when a rule has
 * parameters.
 */
const require = createRequire(import.meta.url);
const loadCustomRoutes = require("next/dist/lib/load-custom-routes.js")
  .default as (config: object) => Promise<{ headers: HeaderRule[] }>;
const { buildCustomRoute } =
  require("next/dist/server/lib/router-utils/filesystem.js") as {
    buildCustomRoute: (
      type: "header",
      item: HeaderRule,
      basePath?: string,
      caseSensitive?: boolean,
    ) => HeaderRule & {
      match: (pathname: string) => false | Record<string, string>;
    };
  };
const { compileNonPath } =
  require("next/dist/shared/lib/router/utils/prepare-destination.js") as {
    compileNonPath: (value: string, params: object) => string;
  };

type HeaderRule = {
  source: string;
  headers: { key: string; value: string }[];
};

async function loadRules() {
  // `createMDX()` generates the docs sources unless this is already set;
  // reading the config must not write files.
  process.env._FUMADOCS_MDX = "1";
  const loaded = await import(pathToFileURL("next.config.ts").href);
  const config = loaded.default.default ?? loaded.default;
  const { headers } = await loadCustomRoutes(config);
  return headers.map((rule) =>
    buildCustomRoute(
      "header",
      rule,
      "",
      config.experimental?.caseSensitiveRoutes,
    ),
  );
}
let rules: Promise<Awaited<ReturnType<typeof loadRules>>>;

/** Every header the static rules give a path, in the order Next sets them. */
async function headersFor(pathname: string) {
  const found: [string, string][] = [];
  for (const rule of await (rules ??= loadRules())) {
    const params = rule.match(pathname);
    if (!params) continue;
    for (const { key, value } of rule.headers)
      found.push([
        key.toLowerCase(),
        Object.keys(params).length ? compileNonPath(value, params) : value,
      ]);
  }
  return found;
}
const named = (found: [string, string][], name: string) =>
  found.filter(([key]) => key === name).map(([, value]) => value);

const SITE = siteContentSecurityPolicy(
  mediaOriginOf(process.env.NEXT_PUBLIC_MEDIA_BASE_URL),
);
const APP = "0b7f3c52-5c1e-4d0b-9a57-3f1e2d4c5b6a";
const RELEASE = "6f1d2e3c-4b5a-4968-8776-655443322110";

test("the player documents get no static header at all", async () => {
  for (const lang of ["pt-BR", "en", "es"])
    for (const pathname of [
      `/${lang}/arcade/star-hopper/play`,
      `/${lang}/moderation/arcade/play/${RELEASE}`,
      `/${lang}/developers/applications/${APP}/arcade/test/${RELEASE}`,
      // The development URL's document: its CSP and its Permissions-Policy,
      // the one that may name a loopback origin, both come from the proxy.
      `/${lang}/developers/applications/${APP}/arcade/override/play`,
      // Shaped like a player path but invalid: the proxy answers these with a
      // 404 under the player policy, so the site rule must leave them too.
      `/${lang}/arcade/Star_Hopper/play`,
      `/${lang}/arcade/star-hopper/play/`,
      `/${lang}/ARCADE/star-hopper/PLAY`,
      `/${lang}/moderation/arcade/play/not-a-uuid`,
      `/${lang}/developers/applications/not-a-uuid/arcade/override/play`,
      `/${lang}/developers/applications/${APP}/arcade/override/play/`,
      `/${lang}/developers/applications/${APP}/ARCADE/OVERRIDE/PLAY`,
    ])
      assert.deepEqual(await headersFor(pathname), [], pathname);
});

test("every other page denies Local Network Access, once", async () => {
  const denial = sitePermissionsPolicy();
  for (const pathname of [
    "/pt-BR",
    "/en/search",
    "/en/arcade",
    "/en/arcade/star-hopper",
    // The portal page where the owner sets the development URL is an
    // ordinary page: only the player document may name the origin.
    `/en/developers/applications/${APP}/arcade/override`,
    `/en/developers/applications/${APP}/arcade/override/play/more`,
    `/en/developers/applications/${APP}/arcade`,
    "/en/developers",
    "/en/login",
    // A dotted path never reaches the proxy, so it keeps the site's headers.
    `/en/developers/applications/${APP}/arcade/override/play.txt`,
  ])
    assert.deepEqual(
      named(await headersFor(pathname), "permissions-policy"),
      [denial],
      pathname,
    );
  assert.match(denial, /(^|, )local-network-access=\(\)(,|$)/);
  assert.match(denial, /(^|, )local-network=\(\)(,|$)/);
  assert.match(denial, /(^|, )loopback-network=\(\)(,|$)/);
  // The proxy sets the player documents' own. A second copy here would be
  // joined to it as one dictionary, where the later of two values for a
  // feature wins: the override's loopback grant would hang on header order.
  for (const pathname of [
    "/en/arcade/star-hopper/play",
    `/en/developers/applications/${APP}/arcade/override/play`,
    "/api/v1/me",
  ])
    assert.deepEqual(
      named(await headersFor(pathname), "permissions-policy"),
      [],
      pathname,
    );
});

test("every other page keeps exactly one site policy", async () => {
  for (const pathname of [
    "/pt-BR",
    "/en",
    "/es/search",
    "/en/game/the-legend-of-zelda",
    "/pt-BR/u/someone/library",
    // The directory, store pages, and slugs that merely start with "play".
    "/en/arcade",
    "/en/arcade/star-hopper",
    "/en/arcade/playground",
    "/en/arcade/play",
    "/en/arcade/star-hopper/player",
    "/en/arcade/star-hopper/playground",
    "/en/arcade/star-hopper/play/more",
    "/en/arcade/star-hopper/plays",
    // A dotted path never reaches the proxy, so it must keep this policy.
    "/en/arcade/star.hopper/play",
    "/en/moderation/arcade",
    "/en/moderation/arcade/play",
    "/en/moderation/arcade/queue",
    `/en/developers/applications/${APP}/arcade`,
    `/en/developers/applications/${APP}/arcade/test`,
    `/en/developers/applications/${APP}/arcade/releases/${RELEASE}`,
    `/en/developers/applications/${APP}/arcade/override`,
    "/en/login",
    "/en/auth/mfa",
  ]) {
    const found = await headersFor(pathname);
    assert.deepEqual(
      named(found, "content-security-policy"),
      [SITE],
      `${pathname}: ${JSON.stringify(found)}`,
    );
    assert.deepEqual(named(found, "x-frame-options"), [], pathname);
  }
});

test("nothing under /api can be framed", async () => {
  for (const pathname of [
    "/api/v1/me",
    "/api/arcade/frame-policy",
    "/api/v1/arcade/jwks",
    "/api/auth/get-session",
  ]) {
    const found = await headersFor(pathname);
    assert.deepEqual(
      named(found, "content-security-policy"),
      ["frame-ancestors 'none'"],
      pathname,
    );
    assert.deepEqual(named(found, "x-frame-options"), ["DENY"], pathname);
  }
});

test("the store, the directory and signing in drop their opener; nothing gets it twice", async () => {
  for (const pathname of [
    "/en/arcade",
    "/pt-BR/arcade/star-hopper",
    "/es/arcade/playground",
    "/en/login",
    "/en/auth/mfa",
    "/en/auth/callback",
    "/en/auth/reset-password",
  ])
    assert.deepEqual(
      named(await headersFor(pathname), "cross-origin-opener-policy"),
      [OPENER_POLICY],
      pathname,
    );
  for (const pathname of [
    // The proxy sets it on the player documents; a second copy here would
    // make the header unparseable, which browsers read as no policy.
    "/en/arcade/star-hopper/play",
    "/en/search",
    "/en",
    "/en/arcade/star-hopper/player",
  ])
    assert.deepEqual(
      named(await headersFor(pathname), "cross-origin-opener-policy"),
      [],
      pathname,
    );
});
