import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { domainToASCII, domainToUnicode } from "node:url";
import {
  decodePunycode,
  foldConfusables,
  idnLabelVerdict,
} from "@/shared/security/idn.ts";

/**
 * The IDN rules of the Arcade URLs (docs/architecture/arcade.md 3.1): the
 * Punycode decoder against RFC 3492 and Node's own IDNA, the label verdict
 * a game's host must pass before it can be framed, and the confusable fold
 * against the definition the database runs.
 *
 * Words are written as code points or built from them, so the test text
 * itself never holds a look-alike letter a reader could take for Latin; the
 * decoded words are in the comments.
 */

const text = (codes: string) =>
  String.fromCodePoint(...codes.split(" ").map((code) => parseInt(code, 16)));

// RFC 3492 section 5, for the encoder below.
function adapt(delta: number, points: number, first: boolean) {
  let scaled = first ? Math.floor(delta / 700) : delta >> 1;
  scaled += Math.floor(scaled / points);
  let k = 0;
  while (scaled > 455) {
    scaled = Math.floor(scaled / 35);
    k += 36;
  }
  return k + Math.floor((36 * scaled) / (scaled + 38));
}

/**
 * RFC 3492 encoding with the `xn--` prefix and no IDNA mapping at all, to
 * write the labels a browser would never produce: a leading mark, text not
 * in NFC, an invisible letter. Checked against `domainToASCII` below.
 */
function encodeLabel(word: string) {
  const digit = (value: number) =>
    String.fromCharCode(value < 26 ? 97 + value : 22 + value);
  const input = [...word].map((character) => character.codePointAt(0)!);
  const basic = input.filter((code) => code < 0x80);
  let output = String.fromCharCode(...basic);
  if (basic.length > 0) output += "-";
  let n = 128;
  let delta = 0;
  let bias = 72;
  let handled = basic.length;
  while (handled < input.length) {
    const next = Math.min(...input.filter((code) => code >= n));
    delta += (next - n) * (handled + 1);
    n = next;
    for (const code of input) {
      if (code < n) delta++;
      if (code !== n) continue;
      let q = delta;
      for (let k = 36; ; k += 36) {
        const threshold = k <= bias ? 1 : k >= bias + 26 ? 26 : k - bias;
        if (q < threshold) break;
        output += digit(threshold + ((q - threshold) % (36 - threshold)));
        q = Math.floor((q - threshold) / (36 - threshold));
      }
      output += digit(q);
      bias = adapt(delta, handled + 1, handled === basic.length);
      delta = 0;
      handled++;
    }
    delta++;
    n++;
  }
  return `xn--${output}`;
}

