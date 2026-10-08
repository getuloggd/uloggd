/**
 * npm run qirvox:eval:cases
 *
 * The evaluation set Qirvox versions are compared on (docs/qirvox/evaluation.md):
 * known-item queries generated from the real catalogue, deterministically,
 * in families that each stress one ability of the engine.
 *
 * A known-item case is a game and the query a person would type for it. When
 * the query cannot tell one game from others (a prefix, an acronym, two
 * letters), every game it fits is relevant and the one expected first is the
 * most trusted of them: what autocomplete should show, decided by the data,
 * not by hand. Gains: 3 for the expected game and games with the same title,
 * 1 for the other games the query fits.
 *
 * Reads .qirvox/documents.ndjson (`npm run qirvox:export`); writes
 * qirvox/eval/cases.json. Same input, same output: a seeded generator.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { readNdjson } from "./ndjson.mts";

type Doc = {
  id: string;
  fields: { text: string }[];
  aliases: string[];
  rank: { prior: number; visibility: string };
};
type Case = {
  family: string;
  query: string;
  expected: string;
  relevant: Record<string, number>;
};

const PER_FAMILY = 300;

// Mulberry32: small, seeded, the same on every machine.
let seed = 0x5eed;
function random() {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];

/** The engine's fold, closely enough for judging (qirvox/core/src/text.rs). */
const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/ß/g, "ss")
    .replace(/[æÆ]/g, "ae")
    .replace(/[œŒ]/g, "oe")
    .replace(/[øØ]/g, "o")
    .toLowerCase();
const words = (text: string) =>
  fold(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

const ROMAN = [
  "",
  "",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "xi",
  "xii",
  "xiii",
  "xiv",
  "xv",
  "xvi",
  "xvii",
  "xviii",
  "xix",
  "xx",
];
const numeral = (word: string) => {
  if (/^\d{1,2}$/.test(word))
    return Number(word) >= 2 && Number(word) <= 20 ? Number(word) : null;
  const r = ROMAN.indexOf(word);
  return r >= 2 ? r : null;
};

const documents: Doc[] = [];
for await (const doc of readNdjson<Doc>(".qirvox/documents.ndjson"))
  documents.push(doc);
const shown = documents.filter((d) => d.rank.visibility === "normal");
const title = (d: Doc) => d.fields[0].text;
const titleWords = new Map(shown.map((d) => [d.id, words(title(d))]));

/** Same folded title: the same game for the judge (editions, re-releases). */
const byTitle = new Map<string, Doc[]>();
for (const d of shown) {
  const key = titleWords.get(d.id)!.join(" ");
  byTitle.set(key, [...(byTitle.get(key) ?? []), d]);
}
const sameTitle = (d: Doc) => byTitle.get(titleWords.get(d.id)!.join(" "))!;

function known(family: string, query: string, target: Doc): Case {
  const relevant: Record<string, number> = {};
  for (const d of sameTitle(target)) relevant[d.id] = 3;
  return { family, query, expected: target.id, relevant };
}

/** A query several games fit: the most trusted first, the others relevant. */
function ambiguous(family: string, query: string, fits: Doc[]): Case | null {
  if (!fits.length) return null;
  const best = fits.reduce((a, b) => (b.rank.prior > a.rank.prior ? b : a));
  const relevant: Record<string, number> = {};
  for (const d of fits.slice(0, 200)) relevant[d.id] = 1;
  for (const d of sameTitle(best)) relevant[d.id] = 3;
  return { family, query, expected: best.id, relevant };
}

// Popular games are searched most: three in four targets from the top tenth
// of the catalogue's trust, the rest from anywhere a normal game sits.
const popular = shown.filter((d) => d.rank.prior >= 0.3);
const target = () => (random() < 0.75 ? pick(popular) : pick(shown));

function family(name: string, make: () => Case | null) {
  const out: Case[] = [];
  const queries = new Set<string>();
  for (
    let attempts = 0;
    out.length < PER_FAMILY && attempts < PER_FAMILY * 400;
    attempts++
  ) {
    const made = make();
    if (made && made.query.trim().length >= 2 && !queries.has(made.query)) {
      queries.add(made.query);
      out.push(made);
    }
  }
  return out;
}

const plain = (d: Doc) => titleWords.get(d.id)!;
const LETTERS = "abcdefghijklmnopqrstuvwxyz";

function typo(word: string, edits: number) {
  let w = word;
  for (let e = 0; e < edits; e++) {
    const i = Math.floor(random() * w.length);
    const kind = Math.floor(random() * 5);
    const letter = LETTERS[Math.floor(random() * 26)];
    if (kind === 0) w = w.slice(0, i) + letter + w.slice(i + 1);
    else if (kind === 1 && w.length > 3) w = w.slice(0, i) + w.slice(i + 1);
    else if (kind === 2) w = w.slice(0, i) + letter + w.slice(i);
    else if (kind === 3 && i < w.length - 1)
      w = w.slice(0, i) + w[i + 1] + w[i] + w.slice(i + 2);
    else w = w.slice(0, i) + w[i] + w.slice(i);
  }
  return w;
}

/** Games by first title word, sorted, for "which games fit" a prefix. */
const byFirst = shown
  .filter((d) => plain(d).length)
  .map((d) => [plain(d)[0], d] as const)
  .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
function fitsPrefix(query: string[]) {
  const last = query[query.length - 1];
  const head = query.length === 1 ? last : query[0];
  let lo = 0;
  let hi = byFirst.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (byFirst[mid][0] < head) lo = mid + 1;
    else hi = mid;
  }
  const out: Doc[] = [];
  for (let i = lo; i < byFirst.length && byFirst[i][0].startsWith(head); i++) {
    const [first, d] = byFirst[i];
    if (query.length > 1 && first !== head) break;
    const w = plain(d);
    if (w.length < query.length) continue;
    let fits = true;
    for (let k = 1; k < query.length - 1; k++)
      if (w[k] !== query[k]) fits = false;
    if (fits && w[query.length - 1].startsWith(last)) out.push(d);
  }
  return out;
}

