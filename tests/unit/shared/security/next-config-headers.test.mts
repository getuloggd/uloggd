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
 * Hand-written regexes would prove nothing about how Next reads a `source`, so this loads the real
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
test("every page denies Local Network Access, once", async () => {
  const denial = sitePermissionsPolicy();
  for (const pathname of [
    "/pt-BR",
    "/en/search",
    "/en/developers",
    "/en/login",
    "/en/developers/applications/0b7f3c52-5c1e-4d0b-9a57-3f1e2d4c5b6a",
  ])
    assert.deepEqual(
      named(await headersFor(pathname), "permissions-policy"),
      [denial],
      pathname,
    );
  assert.match(denial, /(^|, )local-network-access=\(\)(,|$)/);
  assert.match(denial, /(^|, )local-network=\(\)(,|$)/);
  assert.match(denial, /(^|, )loopback-network=\(\)(,|$)/);
  assert.deepEqual(
    named(await headersFor("/api/v1/me"), "permissions-policy"),
    [],
  );
});

test("every page keeps exactly one site policy", async () => {
  for (const pathname of [
    "/pt-BR",
    "/en",
    "/es/search",
    "/en/game/the-legend-of-zelda",
    "/pt-BR/u/someone/library",
    "/en/developers",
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
  for (const pathname of ["/api/v1/me", "/api/auth/get-session"]) {
    const found = await headersFor(pathname);
    assert.deepEqual(
      named(found, "content-security-policy"),
      ["frame-ancestors 'none'"],
      pathname,
    );
    assert.deepEqual(named(found, "x-frame-options"), ["DENY"], pathname);
  }
});

test("signing in drops its opener; nothing gets it twice", async () => {
  for (const pathname of [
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
  for (const pathname of ["/en/search", "/en"])
    assert.deepEqual(
      named(await headersFor(pathname), "cross-origin-opener-policy"),
      [],
      pathname,
    );
});