/** RFC 3492 section 7.1, (A) to (R): the Punycode and the code points. */
const RFC_3492_SAMPLES: [string, string][] = [
  [
    "egbpdaj6bu4bxfgehfvwxn",
    "644 64a 647 645 627 628 62a 643 644 645 648 634 639 631 628 64a 61f",
  ],
  ["ihqwcrb4cv8a8dqg056pqjye", "4ed6 4eec 4e3a 4ec0 4e48 4e0d 8bf4 4e2d 6587"],
  [
    "ihqwctvzc91f659drss3x8bo0yb",
    "4ed6 5011 7232 4ec0 9ebd 4e0d 8aaa 4e2d 6587",
  ],
  [
    "Proprostnemluvesky-uyb24dma41a",
    "50 72 6f 10d 70 72 6f 73 74 11b 6e 65 6d 6c 75 76 ed 10d 65 73 6b 79",
  ],
  [
    "4dbcagdahymbxekheh6e0a7fei0b",
    "5dc 5de 5d4 5d4 5dd 5e4 5e9 5d5 5d8 5dc 5d0 5de 5d3 5d1 5e8 5d9 5dd 5e2 5d1 5e8 5d9 5ea",
  ],
  [
    "i1baa7eci9glrd9b2ae1bj0hfcgg6iyaf8o0a1dig0cd",
    "92f 939 932 94b 917 939 93f 928 94d 926 940 915 94d 92f 94b 902 928 939 940 902 92c 94b 932 938 915 924 947 939 948 902",
  ],
  [
    "n8jok5ay5dzabd5bym9f0cm5685rrjetr6pdxa",
    "306a 305c 307f 3093 306a 65e5 672c 8a9e 3092 8a71 3057 3066 304f 308c 306a 3044 306e 304b",
  ],
  [
    "989aomsvi5e83db1d2a355cv1e0vak1dwrv93d5xbh15a0dt30a5jpsd879ccm6fea98c",
    "c138 acc4 c758 baa8 b4e0 c0ac b78c b4e4 c774 d55c ad6d c5b4 b97c c774 d574 d55c b2e4 ba74 c5bc b9c8 b098 c88b c744 ae4c",
  ],
  [
    "b1abfaaepdrnnbgefbaDotcwatmq2g4l",
    "43f 43e 447 435 43c 443 436 435 43e 43d 438 43d 435 433 43e 432 43e 440 44f 442 43f 43e 440 443 441 441 43a 438",
  ],
  [
    "PorqunopuedensimplementehablarenEspaol-fmd56a",
    "50 6f 72 71 75 e9 6e 6f 70 75 65 64 65 6e 73 69 6d 70 6c 65 6d 65 6e 74 65 68 61 62 6c 61 72 65 6e 45 73 70 61 f1 6f 6c",
  ],
  [
    "TisaohkhngthchnitingVit-kjcr8268qyxafd2f1b9g",
    "54 1ea1 69 73 61 6f 68 1ecd 6b 68 f4 6e 67 74 68 1ec3 63 68 1ec9 6e f3 69 74 69 1ebf 6e 67 56 69 1ec7 74",
  ],
  ["3B-ww4c5e180e575a65lsy2b", "33 5e74 42 7d44 91d1 516b 5148 751f"],
  [
    "-with-SUPER-MONKEYS-pc58ag80a8qai00g7n9n",
    "5b89 5ba4 5948 7f8e 6075 2d 77 69 74 68 2d 53 55 50 45 52 2d 4d 4f 4e 4b 45 59 53",
  ],
  [
    "Hello-Another-Way--fc4qua05auwb3674vfr0b",
    "48 65 6c 6c 6f 2d 41 6e 6f 74 68 65 72 2d 57 61 79 2d 305d 308c 305e 308c 306e 5834 6240",
  ],
  ["2-u9tlzr9756bt3uc0v", "3072 3068 3064 5c4b 6839 306e 4e0b 32"],
  [
    "MajiKoi5-783gue6qz075azm5e",
    "4d 61 6a 69 3067 4b 6f 69 3059 308b 35 79d2 524d",
  ],
  ["de-jg4avhby1noc0d", "30d1 30d5 30a3 30fc 64 65 30eb 30f3 30d0"],
  ["d9juau41awczczp", "305d 306e 30b9 30d4 30fc 30c9 3067"],
];

test("decodePunycode decodes the RFC 3492 samples", () => {
  for (const [punycode, codes] of RFC_3492_SAMPLES)
    assert.equal(decodePunycode(`xn--${punycode}`), text(codes), punycode);
  // (S) decodes to ASCII only, which no A-label may be.
  assert.equal(decodePunycode("xn---> $1.00 <--"), null);
});

test("decodePunycode answers null to anything that is not an A-label", () => {
  for (const input of [
    "",
    "xn--",
    "xn---",
    "xn--zz", // runs out of digits
    "xn--abc-", // ASCII only
    "xn--99999999999", // overflows
    "xn--99999999999999999999",
    `xn--ab${String.fromCharCode(0xe9)}-x`, // not ASCII
    "bcher-kva", // no prefix
    "game",
    `xn--${"a".repeat(260)}`, // longer than any host
    encodeLabel(String.fromCharCode(0x61, 0xd800)), // a surrogate
  ])
    assert.equal(decodePunycode(input), null, JSON.stringify(input));
  for (const input of [undefined, null, 42, {}, ["xn--p1ai"]])
    assert.equal(decodePunycode(input as unknown as string), null);
  // The prefix in any case, as RFC 3490 allows.
  assert.equal(decodePunycode("XN--p1ai"), text("440 444"));
});

