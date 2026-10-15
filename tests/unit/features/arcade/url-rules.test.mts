import assert from "node:assert/strict";
import test from "node:test";
import { ARCADE_URL_DENIED_DETAILS } from "@/features/arcade/contracts.ts";
import {
  arcadeE2eOrigins,
  parseArcadeUrl,
  parseOverrideUrl,
  uloggdSkeleton,
} from "@/features/arcade/url-rules.ts";

/**
 * The static URL rules of docs/architecture/arcade.md 3.1. Every case here is
 * a way a registered URL could put the game frame somewhere it must never be:
 * on uloggd or a look-alike, on an address, on a LAN name, or at a URL whose
 * meaning changes between what was typed, reviewed and framed.
 */

function refused(input: string, reason?: "url_invalid" | "url_denied") {
  const verdict = parseArcadeUrl(input, "entry");
  assert.equal(verdict.ok, false, `${input} was accepted`);
  if (reason && !verdict.ok) assert.equal(verdict.reason, reason, input);
}

test("an ordinary entry URL is accepted and canonical", () => {
  assert.deepEqual(
    parseArcadeUrl("https://play.example-games.dev/v3/index.html", "entry"),
    {
      ok: true,
      href: "https://play.example-games.dev/v3/index.html",
      origin: "https://play.example-games.dev",
      host: "play.example-games.dev",
      path: "/v3/index.html",
    },
  );
  // An empty path is the root, and an explicit default port is the origin.
  const bare = parseArcadeUrl("https://game.studio.io", "entry");
  assert.ok(bare.ok);
  assert.equal(bare.ok && bare.href, "https://game.studio.io/");
  const port = parseArcadeUrl("https://game.studio.io:443/", "entry");
  assert.ok(port.ok);
  assert.equal(port.ok && port.origin, "https://game.studio.io");
});

test("every character the table names is refused", () => {
  for (const host of [
    "*.example.com",
    "a*b.example.com",
    "a;b.example.com",
    "a,b.example.com",
    "a'b.example.com",
    'a"b.example.com',
    "a{b}.example.com",
    "a_b.example.com",
    "a!b.example.com",
    "a$b.example.com",
    "a=b.example.com",
    "a&b.example.com",
    "a+b.example.com",
    "a(b).example.com",
    "a~b.example.com",
  ])
    refused(`https://${host}/`);
  // Whitespace and control characters anywhere, and a backslash or %00.
  for (const input of [
    "https://game.example.com/ x",
    " https://game.example.com/",
    "https://game.example.com/\tx",
    "https://game.example.com/\nx",
    "https://game.example.com/\u0000",
    "https://game.example.com/\u007f",
    "https://game.example.com\\@evil.com/",
    "https://game.example.com/a\\b",
    "https://game.example.com/%00",
    "https://game.example.com/a%00b",
    `https://game.exa${String.fromCharCode(0xad)}mple.com/`,
    `https://game.example.com/${String.fromCharCode(0x200b)}`,
  ])
    refused(input, "url_invalid");
});

test("the scheme is https, without credentials, on port 443", () => {
  refused("http://game.example.com/", "url_invalid");
  refused("HTTPS://game.example.com/", "url_invalid");
  refused("ftp://game.example.com/");
  refused("javascript://game.example.com/");
  refused("data:text/html,hi");
  refused("https:game.example.com/");
  refused("https:///game.example.com/");
  refused("//game.example.com/");
  refused("https://user@game.example.com/", "url_invalid");
  refused("https://user:pass@game.example.com/", "url_invalid");
  refused("https://:pass@game.example.com/", "url_invalid");
  refused("https://@game.example.com/", "url_invalid");
  refused("https://game.example.com:8443/", "url_invalid");
  refused("https://game.example.com:80/", "url_invalid");
  refused("https://game.example.com:0443/", "url_invalid");
  refused("https://game.example.com:/", "url_invalid");
});

test("IP literals are refused in every form", () => {
  for (const host of [
    "127.0.0.1",
    "10.0.0.1",
    "93.184.216.34",
    "0x7f.1",
    "0x7f000001",
    "2130706433",
    "017700000001",
    "127.1",
    "0177.0.0.1",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "[64:ff9b::7f00:1]",
    "[2001:db8::1]",
    "[fe80::1]",
  ])
    refused(`https://${host}/`, "url_denied");
});

