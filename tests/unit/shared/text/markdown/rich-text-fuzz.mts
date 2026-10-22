import {
  DIALECTS,
  dialectHas,
  type DialectName,
  type RichMarkName,
} from "@/shared/text/markdown/dialects";
import type {
  RichMark,
  RichNode,
} from "@/shared/text/markdown/codec/markdown-codec";

/**
 * Random documents for the codec's fuzz test (docs/architecture/rich-text.md,
 * section 2, "Tests", item 6), built the way the editor builds them: text
 * typed with any character, marks toggled over ranges, atoms inserted
 * (mentions, pictures, game embeds, line breaks), blocks turned into
 * headings, code, lists, quotes and the showcase's boxes, blank paragraphs,
 * and source atoms moved around. Only what the dialect's schema holds, so
 * every document passes `Node.fromJSON(schema, json).check()`.
 *
 * Seeded, so a failure is the same document every run.
 */

/** A small fast generator with a seed (mulberry32). */
export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = () => number;

const pick = <T,>(next: Random, list: readonly T[]): T =>
  list[Math.floor(next() * list.length)];
const chance = (next: Random, probability: number) => next() < probability;
const between = (next: Random, low: number, high: number) =>
  low + Math.floor(next() * (high - low + 1));

const WORDS = [
  "jogo",
  "final",
  "Aerith",
  "morre",
  "chefe",
  "nível",
  "ótimo",
  "snake_case",
  "Tom",
  "Jerry",
  "2024",
  "v1.2",
  "x",
  "ação",
  "😀",
  "🎮✨",
  "e-mail",
  "ana@example.com",
  "https://example.com/guia",
  "www.exemplo.com",
  "@ana",
  "@Ana_Silva",
  "!game(celeste)",
];

const PUNCTUATION = [
  "*",
  "**",
  "_",
  "__",
  "`",
  "``",
  "[",
  "]",
  "(",
  ")",
  "<",
  ">",
  "<b>",
  "</em>",
  "#",
  "|",
  "||",
  "~",
  "~~",
  "&",
  "&amp;",
  "!",
  ":",
  ":::",
  "-",
  "+",
  ".",
  "1.",
  "=",
  "\\",
  "@",
  "'",
  '"',
  "  ",
  "\t",
  "---",
];

const ADDRESS = /:\/\/|^www\.|@example/;

/**
 * A piece of typed text: words, punctuation and spaces. An address is
 * typed with spaces around it, as people type one: GitHub's autolinks take
 * whatever touches an address into it, escapes included, so an address
 * glued to punctuation has no writing that keeps both apart.
 */
function typed(next: Random) {
  let text = "";
  for (let count = between(next, 1, 6); count; count--) {
    const word = chance(next, 0.6)
      ? pick(next, WORDS)
      : pick(next, PUNCTUATION);
    if (ADDRESS.test(word)) text += ` ${word} `;
    else {
      text += word;
      if (chance(next, 0.6)) text += " ";
    }
  }
  return text;
}

const USERNAMES = ["ana", "Ana_Silva", "bruna", "player_one", "abc"];

const SOURCES_BLOCK = [
  "| a | b |\n|---|---|\n| 1 | 2 |",
  "<div>raw</div>",
  "<!-- nota -->",
  "[^1]: nota",
  "[guia]: https://example.com/guia",
];