/** Words a game's host could be written in, and the scripts each is in. */
const ACCEPTED: [string, string, string[]][] = [
  // ação
  ["acao", text("61 63 327 61 303 6f").normalize("NFC"), ["Latn"]],
  // bücher
  ["bucher", text("62 fc 63 68 65 72"), ["Latn"]],
  // игра
  ["igra", text("438 433 440 430"), ["Cyrl"]],
  // рф, the Russian top-level domain
  ["rf", text("440 444"), ["Cyrl"]],
  // ελληνικά
  ["ellinika", text("3b5 3bb 3bb 3b7 3bd 3b9 3ba 3ac"), ["Grek"]],
  // 日本語ゲームabc: kanji, katakana (with the prolonged sound mark, which
  // is Hiragana and Katakana) and Latin
  [
    "japanese",
    text("65e5 672c 8a9e 30b2 30fc 30e0 61 62 63"),
    ["Hani", "Kana", "Latn"],
  ],
  // ゲーム: katakana alone, the sound mark counted once
  ["katakana", text("30b2 30fc 30e0"), ["Kana"]],
  // 게임中文: Hangul and Han
  ["korean", text("ac8c c784 4e2d 6587"), ["Hang", "Hani"]],
  // 中文
  ["chinese", text("4e2d 6587"), ["Hani"]],
  // עברית
  ["hebrew", text("5e2 5d1 5e8 5d9 5ea"), ["Hebr"]],
  // खेल१२: Devanagari with its own digits
  ["devanagari", text("916 947 932 967 968"), ["Deva"]],
  // เกม
  ["thai", text("e40 e01 e21"), ["Thai"]],
  // jogo-2 with an accent: Latin with ASCII digits and a hyphen
  ["latin-digits", text("6a f3 67 6f 2d 32"), ["Latn"]],
  // jo--go with an accent: two hyphens past the fourth place
  ["latin-hyphens", text("6a f3 67 2d 2d 6f"), ["Latn"]],
];

test("idnLabelVerdict accepts single scripts and the CJK mixes, as Node writes them", () => {
  for (const [name, word, scripts] of ACCEPTED) {
    const label = domainToASCII(word);
    assert.ok(label.startsWith("xn--"), `${name}: ${label}`);
    assert.deepEqual(
      idnLabelVerdict(label),
      { ok: true, unicode: word, scripts },
      name,
    );
    // The test's encoder writes what Node writes.
    assert.equal(encodeLabel(word), label, name);
  }
  // The examples the database tests use.
  assert.deepEqual(idnLabelVerdict("xn--ao-siap"), {
    ok: true,
    unicode: text("61 e7 e3 6f"),
    scripts: ["Latn"],
  });
});

test("decodePunycode matches node:url on every label Node writes", () => {
  // A fixed pseudo-random walk through several scripts, so the run is the
  // same every time.
  const ranges = [
    [0x61, 0x7a],
    [0xe0, 0xff],
    [0x100, 0x17f],
    [0x3b1, 0x3c9],
    [0x430, 0x44f],
    [0x5d0, 0x5ea],
    [0x905, 0x939],
    [0x3041, 0x3096],
    [0x30a1, 0x30fa],
    [0x4e00, 0x9fff],
    [0xac00, 0xd7a3],
  ];
  let seed = 20261015;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  let compared = 0;
  for (let round = 0; round < 600; round++) {
    const [from, to] = ranges[random(ranges.length)];
    const [mixFrom, mixTo] = ranges[random(ranges.length)];
    let word = "";
    const length = 1 + random(12);
    for (let index = 0; index < length; index++) {
      const [low, high] = random(4) === 0 ? [mixFrom, mixTo] : [from, to];
      word += String.fromCodePoint(low + random(high - low + 1));
    }
    const host = domainToASCII(`${word}.example`);
    if (!host) continue;
    for (const label of host.split(".")) {
      if (!label.startsWith("xn--")) continue;
      assert.equal(decodePunycode(label), domainToUnicode(label), label);
      assert.equal(encodeLabel(decodePunycode(label)!), label, label);
      // Whatever the verdict, an accepted label is what Node writes for it.
      const verdict = idnLabelVerdict(label);
      if (verdict.ok) assert.equal(domainToASCII(verdict.unicode), label);
      compared++;
    }
  }
  assert.ok(compared > 400, `only ${compared} labels compared`);
});