test("special-use and LAN names are refused", () => {
  for (const host of [
    "localhost",
    "game.localhost",
    "arcade-fixture.localhost",
    "printer.local",
    "svc.internal",
    "nas.lan",
    "router.home.arpa",
    "1.0.0.127.in-addr.arpa",
    "game.test",
    "game.example",
    "game.invalid",
    "duckduckgogg42xjoc72x3sjasowoarfbgcmvfimaftt6twagswzczad.onion",
    "box.localdomain",
  ])
    refused(`https://${host}/`);
});

test("uloggd, its platform hosts and look-alikes are refused", () => {
  for (const host of [
    "uloggd.com",
    "www.uloggd.com",
    "arcade.uloggd.com",
    "blob.squarecloud.dev",
    "x.blob.squarecloud.dev",
    "squareweb.app",
    "any-app.squareweb.app",
    "uloggd.games",
    "uloggd-login.com",
    "play-uloggd.net",
    "ulo-ggd.com",
    "u-l-o-g-g-d.com",
    "u1oggd.com",
    "ul0ggd.com",
    "uioggd.com",
    "uloqqd.com",
    "ulo99d.com",
    "ul0qgd.net",
    "my.uloggd.example-cdn.com",
  ])
    refused(`https://${host}/`, "url_denied");
  // Not every name with similar letters is uloggd.
  assert.ok(parseArcadeUrl("https://ulog.games/", "entry").ok);
  assert.ok(parseArcadeUrl("https://logged.games/", "entry").ok);
});

test("the skeleton folds case, width, hyphens and the usual swaps", () => {
  assert.equal(uloggdSkeleton("ULOGGD"), "uloggd");
  assert.equal(uloggdSkeleton("u-l-o-g-g-d"), "uloggd");
  assert.equal(uloggdSkeleton("U1O99D"), "uloggd");
  assert.equal(uloggdSkeleton("|0qgd"), "loggd");
  // Fullwidth letters (NFKC) and a non-ASCII hyphen.
  const fullwidth = String.fromCharCode(
    0xff55,
    0xff4c,
    0xff4f,
    0xff47,
    0xff47,
    0xff44,
  );
  assert.equal(uloggdSkeleton(fullwidth), "uloggd");
  assert.equal(
    uloggdSkeleton(`ulo${String.fromCharCode(0x2010)}ggd`),
    "uloggd",
  );
});

test("a trailing dot, an empty label and bad label shapes are refused", () => {
  refused("https://game.example.com./", "url_invalid");
  refused("https://game..example.com/");
  refused("https://-game.example.com/", "url_invalid");
  refused("https://game-.example.com/", "url_invalid");
  refused("https://com/", "url_invalid");
  refused(`https://${"a".repeat(64)}.example.com/`, "url_invalid");
  assert.ok(
    parseArcadeUrl(`https://${"a".repeat(63)}.example.com/`, "entry").ok,
  );
  const longHost = `${Array.from({ length: 5 }, () => "a".repeat(50)).join(".")}.com`;
  refused(`https://${longHost}/`, "url_invalid");
});

/**
 * IDN under the label rules of src/shared/security/idn.ts. Whether IDN is
 * open at all is the `allow_idn` switch, which the database holds; these
 * rules decide which international names could ever be framed, and they run
 * again at every launch. The decoded words are in the comments: the test
 * text itself stays ASCII.
 */
function denied(input: string, detail?: string) {
  const verdict = parseArcadeUrl(input, "entry");
  assert.equal(verdict.ok, false, `${input} was accepted`);
  if (verdict.ok) return;
  assert.equal(verdict.reason, "url_denied", input);
  assert.equal(verdict.detail, detail, input);
}

