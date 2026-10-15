import assert from "node:assert/strict";
import { test } from "node:test";
import { PUBLIC_SUFFIX_LIST_DATE } from "@/server/net/public-suffix-data.ts";
import { registrableDomain } from "@/server/net/registrable-domain.ts";

/**
 * What one owner controls under a host. Too narrow an answer only misses a
 * sibling host; too wide would put strangers under one ban or deny pattern
 * (`*.github.io`), so every doubtful input answers null.
 */

// A small list in the vendored form: A-labels, one per line. `рф` is
// `xn--p1ai`, `公司.cn` is `xn--55qx5d.cn`; `0.bg` has a numeric label.
const RULES = [
  "com",
  "uk",
  "co.uk",
  "*.ck",
  "!www.ck",
  "jp",
  "*.kobe.jp",
  "!city.kobe.jp",
  "io",
  "github.io",
  "xn--p1ai",
  "cn",
  "xn--55qx5d.cn",
  "bg",
  "0.bg",
].join("\n");

const check = (host: string, expected: string | null) =>
  assert.equal(registrableDomain(host, RULES), expected, host);

test("a normal rule: the suffix plus one label", () => {
  check("example.com", "example.com");
  check("www.example.com", "example.com");
  check("a.b.c.example.com", "example.com");
  check("example.co.uk", "example.co.uk");
  check("games.example.co.uk", "example.co.uk");
  check("example.uk", "example.uk");
});

test("a public suffix is not a registrable domain", () => {
  for (const host of ["com", "uk", "co.uk", "io", "github.io", "jp", "cn"])
    check(host, null);
});

test("a wildcard makes every label below it a suffix", () => {
  check("ck", null);
  check("test.ck", null);
  check("b.test.ck", "b.test.ck");
  check("a.b.test.ck", "b.test.ck");
  // As in the list: `*.kobe.jp` without `kobe.jp`, which `jp` leaves
  // registrable.
  check("kobe.jp", "kobe.jp");
  check("c.kobe.jp", null);
  check("b.c.kobe.jp", "b.c.kobe.jp");
  check("a.b.c.kobe.jp", "b.c.kobe.jp");
});

test("an exception prevails over the wildcard above it", () => {
  check("www.ck", "www.ck");
  check("www.www.ck", "www.ck");
  check("city.kobe.jp", "city.kobe.jp");
  check("www.city.kobe.jp", "city.kobe.jp");
});

test("a private suffix separates its owners from each other", () => {
  check("me.github.io", "me.github.io");
  check("games.me.github.io", "me.github.io");
  check("example.io", "example.io");
});

test("without a matching rule the last label is the suffix", () => {
  check("example.example", "example.example");
  check("a.b.example.example", "example.example");
  check("example", null);
  check("localhost", null);
});

test("IDN: Unicode and A-labels give the same A-label answer", () => {
  check("пример.рф", "xn--e1afmkfd.xn--p1ai");
  check("www.пример.рф", "xn--e1afmkfd.xn--p1ai");
  check("xn--e1afmkfd.xn--p1ai", "xn--e1afmkfd.xn--p1ai");
  check("рф", null);
  check("xn--p1ai", null);
  check("食狮.公司.cn", "xn--85x722f.xn--55qx5d.cn");
  check("www.xn--85x722f.xn--55qx5d.cn", "xn--85x722f.xn--55qx5d.cn");
  check("公司.cn", null);
  check("ação.com", "xn--ao-siap.com");
});

test("a numeric label in a rule is a label, not an address", () => {
  check("0.bg", null);
  check("games.0.bg", "games.0.bg");
});

test("case and the root dot are read as a URL reads them", () => {
  check("WWW.Example.COM", "example.com");
  check("www.example.com.", "example.com");
  check("Example.CO.UK.", "example.co.uk");
});

test("IP addresses have no registrable domain", () => {
  for (const host of [
    "127.0.0.1",
    "8.8.8.8",
    "8.8.8.8.",
    "0x7f.1",
    "2130706433",
    "::1",
    "[::1]",
    "2001:db8::1",
    "[2001:db8::1]",
    "::ffff:127.0.0.1",
  ])
    check(host, null);
});

test("anything that is not a host name answers null", () => {
  for (const host of [
    "",
    ".",
    "..",
    ".example.com",
    "example..com",
    "example.com..",
    "exa mple.com",
    "ex%61mple.com",
    "http://example.com",
    "example.com/path",
    "example.com?query",
    "example.com#fragment",
    "example.com\\games",
    "games\t.example.com",
    "user@example.com",
    "example.com:443",
    "example.com\uff0fpath",
    "example.123",
    "a".repeat(64) + ".com",
    `${"a.".repeat(126)}example.com`,
    "x".repeat(2000),
  ])
    check(host, null);
});

test("the domain itself must be LDH; the labels below it need not", () => {
  check("_dmarc.example.com", "example.com");
  check("my_site.example.com", "example.com");
  check("my_site.com", null);
  check("-games.com", null);
  check("games-.com", null);
  check("b.my_site.ck", null);
});

test("an empty list answers null, so callers keep exact hosts", () => {
  assert.equal(registrableDomain("www.example.com", ""), null);
  assert.equal(registrableDomain("www.example.com", "\n// comment\n"), null);
});

test("rules are read as lines whatever their line endings", () => {
  assert.equal(
    registrableDomain("www.example.co.uk", "uk\r\nco.uk\r\n"),
    "example.co.uk",
  );
});

test("the vendored list, or the placeholder that answers null", () => {
  if (PUBLIC_SUFFIX_LIST_DATE === null) {
    for (const host of ["www.example.com", "me.github.io", "example.co.uk"])
      assert.equal(registrableDomain(host), null, host);
    return;
  }
  // Long-standing rules of both sections, worded after the list's own test
  // cases; the wildcard and exception pairs have not changed in years.
  const cases: [string, string | null][] = [
    ["COM", null],
    ["example.COM", "example.com"],
    ["WwW.example.COM", "example.com"],
    ["example.example", "example.example"],
    ["b.example.example", "example.example"],
    ["biz", null],
    ["a.b.domain.biz", "domain.biz"],
    ["uk", null],
    ["co.uk", null],
    ["www.example.co.uk", "example.co.uk"],
    ["test.ac", "test.ac"],
    ["jp", null],
    ["www.test.jp", "test.jp"],
    ["ac.jp", null],
    ["www.test.ac.jp", "test.ac.jp"],
    ["c.kobe.jp", null],
    ["a.b.c.kobe.jp", "b.c.kobe.jp"],
    ["www.city.kobe.jp", "city.kobe.jp"],
    ["ck", null],
    ["test.ck", null],
    ["a.b.test.ck", "b.test.ck"],
    ["www.www.ck", "www.ck"],
    ["us", null],
    ["www.test.ak.us", "test.ak.us"],
    ["k12.ak.us", null],
    ["www.test.k12.ak.us", "test.k12.ak.us"],
    ["github.io", null],
    ["www.me.github.io", "me.github.io"],
    ["公司.cn", null],
    ["www.食狮.公司.cn", "xn--85x722f.xn--55qx5d.cn"],
    ["shishi.xn--fiqs8s", "shishi.xn--fiqs8s"],
    ["中国", null],
    ["www.食狮.中国", "xn--85x722f.xn--fiqs8s"],
    ["127.0.0.1", null],
  ];
  for (const [host, expected] of cases)
    assert.equal(registrableDomain(host), expected, host);
});