test("idnLabelVerdict refuses mixed scripts, mixed digits and scripts nobody reads", () => {
  for (const [name, word] of [
    // pаypal: a Cyrillic a among Latin letters
    ["latin-cyrillic", text("70 430 79 70 61 6c")],
    // ulοggd: a Greek omicron among Latin letters
    ["latin-greek", text("75 6c 3bf 67 67 64")],
    // Han, katakana and Hangul at once: no single mix holds all three
    ["han-kana-hangul", text("4e2d 30b2 ac8c")],
    // Cyrillic and Greek
    ["cyrillic-greek", text("438 3bb")],
    // Devanagari 1 with an ASCII 2
    ["mixed-digits", text("916 947 932 967 32")],
    // Arabic-Indic 1 with an extended Arabic-Indic 2
    ["arabic-digits", text("639 631 628 64a 661 6f2")],
    // Runic, which UAX 31 excludes
    ["runic", text("16a0 16a2 16a6")],
  ]) {
    const label = encodeLabel(word);
    assert.deepEqual(
      idnLabelVerdict(label),
      { ok: false, reason: "idn_script" },
      `${name}: ${label}`,
    );
  }
});

test("idnLabelVerdict refuses symbols, marks, invisible letters and anything IDNA would rewrite", () => {
  for (const [name, label] of [
    // Not an A-label at all.
    ["ascii", "game"],
    ["empty", "xn--"],
    ["malformed", "xn--zz"],
    ["uppercase prefix", "XN--p1ai"],
    ["uppercase", "xn--Bcher-kva"],
    ["too long", `xn--${"a".repeat(60)}`],
    ["dot", "xn--p1ai.example"],
    // Emoji and symbols.
    ["emoji", encodeLabel(text("1f600 67 61 6d 65"))],
    ["pile of poo", encodeLabel(text("1f4a9"))],
    ["heart", encodeLabel(text("2665 67 61 6d 65"))],
    ["control", encodeLabel(text("80"))],
    // A middle dot and an ideographic full stop, which IDNA reads as a dot.
    ["middle dot", encodeLabel(text("6c b7 6c"))],
    ["full stop", encodeLabel(text("61 3002 62"))],
    // Hyphens where an ASCII label may not have them: first, last, and two
    // in the third and fourth places. Browsers write these (Node does too),
    // so they are what a developer could type.
    ["leading hyphen", domainToASCII(text("2d 61 e7 e3 6f"))],
    ["trailing hyphen", domainToASCII(text("61 e7 e3 6f 2d"))],
    ["hyphens 3 and 4", domainToASCII(text("61 e7 2d 2d 6f"))],
    // Marks: leading, and the same one twice.
    ["leading mark", encodeLabel(text("301 61 62 63"))],
    ["repeated mark", encodeLabel(text("e9 301 78"))],
    ["repeated vowel sign", encodeLabel(text("915 93e 93e"))],
    // Invisible letters: the Hangul filler, a zero-width joiner, a
    // variation selector.
    ["hangul filler", encodeLabel(text("ac8c 3164 c784"))],
    ["joiner", encodeLabel(text("61 200d 62 e9"))],
    ["variation selector", encodeLabel(text("e9 fe0f"))],
    // Not what a browser writes: decomposed (not NFC), uppercase,
    // fullwidth, a compatibility form.
    ["not nfc", encodeLabel(text("75 308 62 65 72"))],
    ["uppercase letter", encodeLabel(text("c4 67 79 70 74 65 6e"))],
    ["fullwidth", encodeLabel(text("ff47 ff41 ff4d ff45 e9"))],
    ["ligature", encodeLabel(text("fb01 e9"))],
  ])
    assert.deepEqual(
      idnLabelVerdict(label),
      { ok: false, reason: "idn_invalid" },
      `${name}: ${label}`,
    );
  for (const input of [undefined, null, 42, {}])
    assert.deepEqual(idnLabelVerdict(input as unknown as string), {
      ok: false,
      reason: "idn_invalid",
    });
});