test("an international name passes only under the IDN rules, kept in ASCII", () => {
  for (const host of [
    "jogo.xn--ao-siap.br", // jogo.ação.br
    "xn--80afo7a.example.com", // игра, Cyrillic
    "xn--hxargifdar.example.com", // ελληνικά, Greek
    "xn--abc-ck4b4i1fn609a0ecl32k.example.com", // 日本語ゲームabc
    "xn--fiq228cli4cbtwa.example.com", // 게임中文
    "xn--bcher-kva.example.com", // bücher
    "game.xn--p1ai", // game.рф
    // A top-level domain is the registry's: .рус is Cyrillic made only of
    // Latin look-alikes, and still a top-level domain.
    "xn--80afo7a.xn--p1acf", // игра.рус
  ]) {
    const verdict = parseArcadeUrl(`https://${host}/play/`, "entry");
    assert.ok(verdict.ok, host);
    assert.equal(verdict.ok && verdict.host, host);
    assert.equal(verdict.ok && verdict.href, `https://${host}/play/`);
  }

  // pаypal: a Cyrillic a among Latin letters.
  denied("https://xn--pypal-4ve.com/", "idn_script");
  // A Devanagari word with a Devanagari 1 and an ASCII 2.
  denied("https://xn--2-vud8fudvh.example.com/", "idn_script");
  // аррӏе: Cyrillic only, every letter a Latin look-alike.
  denied("https://xn--80ak6aa92e.com/", "idn_confusable");
  // The same label under a Cyrillic top-level domain: still refused.
  denied("https://xn--80ak6aa92e.xn--p1ai/", "idn_confusable");
  // ulöggd: uloggd once the diacritic is folded away.
  denied("https://xn--ulggd-kua.com/", "idn_confusable");
  denied("https://play.xn--ulggd-kua.example.com/", "idn_confusable");
  // Emoji: letters, digits and hyphens only.
  denied("https://xn--game-u973c.com/", "idn_invalid");
  denied("https://xn--ls8h.example.com/", "idn_invalid");

  // A label the parser itself refuses (one that does not decode, or decodes
  // to a control character) is malformed, and Unicode in the host is never
  // ASCII text, so it never reaches IDNA.
  refused("https://xn--zz.com/", "url_invalid");
  refused("https://xn--abc-.com/", "url_invalid");
  refused("https://xn--a.example.com/", "url_invalid");
  refused(`https://ul${String.fromCharCode(0x00f6)}ggd.com/`, "url_invalid");
  refused(`https://game${String.fromCharCode(0x3002)}example.com/`);
});

test("every IDN refusal says why in words the contract has", () => {
  // The routes send `detail` as it is, and the interface finds its sentence
  // by it (`arcadeUrlRefusal`), so each one must be a contract word.
  const details = new Set<string>();
  for (const host of [
    "xn--pypal-4ve.com",
    "xn--80ak6aa92e.com",
    "xn--ls8h.example.com",
  ]) {
    for (const use of ["entry", "data_events", "third_party"] as const) {
      const input =
        use === "third_party" ? `https://${host}` : `https://${host}/`;
      const verdict = parseArcadeUrl(input, use);
      assert.equal(verdict.ok, false, `${use} ${input}`);
      if (verdict.ok) continue;
      assert.equal(verdict.reason, "url_denied");
      assert.ok(verdict.detail, `${use} ${input}`);
      details.add(verdict.detail);
    }
  }
  assert.deepEqual([...details].sort(), [
    "idn_confusable",
    "idn_invalid",
    "idn_script",
  ]);
  for (const detail of details)
    assert.ok(
      (ARCADE_URL_DENIED_DETAILS as readonly string[]).includes(detail),
      detail,
    );
  // Every other refusal says nothing beside its reason.
  for (const input of [
    "https://uloggd.com/",
    "https://127.0.0.1/",
    "https://game.local/",
  ]) {
    const verdict = parseArcadeUrl(input, "entry");
    assert.ok(!verdict.ok && verdict.detail === undefined, input);
  }
});