function inlineAtom(next: Random, dialect: DialectName): RichNode | null {
  const choices: Array<() => RichNode | null> = [
    () => (dialectHas(dialect, "hardBreak") ? { type: "hardBreak" } : null),
    () =>
      dialectHas(dialect, "mention")
        ? {
            type: "mention",
            attrs: { username: pick(next, USERNAMES), id: null },
          }
        : null,
    () =>
      dialectHas(dialect, "image")
        ? {
            type: "image",
            attrs: {
              form: pick(next, ["md", "html"]),
              src: pick(next, [
                "https://example.com/a.png",
                "https://example.com/b c.png",
                "https://example.com/(x).png",
              ]),
              alt: pick(next, ["", "capa", "a [b] *c*", "@ana"]),
              width:
                DIALECTS[dialect].imageSize && chance(next, 0.3) ? 320 : null,
              height: null,
            },
          }
        : null,
    () =>
      dialectHas(dialect, "spoilerImage")
        ? {
            type: "spoilerImage",
            attrs: {
              src: "https://example.com/final.png",
              alt: pick(next, ["final", 'um "b" > c']),
              width: null,
              height: null,
            },
          }
        : null,
    () =>
      dialectHas(dialect, "gameEmbed")
        ? {
            type: "gameEmbed",
            attrs: {
              kind: pick(next, ["card", "mini", "grid", "grid-auto"]),
              slugsRaw: pick(next, ["celeste", "celeste, hades+"]),
            },
          }
        : null,
  ];
  return pick(next, choices)();
}

const LINKS = [
  "https://example.com",
  "https://example.com/a_(b)",
  "mailto:ana@example.com",
  "http://x.y/?q=1&r=2",
];

