/**
 * Internationalised domain names, read the way the Arcade URL rules need
 * them (docs/architecture/arcade.md 3.1): an `xn--` label decoded, the
 * verdict on whether a game may be framed under it, and the confusable fold
 * the database uses to see "uloggd" in disguise.
 *
 * Pure and dependency free: the URL rules, the CSP builder (which
 * `next.config.ts` loads through Next's config transpiler, relative imports
 * only) and the browser all import it. The only platform piece it uses is
 * the WHATWG `URL`, the same IDNA mapping every browser applies, so a label
 * passes only when a browser would write the very same A-label for what it
 * decodes to.
 *
 * Hosts are always shown in ASCII. Decoding is for the rules, and for the
 * one staff view that sets the decoded form beside the `xn--` one.
 */

const ACE_PREFIX = "xn--";

// RFC 3492, section 5.
const BASE = 36;
const T_MIN = 1;
const T_MAX = 26;
const SKEW = 38;
const DAMP = 700;
const INITIAL_BIAS = 72;
const INITIAL_N = 128;
const MAX_INT = 0x7fffffff;
/** Longer than a whole host can be, so not a label anyone needs decoded. */
const MAX_INPUT = 253;
/** A DNS label, in its ASCII form. */
const LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function adapt(delta: number, points: number, first: boolean) {
  let scaled = first ? Math.floor(delta / DAMP) : delta >> 1;
  scaled += Math.floor(scaled / points);
  let k = 0;
  while (scaled > ((BASE - T_MIN) * T_MAX) >> 1) {
    scaled = Math.floor(scaled / (BASE - T_MIN));
    k += BASE;
  }
  return k + Math.floor(((BASE - T_MIN + 1) * scaled) / (scaled + SKEW));
}

/** A Punycode digit's value: a-z (any case) are 0 to 25, 0-9 are 26 to 35. */
function digitValue(code: number) {
  if (code >= 48 && code <= 57) return code - 22;
  if (code >= 65 && code <= 90) return code - 65;
  if (code >= 97 && code <= 122) return code - 97;
  return -1;
}

/**
 * The Unicode text an `xn--` label stands for (RFC 3492 decoding), or null
 * when it is not one: no `xn--` prefix, a character outside ASCII, a digit
 * Punycode does not have, an overflow, a surrogate or a code point past
 * U+10FFFF, or a result that is all ASCII, which no A-label may be. The
 * case-flag annotations RFC 3492 allows are ignored, as browsers do.
 *
 * Decoding alone proves nothing about the label: `idnLabelVerdict` is what
 * says whether one may be used.
 */