test("the skeleton folds the look-alike letters the database folds", () => {
  const cyrillicO = String.fromCharCode(0x043e);
  const greekO = String.fromCharCode(0x03bf);
  const armenianO = String.fromCharCode(0x0585);
  for (const o of [cyrillicO, greekO, armenianO])
    assert.equal(uloggdSkeleton(`ul${o}ggd`), "uloggd");
  // Diacritics and strokes go: u-acute, l-stroke, o-diaeresis.
  assert.equal(
    uloggdSkeleton(`${String.fromCharCode(0xfa, 0x142, 0xf6)}ggd`),
    "uloggd",
  );
  // ASCII reads exactly as it did before the fold: lowercased, the hyphen
  // dropped, the usual swaps.
  for (let code = 0x21; code < 0x7f; code++) {
    const character = String.fromCharCode(code);
    const lower = character.toLowerCase();
    const expected =
      lower === "0"
        ? "o"
        : lower === "1" || lower === "i" || lower === "|"
          ? "l"
          : lower === "9" || lower === "q"
            ? "g"
            : lower === "-"
              ? ""
              : lower;
    assert.equal(uloggdSkeleton(character), expected, character);
  }
});

test("parsing must not change the host or the path", () => {
  // Percent-decoding in the host: the reviewed and framed hosts would differ.
  refused("https://uloggd.com%2Eevil.com/");
  refused("https://game%2Eexample.com/");
  // Case.
  refused("https://Game.Example.com/", "url_invalid");
  // Dot segments and their encodings.
  refused("https://game.example.com/a/../b", "url_invalid");
  refused("https://game.example.com/a/./b", "url_invalid");
  refused("https://game.example.com/a/%2e%2e/b", "url_invalid");
  refused("https://game.example.com/a/%2E/b", "url_invalid");
  // Characters the parser percent-encodes in the path.
  refused('https://game.example.com/a"b', "url_invalid");
  refused("https://game.example.com/a<b>", "url_invalid");
  refused("https://game.example.com/a`b", "url_invalid");
  refused("https://game.example.com/a{b}", "url_invalid");
});

test("the path is normalised, short and has no encoded separators", () => {
  refused("https://game.example.com//index.html", "url_invalid");
  refused("https://game.example.com/a//b", "url_invalid");
  refused("https://game.example.com/a%2fb", "url_invalid");
  refused("https://game.example.com/a%2Fb", "url_invalid");
  refused("https://game.example.com/a%5cb", "url_invalid");
  refused("https://game.example.com/a%5Cb", "url_invalid");
  refused("https://game.example.com/a..b", "url_invalid");
  refused(`https://game.example.com/${"a".repeat(256)}`, "url_invalid");
  assert.ok(
    parseArcadeUrl(`https://game.example.com/${"a".repeat(255)}`, "entry").ok,
  );
  refused(`https://game.example.com/${"a".repeat(600)}`, "url_invalid");
});

test("no query and no fragment: uloggd owns the query", () => {
  refused("https://game.example.com/?a=1", "url_invalid");
  refused("https://game.example.com/?", "url_invalid");
  refused("https://game.example.com/#start", "url_invalid");
  refused("https://game.example.com/#", "url_invalid");
  refused("https://game.example.com/index.html?frame_id=x", "url_invalid");
});

test("the data events URL follows the same rules, on its own origin", () => {
  const events = parseArcadeUrl(
    "https://api.studio.io/uloggd-events",
    "data_events",
  );
  // A path naming uloggd is fine; the host is what is checked.
  assert.deepEqual(events, {
    ok: true,
    href: "https://api.studio.io/uloggd-events",
    origin: "https://api.studio.io",
    host: "api.studio.io",
    path: "/uloggd-events",
  });
  assert.equal(
    parseArcadeUrl("https://10.0.0.5/events", "data_events").ok,
    false,
  );
  assert.equal(
    parseArcadeUrl("https://api.uloggd.com/events", "data_events").ok,
    false,
  );
  assert.equal(
    parseArcadeUrl("https://api.studio.io/events?x=1", "data_events").ok,
    false,
  );
});

test("a third party is an origin and nothing more", () => {
  assert.deepEqual(parseArcadeUrl("https://cdn.example.net", "third_party"), {
    ok: true,
    href: "https://cdn.example.net",
    origin: "https://cdn.example.net",
    host: "cdn.example.net",
    path: "/",
  });
  assert.ok(parseArcadeUrl("https://cdn.example.net/", "third_party").ok);
  assert.equal(
    parseArcadeUrl("https://cdn.example.net/lib.js", "third_party").ok,
    false,
  );
  assert.equal(
    parseArcadeUrl("https://*.example.net", "third_party").ok,
    false,
  );
});

