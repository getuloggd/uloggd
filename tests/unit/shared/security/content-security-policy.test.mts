import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  OPENER_POLICY,
  PINNED_ORIGIN_HEADER,
  PLAYER_PATH_PATTERNS,
  PLAYER_PATH_SHAPE,
  SITE_FRAME_SOURCES,
  pinnableFrameOrigin,
  playerContentSecurityPolicy,
  playerPermissionsPolicy,
  siteContentSecurityPolicy,
} from "@/shared/security/content-security-policy";

/**
 * The one builder of the site's security headers (arcade.md 4.2).
 *
 * The player policy is the only thing that keeps a game frame on the origin a
 * moderator approved, so it is tested as an attacker would feed it: every
 * origin below that is not plainly a public https host must come out as
 * `frame-src 'none'`.
 */
const MEDIA = "https://media.uloggd.com";
const FIXTURE = "http://arcade-fixture.localhost:3201";
const EVIL = "http://arcade-evil.localhost:3202";

function directives(policy: string) {
  return policy.split(";").map((part) => part.trim().split(/\s+/));
}
function only(policy: string, name: string) {
  const found = directives(policy).filter(([directive]) => directive === name);
  assert.equal(found.length, 1, `${name} appears ${found.length} times`);
  return found[0].slice(1);
}

test("the site policy is today's, with the frames the site already draws added", () => {
  // The policy that shipped before Arcade, verbatim: moving it into the
  // builder must not change a directive.
  const before = `base-uri 'self'; object-src 'none'; frame-ancestors 'self'; connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${MEDIA} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com`;
  assert.equal(
    siteContentSecurityPolicy(MEDIA),
    `${before}; frame-src https://www.spawnd.gg https://www.youtube-nocookie.com https://challenges.cloudflare.com`,
  );
  assert.deepEqual(only(siteContentSecurityPolicy(MEDIA), "frame-src"), [
    ...SITE_FRAME_SOURCES,
  ]);
});

