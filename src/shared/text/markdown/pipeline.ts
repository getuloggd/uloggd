import remarkBreaks from "remark-breaks";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import { visit } from "unist-util-visit";
import { rehypeEmoji } from "@/shared/text/rehype-emoji";
import { remarkBlockDirectives } from "./block-directives";
import { mentionPattern } from "./mentions";
import {
  coverSpoilers,
  rehypeSpoilerMarks,
  restoreCode,
  shieldCode,
} from "./spoiler-syntax";

/**
 * The renderer's steps from stored Markdown to the tree `MarkdownContent`
 * draws: the text prepared (`processContent`), then the remark plugins, then
 * the rehype plugins with the variant's sanitize schema. Plain code with no
 * React in it, so the rich text editor's codec (docs/architecture/rich-text.md)
 * reads a text through exactly the steps the page does.
 */

// Ported from the legacy uloggd markdown editor: shortcut syntax becomes
// custom elements that survive sanitization and render as rich components.
const CONTENT_TRANSFORMS: Array<{
  pattern: RegExp;
  replace: string;
}> = [
  {
    pattern: /!game:mini\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1" variant="mini"></game-card>',
  },
  {
    pattern: /!game:grid-auto\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1" auto="true"></game-grid>',
  },
  {
    pattern: /!game:grid\(([^)\n]+)\)/g,
    replace: '<game-grid slugs="$1"></game-grid>',
  },
  {
    pattern: /!game\(([^)\n]+)\)/g,
    replace: '<game-card slug="$1"></game-card>',
  },
];

export type MarkdownContentVariant = "showcase" | "review";

/** Whether the character at `at` follows a backslash that escapes it. */
function escapedAt(text: string, at: number) {
  let backslashes = 0;
  while (text[at - 1 - backslashes] === "\\") backslashes++;
  return backslashes % 2 === 1;
}

export function processContent(
  content: string,
  variant: MarkdownContentVariant,
) {
  // Code spans and fences are shielded from every transform.
  const { shielded, code } = shieldCode(content);
  let result = shielded;
  // Single newlines become <br> via remark-breaks; markdown would otherwise
  // swallow the blank lines beyond the first, so keep them as explicit spacers.
  // Lines holding only spaces count as blank, editors leave those behind
  // constantly and the author still meant them as vertical space.
  result = result.replace(/^[^\S\n]+$/gm, "");
  result = result.replace(
    /\n{3,}/g,
    (run) => `\n\n${"<br />\n\n".repeat(run.length - 2)}`,
  );
  if (variant === "showcase")
    for (const { pattern, replace } of CONTENT_TRANSFORMS)
      result = result.replace(pattern, replace);
  // `<spoilerimg ... />` is not a void element in HTML, so the parser took
  // the slash for nothing and everything after it became the picture's
  // children, which are never drawn: the rest of the text vanished.
  result = result.replace(
    /<spoilerimg\b([^>]*?)\s*\/>/gi,
    "<spoilerimg$1></spoilerimg>",
  );
  // An `@` the author escaped (`\@ana`) is an `@`, as Markdown reads it: the
  // tag written after that backslash was escaped in its turn, and the page
  // drew `<mention>ana` as text.
  result = result.replace(
    mentionPattern(),
    (mention, name: string, at: number, whole: string) =>
      escapedAt(whole, at) ? mention : `<mention>${name}</mention>`,
  );
  // Code inside a spoiler is covered with it; the rest goes back as it was.
  result = coverSpoilers(result, code);
  return restoreCode(result, code);
}

export { remarkBlockDirectives };

export function remarkAlert() {
  return (tree: import("unist").Node) => {
    visit(
      tree,
      (node: import("unist").Node & { name?: string; data?: unknown }) => {
        if (
          node.type === "containerDirective" ||
          node.type === "leafDirective"
        ) {
          const data = ((node.data as Record<string, unknown>) ??= {});
          data.hName = "alert-box";
          data.hProperties = { type: node.name };
        }
      },
    );
  };
}

export const sanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []),
    "spoiler",
    "mention",
    "center",
    "desktop",
    "mobile",
    "dark",
    "light",
    "spoilerimg",
    "pt",
    "en",
    "es",
    "game-card",
    "game-grid",
    "alert-box",
    "details",
    "summary",
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: ["src", "alt", "width", "height", "loading"],
    "alert-box": ["type"],
    "game-card": ["slug", "variant"],
    "game-grid": ["slugs", "auto"],
    spoilerimg: ["src", "alt", "width", "height"],
    mention: [],
    // The spoiler a covered line belongs to (`wrapSpoiler`).
    spoiler: ["group"],
    center: [],
    desktop: [],
    mobile: [],
    dark: [],
    light: [],
    pt: [],
    en: [],
    es: [],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ["https"],
  },
};

const REVIEW_TAGS = new Set([
  "a",
  "blockquote",
  "br",
  "code",
  "del",
  "em",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "img",
  "li",
  "mention",
  "ol",
  "p",
  "pre",
  "spoiler",
  "spoilerimg",
  "strong",
  "ul",
]);

// Reviews deliberately accept a much smaller language than profile showcases.
// The server stores plain Markdown; this render boundary permits only inert
// images alongside prose and strips game embeds, active media and layout
// directives even if someone hand-types them.
export const reviewSanitizeSchema = {
  ...defaultSchema,
  tagNames: [
    ...(defaultSchema.tagNames ?? []).filter((tag) => REVIEW_TAGS.has(tag)),
    "mention",
    "spoiler",
    "spoilerimg",
  ],
  attributes: {
    ...defaultSchema.attributes,
    img: ["src", "alt", "loading"],
    mention: [],
    spoiler: ["group"],
    spoilerimg: ["src", "alt"],
  },
  protocols: {
    ...defaultSchema.protocols,
    src: ["https"],
  },
};

export const remarkPlugins = [
  remarkGfm,
  remarkBreaks,
  remarkBlockDirectives,
  remarkAlert,
];
// Spoiler marks are built from their tags before the HTML is parsed: left to
// the parser, a mark whose tags Markdown put at different depths was closed
// early (`rehypeSpoilerMarks`).
export const rehypePlugins = [
  rehypeSpoilerMarks,
  rehypeRaw,
  [rehypeSanitize, sanitizeSchema],
  rehypeEmoji,
] as never[];
export const reviewRehypePlugins = [
  rehypeSpoilerMarks,
  rehypeRaw,
  [rehypeSanitize, reviewSanitizeSchema],
  rehypeEmoji,
] as never[];