test("loopback is refused outside E2E, and the exemption is exact", () => {
  const fixture = "http://arcade-fixture.localhost:3201";
  refused(`${fixture}/game/`);
  refused("http://localhost:3100/");
  refused("http://127.0.0.1:3201/");

  const e2eOrigins = [fixture];
  assert.deepEqual(
    parseArcadeUrl(`${fixture}/game/index.html`, "entry", { e2eOrigins }),
    {
      ok: true,
      href: `${fixture}/game/index.html`,
      origin: fixture,
      host: "arcade-fixture.localhost:3201",
      path: "/game/index.html",
    },
  );
  // Exactly that origin: another port, scheme or host is still refused.
  for (const other of [
    "http://arcade-fixture.localhost:3202/",
    "https://arcade-fixture.localhost:3201/",
    "http://arcade-evil.localhost:3202/",
    "http://localhost:3201/",
  ])
    assert.equal(
      parseArcadeUrl(other, "entry", { e2eOrigins }).ok,
      false,
      other,
    );
  // The exemption covers the host rules, not the shape rules.
  for (const input of [
    `${fixture}/a/../b`,
    `${fixture}/?x=1`,
    `${fixture}/#x`,
    "http://user@arcade-fixture.localhost:3201/",
    "http://ARCADE-FIXTURE.localhost:3201/",
  ])
    assert.equal(
      parseArcadeUrl(input, "entry", { e2eOrigins }).ok,
      false,
      input,
    );
});

test("E2E origins are read only under ULOGGD_E2E=1, and only loopback", () => {
  const listed =
    "http://arcade-fixture.localhost:3201, http://arcade-evil.localhost:3202";
  assert.deepEqual(arcadeE2eOrigins({ ARCADE_E2E_ORIGINS: listed }), []);
  assert.deepEqual(
    arcadeE2eOrigins({ ULOGGD_E2E: "0", ARCADE_E2E_ORIGINS: listed }),
    [],
  );
  assert.deepEqual(
    arcadeE2eOrigins({ ULOGGD_E2E: "1", ARCADE_E2E_ORIGINS: listed }),
    [
      "http://arcade-fixture.localhost:3201",
      "http://arcade-evil.localhost:3202",
    ],
  );
  assert.deepEqual(
    arcadeE2eOrigins({
      ULOGGD_E2E: "1",
      ARCADE_E2E_ORIGINS:
        "https://evil.example.com http://localhost:3201/path http://127.0.0.1:3203 *",
    }),
    ["http://127.0.0.1:3203"],
  );
});

test("non-strings and oversized input never throw", () => {
  for (const input of [
    "",
    "https://",
    "https://.",
    "https://a.",
    `https://game.example.com/${"x".repeat(5000)}`,
    undefined as unknown as string,
    42 as unknown as string,
  ])
    assert.equal(parseArcadeUrl(input, "entry").ok, false);
});

/**
 * The owner's development URL (arcade.md 7). Loopback on any port is the
 * point of it, so the rules that matter most are the ones that keep it off
 * the site itself: the site's own hostname, any port, and every address but
 * 127.0.0.1.
 */
type OverrideOptions = Parameters<typeof parseOverrideUrl>[1];
const SITE: OverrideOptions = { siteHost: "uloggd.com" };

function override(input: unknown, options = SITE) {
  return parseOverrideUrl(input, options);
}
function overrideRefused(
  input: unknown,
  reason: "url_invalid" | "url_denied",
  options = SITE,
) {
  const verdict = override(input, options);
  assert.equal(verdict.ok, false, `${String(input)} was accepted`);
  if (!verdict.ok) assert.equal(verdict.reason, reason, String(input));
}

