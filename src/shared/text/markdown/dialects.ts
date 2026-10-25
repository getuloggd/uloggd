/**
 * What each writing surface may hold (docs/architecture/rich-text.md, section
 * 3): one config read by the editors (the bar's tools through `dialectHas`,
 * the Enter policy, one line or several), the readings, the renderers and
 * the limits. A construct outside a dialect is not lost: the text is kept
 * as typed, and a compact page shows that construct as the characters
 * written, where a full renderer's sanitizer drops what it does not keep
 * and leaves its text (a table on a review's page, the formatting guide's
 * last line).
 *
 * Plain data with no imports, so the server, the client and the tests read
 * it alike. The limits are numbers here because `src/shared` cannot import
 * the features that own them; `tests/unit/shared/text/markdown/dialects`
 * reads each one's source (the database checks, the API routes, the forms)
 * and fails when one moves without this file.
 */

export const DIALECT_NAMES = [
  "review",
  "showcase",
  "comment",
  "caption",
  "note",
  "bio",
  "thought",
] as const;

export type DialectName = (typeof DIALECT_NAMES)[number];

/** The marks of the editor's schema. */
export type RichMarkName =
  "bold" | "italic" | "strike" | "code" | "link" | "spoiler";

/**
 * The block-level node types (with the items and the summary that only
 * live inside one of them). `doc` and `text` are in every schema.
 */
export type RichBlockName =
  | "paragraph"
  | "heading"
  | "blockquote"
  | "codeBlock"
  | "bulletList"
  | "orderedList"
  | "listItem"
  | "taskList"
  | "taskItem"
  | "horizontalRule"
  | "callout"
  | "details"
  | "detailsSummary"
  | "region"
  | "sourceBlock";

/** The inline node types. Emoji are text, drawn as Twemoji. */
export type RichInlineName =
  | "hardBreak"
  | "mention"
  | "gameEmbed"
  | "image"
  | "spoilerImage"
  | "sourceInline";

export type RichNodeName = "doc" | "text" | RichBlockName | RichInlineName;

/**
 * What Enter does (owner decision, 2026-10-22). In every policy, Enter
 * inside a list or a code block continues it, and nothing is sent or
 * submitted while a composition (IME) is open or a suggestion list is.
 *
 * - `paragraph`: a new paragraph; Shift+Enter breaks the line (the full
 *   editors).
 * - `break`: a line break, written as `\n`, as the textarea did; Shift+Enter
 *   too.
 * - `send`: on a fine pointer (a computer) Enter sends and Shift+Enter
 *   breaks the line; on touch Enter breaks the line and the send button
 *   sends. Mod+Enter always sends.
 * - `submit`: one line. Enter submits the form, and pasted line breaks
 *   become spaces.
 */
export type EnterPolicy = "paragraph" | "break" | "send" | "submit";

/**
 * How long a text may be, measured the way the layer that refuses it
 * measures. Where the API and the database disagree, the stricter one: the
 * API's `optionalText` counts UTF-16 units (`.length`, an emoji is two),
 * PostgreSQL's `char_length` counts code points.
 */
export type DialectLimit = {
  /**
   * The most a text may hold; by field where one dialect serves fields with
   * different limits (`caption`, `note`, `showcase`), or null where the
   * caller must give it.
   */
  max: number | Readonly<Record<string, number>> | null;
  /** UTF-16 units (`.length`) or code points (`char_length`). */
  unit: "utf16" | "codePoints";
  /**
   * What is measured: the text as sent, without the spaces around it (the
   * database's `trim`), or as `normalizeCommentBody` leaves a comment (line
   * endings as `\n`, no spaces, tabs or newlines around it).
   */
  measured: "asIs" | "trimmed" | "commentBody";
};

/** Which renderer draws the stored text, and so how it is read. */
export type DialectRenderer = "review" | "showcase" | "compact";

export type Dialect = {
  name: DialectName;
  marks: readonly RichMarkName[];
  blocks: readonly RichBlockName[];
  inline: readonly RichInlineName[];
  /**
   * micromark constructs switched off when the text is read
   * (`micromarkExtensions.push({ disable: { null: [...] } })`, section 6),
   * so they stay text. The two full renderers read everything their plugins
   * read (`pipeline.ts`); a dialect drawn by one of them disables nothing.
   */
  disabledConstructs: readonly string[];
  /**
   * Whether GitHub Flavored Markdown is read whole (tables, task lists,
   * addresses linked by themselves, footnotes, strikethrough). A compact
   * dialect reads none of it but the strikethrough, where it holds the
   * `strike` mark (`remarkCompactStrike`, owner decision of 2026-10-24).
   */
  gfm: boolean;
  renderer: DialectRenderer;
  /** Whether an image keeps a width and a height (the review drops them). */
  imageSize: boolean;
  /** Whether a text can hold more than one line. */
  multiline: boolean;
  enter: EnterPolicy;
  limit: DialectLimit;
};

