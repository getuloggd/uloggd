import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import {
  IGDB_OFFICIAL_WEBSITE_TYPE,
  MAX_WEBSITES_PER_GAME,
  MAX_WEBSITE_URL_BYTES,
  isOfficialWebsiteTypeName,
  websiteRows,
} from "@/integrations/igdb/catalog-websites";

/**
 * What the catalogue makes of a game's IGDB websites. The rows are keyed by
 * address, and the Arcade decides whether a site is a game's official one
 * from them, so every rule here is about two links being one website or a
 * link not being a website at all.
 */

const urlsOf = (websites: unknown[]) =>
  websiteRows({ websites }).map((row) => row.url);

test("a policy 4 entry keeps its id, type and trust", () => {
  const document: CatalogDocument = {
    id: 1,
    name: "Game",
    slug: "game",
    websites: [
      { id: 10, type: 1, trusted: true, url: "https://game.example.com/" },
      { id: 11, type: 13, trusted: false, url: "https://store.example/app/1" },
    ],
  };
  assert.deepEqual(websiteRows(document), [
    {
      url: "https://game.example.com/",
      host: "game.example.com",
      igdbWebsiteId: 10,
      type: IGDB_OFFICIAL_WEBSITE_TYPE,
      trusted: true,
    },
    {
      url: "https://store.example/app/1",
      host: "store.example",
      igdbWebsiteId: 11,
      type: 13,
      trusted: false,
    },
  ]);
});

test("a document stored before policy 4 has no type and no trust", () => {
  assert.deepEqual(
    websiteRows({ websites: [{ id: 7, url: "https://game.example.com" }] }),
    [
      {
        url: "https://game.example.com/",
        host: "game.example.com",
        igdbWebsiteId: 7,
        type: null,
        trusted: null,
      },
    ],
  );
});

test("the type is read as an id or as an expanded { id }", () => {
  const types = websiteRows({
    websites: [
      { id: 1, type: 1, url: "https://a.example/" },
      { id: 2, type: { id: 13, type: "Steam" }, url: "https://b.example/" },
      { id: 3, type: "1", url: "https://c.example/" },
      { id: 4, type: -1, url: "https://d.example/" },
      { id: 5, type: 1.5, url: "https://e.example/" },
      { id: 6, type: { type: "Official Website" }, url: "https://f.example/" },
      { id: 7, type: null, url: "https://g.example/" },
      { id: 8, type: 0, url: "https://h.example/" },
    ],
  }).map((row) => row.type);
  assert.deepEqual(types, [1, 13, null, null, null, null, null, 0]);
});

test("a type past the integer column is unknown rather than a failed batch", () => {
  const types = websiteRows({
    websites: [
      { id: 1, type: 2_147_483_647, url: "https://a.example/" },
      { id: 2, type: 2_147_483_648, url: "https://b.example/" },
      { id: 3, type: 3_000_000_000, url: "https://c.example/" },
      { id: 4, type: { id: 3_000_000_000 }, url: "https://d.example/" },
      { id: 5, type: Number.MAX_SAFE_INTEGER, url: "https://e.example/" },
      { id: 6, type: 2 ** 53, url: "https://f.example/" },
    ],
  }).map((row) => row.type);
  assert.deepEqual(types, [2_147_483_647, null, null, null, null, null]);
});

test("a website id is kept up to the largest safe integer, as its bigint column holds", () => {
  const ids = websiteRows({
    websites: [
      { id: 2_147_483_648, url: "https://a.example/" },
      { id: Number.MAX_SAFE_INTEGER, url: "https://b.example/" },
      { id: 2 ** 53, url: "https://c.example/" },
    ],
  }).map((row) => [row.url, row.igdbWebsiteId]);
  assert.deepEqual(ids, [
    ["https://a.example/", 2_147_483_648],
    ["https://b.example/", Number.MAX_SAFE_INTEGER],
    ["https://c.example/", null],
  ]);
});

test("trust is a boolean or unknown, and an id is a positive integer or unknown", () => {
  const rows = websiteRows({
    websites: [
      { id: 0, trusted: "yes", url: "https://a.example/" },
      { id: "4", trusted: 1, url: "https://b.example/" },
      { id: 9.5, url: "https://c.example/" },
    ],
  });
  assert.deepEqual(
    rows.map((row) => [row.igdbWebsiteId, row.trusted]),
    [
      [null, null],
      [null, null],
      [null, null],
    ],
  );
});

test("entries without an address are skipped", () => {
  assert.deepEqual(
    urlsOf([
      42,
      null,
      "https://bare-string.example/",
      { id: 1 },
      { id: 2, url: null },
      { id: 3, url: "" },
      { id: 4, url: "   " },
      { id: 5, url: 42 },
      { id: 6, url: "https://kept.example/" },
    ]),
    ["https://kept.example/"],
  );
  assert.deepEqual(websiteRows({}), []);
  assert.deepEqual(websiteRows({ websites: "https://a.example/" }), []);
  assert.deepEqual(websiteRows({ websites: [] }), []);
});

test("only http and https addresses the URL parser accepts are kept", () => {
  assert.deepEqual(
    urlsOf([
      { url: "ftp://files.example/" },
      { url: "javascript:alert(1)" },
      { url: "mailto:team@game.example" },
      { url: "steam://run/1" },
      { url: "data:text/html,hi" },
      { url: "www.game.example" },
      { url: "/relative/path" },
      { url: "https://exa mple.com/" },
      { url: "https://game.example:99999/" },
      { url: "http://game.example/" },
      { url: "HTTPS://Other.Example/Path" },
    ]),
    ["http://game.example/", "https://other.example/Path"],
  );
});