test("idnLabelVerdict refuses whole-script Latin look-alikes and uloggd", () => {
  for (const [name, word] of [
    // аррӏе: Cyrillic, every letter a Latin look-alike
    ["apple", text("430 440 440 4cf 435")],
    // сосо
    ["coco", text("441 43e 441 43e")],
    // ορο, Greek
    ["opo", text("3bf 3c1 3bf")],
    // Cyrillic with ASCII digits and a hyphen: still all look-alikes
    ["ape-123", text("430 440 435 2d 31 32 33")],
    // ulöggd, ułoggd, úloggd: uloggd once folded
    ["umlaut", text("75 6c f6 67 67 64")],
    ["stroke", text("75 142 6f 67 67 64")],
    ["acute", text("fa 6c 6f 67 67 64")],
    // u1öggd: digits read as the letters they imitate
    ["digits", text("75 31 f6 39 67 64")],
  ]) {
    const label = encodeLabel(word);
    assert.deepEqual(
      idnLabelVerdict(label),
      { ok: false, reason: "idn_confusable" },
      `${name}: ${label}`,
    );
  }
  // A top-level domain is the registry's choice, so .рус and .ком pass as
  // the last label, and only there; uloggd never does.
  for (const label of ["xn--p1acf", "xn--j1aef"]) {
    assert.deepEqual(idnLabelVerdict(label), {
      ok: false,
      reason: "idn_confusable",
    });
    assert.equal(idnLabelVerdict(label, { topLevel: true }).ok, true, label);
  }
  assert.deepEqual(
    idnLabelVerdict(encodeLabel(text("75 6c f6 67 67 64")), { topLevel: true }),
    { ok: false, reason: "idn_confusable" },
  );
  // A Cyrillic word with letters that are not look-alikes is a word.
  assert.equal(idnLabelVerdict(encodeLabel(text("438 433 440 430"))).ok, true);
});

test("idnLabelVerdict and decodePunycode never throw", () => {
  let seed = 7;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789-";
  for (let round = 0; round < 3000; round++) {
    let label = "xn--";
    const length = random(40);
    for (let index = 0; index < length; index++)
      label += alphabet[random(alphabet.length)];
    const decoded = decodePunycode(label);
    assert.ok(decoded === null || typeof decoded === "string");
    const verdict = idnLabelVerdict(label);
    assert.equal(typeof verdict.ok, "boolean");
    if (verdict.ok) assert.equal(verdict.unicode, decoded);
  }
});

/**
 * `private.arcade_fold` as the latest migration that defines it says: the
 * range of marks it drops and the table it translates with, read from the
 * SQL text so a change there that is not made here fails this test.
 */
