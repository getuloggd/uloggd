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
  isLoopbackOverrideOrigin,
  overrideContentSecurityPolicy,
  overridePermissionsPolicy,
  pinnableFrameOrigin,
  pinnableOverrideOrigin,
  playerContentSecurityPolicy,
  playerPermissionsPolicy,
  requestSiteHosts,
  siteContentSecurityPolicy,
  sitePermissionsPolicy,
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
  // The policy that shipped before Arcade, verbatim, but for KLIPY's API at
  // the end of connect-src (comment GIFs): moving it into the builder must
  // not change a directive.
  const before = `base-uri 'self'; object-src 'none'; frame-ancestors 'self'; connect-src 'self' blob: https://challenges.cloudflare.com https://cdn.jsdelivr.net ${MEDIA} https://blob.squarecloud.dev https://images.igdb.com https://cloudflareinsights.com https://api.klipy.com`;
  assert.equal(
    siteContentSecurityPolicy(MEDIA),
    `${before}; frame-src https://www.spawnd.gg https://www.youtube-nocookie.com https://challenges.cloudflare.com`,
  );
  assert.deepEqual(only(siteContentSecurityPolicy(MEDIA), "frame-src"), [
    ...SITE_FRAME_SOURCES,
  ]);
});

test("comment GIFs reach KLIPY's API and load its media, and nothing wider", () => {
  // The picker calls KLIPY from the browser (KLIPY's rules forbid a proxy);
  // the GIF itself is a webp, an mp4 and a jpg poster from static,
  // static1 or static2.klipy.com in plain <img> and <video>, which only an
  // img-src or media-src could refuse. Neither exists, so the API is the
  // one origin to name, exactly, with no wildcard host.
  for (const policy of [
    siteContentSecurityPolicy(MEDIA),
    playerContentSecurityPolicy(MEDIA, "https://game.example.com"),
  ]) {
    const connect = only(policy, "connect-src");
    assert.ok(connect.includes("https://api.klipy.com"));
    assert.deepEqual(
      connect.filter((source) => /klipy/.test(source)),
      ["https://api.klipy.com"],
    );
    assert.ok(!connect.some((source) => source.includes("*")));
    for (const directive of ["default-src", "img-src", "media-src"])
      assert.doesNotMatch(policy, new RegExp(`(^|; )${directive} `), directive);
    assert.ok(
      !only(policy, "frame-src").some((source) => /klipy/.test(source)),
    );
  }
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

/**
 * An `xn--` label pins only under the IDN rules the URL rules apply
 * (src/shared/security/idn.ts): the frame-src source is the last check, and
 * a name that decodes to uloggd must not reach it whatever the database
 * holds. The decoded names are in the comments.
 */
test("an international origin pins only when every label passes the IDN rules", () => {
  for (const origin of [
    "https://jogo.xn--ao-siap.br", // jogo.ação.br
    "https://xn--80afo7a.example.com", // игра
    "https://xn--hxargifdar.example", // ελληνικά
    "https://xn--abc-ck4b4i1fn609a0ecl32k.example", // 日本語ゲームabc
    "https://xn--fiq228cli4cbtwa.example", // 게임中文
    "https://game.xn--p1ai", // game.рф
    "https://xn--80afo7a.xn--p1acf", // игра.рус: a top-level domain may be
  ]) {
    assert.equal(pinnableFrameOrigin(origin), origin, origin);
    assert.deepEqual(
      only(playerContentSecurityPolicy(MEDIA, origin), "frame-src"),
      [origin],
    );
  }
  for (const origin of [
    "https://xn--ulggd-kua.example", // ulöggd
    "https://play.xn--ulggd-kua.example", // play.ulöggd
    "https://xn--ulggd-kua.xn--p1ai", // ulöggd.рф
    "https://xn--pypal-4ve.example", // pаypal, Cyrillic a
    "https://xn--80ak6aa92e.example", // аррӏе, all Cyrillic look-alikes
    "https://xn--p1acf.example", // рус, but not as the top-level domain
    "https://xn--ls8h.example", // an emoji
    "https://xn--game-u973c.example", // emoji and Latin
    "https://xn--zz.example", // does not decode
    "https://xn--abc-.example", // decodes to ASCII
    "https://xn--a.example", // decodes to a control character
    "https://game.xn--", // an empty A-label
  ]) {
    assert.equal(pinnableFrameOrigin(origin), null, origin);
    assert.deepEqual(
      only(playerContentSecurityPolicy(MEDIA, origin), "frame-src"),
      ["'none'"],
      origin,
    );
  }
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

const OVERRIDE = `/en/developers/applications/${APP}/arcade/override/play`;

test("the override player path is exact, and the override portal page is no player path", () => {
  for (const lang of ["pt-BR", "en", "es"]) {
    const match = PLAYER_PATH_PATTERNS.override.exec(
      `/${lang}/developers/applications/${APP}/arcade/override/play`,
    );
    assert.equal(match?.groups?.app, APP);
    assert.equal(match?.groups?.lang, lang);
  }
  for (const pathname of [
    `/en/developers/applications/${APP.toUpperCase()}/arcade/override/play`,
    `/en/developers/applications/${APP}/arcade/OVERRIDE/play`,
    `/en/developers/applications/${APP}/arcade/override/PLAY`,
    `/EN/developers/applications/${APP}/arcade/override/play`,
    `${OVERRIDE}/`,
    `${OVERRIDE}/x`,
    `${OVERRIDE}.rsc`,
    `/en/developers/applications/${APP}.x/arcade/override/play`,
    `/en/developers/applications/${APP}x/arcade/override/play`,
    "/en/developers/applications/star-hopper/arcade/override/play",
    `/en/developers/applications/${APP}/arcade/override`,
    `/en/developers/applications/${APP}/arcade/override/${RELEASE}`,
    `/en/developers/applications/${APP}/arcade/test/play`,
    `/fr/developers/applications/${APP}/arcade/override/play`,
  ])
    for (const pattern of Object.values(PLAYER_PATH_PATTERNS))
      assert.ok(!pattern.test(pathname), pathname);
  // Not mistaken for the other kinds either.
  for (const kind of ["live", "review", "test"] as const)
    assert.ok(!PLAYER_PATH_PATTERNS[kind].test(OVERRIDE), kind);

  for (const pathname of [
    OVERRIDE,
    `/pt-BR/developers/applications/${APP}/arcade/override/play`,
    // Shaped like it, so the proxy answers it (with a 404) under the player policy.
    `${OVERRIDE}/`,
    `/en/DEVELOPERS/applications/${APP}/ARCADE/OVERRIDE/PLAY`,
    "/en/developers/applications/not-a-uuid/arcade/override/play",
  ])
    assert.ok(PLAYER_PATH_SHAPE.test(pathname), pathname);
  for (const pathname of [
    // The portal page where the owner sets the URL keeps the site policy.
    `/en/developers/applications/${APP}/arcade/override`,
    `/en/developers/applications/${APP}/arcade/override/`,
    `${OVERRIDE}/x`,
    `${OVERRIDE}.rsc`,
    `/en/developers/applications/${APP}.x/arcade/override/play`,
    `/en/developers/applications/${APP}/arcade/override/player`,
  ])
    assert.ok(!PLAYER_PATH_SHAPE.test(pathname), pathname);
});

const SITE_HOST = "uloggd.com";

test("a development URL's origin pins only under its own grammar", () => {
  for (const origin of [
    "http://localhost",
    "http://localhost:5173",
    "https://localhost:5173",
    "http://127.0.0.1:8080",
    "https://127.0.0.1",
    "http://game.localhost:3000",
    "http://a.b.localhost:65535",
    "http://arcade-fixture.localhost:3201",
    "https://game.example.com",
    "https://game.example.com:8443",
    "https://abc-123.trycloudflare.com",
    "https://9lives.games:1",
  ]) {
    assert.equal(pinnableOverrideOrigin(origin, SITE_HOST), origin, origin);
    assert.deepEqual(
      only(
        overrideContentSecurityPolicy(MEDIA, origin, SITE_HOST),
        "frame-src",
      ),
      [origin],
    );
  }
  for (const origin of [
    null,
    undefined,
    "",
    "'self'",
    "self",
    "*",
    "http:",
    "https://*.example.com",
    "http://*.localhost:5173",
    // IPv6, and every address but 127.0.0.1 in its one spelling.
    "http://[::1]:5173",
    "https://[::1]",
    "http://[::ffff:127.0.0.1]:3000",
    "http://127.0.0.2:5173",
    "http://10.0.0.5:3000",
    "http://192.168.1.10:8080",
    "https://93.184.216.34",
    "http://0x7f.1:3000",
    "http://2130706433:3000",
    "http://127.1:3000",
    // Cleartext only on loopback, and only the two web schemes.
    "http://game.example.com",
    "http://game.example.com:8080",
    "ws://localhost:5173",
    "file://localhost",
    // Not a serialised origin: case, a path, a query, credentials, odd ports.
    "HTTP://localhost:5173",
    "http://LOCALHOST:5173",
    "https://Game.example.com",
    "http://localhost:5173/",
    "http://localhost:5173/play",
    "http://localhost:5173?x=1",
    "http://localhost:5173#x",
    "http://user@localhost:5173",
    "http://localhost:",
    "http://localhost:0",
    "http://localhost:65536",
    "http://localhost:05173",
    "http://localhost:80",
    "https://localhost:443",
    "https://game.example.com:443",
    "http://localhost.:5173",
    "http://.localhost:5173",
    "http://-x.localhost:5173",
    "http://a..localhost:5173",
    `http://${"a".repeat(64)}.localhost:3000`,
    "localhost:5173",
    // Anything that would change a CSP source or a header.
    "http://localhost:5173; script-src *",
    "http://localhost:5173 https://evil.example",
    "http://localhost:5173,https://evil.example",
    'http://localhost:5173"',
    "http://localhost:5173\n",
    " http://localhost:5173",
    // uloggd, look-alikes by name, and the Square hosts, on any port.
    "https://uloggd.com",
    "https://uloggd.com:8443",
    "https://media.uloggd.com",
    "http://uloggd.localhost:3000",
    "https://my-uloggd-games.example",
    "https://app.squareweb.app:8443",
    "https://squareweb.app",
    "https://blob.squarecloud.dev",
    "https://x.blob.squarecloud.dev",
    // The release grammar's own refusals.
    "https://com",
    "https://game_example.com",
    "https://game.123",
    `https://${"a".repeat(64)}.example.com`,
    // No international name at all, on loopback or not, even one a release
    // could use: the development URL takes none (parseOverrideUrl).
    "https://xn--bcher-kva.example.com",
    "https://xn--bcher-kva.example.com:8443",
    "https://game.xn--p1ai",
    "http://xn--80afo7a.localhost:5173",
  ]) {
    assert.equal(
      pinnableOverrideOrigin(origin, SITE_HOST),
      null,
      String(origin),
    );
    assert.deepEqual(
      only(
        overrideContentSecurityPolicy(MEDIA, origin ?? null, SITE_HOST),
        "frame-src",
      ),
      ["'none'"],
      String(origin),
    );
  }
});

test("a development URL is never on the site's own hostname, whatever the port", () => {
  for (const [origin, site] of [
    ["http://localhost:5173", "localhost"],
    ["http://localhost:5173", "localhost:3100"],
    ["https://localhost:5173", "LOCALHOST"],
    ["http://localhost:5173", "localhost."],
    ["http://127.0.0.1:5173", "127.0.0.1"],
    ["http://127.0.0.1:5173", "127.0.0.1:3100"],
    ["http://game.localhost:5173", "game.localhost"],
    ["https://game.example.com:8443", "game.example.com"],
  ])
    assert.equal(
      pinnableOverrideOrigin(origin, site),
      null,
      `${origin} under ${site}`,
    );
  // Another loopback name is another site: no cookie of the site's reaches it.
  assert.equal(
    pinnableOverrideOrigin("http://game.localhost:5173", "localhost"),
    "http://game.localhost:5173",
  );
  assert.equal(
    pinnableOverrideOrigin("http://127.0.0.1:5173", "localhost"),
    "http://127.0.0.1:5173",
  );
  assert.equal(
    pinnableOverrideOrigin("http://localhost:5173", "127.0.0.1"),
    "http://localhost:5173",
  );
  // With no hostname to compare, nothing pins.
  for (const site of ["", "   ", null, undefined, [], ["", " "]])
    assert.equal(
      pinnableOverrideOrigin("https://game.example.com", site),
      null,
      String(site),
    );
});

test("every hostname the request may have come in on counts as the site's", () => {
  // Next's `nextUrl.hostname` writes 127.0.0.1 as localhost, and behind its
  // router names the listener; the Host header is what the browser used.
  const headers = new Headers({
    host: "127.0.0.1:3100",
    "x-forwarded-host": "edge.example, LOCALHOST:3100",
  });
  const hosts = requestSiteHosts(headers, "replica-7f3a");
  assert.deepEqual(hosts, [
    "127.0.0.1:3100",
    "edge.example",
    "LOCALHOST:3100",
    "replica-7f3a",
  ]);
  assert.deepEqual(requestSiteHosts(new Headers(), "localhost"), ["localhost"]);
  for (const origin of [
    "http://127.0.0.1:5173",
    "http://localhost:5173",
    "https://edge.example:8443",
  ])
    assert.equal(pinnableOverrideOrigin(origin, hosts), null, origin);
  assert.equal(
    pinnableOverrideOrigin("http://game.localhost:5173", hosts),
    "http://game.localhost:5173",
  );
  assert.deepEqual(
    only(
      overrideContentSecurityPolicy(MEDIA, "http://localhost:5173", hosts),
      "frame-src",
    ),
    ["'none'"],
  );
  assert.equal(
    pinnableOverrideOrigin("http://localhost:5173", ["[::1]:3100"]),
    "http://localhost:5173",
  );
});

test("the override policy is the player policy with its own frame-src, and never 'self'", () => {
  const override = overrideContentSecurityPolicy(
    MEDIA,
    "http://localhost:5173",
    SITE_HOST,
  );
  assert.deepEqual(only(override, "frame-src"), ["http://localhost:5173"]);
  assert.deepEqual(only(override, "frame-ancestors"), ["'none'"]);
  const rest = (policy: string) =>
    directives(policy).filter(([name]) => name !== "frame-src");
  assert.deepEqual(
    rest(override),
    rest(playerContentSecurityPolicy(MEDIA, "https://game.example.com")),
  );
  for (const origin of [
    null,
    "'self'",
    "self",
    "http://localhost:3100",
    "https://uloggd.com",
    "http://localhost:5173",
    "https://game.example.com:8443",
  ])
    for (const site of ["localhost", SITE_HOST, "", "'self'"]) {
      const policy = overrideContentSecurityPolicy(MEDIA, origin, site);
      assert.equal(
        directives(policy).filter(([name]) => name === "frame-src").length,
        1,
      );
      assert.ok(!only(policy, "frame-src").includes("'self'"), policy);
      assert.deepEqual(only(policy, "frame-ancestors"), ["'none'"]);
    }
});

test("the override's Permissions-Policy is the ceiling, widened only for a loopback origin and only to it", () => {
  const ceiling = playerPermissionsPolicy();
  for (const origin of [
    null,
    undefined,
    "",
    "https://game.example.com",
    "https://game.example.com:8443",
    "http://game.example.com",
    "http://[::1]:5173",
    "http://10.0.0.5:3000",
    "http://localhost:5173/",
    "http://LOCALHOST:5173",
    "http://uloggd.localhost:3000",
    'http://localhost:5173"), camera=*',
  ]) {
    assert.equal(overridePermissionsPolicy(origin), ceiling, String(origin));
    assert.equal(isLoopbackOverrideOrigin(origin), false, String(origin));
  }
  for (const origin of [
    "http://localhost:5173",
    "https://127.0.0.1:8443",
    "http://game.localhost",
    "http://arcade-fixture.localhost:3201",
  ]) {
    assert.equal(isLoopbackOverrideOrigin(origin), true, origin);
    const base = ceiling.split(", ");
    const widened = overridePermissionsPolicy(origin).split(", ");
    assert.equal(widened.length, 32);
    const changed = base
      .map((entry, at) => [entry, widened[at]])
      .filter(([before, after]) => before !== after);
    // The origin alone, without self: the player document never needs the
    // owner's machine, only the frame it delegates the feature to.
    assert.deepEqual(changed, [
      ["local-network-access=()", `local-network-access=("${origin}")`],
      ["loopback-network=()", `loopback-network=("${origin}")`],
    ]);
    assert.ok(widened.includes("local-network=()"));
    assert.ok(widened.includes("fullscreen=(self)"));
  }
});

test("every other document denies Local Network Access by the ceiling's own names", () => {
  const site = sitePermissionsPolicy().split(", ");
  assert.deepEqual(site, [
    "local-network-access=()",
    "local-network=()",
    "loopback-network=()",
  ]);
  const ceiling = playerPermissionsPolicy().split(", ");
  for (const entry of site) assert.ok(ceiling.includes(entry), entry);
});