/**
 * The initials a title is abbreviated to: words, then any sequel number. A
 * possessive's "s" is not a word (The Witch's House is "twh").
 */
function acronymOf(all: string[]) {
  const w = all.filter((x) => x !== "s");
  const n = w.length && numeral(w[w.length - 1]) ? w[w.length - 1] : null;
  const body = n ? w.slice(0, -1) : w;
  if (body.length < 2 || body.some((x) => !/^\p{L}/u.test(x))) return null;
  const initials = body.map((x) => x[0]).join("");
  return n
    ? { initials, number: String(numeral(n)), roman: ROMAN[numeral(n)!] }
    : { initials };
}
const acronyms = new Map<string, Doc[]>();
for (const d of shown) {
  const a = acronymOf(plain(d));
  if (!a) continue;
  for (const key of "number" in a
    ? [a.initials + a.number, a.initials + " " + a.number]
    : [a.initials])
    acronyms.set(key, [...(acronyms.get(key) ?? []), d]);
}

/** Games by each of their names (title and aliases), folded. */
const byName = new Map<string, Doc[]>();
for (const d of shown)
  for (const name of [title(d), ...d.aliases]) {
    const key = words(name).join(" ");
    const list = byName.get(key) ?? [];
    if (!list.includes(d)) list.push(d);
    byName.set(key, list);
  }

/**
 * The cases fixed so far, each in a group of the ways it is typed, so the
 * suite rewards the behaviour, not one query. Expected by title, resolved to
 * the most trusted game with it; "starts" accepts every game whose title
 * starts with it (a series typed by its initials).
 */