export function decodePunycode(label: string): string | null {
  if (typeof label !== "string" || label.length > MAX_INPUT) return null;
  if (label.slice(0, ACE_PREFIX.length).toLowerCase() !== ACE_PREFIX)
    return null;
  const input = label.slice(ACE_PREFIX.length);
  for (let index = 0; index < input.length; index++)
    if (input.charCodeAt(index) > 0x7f) return null;

  // Everything before the last delimiter is copied as it is; when there is
  // nothing before it, the delimiter is a digit like any other (and fails).
  const delimiter = input.lastIndexOf("-");
  const output: number[] = [];
  for (let index = 0; index < delimiter; index++)
    output.push(input.charCodeAt(index));

  let n = INITIAL_N;
  let bias = INITIAL_BIAS;
  let i = 0;
  for (let index = delimiter > 0 ? delimiter + 1 : 0; index < input.length;) {
    const previous = i;
    let weight = 1;
    for (let k = BASE; ; k += BASE) {
      if (index >= input.length) return null;
      const digit = digitValue(input.charCodeAt(index++));
      if (digit < 0) return null;
      if (digit > Math.floor((MAX_INT - i) / weight)) return null;
      i += digit * weight;
      const threshold =
        k <= bias ? T_MIN : k >= bias + T_MAX ? T_MAX : k - bias;
      if (digit < threshold) break;
      if (weight > Math.floor(MAX_INT / (BASE - threshold))) return null;
      weight *= BASE - threshold;
    }
    const length = output.length + 1;
    bias = adapt(i - previous, length, previous === 0);
    if (Math.floor(i / length) > MAX_INT - n) return null;
    n += Math.floor(i / length);
    i %= length;
    if (n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return null;
    output.splice(i, 0, n);
    i++;
  }
  if (output.every((code) => code < 0x80)) return null;
  return String.fromCodePoint(...output);
}

/**
 * The Cyrillic, Greek and Armenian letters (and a few Latin ones) that pass
 * for plain Latin letters, and what they pass for. Copied from
 * `private.arcade_fold` (db/migrations/0127_arcade.sql): the same pairs in
 * the same order, so the database and this module read a name the same way.
 * A change here is a change there, in a migration.
 */
const FOLD_FROM =
  "АаВвЕеІіЈј" +
  "КкМмНнОоРр" +
  "СсТтУуХхЅѕ" +
  "ԁԛԚӀӏɡıɩǀł" +
  "ŁøØđĐΑαΒΕε" +
  "ΙιΚκΝνΟοΡρ" +
  "ΤτΥυΧχօսՍց";
const FOLD_TO =
  "aabbeeiijjkkmmhhooppccttyyxxssdqqllgiillloodd" + "aabeeiikknvooppttyuxxouug";

const FOLD_PAIRS = new Map(
  [...FOLD_FROM].map((character, index) => [character, FOLD_TO[index]]),
);
const FOLD_LETTERS = new RegExp(
  `[${[...FOLD_FROM].map((character) => `\\u{${character.codePointAt(0)!.toString(16)}}`).join("")}]`,
  "gu",
);
const DIACRITICS = /[\u0300-\u036f]/g;
const CAPITAL_SIGMA = /\u03a3/g;

/**
 * Text folded for comparison, as `private.arcade_fold` folds it:
 * compatibility-decomposed (NFKD), the combining diacritics of U+0300 to
 * U+036F dropped, the look-alike letters above mapped to the Latin ones they
 * imitate, then lowercased. Each step is one native pass, so a page folds
 * in time linear in its decomposed length.
 *
 * PostgreSQL's `lower` takes one code point at a time, so a final capital
 * sigma becomes σ and not the ς a whole-string `toLowerCase` would choose.
 * Final sigma is the only mapping of the default lowercasing that depends
 * on the characters around it, so turning every capital sigma into σ first
 * makes the whole-string call read like the one-at-a-time one.
 */
export function foldConfusables(text: string): string {
  return text
    .normalize("NFKD")
    .replace(DIACRITICS, "")
    .replace(FOLD_LETTERS, (character) => FOLD_PAIRS.get(character)!)
    .replace(CAPITAL_SIGMA, "σ")
    .toLowerCase();
}

const SKELETON_SWAPS: Readonly<Record<string, string>> = {
  "0": "o",
  "1": "l",
  i: "l",
  "|": "l",
  "9": "g",
  q: "g",
};

/**
 * Whether folded text names uloggd, as `private.arcade_names_uloggd` reads
 * it (`private.arcade_skeleton`): 0 as o, 1, i and | as l, 9 and q as g,
 * then everything but letters and digits dropped.
 */
function foldedNamesUloggd(folded: string) {
  return folded
    .replace(/[01i|9q]/g, (character) => SKELETON_SWAPS[character])
    .replace(/[^a-z0-9]/g, "")
    .includes("uloggd");
}

/**
 * The scripts UAX #31 recommends for identifiers (Table 5), less Common and
 * Inherited, which every script shares. A label in any other script is
 * refused: those are the scripts nobody reads, or reads only as a look-alike.
 */
const RECOMMENDED_SCRIPTS = [
  "Arab",
  "Armn",
  "Beng",
  "Bopo",
  "Cyrl",
  "Deva",
  "Ethi",
  "Geor",
  "Grek",
  "Gujr",
  "Guru",
  "Hang",
  "Hani",
  "Hebr",
  "Hira",
  "Kana",
  "Khmr",
  "Knda",
  "Laoo",
  "Latn",
  "Mlym",
  "Mymr",
  "Orya",
  "Sinh",
  "Taml",
  "Telu",
  "Thaa",
  "Thai",
  "Tibt",
] as const;

/**
 * The mixes of UTS #39's Highly Restrictive level: Latin with the scripts
 * Japanese, Chinese and Korean are written in together.
 */
const SCRIPT_MIXES: readonly (readonly string[])[] = [
  ["Latn", "Hani", "Hira", "Kana"],
  ["Latn", "Hani", "Bopo"],
  ["Latn", "Hani", "Hang"],
];

/**
 * UTS #39's augmented script sets: a Han character is also Japanese, Korean
 * and Han-with-Bopomofo, kana are Japanese, Hangul is Korean, Bopomofo is
 * Han-with-Bopomofo. So 日本語 with ゲーム reads as one script, Japanese.
 */
const AUGMENTED: Readonly<Record<string, readonly string[]>> = {
  Hani: ["Hanb", "Jpan", "Kore"],
  Hira: ["Jpan"],
  Kana: ["Jpan"],
  Hang: ["Kore"],
  Bopo: ["Hanb"],
};

let scriptTests: { script: string; test: RegExp }[] | null = null;

function scriptPatterns() {
  scriptTests ??= RECOMMENDED_SCRIPTS.map((script) => ({
    script,
    test: new RegExp(`^\\p{scx=${script}}$`, "u"),
  }));
  return scriptTests;
}

const SHARED_SCRIPT = /^[\p{scx=Zyyy}\p{scx=Zinh}]$/u;
const ALLOWED_CHARACTER = /^[\p{L}\p{M}\p{Nd}-]$/u;
const INVISIBLE = /^\p{Default_Ignorable_Code_Point}$/u;
const MARK = /^\p{M}$/u;
const DECIMAL = /^\p{Nd}$/u;

/**
 * The zero of the decimal system a digit belongs to. Unicode keeps every
 * decimal system as ten consecutive code points from 0 to 9, so a run of
 * them starts at a zero and the digit's place in the run is its value.
 */
function decimalZero(code: number) {
  let start = code;
  while (
    code - start < 60 &&
    start > 0 &&
    DECIMAL.test(String.fromCodePoint(start - 1))
  )
    start--;
  return code - ((code - start) % 10);
}

/** Why a label is refused. */
export type IdnRefusal = "idn_invalid" | "idn_script" | "idn_confusable";

export type IdnVerdict =
  | {
      ok: true;
      /** The label as Unicode: for the rules and the staff view only. */
      unicode: string;
      /** The scripts its letters are written in, as ISO 15924 codes, sorted. */
      scripts: string[];
    }
  | { ok: false; reason: IdnRefusal };

/**
 * Whether an `xn--` label may name a host a game is framed on, and if so
 * what it decodes to. Every rule is about the label as a reader sees it:
 *
 * - `idn_invalid`: not a lowercase LDH `xn--` label; does not decode; the
 *   browser would write a different A-label for what it decodes to (not
 *   NFC, uppercase, a character IDNA maps or refuses); decodes to ASCII
 *   only; holds anything but letters, combining marks, decimal digits and
 *   the hyphen (no emoji, symbols, punctuation or invisible characters);
 *   starts or ends with a hyphen, or has two in its third and fourth
 *   places; starts with a mark or repeats one.
 * - `idn_script`: digits from more than one decimal system; a script UAX #31
 *   does not recommend; more than one script, unless it is Latin with Han
 *   and kana, Han and Bopomofo, or Han and Hangul (UTS #39, Highly
 *   Restrictive, with Script_Extensions).
 * - `idn_confusable`: written in one script other than Latin but every
 *   letter of it passes for Latin (`аррӏе` in Cyrillic), or it reads as
 *   uloggd once folded.
 *
 * `topLevel` is for the last label of a host. A top-level domain is chosen
 * by its registry, not by whoever registers under it, and several are
 * Cyrillic words made only of Latin look-alikes (`.рус`, `.ком`), so the
 * whole-script rule does not apply to it; every other rule does.
 */
export function idnLabelVerdict(
  aLabel: string,
  options: { topLevel?: boolean } = {},
): IdnVerdict {
  if (
    typeof aLabel !== "string" ||
    !aLabel.startsWith(ACE_PREFIX) ||
    !LABEL.test(aLabel)
  )
    return { ok: false, reason: "idn_invalid" };
  const unicode = decodePunycode(aLabel);
  if (unicode === null) return { ok: false, reason: "idn_invalid" };

  const characters = [...unicode];
  for (const character of characters)
    if (!ALLOWED_CHARACTER.test(character) || INVISIBLE.test(character))
      return { ok: false, reason: "idn_invalid" };
  // The hyphen rules of an ASCII label hold for the Unicode one as well
  // (RFC 5891 4.2.3.1). Browsers skip them, so the comparison below would
  // let `-jogo` through.
  if (
    characters[0] === "-" ||
    characters[characters.length - 1] === "-" ||
    (characters[2] === "-" && characters[3] === "-")
  )
    return { ok: false, reason: "idn_invalid" };
  if (MARK.test(characters[0])) return { ok: false, reason: "idn_invalid" };
  const decomposed = [...unicode.normalize("NFD")];
  for (let index = 1; index < decomposed.length; index++)
    if (
      decomposed[index] === decomposed[index - 1] &&
      MARK.test(decomposed[index])
    )
      return { ok: false, reason: "idn_invalid" };

  // Digits before the browser's reading: in a right-to-left label two digit
  // systems also break IDNA's bidi rule, and the reader is better told why.
  let zero: number | null = null;
  for (const character of characters) {
    if (!DECIMAL.test(character)) continue;
    const own = decimalZero(character.codePointAt(0)!);
    if (zero !== null && own !== zero)
      return { ok: false, reason: "idn_script" };
    zero = own;
  }

  // What a browser would make of the Unicode form must be this very label.
  // That one comparison refuses every label IDNA maps (case, width,
  // compatibility forms, anything not NFC) or disallows.
  try {
    if (new URL(`https://${unicode}.invalid/`).hostname !== `${aLabel}.invalid`)
      return { ok: false, reason: "idn_invalid" };
  } catch {
    return { ok: false, reason: "idn_invalid" };
  }

  // Each character's scripts among the recommended ones. Common and
  // Inherited characters (digits, the hyphen, most marks) fit any script.
  const perCharacter: Set<string>[] = [];
  for (const character of characters) {
    const scripts = new Set<string>();
    for (const { script, test } of scriptPatterns())
      if (test.test(character)) scripts.add(script);
    if (scripts.size === 0) {
      if (SHARED_SCRIPT.test(character)) continue;
      return { ok: false, reason: "idn_script" };
    }
    perCharacter.push(scripts);
  }
  // The scripts the label is written in: those of characters that belong to
  // one, then a shared character's (the prolonged sound mark is Hiragana and
  // Katakana) only when none of its scripts is already there.
  const used = new Set<string>();
  for (const scripts of perCharacter)
    if (scripts.size === 1) for (const script of scripts) used.add(script);
  for (const scripts of perCharacter)
    if (![...scripts].some((script) => used.has(script)))
      for (const script of scripts) used.add(script);
  // One script when some script, augmented, is every character's.
  const augmented = perCharacter.map((scripts) => {
    const set = new Set(scripts);
    for (const script of scripts)
      for (const extra of AUGMENTED[script] ?? []) set.add(extra);
    return set;
  });
  const singleScript =
    augmented.length === 0 ||
    [...augmented[0]].some((script) =>
      augmented.every((set) => set.has(script)),
    );
  if (
    !singleScript &&
    !SCRIPT_MIXES.some((mix) =>
      perCharacter.every((scripts) =>
        mix.some((script) => scripts.has(script)),
      ),
    )
  )
    return { ok: false, reason: "idn_script" };

  const folded = foldConfusables(unicode);
  if (
    !options.topLevel &&
    singleScript &&
    !used.has("Latn") &&
    /^[a-z0-9-]+$/.test(folded)
  )
    return { ok: false, reason: "idn_confusable" };
  if (foldedNamesUloggd(folded)) return { ok: false, reason: "idn_confusable" };

  return { ok: true, unicode, scripts: [...used].sort() };
}