/** What no compact dialect reads (section 6): these stay text. */
const COMPACT_DISABLED = [
  "headingAtx",
  "setextUnderline",
  "blockQuote",
  "thematicBreak",
  "htmlFlow",
  "htmlText",
  "labelStartImage",
  "labelStartLink",
  "autolink",
  "definition",
  "codeIndented",
] as const;

/**
 * The bio and the thought are bold, italic, strikethrough, mentions and
 * emoji only.
 */
const INLINE_ONLY_DISABLED = [
  ...COMPACT_DISABLED,
  "list",
  "codeFenced",
  "codeText",
] as const;

const REVIEW: Dialect = {
  name: "review",
  marks: ["bold", "italic", "strike", "code", "link", "spoiler"],
  blocks: [
    "paragraph",
    "heading",
    "blockquote",
    "codeBlock",
    "bulletList",
    "orderedList",
    "listItem",
    "sourceBlock",
  ],
  inline: ["hardBreak", "mention", "image", "spoilerImage", "sourceInline"],
  disabledConstructs: [],
  gfm: true,
  renderer: "review",
  imageSize: false,
  multiline: true,
  enter: "paragraph",
  // `POST /api/v1/reviews` refuses content over 5000 UTF-16 units; the
  // database's 5000 code points after trimming is the looser of the two.
  limit: { max: 5000, unit: "utf16", measured: "asIs" },
};

const SHOWCASE: Dialect = {
  name: "showcase",
  marks: REVIEW.marks,
  blocks: [
    "paragraph",
    "heading",
    "blockquote",
    "codeBlock",
    "bulletList",
    "orderedList",
    "listItem",
    "taskList",
    "taskItem",
    "horizontalRule",
    "callout",
    "details",
    "detailsSummary",
    "region",
    // Tables too: they are edited as their Markdown (owner decision,
    // 2026-10-22).
    "sourceBlock",
  ],
  inline: [
    "hardBreak",
    "mention",
    "gameEmbed",
    "image",
    "spoilerImage",
    "sourceInline",
  ],
  disabledConstructs: [],
  gfm: true,
  renderer: "showcase",
  imageSize: true,
  multiline: true,
  enter: "paragraph",
  // The settings drawer (`PATCH /api/v1/profile`, 10000 UTF-16 units) and
  // the studio's text block (`LAYOUT_LIMITS.textBody`, a zod `.max`).
  limit: {
    max: { drawer: 10_000, studio: 4_000 },
    unit: "utf16",
    measured: "asIs",
  },
};

const COMMENT: Dialect = {
  name: "comment",
  // `~~words~~` with two tildes, as Discord writes it (owner decision,
  // 2026-10-24): the caption and the note keep it with the rest of the set.
  marks: ["bold", "italic", "strike", "code", "spoiler"],
  blocks: [
    "paragraph",
    "codeBlock",
    "bulletList",
    "orderedList",
    "listItem",
    "sourceBlock",
  ],
  inline: ["hardBreak", "mention", "sourceInline"],
  disabledConstructs: COMPACT_DISABLED,
  gfm: false,
  renderer: "compact",
  imageSize: false,
  multiline: true,
  enter: "send",
  // `COMMENT_MAX_CHARACTERS` code points of `normalizeCommentBody`, as the
  // form, the routes and the database count.
  limit: { max: 500, unit: "codePoints", measured: "commentBody" },
};

const CAPTION: Dialect = {
  ...COMMENT,
  name: "caption",
  marks: COMMENT.marks.filter((mark) => mark !== "spoiler"),
  enter: "break",
  // Each field keeps its own limit, counted as the database counts it: code
  // points without the whitespace around them. Since phase 3 the routes
  // count the same way and hand the database the trimmed text, so its
  // `trim`, which takes only spaces, finds nothing left to take.
  // - shot: a shot's or a clip's description, `screenshots_description_check`
  //   (both kinds are rows of that table);
  // - aspect: a review aspect's note, `create_review` and `update_review`;
  // - listDescription: `create_game_list` and `update_game_list`;
  // - listItem: an item's note, `set_list_item_note`;
  // - awardRules: `game_awards_rules_check`;
  // - awardCategory: a category's description, held by `parseAward` alone,
  //   since the categories are one jsonb value with no check of their own.
  limit: {
    max: {
      shot: 2_200,
      aspect: 240,
      listDescription: 500,
      listItem: 300,
      awardRules: 5_000,
      awardCategory: 1_000,
    },
    unit: "codePoints",
    measured: "trimmed",
  },
};

const NOTE: Dialect = {
  ...COMMENT,
  name: "note",
  // Drawn by the review renderer, as journal notes always were, and read
  // in the field as that renderer reads it, beyond the comment set too.
  disabledConstructs: [],
  gfm: true,
  renderer: "review",
  enter: "break",
  // A journal entry's note and a play session's: `close_play_session`
  // writes the session's into the entry's column, `diary_entries.note`
  // (varchar(1000), checked at 1000 code points), so both hold 1000.
  limit: {
    max: { entry: 1_000, session: 1_000 },
    unit: "utf16",
    measured: "asIs",
  },
};