const REGRESSION: [string, string, "starts"?][] = [
  ["shin megami", "Shin Megami Tensei", "starts"],
  ["shin megami tensei v", "Shin Megami Tensei V"],
  ["shin megami tensei iv", "Shin Megami Tensei IV"],
  ["smt v", "Shin Megami Tensei V"],
  ["smt5", "Shin Megami Tensei V"],
  ["persona 5", "Persona 5"],
  ["persona 4", "Persona 4"],
  ["p5", "Persona 5"],
  ["pokemon em", "Pokémon Emerald Version"],
  ["pokemon emera", "Pokémon Emerald Version"],
  ["pokemon emerald", "Pokémon Emerald Version"],
  ["pokemon emerld", "Pokémon Emerald Version"],
  ["pokémon esmeralda", "Pokémon Emerald Version"],
  ["gta v", "Grand Theft Auto V"],
  ["gta 5", "Grand Theft Auto V"],
  ["gtav", "Grand Theft Auto V"],
  ["grand theft auto 5", "Grand Theft Auto V"],
  ["gta san", "Grand Theft Auto: San Andreas"],
  ["gta sa", "Grand Theft Auto: San Andreas"],
  ["grand theft auto san", "Grand Theft Auto: San Andreas"],
  ["metal gear solid 3", "Metal Gear Solid 3: Snake Eater"],
  ["metal gear solid iii", "Metal Gear Solid 3: Snake Eater"],
  ["mgs3", "Metal Gear Solid 3: Snake Eater"],
  ["mgs 3", "Metal Gear Solid 3: Snake Eater"],
  ["zelda tears", "The Legend of Zelda: Tears of the Kingdom"],
  ["totk", "The Legend of Zelda: Tears of the Kingdom"],
  ["zelda ocar", "The Legend of Zelda: Ocarina of Time"],
  ["oot", "The Legend of Zelda: Ocarina of Time"],
  ["botw", "The Legend of Zelda: Breath of the Wild"],
  ["zelda breath", "The Legend of Zelda: Breath of the Wild"],
  ["final fantasy x", "Final Fantasy X"],
  ["final fantasy 10", "Final Fantasy X"],
  ["ffx", "Final Fantasy X"],
  ["ff10", "Final Fantasy X"],
  ["ff7", "Final Fantasy VII"],
  ["ff vii", "Final Fantasy VII"],
  ["final fantasy 7", "Final Fantasy VII"],
  ["cs go", "Counter-Strike: Global Offensive"],
  ["csgo", "Counter-Strike: Global Offensive"],
  ["cs2", "Counter-Strike 2"],
  ["counter strike 2", "Counter-Strike 2"],
  ["resident evil 4", "Resident Evil 4"],
  ["re4", "Resident Evil 4"],
  ["resdent evil 4", "Resident Evil 4"],
  ["cod", "Call of Duty", "starts"],
  ["call of duty", "Call of Duty", "starts"],
  ["mk8", "Mario Kart 8"],
  ["mc", "Minecraft"],
  ["minecraft", "Minecraft"],
  ["dark souls 3", "Dark Souls III"],
  ["ds3", "Dark Souls III"],
  ["witcher 3", "The Witcher 3: Wild Hunt"],
  ["witchr 3", "The Witcher 3: Wild Hunt"],
  ["chrono trig", "Chrono Trigger"],
  ["mega man x5", "Mega Man X5"],
  ["megaman x5", "Mega Man X5"],
  ["rockman x5", "Mega Man X5"],
  ["tlou", "The Last of Us"],
  ["the last of us", "The Last of Us"],
  ["rdr2", "Red Dead Redemption 2"],
  ["red dead 2", "Red Dead Redemption 2"],
  ["kh2", "Kingdom Hearts II"],
  ["kingdom hearts 2", "Kingdom Hearts II"],
  ["dmc5", "Devil May Cry 5"],
  ["ac", "Assassin's Creed", "starts"],
  ["five night", "Five Nights at Freddy's"],
  ["five night at", "Five Nights at Freddy's"],
  ["five nights", "Five Nights at Freddy's"],
  ["dark soul", "Dark Souls"],
  ["bayoenta 2", "Bayonetta 2"],
  ["bayoenta", "Bayonetta"],
  ["the sim", "The Sims", "starts"],
];
function regression(query: string, name: string, starts?: "starts"): Case {
  const key = words(name).join(" ");
  const fits = starts
    ? shown.filter((d) => plain(d).join(" ").startsWith(key))
    : (byTitle.get(key) ?? []);
  if (!fits.length) throw new Error(`no game titled ${name}`);
  const exact = byTitle.get(key) ?? fits;
  const best = exact.reduce((a, b) => (b.rank.prior > a.rank.prior ? b : a));
  const relevant: Record<string, number> = {};
  for (const d of fits.slice(0, 300)) relevant[d.id] = 3;
  return { family: "regression", query, expected: best.id, relevant };
}