async function databaseFold() {
  const directory = path.join("db", "migrations");
  const files = (await readdir(directory))
    .filter((name) => name.endsWith(".sql"))
    .sort();
  let body: string | null = null;
  for (const name of files) {
    const sql = await readFile(path.join(directory, name), "utf8");
    const at = sql.lastIndexOf("FUNCTION private.arcade_fold(");
    if (at < 0) continue;
    const start = sql.indexOf("$$", at);
    body = sql.slice(start + 2, sql.indexOf("$$", start + 2));
  }
  assert.ok(body, "no migration defines private.arcade_fold");
  assert.match(body, /normalize\(coalesce\(value, ''\), NFKD\)/);
  assert.match(body, /pg_catalog\.lower\(pg_catalog\.translate\(/);
  const marks = /'\[(.)-(.)\]', '', 'g'\)/su.exec(body);
  assert.ok(marks, "the dropped marks are not one range");
  const strings = [
    ...body
      .slice(marks.index + marks[0].length)
      .matchAll(/'([^']*)'(?:\s*\|\|)?/g),
  ].map((match) => match[1]);
  const [from, ...to] = strings;
  return {
    low: marks[1].codePointAt(0)!,
    high: marks[2].codePointAt(0)!,
    from: [...from],
    to: [...to.join("")],
  };
}

test("foldConfusables folds exactly as private.arcade_fold does", async () => {
  const fold = await databaseFold();
  assert.equal(fold.low, 0x300);
  assert.equal(fold.high, 0x36f);
  assert.equal(fold.from.length, fold.to.length);
  // Every pair of the table, one by one.
  for (const [index, character] of fold.from.entries())
    assert.equal(
      foldConfusables(character),
      fold.to[index],
      `U+${character.codePointAt(0)!.toString(16)}`,
    );
  // And every character of the Basic Multilingual Plane, and the
  // mathematical letters, against the steps the SQL takes: NFKD, the marks
  // dropped, the table, lowercase one code point at a time.
  const table = new Map(
    fold.from.map((character, index) => [character, fold.to[index]]),
  );
  const reference = (value: string) => {
    let out = "";
    for (const character of value.normalize("NFKD")) {
      const code = character.codePointAt(0)!;
      if (code >= fold.low && code <= fold.high) continue;
      out += (table.get(character) ?? character).toLowerCase();
    }
    return out;
  };
  const codes = [
    ...Array.from({ length: 0x10000 }, (_, code) => code).filter(
      (code) => code < 0xd800 || code > 0xdfff,
    ),
    ...Array.from({ length: 0x400 }, (_, index) => 0x1d400 + index),
  ];
  for (const code of codes) {
    const character = String.fromCodePoint(code);
    if (foldConfusables(character) !== reference(character))
      assert.fail(`U+${code.toString(16)} folds differently`);
  }
  // Whole strings: a final capital sigma is lowercased on its own, as
  // PostgreSQL's lower() does, not as the word-final form.
  assert.equal(foldConfusables(text("39f 394 39f 3a3")), text("6f 3b4 6f 3c3"));
  assert.equal(foldConfusables(`${text("55 4c ff2f 47 1d5a6")}D`), "uloggd");
  assert.equal(foldConfusables(""), "");
  // Strings, where the characters around one could change how it is
  // lowercased: capital and small sigmas, the dotted capital I, marks,
  // look-alikes and spaces, in a fixed pseudo-random order.
  const pieces = text(
    "3a3 3c3 3c2 391 3b1 130 49 69 301 308 43e 41e 585 20 2d 61 41 df 1e9e fb01",
  );
  const alphabet = [...pieces];
  let seed = 31;
  const random = (limit: number) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % limit;
  };
  for (let round = 0; round < 2000; round++) {
    let value = "";
    for (let index = 1 + random(10); index > 0; index--)
      value += alphabet[random(alphabet.length)];
    assert.equal(
      foldConfusables(value),
      reference(value),
      JSON.stringify(value),
    );
  }
});

test("foldConfusables stays linear on long text", () => {
  // U+FDFA is the longest NFKD expansion, eighteen characters.
  const long = text("fdfa").repeat(64 * 1024);
  const started = performance.now();
  const folded = foldConfusables(long);
  const elapsed = performance.now() - started;
  assert.equal(folded.length, 18 * 64 * 1024);
  assert.ok(elapsed < 2_500, `took ${Math.round(elapsed)} ms`);
});