const BIO: Dialect = {
  name: "bio",
  marks: ["bold", "italic", "strike"],
  blocks: ["paragraph", "sourceBlock"],
  inline: ["hardBreak", "mention", "sourceInline"],
  disabledConstructs: INLINE_ONLY_DISABLED,
  gfm: false,
  renderer: "compact",
  imageSize: false,
  multiline: true,
  enter: "break",
  // `PROFILE_TEXT_LIMITS.bio`: code points without the spaces around them,
  // as `PATCH /api/v1/profile` and `update_profile_settings` count.
  limit: { max: 500, unit: "codePoints", measured: "trimmed" },
};

const THOUGHT: Dialect = {
  ...BIO,
  name: "thought",
  // One line: no line break, and the document holds a single block.
  inline: ["mention", "sourceInline"],
  multiline: false,
  enter: "submit",
  limit: { max: 100, unit: "codePoints", measured: "trimmed" },
};

export const DIALECTS: Readonly<Record<DialectName, Dialect>> = {
  review: REVIEW,
  showcase: SHOWCASE,
  comment: COMMENT,
  caption: CAPTION,
  note: NOTE,
  bio: BIO,
  thought: THOUGHT,
};

/** Every node type a dialect's schema holds, `doc` and `text` included. */
export function dialectNodes(name: DialectName): RichNodeName[] {
  const dialect = DIALECTS[name];
  return ["doc", "text", ...dialect.blocks, ...dialect.inline];
}

/** Whether a dialect holds a node type or a mark. */
export function dialectHas(
  name: DialectName,
  type: RichNodeName | RichMarkName,
) {
  const dialect = DIALECTS[name];
  return (
    (dialectNodes(name) as string[]).includes(type) ||
    (dialect.marks as string[]).includes(type)
  );
}

/** What the shortcuts wrap with (`**`, `*`, `~~`, a backtick, `||`). */
export type SpanFormat = "strong" | "emphasis" | "strike" | "code" | "spoiler";

/**
 * Whether the page draws `||spoilers||` for this dialect. Here rather than
 * in the field's reading (`source-reading.ts`, which re-exports it), so the
 * formatting guide (`format-help.ts`) can ask without loading the reading.
 */
export function readsSpoilers(dialect: DialectName) {
  return (
    DIALECTS[dialect].renderer !== "compact" || dialectHas(dialect, "spoiler")
  );
}

/** Which format a shortcut may write in this dialect, as the page reads. */
export function writesFormat(dialect: DialectName, format: SpanFormat) {
  const disabled = DIALECTS[dialect].disabledConstructs as readonly string[];
  const full = DIALECTS[dialect].renderer !== "compact";
  switch (format) {
    case "strong":
    case "emphasis":
      return !disabled.includes("attention");
    // A full renderer reads it with the rest of GitHub's syntax, a compact
    // one alone, where the dialect holds the mark (`remarkCompactStrike`).
    case "strike":
      return full ? DIALECTS[dialect].gfm : dialectHas(dialect, "strike");
    case "code":
      return !disabled.includes("codeText");
    case "spoiler":
      return readsSpoilers(dialect);
  }
}

/** A text's size as its dialect's limit counts it. */
export function measureText(name: DialectName, text: string) {
  const { unit, measured } = DIALECTS[name].limit;
  const value =
    measured === "commentBody"
      ? text.replace(/\r\n?/g, "\n").replace(/^[ \t\n]+|[ \t\n]+$/g, "")
      : measured === "trimmed"
        ? text.trim()
        : text;
  return unit === "codePoints" ? Array.from(value).length : value.length;
}

/**
 * The most a text of this dialect may hold: the dialect's own limit, or the
 * field's where it has one per field. Null when the field must give it.
 */
export function dialectLimit(name: DialectName, field?: string) {
  const { max } = DIALECTS[name].limit;
  if (max === null || typeof max === "number") return max;
  return field !== undefined && field in max ? max[field] : null;
}

/** The schemes a link may use in the editor (section 8, XSS). */
export const LINK_PROTOCOLS = ["http", "https", "mailto"] as const;
/** The scheme an image may use, as the page's sanitizer allows. */
export const IMAGE_PROTOCOLS = ["https"] as const;

/**
 * Whether a URL uses one of the schemes. Control characters and spaces are
 * ignored first, as a browser ignores them in `java\nscript:`.
 */
export function usesProtocol(url: string, protocols: readonly string[]) {
  const scheme = /^([a-z][a-z\d+.-]*):/i.exec(
    url.replace(/[\u0000- \u007f-\u009f]/g, ""),
  )?.[1];
  return scheme !== undefined && protocols.includes(scheme.toLowerCase());
}