const cases: Case[] = [
  ...REGRESSION.map(([query, name, starts]) => regression(query, name, starts)),
  ...family("exact", () => {
    const d = target();
    return known("exact", title(d), d);
  }),
  ...family("lowercase-plain", () => {
    const d = target();
    return known("lowercase-plain", plain(d).join(" "), d);
  }),
  ...family("prefix", () => {
    const d = target();
    const w = plain(d).slice(0, 3);
    const last = w[w.length - 1];
    if (last.length < 4 || /\d/.test(last)) return null;
    const q = [
      ...w.slice(0, -1),
      last.slice(0, Math.max(2, Math.ceil(last.length / 2))),
    ];
    return ambiguous("prefix", q.join(" "), fitsPrefix(q));
  }),
  ...family("first-word-prefix", () => {
    const d = pick(popular);
    const first = plain(d)[0];
    if (first.length < 5) return null;
    const q = [first.slice(0, 3 + Math.floor(random() * (first.length - 3)))];
    return ambiguous("first-word-prefix", q[0], fitsPrefix(q));
  }),
  ...family("short", () => {
    const d = pick(popular);
    const first = plain(d)[0];
    if (first.length < 3 || /\d/.test(first)) return null;
    const q = [first.slice(0, 2)];
    return ambiguous("short", q[0], fitsPrefix(q));
  }),
  ...family("typo-1", () => {
    const d = target();
    const w = [...plain(d)];
    const at = w.findIndex((x) => x.length >= 5 && /^[a-z]+$/.test(x));
    if (at < 0) return null;
    w[at] = typo(w[at], 1);
    if (w[at] === plain(d)[at]) return null;
    return known("typo-1", w.join(" "), d);
  }),
  ...family("typo-2", () => {
    const d = target();
    const w = [...plain(d)];
    const at = w.findIndex((x) => x.length >= 9 && /^[a-z]+$/.test(x));
    if (at < 0) return null;
    w[at] = typo(w[at], 2);
    if (w[at] === plain(d)[at]) return null;
    return known("typo-2", w.join(" "), d);
  }),
  ...family("typo-2-mid", () => {
    const d = target();
    const w = [...plain(d)];
    const at = w.findIndex(
      (x) => x.length >= 6 && x.length <= 8 && /^[a-z]+$/.test(x),
    );
    if (at < 0) return null;
    w[at] = typo(w[at], 2);
    if (w[at] === plain(d)[at] || w[at].length < 4) return null;
    return known("typo-2-mid", w.join(" "), d);
  }),
  ...family("typo-sequel", () => {
    const d = target();
    const w = [...plain(d)];
    const n = w.findIndex((x) => numeral(x) !== null);
    if (n < 1) return null;
    const at = w.findIndex(
      (x, i) => i < n && x.length >= 5 && /^[a-z]+$/.test(x),
    );
    if (at < 0) return null;
    // Cut at the sequel number, the query fits every game whose title
    // starts with those words (Persona 5 and its editions): judged as the
    // prefixes are, the most trusted first.
    const cut = w.slice(0, n + 1);
    const q = [...cut];
    q[at] = typo(q[at], q[at].length >= 8 ? 2 : 1);
    if (q[at] === w[at]) return null;
    return ambiguous("typo-sequel", q.join(" "), fitsPrefix(cut));
  }),
  ...family("typo-short-word", () => {
    const d = target();
    const w = [...plain(d)];
    const at = w.findIndex((x) => x.length === 4 && /^[a-z]+$/.test(x));
    if (at < 0 || w.length < 2) return null;
    w[at] = typo(w[at], 1);
    if (w[at] === plain(d)[at]) return null;
    return known("typo-short-word", w.join(" "), d);
  }),
  ...family("acronym", () => {
    const d = pick(popular);
    const a = acronymOf(plain(d));
    if (!a || a.initials.length < 2 || a.initials.length > 5) return null;
    const key =
      "number" in a
        ? a.initials + (random() < 0.5 ? "" : " ") + a.number
        : a.initials;
    const fits = acronyms.get(key.replace(" ", "")) ?? acronyms.get(key) ?? [];
    return ambiguous("acronym", key, fits);
  }),
  ...family("acronym-roman", () => {
    const d = pick(popular);
    const a = acronymOf(plain(d));
    if (!a || !("roman" in a) || !a.roman) return null;
    const fits = acronyms.get(a.initials + a.number) ?? [];
    return ambiguous("acronym-roman", `${a.initials} ${a.roman}`, fits);
  }),
  ...family("numeral-swap", () => {
    const d = target();
    const w = [...plain(d)];
    const at = w.findIndex((x) => numeral(x) !== null);
    if (at < 0) return null;
    const n = numeral(w[at])!;
    w[at] = /^\d+$/.test(w[at]) ? ROMAN[n] : String(n);
    return known("numeral-swap", w.join(" "), d);
  }),
  ...family("joined", () => {
    const d = target();
    const w = plain(d);
    if (w.length < 2 || w.length > 3) return null;
    return known("joined", w.join(""), d);
  }),
  ...family("accent-dropped", () => {
    const d = target();
    if (
      !/[^\x00-\x7f]/.test(title(d)) ||
      !/\p{M}/u.test(title(d).normalize("NFKD"))
    )
      return null;
    return known("accent-dropped", plain(d).join(" "), d);
  }),
  ...family("foreign-alias", () => {
    const d = pick(
      shown.filter((x) => x.aliases.length && x.rank.prior >= 0.3),
    );
    const own = new Set(plain(d));
    const alias = pick(d.aliases);
    const aw = words(alias);
    // Another language's name: few words shared with the title.
    if (aw.length < 1 || aw.filter((x) => own.has(x)).length * 2 >= aw.length)
      return null;
    if (/^[a-z0-9]{2,6}$/i.test(alias.replace(/[\s:-]/g, ""))) return null;
    const holders = byName.get(aw.join(" ")) ?? [];
    return ambiguous("foreign-alias", alias, holders.length ? holders : [d]);
  }),
];

await mkdir("qirvox/eval", { recursive: true });
await writeFile(
  "qirvox/eval/cases.json",
  JSON.stringify(cases, null, 0).replace(/\},\{/g, "},\n{") + "\n",
);
const counts: Record<string, number> = {};
for (const c of cases) counts[c.family] = (counts[c.family] ?? 0) + 1;
console.log(counts, `${cases.length} cases`);