test("a development URL on loopback or public https is accepted, on any port, in canonical form", () => {
  const table: [string, string, string, string, string, boolean][] = [
    // input, href, origin, host, path, loopback
    [
      "http://localhost:5173",
      "http://localhost:5173/",
      "http://localhost:5173",
      "localhost:5173",
      "/",
      true,
    ],
    [
      "http://localhost:5173/",
      "http://localhost:5173/",
      "http://localhost:5173",
      "localhost:5173",
      "/",
      true,
    ],
    [
      "https://localhost:8443/game/index.html",
      "https://localhost:8443/game/index.html",
      "https://localhost:8443",
      "localhost:8443",
      "/game/index.html",
      true,
    ],
    [
      "http://localhost/",
      "http://localhost/",
      "http://localhost",
      "localhost",
      "/",
      true,
    ],
    [
      "http://127.0.0.1:8080/play",
      "http://127.0.0.1:8080/play",
      "http://127.0.0.1:8080",
      "127.0.0.1:8080",
      "/play",
      true,
    ],
    [
      "http://my-game.localhost:3000/",
      "http://my-game.localhost:3000/",
      "http://my-game.localhost:3000",
      "my-game.localhost:3000",
      "/",
      true,
    ],
    [
      "https://abc-123.trycloudflare.com/",
      "https://abc-123.trycloudflare.com/",
      "https://abc-123.trycloudflare.com",
      "abc-123.trycloudflare.com",
      "/",
      false,
    ],
    [
      "https://dev.studio.io:8443/build/",
      "https://dev.studio.io:8443/build/",
      "https://dev.studio.io:8443",
      "dev.studio.io:8443",
      "/build/",
      false,
    ],
    // A default port written out is the same origin without it.
    [
      "https://dev.studio.io:443/",
      "https://dev.studio.io/",
      "https://dev.studio.io",
      "dev.studio.io",
      "/",
      false,
    ],
    [
      "http://localhost:80/",
      "http://localhost/",
      "http://localhost",
      "localhost",
      "/",
      true,
    ],
  ];
  for (const [input, href, origin, host, path, loopback] of table)
    assert.deepEqual(
      override(input),
      { ok: true, href, origin, host, path, loopback },
      input,
    );
});

test("a development URL is never on the site's own hostname, on any port", () => {
  const local = { siteHost: "localhost" };
  overrideRefused("http://localhost:5173/", "url_denied", local);
  overrideRefused("https://localhost:8443/", "url_denied", local);
  overrideRefused("http://localhost:3100/", "url_denied", local);
  // The way a Host header or a URL carries it.
  overrideRefused("http://localhost:5173/", "url_denied", {
    siteHost: "localhost:3100",
  });
  overrideRefused("http://localhost:5173/", "url_denied", {
    siteHost: "LOCALHOST",
  });
  overrideRefused("http://127.0.0.1:5173/", "url_denied", {
    siteHost: "127.0.0.1:3100",
  });
  overrideRefused("https://dev.studio.io:8443/", "url_denied", {
    siteHost: "dev.studio.io",
  });
  // Another loopback name is another site.
  assert.ok(override("http://my-game.localhost:5173/", local).ok);
  assert.ok(override("http://127.0.0.1:5173/", local).ok);
  // Every hostname the request may have come in on, as a route passes them.
  const several = {
    siteHost: ["127.0.0.1:3100", "edge.studio.io", "localhost"],
  };
  overrideRefused("http://127.0.0.1:5173/", "url_denied", several);
  overrideRefused("http://localhost:5173/", "url_denied", several);
  overrideRefused("https://edge.studio.io:8443/", "url_denied", several);
  assert.ok(override("http://my-game.localhost:5173/", several).ok);
  // No site to compare with: nothing passes.
  for (const options of [
    { siteHost: "" },
    { siteHost: "  " },
    { siteHost: [] },
    { siteHost: ["", " "] },
    { siteHost: undefined as unknown as string },
    undefined as unknown as { siteHost: string },
    null as unknown as { siteHost: string },
  ])
    assert.deepEqual(
      parseOverrideUrl("https://dev.studio.io/", options),
      { ok: false, reason: "url_denied" },
      JSON.stringify(options),
    );
});

test("IPv6 and every address but 127.0.0.1, written so, are denied", () => {
  for (const input of [
    "http://[::1]:5173/",
    "https://[::1]/",
    "http://[::ffff:127.0.0.1]:3000/",
    "https://[2001:db8::1]:8443/",
    "http://127.0.0.2:5173/",
    "http://10.0.0.5:3000/",
    "http://192.168.1.10:8080/",
    "https://93.184.216.34/",
    "https://93.184.216.34:8443/",
    "http://0.0.0.0:3000/",
    // 127.0.0.1 to the parser, but not as written.
    "http://127.1:3000/",
    "http://0x7f.1:3000/",
    "http://2130706433:3000/",
    "http://0177.0.0.1:3000/",
    "http://127.000.000.001:3000/",
  ])
    overrideRefused(input, "url_denied");
});