test("an address with credentials in it is dropped", () => {
  assert.deepEqual(
    urlsOf([
      { url: "https://user:pass@game.example/" },
      { url: "https://user@game.example/" },
      { url: "https://:pass@game.example/" },
      // The classic disguise: the real host is the one after the @.
      { url: "https://official.example@elsewhere.example/" },
    ]),
    [],
  );
});

test("IP addresses and hosts no domain could be are dropped", () => {
  assert.deepEqual(
    urlsOf([
      { url: "http://192.168.0.1/" },
      { url: "http://8.8.8.8./" },
      { url: "http://0x7f.1/" },
      { url: "http://2130706433/" },
      { url: "http://1.2.3/" },
      { url: "http://[::1]/" },
      { url: "http://[2001:db8::1]:8080/" },
      { url: "http://./" },
      { url: "http://../" },
      { url: "https://a..b.example/" },
      { url: "https://.game.example/" },
      { url: "https://a*b.example/" },
      { url: `https://${"a".repeat(64)}.example/` },
      { url: `https://${Array(64).fill("abc").join(".")}/` },
    ]),
    [],
  );
});

test("the host is lowercase ASCII without its root dot, and the URL agrees", () => {
  const [row] = websiteRows({
    websites: [{ url: "https://Game.EXAMPLE.com./Path?Q=1#Top" }],
  });
  assert.equal(row.host, "game.example.com");
  assert.equal(row.url, "https://game.example.com/Path?Q=1#Top");
});

test("an internationalised host is stored as punycode", () => {
  const [row] = websiteRows({ websites: [{ url: "https://Bücher.example/" }] });
  assert.equal(row.host, "xn--bcher-kva.example");
  assert.equal(row.url, "https://xn--bcher-kva.example/");
  assert.match(row.host, /^[a-z0-9_.-]{1,253}$/);
});

test("an address over 2048 bytes once serialised is dropped", () => {
  const base = "https://game.example/";
  const exact = base + "a".repeat(MAX_WEBSITE_URL_BYTES - base.length);
  assert.equal(Buffer.byteLength(exact), MAX_WEBSITE_URL_BYTES);
  assert.deepEqual(urlsOf([{ url: exact }]), [exact]);
  assert.deepEqual(urlsOf([{ url: exact + "a" }]), []);
  // 700 characters of text, 4200 bytes once each é is percent-encoded.
  assert.deepEqual(urlsOf([{ url: base + "é".repeat(700) }]), []);
});

test("spellings of one address are one row, and the oldest entry speaks for it", () => {
  const spellings = [
    { id: 30, type: 1, trusted: false, url: "https://GAME.example./" },
    { id: 12, type: 13, trusted: true, url: "https://game.example" },
    { url: "https://game.example:443/" },
    { id: 20, type: 1, url: "  https://game.example/  " },
  ];
  const expected = [
    {
      url: "https://game.example/",
      host: "game.example",
      igdbWebsiteId: 12,
      type: 13,
      trusted: true,
    },
  ];
  assert.deepEqual(websiteRows({ websites: spellings }), expected);
  // IGDB's order does not change the answer.
  assert.deepEqual(
    websiteRows({ websites: [...spellings].reverse() }),
    expected,
  );
  // A path, query or scheme difference is a different address.
  assert.equal(
    urlsOf([
      { url: "https://game.example/" },
      { url: "http://game.example/" },
      { url: "https://game.example/en" },
      { url: "https://game.example/?a=1" },
    ]).length,
    4,
  );
});

test("a game keeps at most 50 websites, the oldest entries", () => {
  const websites: { id?: number; url: string }[] = Array.from(
    { length: 60 },
    (_, index) => ({
      id: 60 - index,
      url: `https://site-${60 - index}.example/`,
    }),
  );
  websites.push({ url: "https://no-id.example/" });
  const rows = websiteRows({ websites });
  assert.equal(rows.length, MAX_WEBSITES_PER_GAME);
  assert.deepEqual(
    rows.map((row) => row.igdbWebsiteId),
    Array.from({ length: 50 }, (_, index) => index + 1),
  );
});

test("the order is by IGDB id, entries without one last, then by address", () => {
  assert.deepEqual(
    urlsOf([
      { url: "https://b.example/" },
      { id: 9, url: "https://z.example/" },
      { url: "https://a.example/" },
      { id: 3, url: "https://y.example/" },
    ]),
    [
      "https://y.example/",
      "https://z.example/",
      "https://a.example/",
      "https://b.example/",
    ],
  );
});

test("only the folded label 'official website' names the official type", () => {
  for (const name of [
    "Official Website",
    "official website",
    "  OFFICIAL   WEBSITE ",
    "Official Website",
    "Ｏｆｆｉｃｉａｌ Website",
  ])
    assert.equal(isOfficialWebsiteTypeName(name), true, name);
  for (const name of [
    "Official",
    "Website",
    "Official Site",
    "Unofficial Website",
    "Official Website (archived)",
    "Official-Website",
    "OfficialWebsite",
    "Steam",
    "",
    null,
    undefined,
    1,
    { type: "Official Website" },
  ])
    assert.equal(isOfficialWebsiteTypeName(name), false, String(name));
});

test("the normaliser is pure: types are all it imports", async () => {
  const source = await readFile(
    "src/integrations/igdb/catalog-websites.ts",
    "utf8",
  );
  assert.doesNotMatch(source, /^\s*import\s+(?!type\b)/m);
  assert.doesNotMatch(
    source,
    /igdb\/transport|\.\/transport|shared-request-gate|igdb-gate|api\.igdb\.com/,
  );
});