/** Inline content: typed text and atoms, then marks over random ranges. */
function inline(next: Random, dialect: DialectName, marks: boolean) {
  const items: RichNode[] = [];
  for (let count = between(next, 1, 5); count; count--) {
    const atom = chance(next, 0.25) ? inlineAtom(next, dialect) : null;
    if (atom) items.push(atom);
    else items.push({ type: "text", text: typed(next) });
  }
  if (!marks) return items;
  const allowed = DIALECTS[dialect].marks;
  for (let count = between(next, 0, 3); count; count--) {
    if (!allowed.length) break;
    const type = pick(next, allowed) as RichMarkName;
    const from = between(next, 0, items.length - 1);
    const to = between(next, from, items.length - 1);
    const mark: RichMark =
      type === "link"
        ? { type, attrs: { href: pick(next, LINKS), title: null } }
        : type === "spoiler"
          ? { type, attrs: { group: null } }
          : { type };
    for (let at = from; at <= to; at++) {
      const item = items[at];
      // Code holds text only; a link holds no link.
      if (type === "code" && item.type !== "text") continue;
      if (item.marks?.some((one) => one.type === type)) continue;
      item.marks = [...(item.marks ?? []), mark];
    }
  }
  // No code with a run of three backticks in it, however its pieces join:
  // the page's code shield (`spoiler-syntax.ts`) pairs fences by three
  // backticks, so the longer fence such code needs throws off every piece
  // of code after it (a renderer limit, docs/architecture/rich-text.md).
  let code = "";
  for (const item of items) {
    const isCode = item.marks?.some((mark) => mark.type === "code") ?? false;
    code = isCode ? code + (item.text ?? "") : "";
    if (isCode && /`{3}/.test(code)) {
      item.marks = item.marks!.filter((mark) => mark.type !== "code");
      code = "";
    }
  }
  return items;
}

function paragraph(next: Random, dialect: DialectName): RichNode {
  return { type: "paragraph", content: inline(next, dialect, true) };
}

function block(next: Random, dialect: DialectName, depth: number): RichNode {
  const has = (type: Parameters<typeof dialectHas>[1]) =>
    dialectHas(dialect, type);
  const kinds: Array<() => RichNode | null> = [
    () => paragraph(next, dialect),
    () => paragraph(next, dialect),
    () => paragraph(next, dialect),
    () => (DIALECTS[dialect].multiline ? { type: "paragraph" } : null),
    () =>
      has("heading")
        ? {
            type: "heading",
            attrs: { level: between(next, 1, 6) },
            content: inline(next, dialect, true).filter(
              (item) => item.type !== "hardBreak",
            ),
          }
        : null,
    () =>
      has("codeBlock")
        ? {
            type: "codeBlock",
            attrs: { language: pick(next, [null, "js", "lua", "texto"]) },
            // No line of three backticks: the page's code shield
            // (`spoiler-syntax.ts`) pairs fences by three backticks, so a
            // longer fence around one throws off every code after it
            // (a renderer limit, docs/architecture/rich-text.md section 2).
            content: [
              {
                type: "text",
                text: pick(next, [
                  "const a = 1;",
                  "a || b\n``\nfim ~~~",
                  "<b>x</b> @ana",
                  "linha\n\n\nlonge",
                ]),
              },
            ],
          }
        : null,
    () => list(next, dialect, depth),
    () =>
      has("blockquote") && depth < 2
        ? {
            type: "blockquote",
            content: blocks(next, dialect, depth + 1, 1, 2),
          }
        : null,
    () => (has("horizontalRule") ? { type: "horizontalRule" } : null),
    () =>
      has("callout") && depth < 2
        ? chance(next, 0.5)
          ? {
              type: "callout",
              attrs: { type: pick(next, ["info", "warning"]), form: "leaf" },
              content: [
                {
                  type: "paragraph",
                  content: inline(next, dialect, true).filter(
                    (item) => item.type !== "hardBreak",
                  ),
                },
              ],
            }
          : {
              type: "callout",
              attrs: { type: pick(next, ["info", "tip"]), form: "container" },
              content: blocks(next, dialect, depth + 1, 1, 2),
            }
        : null,
    () =>
      has("details") && depth < 2
        ? {
            type: "details",
            content: [
              {
                type: "detailsSummary",
                // No links: a summary is raw HTML, and a spoiler there
                // cannot hold the `<a>` a link must be written as.
                content: inline(next, dialect, true).map((item) => ({
                  ...item,
                  marks: item.marks?.filter((mark) => mark.type !== "link"),
                })),
              },
              ...blocks(next, dialect, depth + 1, 1, 2),
            ],
          }
        : null,
    () =>
      has("region") && depth < 2
        ? {
            type: "region",
            attrs: {
              tag: pick(next, ["center", "desktop", "dark", "pt", "es"]),
            },
            content: blocks(next, dialect, depth + 1, 1, 2),
          }
        : null,
    // Source atoms stay at the top level, where parsing puts them: one moved
    // inside a quote or a list makes the whole container unreadable as
    // nodes (the codec cannot tell its own text apart from the atom's).
    () =>
      has("sourceBlock") && depth === 0
        ? { type: "sourceBlock", attrs: { source: pick(next, SOURCES_BLOCK) } }
        : null,
  ];
  for (;;) {
    const made = pick(next, kinds)();
    if (made) return made;
  }
}

function list(
  next: Random,
  dialect: DialectName,
  depth: number,
): RichNode | null {
  const kinds = (["bulletList", "orderedList", "taskList"] as const).filter(
    (type) => dialectHas(dialect, type),
  );
  if (!kinds.length || depth > 2) return null;
  const type = pick(next, kinds);
  const items = Array.from({ length: between(next, 1, 3) }, (): RichNode => ({
    type: type === "taskList" ? ("taskItem" as const) : ("listItem" as const),
    ...(type === "taskList" ? { attrs: { checked: chance(next, 0.5) } } : {}),
    content: [
      paragraph(next, dialect),
      ...(chance(next, 0.3) && depth < 2
        ? [list(next, dialect, depth + 1) ?? paragraph(next, dialect)]
        : []),
    ],
  }));
  return {
    type,
    ...(type === "orderedList"
      ? { attrs: { start: pick(next, [1, 1, 3, 10]) } }
      : {}),
    content: items,
  } as RichNode;
}

function blocks(
  next: Random,
  dialect: DialectName,
  depth: number,
  low: number,
  high: number,
) {
  return Array.from({ length: between(next, low, high) }, () =>
    block(next, dialect, depth),
  );
}

/** One random document for a dialect. */
export function randomDocument(next: Random, dialect: DialectName) {
  return {
    type: "doc" as const,
    content: DIALECTS[dialect].multiline
      ? blocks(next, dialect, 0, 1, 5)
      : [paragraph(next, dialect)],
  };
}
