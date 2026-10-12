import assert from "node:assert/strict";
import test from "node:test";
import { cssUrl, escapeCssString } from "@/shared/utils/css-url.ts";

/**
 * The reading half of CSS Syntax 3 "consume a string token", from just after
 * the opening double quote, with the input preprocessing it assumes (CR, CRLF
 * and form feed are newlines, NUL is U+FFFD). It answers what the string
 * holds and what follows its closing quote, or `bad` when a newline ended it
 * early, which is how a browser reads the style attribute these values end
 * up in.
 */
function readCssString(input: string) {
  const text = input.replace(/\r\n|[\r\f]/g, "\n").replace(/\0/g, "�");
  let value = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') return { value, rest: text.slice(index + 1), bad: false };
    if (char === "\n") return { value, rest: text.slice(index), bad: true };
    if (char !== "\\") {
      value += char;
      continue;
    }
    const next = text[index + 1];
    if (next === undefined) break;
    if (next === "\n") {
      index += 1;
      continue;
    }
    const hex = /^[0-9a-fA-F]{1,6}/.exec(text.slice(index + 1));
    if (!hex) {
      value += next;
      index += 1;
      continue;
    }
    const code = Number.parseInt(hex[0], 16);
    value +=
      code === 0 || (code >= 0xd800 && code <= 0xdfff) || code > 0x10ffff
        ? "�"
        : String.fromCodePoint(code);
    index += hex[0].length;
    if (/[ \t\n]/.test(text[index + 1] ?? "")) index += 1;
  }
  return { value, rest: "", bad: false };
}

/** A `url("...")` read the way CSS reads it: what it names, and that nothing follows it. */
function readCssUrl(token: string) {
  assert.ok(token.startsWith('url("'), token);
  const read = readCssString(token.slice(5));
  assert.equal(read.bad, false, `the string ended early in ${token}`);
  assert.equal(read.rest, ")", `something follows the URL in ${token}`);
  return read.value;
}

test("an https URL is drawn as it is", () => {
  const plain =
    "https://media.uloggd.com/layout/0b6a1f3e-1c2d-4e5f-8a9b-0c1d2e3f4a5b/1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d.webp";
  assert.equal(cssUrl(plain), `url("${plain}")`);
  const igdb = "https://images.igdb.com/igdb/image/upload/t_1080p/abc123.jpg";
  assert.equal(cssUrl(igdb), `url("${igdb}")`);
  const query = "https://cdn.imgchest.com/files/e2e-banner.jpg?v=2#top";
  assert.equal(cssUrl(query), `url("${query}")`);
});

test("a path on this site is drawn, and a path that names another host is not", () => {
  assert.equal(cssUrl("/images/banner.webp"), 'url("/images/banner.webp")');
  assert.equal(cssUrl("/a/b.png?x=1#y"), 'url("/a/b.png?x=1#y")');
  assert.equal(cssUrl("//evil.test/x.png"), null);
  assert.equal(cssUrl("/\\evil.test/x.png"), null);
  assert.equal(cssUrl("/\t/evil.test/x.png"), null);
  assert.equal(cssUrl("/\n/evil.test/x.png"), null);
  for (const dotted of [
    "/..//evil.test/x.png",
    "/.//evil.test/x.png",
    "/%2e%2e//evil.test/x.png",
    "/a/..//evil.test/x.png",
  ])
    assert.equal(cssUrl(dotted), null, dotted);
});

test("anything but https or a path draws nothing", () => {
  for (const refused of [
    "javascript:alert(1)",
    "JavaScript:alert(1)",
    " javascript:alert(1)",
    "\fjavascript:alert(1)",
    "data:image/svg+xml,<svg/>",
    "http://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg",
    "ftp://example.test/a.png",
    "images/relative.png",
    "not a url",
    "https://",
    "",
    null,
    undefined,
  ])
    assert.equal(cssUrl(refused), null, JSON.stringify(refused));
});

test("no character in a URL can end the quoted url()", () => {
  // A form feed is a newline to CSS: before, it ended the string and the
  // rest of the URL became declarations of its own.
  const attack =
    "https://images.igdb.com/igdb/image/upload/t_cover_big/a.jpg\f);position:fixed;inset:0;z-index:99;background:url(https://evil.test/x.png";
  const token = cssUrl(attack);
  assert.ok(token);
  assert.doesNotMatch(token, /\f/);
  assert.match(readCssUrl(token), /^https:\/\/images\.igdb\.com\//);

  const controls = [
    "\f",
    "\n",
    "\r",
    "\r\n",
    "\t",
    "\0",
    "\u0001",
    "\u001b",
    "\u001f",
    "\u007f",
    '"',
    "'",
    "\\",
    ")",
    '");x:y;("',
  ];
  for (const char of controls)
    for (const at of [
      `https://media.test/a${char}b.webp`,
      `https://media.test/a.webp?q=${char}`,
      `https://media.test/a.webp#${char}`,
      `/a${char}b.webp`,
      `/a.webp?q=${char}`,
    ]) {
      const token = cssUrl(at);
      assert.ok(token, JSON.stringify(at));
      assert.doesNotMatch(
        token.slice(5, -2),
        /["\u0000-\u001f\u007f]/,
        JSON.stringify(at),
      );
      // What CSS reads is the URL itself, as the URL parser wrote it.
      const parsed = new URL(at, "https://same-site.invalid");
      assert.equal(
        readCssUrl(token),
        at.startsWith("/")
          ? parsed.pathname + parsed.search + parsed.hash
          : parsed.href,
        JSON.stringify(at),
      );
    }
});

test("a backslash the URL parser keeps is escaped for CSS", () => {
  // The query keeps a backslash as it is; CSS would read it as an escape.
  assert.equal(
    cssUrl('https://media.test/a.webp?q=\\"'),
    'url("https://media.test/a.webp?q=\\5c %22")',
  );
  assert.equal(
    readCssUrl(cssUrl('https://media.test/a.webp?q=\\"')!),
    "https://media.test/a.webp?q=\\%22",
  );
});

test("escapeCssString escapes every character that can end or bend a CSS string", () => {
  assert.equal(escapeCssString("\f"), "\\c ");
  assert.equal(escapeCssString("\n"), "\\a ");
  assert.equal(escapeCssString("\r"), "\\d ");
  assert.equal(escapeCssString("\t"), "\\9 ");
  assert.equal(escapeCssString("\0"), "\\0 ");
  assert.equal(escapeCssString("\u007f"), "\\7f ");
  assert.equal(escapeCssString('"'), "\\22 ");
  assert.equal(escapeCssString("\\"), "\\5c ");
  // The space ends the escape, so a hex digit after it stays itself.
  assert.equal(escapeCssString('"a'), "\\22 a");
  assert.equal(escapeCssString("plain text/é"), "plain text/é");

  let every = "";
  for (let code = 0; code <= 0x1f; code += 1)
    every += String.fromCharCode(code);
  every += "\u007f\"\\'a1F)";
  const escaped = escapeCssString(every);
  assert.doesNotMatch(escaped, /["\u0000-\u001f\u007f]/);
  const read = readCssString(`${escaped}"`);
  assert.equal(read.bad, false);
  assert.equal(read.rest, "");
  // NUL is the one character CSS never holds: it reads as U+FFFD.
  assert.equal(read.value, every.replace(/\0/g, "�"));
});