test("cleartext is for loopback only, and uloggd, look-alikes and Square hosts are denied", () => {
  for (const input of [
    "http://dev.studio.io/",
    "http://dev.studio.io:8080/",
    "http://abc.trycloudflare.com/",
    "https://uloggd.com/",
    "https://uloggd.com:8443/",
    "https://www.uloggd.com/",
    "https://u1oggd.com:3000/",
    "https://ulo-ggd.dev/",
    "https://my-uloggd-preview.dev/",
    "http://uloggd.localhost:3000/",
    "http://u1oggd.localhost:3000/",
    "https://any-app.squareweb.app/",
    "https://blob.squarecloud.dev:8443/",
  ])
    overrideRefused(input, "url_denied");
});

test("anything malformed is invalid, with the entry URL's shape rules", () => {
  for (const input of [
    // Not a string, or not the shape of one.
    "",
    "localhost:5173",
    "//localhost:5173/",
    "http:/localhost:5173/",
    "http:localhost:5173",
    "ws://localhost:5173/",
    "ftp://dev.studio.io/",
    "javascript://localhost/",
    "HTTP://localhost:5173/",
    "Https://dev.studio.io/",
    // Credentials, query, fragment, backslash, %00, whitespace.
    "http://user@localhost:5173/",
    "http://user:pass@localhost:5173/",
    "http://@localhost:5173/",
    "http://localhost:5173/?x=1",
    "http://localhost:5173/#start",
    "http://localhost:5173\\@evil.example/",
    "http://localhost:5173/a\\b",
    "http://localhost:5173/%00",
    "http://localhost:5173/ x",
    " http://localhost:5173/",
    `http://localhost:5173/${String.fromCharCode(0x200b)}`,
    // An unstable parse: case, encoding, dot segments.
    "http://LOCALHOST:5173/",
    "https://Dev.studio.io/",
    "https://dev%2Estudio.io/",
    "http://localhost:5173/a/../b",
    "http://localhost:5173/a/%2e%2e/b",
    // A bad path.
    "http://localhost:5173//index.html",
    "http://localhost:5173/a%2fb",
    `http://localhost:5173/${"a".repeat(256)}`,
    // Ports as the parser would not write them, or out of range.
    "http://localhost:/",
    "http://localhost:0/",
    "http://localhost:05173/",
    "http://localhost:65536/",
    "http://localhost:99999/",
    // Hosts outside LDH, special-use names other than localhost, IDN.
    "https://dev_studio.io/",
    "https://dev.studio.io./",
    "http://localhost.:5173/",
    "http://-x.localhost:5173/",
    "http://a..localhost:5173/",
    `http://${"a".repeat(64)}.localhost:5173/`,
    "https://com/",
    "https://printer.local/",
    "https://svc.internal/",
    "https://nas.lan:8443/",
    "https://router.home.arpa/",
    "https://game.test/",
    "https://game.example/",
    "https://xn--ulggd-9qa.com/",
    "http://xn--80ak6aa92e.localhost:3000/",
    `https://ul${String.fromCharCode(0x00f6)}ggd.com/`,
    // Over 512 characters.
    `https://dev.studio.io/${"x".repeat(600)}`,
  ])
    overrideRefused(input, "url_invalid");
});

test("parseOverrideUrl never throws, whatever it is given", () => {
  for (const input of [
    undefined,
    null,
    42,
    true,
    {},
    [],
    ["http://localhost:5173/"],
    { href: "http://localhost:5173/" },
    new URL("http://localhost:5173/"),
    Symbol("x"),
    () => "http://localhost:5173/",
  ]) {
    const verdict = override(input);
    assert.deepEqual(verdict, { ok: false, reason: "url_invalid" });
  }
  // ARCADE_E2E_ORIGINS plays no part: there is no option for it.
  assert.ok(override("http://arcade-fixture.localhost:3201/game/").ok);
});