test("every frame the site draws today comes from a listed origin", async () => {
  // The grep the design asks for whenever the rule changes, kept honest: a
  // new <iframe> fails here until its origin is decided on.
  const known: Record<string, string> = {
    "src/app/[lang]/(platform)/publisher/[slug]/page.tsx":
      "https://www.youtube-nocookie.com",
    "src/components/shared/markdown/markdown-content.tsx":
      "https://www.youtube-nocookie.com",
    "src/features/media/components/media-lightbox.tsx":
      "https://www.youtube-nocookie.com",
    // Its URL is built from SPAWND_ORIGIN in src/integrations/spawnd.
    "src/features/games/components/spawnd-game-panel.tsx":
      "https://www.spawnd.gg",
  };
  const found: string[] = [];
  async function walk(directory: string) {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const file = path.posix.join(directory, entry.name);
      if (entry.isDirectory()) await walk(file);
      else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
        const source = await readFile(file, "utf8");
        if (/<iframe\b|createElement\(\s*["']iframe["']\s*\)/.test(source))
          found.push(file);
      }
    }
  }
  await walk("src");
  // The Arcade player mounts its frame through the bridge, under its own
  // per-document policy; it is not a site frame. The builder only names the
  // grep in a comment.
  const site = found.filter(
    (file) =>
      !file.startsWith("src/features/arcade/") &&
      file !== "src/shared/security/content-security-policy.ts",
  );
  assert.deepEqual(site.sort(), Object.keys(known).sort());
  for (const [file, origin] of Object.entries(known)) {
    assert.ok(SITE_FRAME_SOURCES.includes(origin), `${origin} for ${file}`);
    assert.ok(
      (await readFile(file, "utf8")).includes(origin.replace("https://", "")) ||
        file.endsWith("spawnd-game-panel.tsx"),
      `${file} no longer frames ${origin}`,
    );
  }
  const spawnd = await readFile("src/integrations/spawnd/spawnd.ts", "utf8");
  assert.match(spawnd, /SPAWND_ORIGIN = "https:\/\/www\.spawnd\.gg"/);
  // Turnstile draws its frame from the widget script, not from our markup.
  assert.ok(SITE_FRAME_SOURCES.includes("https://challenges.cloudflare.com"));
});

test("a player document frames exactly the pinned origin and is framed by nobody", () => {
  const policy = playerContentSecurityPolicy(MEDIA, "https://game.example.com");
  assert.deepEqual(only(policy, "frame-src"), ["https://game.example.com"]);
  assert.deepEqual(only(policy, "frame-ancestors"), ["'none'"]);
  // The rest is the site's own policy, so the player page loads like any other.
  const site = directives(siteContentSecurityPolicy(MEDIA)).filter(
    ([name]) => name !== "frame-src" && name !== "frame-ancestors",
  );
  const player = directives(policy).filter(
    ([name]) => name !== "frame-src" && name !== "frame-ancestors",
  );
  assert.deepEqual(player, site);
  assert.equal(
    directives(policy).length,
    directives(siteContentSecurityPolicy(MEDIA)).length,
  );
});

test("anything but a plain public https origin pins nothing", () => {
  const refused = [
    null,
    "",
    "'self'",
    "*",
    "https:",
    "https://*.example.com",
    "https://*",
    "https://Game.example.com",
    "HTTPS://game.example.com",
    "https://game.example.com:8443",
    "https://game.example.com:443",
    "https://game.example.com/",
    "https://game.example.com/play",
    "https://game.example.com.",
    "https://game..example.com",
    "https://.example.com",
    "https://-game.example.com",
    "https://game-.example.com",
    "https://com",
    "https://game.example.com;script-src *",
    "https://game.example.com https://evil.example",
    "https://game.example.com,https://evil.example",
    "https://game.example.com\n",
    " https://game.example.com",
    "https://game_example.com",
    "https://user@game.example.com",
    "http://game.example.com",
    "ws://game.example.com",
    "https://127.0.0.1",
    "https://[::1]",
    "https://uloggd.com",
    "https://www.uloggd.com",
    "https://media.uloggd.com",
    "https://uloggd.com.evil.example",
    "https://my-uloggd-games.example",
    "https://app.squareweb.app",
    "https://squareweb.app",
    "https://blob.squarecloud.dev",
    "https://localhost",
    `https://${"a".repeat(64)}.example.com`,
    `https://${Array.from({ length: 64 }, () => "abc").join(".")}.com`,
    // Loopback origins only through the exact E2E list.
    FIXTURE,
    EVIL,
  ];
  for (const origin of refused) {
    assert.equal(pinnableFrameOrigin(origin), null, String(origin));
    const sources = only(
      playerContentSecurityPolicy(MEDIA, origin),
      "frame-src",
    );
    assert.deepEqual(sources, ["'none'"], String(origin));
  }
  for (const origin of [
    "https://game.example.com",
    "https://a.b.c.example.co",
    "https://xn--bcher-kva.example",
    "https://9lives.example",
  ])
    assert.equal(pinnableFrameOrigin(origin), origin);
});

test("E2E origins pin only when listed, and only loopback subdomains with a port", () => {
  const e2eOrigins = [FIXTURE, EVIL];
  assert.deepEqual(
    only(
      playerContentSecurityPolicy(MEDIA, FIXTURE, { e2eOrigins }),
      "frame-src",
    ),
    [FIXTURE],
  );
  // Listing something does not make it pinnable: the site itself, a wildcard
  // or a public http host in the list still give 'none'.
  for (const listed of [
    "http://localhost:3100",
    "http://127.0.0.1:3201",
    "http://*.localhost:3201",
    "http://arcade-fixture.localhost",
    "http://arcade-fixture.localhost:3201/",
    "http://Arcade-fixture.localhost:3201",
    "http://game.example.com:3201",
    "'self'",
    "*",
  ])
    assert.equal(
      pinnableFrameOrigin(listed, [listed]),
      null,
      `${listed} was pinnable from the E2E list`,
    );
  assert.equal(
    pinnableFrameOrigin("https://game.example.com", e2eOrigins),
    "https://game.example.com",
  );
});

test("no player policy ever frames 'self'", () => {
  for (const origin of [
    null,
    "'self'",
    "self",
    "https://uloggd.com",
    "https://game.example.com",
    FIXTURE,
  ])
    for (const e2eOrigins of [[], [FIXTURE, EVIL], ["'self'"]]) {
      const policy = playerContentSecurityPolicy(MEDIA, origin, { e2eOrigins });
      assert.equal(
        directives(policy).filter(([n]) => n === "frame-src").length,
        1,
      );
      assert.ok(!only(policy, "frame-src").includes("'self'"), policy);
      assert.deepEqual(only(policy, "frame-ancestors"), ["'none'"]);
    }
});

test("the Permissions-Policy ceiling is the one in the design", () => {
  const ceiling = playerPermissionsPolicy().split(", ");
  assert.equal(new Set(ceiling).size, ceiling.length);
  for (const entry of ceiling) assert.match(entry, /^[a-z-]+=\((self)?\)$/);
  assert.ok(ceiling.includes("fullscreen=(self)"));
  for (const denied of [
    "camera",
    "microphone",
    "geolocation",
    "payment",
    "display-capture",
    "storage-access",
    "publickey-credentials-get",
    "publickey-credentials-create",
    "identity-credentials-get",
    "otp-credentials",
    "local-network-access",
    "picture-in-picture",
  ])
    assert.ok(ceiling.includes(`${denied}=()`), denied);
  // Left to their default so the frame's allow attribute can delegate them.
  for (const delegated of ["autoplay", "gamepad"])
    assert.ok(!ceiling.some((entry) => entry.startsWith(`${delegated}=`)));
  assert.equal(ceiling.length, 32);
  assert.equal(OPENER_POLICY, "same-origin");
  assert.equal(PINNED_ORIGIN_HEADER, "x-uloggd-frame-origin");
});

const APP = "0b7f3c52-5c1e-4d0b-9a57-3f1e2d4c5b6a";
const RELEASE = "6f1d2e3c-4b5a-4968-8776-655443322110";

test("the player paths are exact: a valid slug or lowercase uuids, under a locale", async () => {
  // The locales repeated in the builder are the site's.
  const dictionaries = (await readdir("src/shared/i18n/dictionaries"))
    .filter((name) => name.endsWith(".json"))
    .map((name) => name.replace(/\.json$/, ""))
    .sort();
  assert.deepEqual(dictionaries, ["en", "es", "pt-BR"]);

  for (const lang of dictionaries) {
    assert.equal(
      PLAYER_PATH_PATTERNS.live.exec(`/${lang}/arcade/star-hopper/play`)?.groups
        ?.slug,
      "star-hopper",
    );
    assert.equal(
      PLAYER_PATH_PATTERNS.review.exec(
        `/${lang}/moderation/arcade/play/${RELEASE}`,
      )?.groups?.release,
      RELEASE,
    );
    const test = PLAYER_PATH_PATTERNS.test.exec(
      `/${lang}/developers/applications/${APP}/arcade/test/${RELEASE}`,
    );
    assert.equal(test?.groups?.app, APP);
    assert.equal(test?.groups?.release, RELEASE);
  }
  for (const slug of ["abc", "a1b", "9-lives", "a".repeat(40)])
    assert.ok(PLAYER_PATH_PATTERNS.live.test(`/en/arcade/${slug}/play`), slug);
  for (const pathname of [
    "/en/arcade/ab/play",
    `/en/arcade/${"a".repeat(41)}/play`,
    "/en/arcade/Star-Hopper/play",
    "/en/arcade/star_hopper/play",
    "/en/arcade/star.hopper/play",
    "/en/arcade/-star/play",
    "/en/arcade/star-/play",
    "/en/arcade/star%2Fhopper/play",
    "/en/arcade/star-hopper/play/",
    "/en/arcade/star-hopper/play/x",
    "/en/arcade/star-hopper/player",
    "/fr/arcade/star-hopper/play",
    "/EN/arcade/star-hopper/play",
    "/en/ARCADE/star-hopper/play",
    `/en/moderation/arcade/play/${RELEASE.toUpperCase()}`,
    `/en/moderation/arcade/play/${RELEASE}x`,
    "/en/moderation/arcade/play/not-a-uuid",
    `/en/developers/applications/${APP}/arcade/test/${RELEASE}/`,
    `/en/developers/applications/star-hopper/arcade/test/${RELEASE}`,
  ])
    for (const pattern of Object.values(PLAYER_PATH_PATTERNS))
      assert.ok(!pattern.test(pathname), pathname);
});

test("every exact player path has the player shape, and no dotted path does", () => {
  for (const pathname of [
    "/pt-BR/arcade/star-hopper/play",
    `/en/moderation/arcade/play/${RELEASE}`,
    `/es/developers/applications/${APP}/arcade/test/${RELEASE}`,
    // Shaped like one, so the proxy answers it (with a 404) under the player policy.
    "/en/arcade/Star_Hopper/play",
    "/en/ARCADE/star-hopper/PLAY",
    "/en/arcade/star-hopper/play/",
    "/en/arcade/star%2Ehopper/play",
  ])
    assert.ok(PLAYER_PATH_SHAPE.test(pathname), pathname);
  for (const pathname of [
    "/en/arcade/star.hopper/play",
    "/en/arcade/star-hopper/play.rsc",
    "/en/arcade/star-hopper/play/x",
    "/en/arcade/playground",
    "/en/arcade/star-hopper",
    "/en/arcade",
    "/en/moderation/arcade/play",
    `/en/developers/applications/${APP}/arcade/test`,
    "/fr/arcade/star-hopper/play",
  ])
    assert.ok(!PLAYER_PATH_SHAPE.test(pathname), pathname);
});
