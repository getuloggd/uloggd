import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  DIALECTS,
  dialectHas,
  type DialectName,
  type RichMarkName,
  type RichNodeName,
} from "@/shared/text/markdown/dialects";

/**
 * The full editor's tools (docs/architecture/rich-text.md, section 3): the
 * same groups, labels and "+" menu as CodeMirror's Markdown editor had, each
 * one an edit of the text as typed (`source-commands.ts`). Plain data, so a
 * test holds the toolbar of each dialect.
 */
export type RichTool =
  | "bold"
  | "italic"
  | "strikethrough"
  | "link"
  | "image"
  | "imagesize"
  | "youtube"
  | "code"
  | "codeblock"
  | "ul"
  | "ol"
  | "checklist"
  | "quote"
  | "spoiler"
  | "spoilerimage"
  | "hr"
  | "alert"
  | "center"
  | "desktop"
  | "mobile"
  | "mention"
  | "game"
  | "gamemini"
  | "gamegrid"
  | "gamegridauto"
  | "table"
  | "details"
  | "lang"
  | "theme";

/** What a tool needs from the dialect's schema. */
const NEEDS: Record<RichTool, RichNodeName | RichMarkName> = {
  bold: "bold",
  italic: "italic",
  strikethrough: "strike",
  link: "link",
  image: "image",
  imagesize: "image",
  youtube: "paragraph",
  code: "code",
  codeblock: "codeBlock",
  ul: "bulletList",
  ol: "orderedList",
  checklist: "taskList",
  quote: "blockquote",
  spoiler: "spoiler",
  spoilerimage: "spoilerImage",
  hr: "horizontalRule",
  alert: "callout",
  center: "region",
  desktop: "region",
  mobile: "region",
  mention: "mention",
  game: "gameEmbed",
  gamemini: "gameEmbed",
  gamegrid: "gameEmbed",
  gamegridauto: "gameEmbed",
  // Edited as their Markdown, in a source block (owner decision,
  // 2026-10-22), where the dialect reads GitHub's tables.
  table: "sourceBlock",
  details: "details",
  lang: "region",
  theme: "region",
};

/** Whether the dialect can hold what the tool makes. */
export function toolAvailable(dialect: DialectName, tool: RichTool) {
  if (!dialectHas(dialect, NEEDS[tool])) return false;
  const { imageSize, renderer, gfm } = DIALECTS[dialect];
  // A size is kept only where the page keeps it; a YouTube address is a
  // player only on the showcase's page.
  if (tool === "imagesize") return imageSize;
  if (tool === "youtube") return renderer === "showcase";
  if (tool === "table") return gfm && renderer === "showcase";
  return true;
}

/** Tools whose state shows on their button (`aria-pressed`). */
export const TOGGLE_TOOLS = new Set<RichTool>([
  "bold",
  "italic",
  "strikethrough",
  "link",
  "code",
  "codeblock",
  "ul",
  "ol",
  "checklist",
  "quote",
  "spoiler",
]);

export type InsertGroup = {
  titlePt: string;
  titleEn: string;
  titleEs: string;
  tools: RichTool[];
};

type Layout = { groups: RichTool[][]; insert: InsertGroup[] | null };

/** The showcase: what someone reaches for on the bar, the rest under "+". */
const SHOWCASE: Layout = {
  groups: [
    ["bold", "italic", "strikethrough"],
    ["link", "image"],
    ["ul", "ol", "checklist"],
    ["quote", "code"],
  ],
  insert: [
    {
      titlePt: "Jogos",
      titleEn: "Games",
      titleEs: "Juegos",
      tools: ["game", "gamemini", "gamegrid", "gamegridauto", "mention"],
    },
    {
      titlePt: "Texto",
      titleEn: "Text",
      titleEs: "Texto",
      tools: [
        "bold",
        "italic",
        "strikethrough",
        "link",
        "quote",
        "ul",
        "ol",
        "checklist",
      ],
    },
    {
      titlePt: "Mídia",
      titleEn: "Media",
      titleEs: "Medios",
      tools: ["image", "imagesize", "youtube", "spoilerimage", "spoiler"],
    },
    {
      titlePt: "Blocos",
      titleEn: "Blocks",
      titleEs: "Bloques",
      tools: ["code", "codeblock", "table", "alert", "details", "hr"],
    },
    {
      titlePt: "uloggd",
      titleEn: "uloggd",
      titleEs: "uloggd",
      tools: ["center", "lang", "theme", "desktop", "mobile"],
    },
  ],
};

/** The review: everything on the bar, no "+" menu. */
const REVIEW: Layout = {
  groups: [
    ["bold", "italic", "strikethrough"],
    ["link", "quote", "code"],
    ["ul", "ol"],
    ["mention", "spoiler"],
    ["image", "spoilerimage"],
  ],
  insert: null,
};

export type Toolbar = {
  /** The heading menu (H1 to H6) at the bar's start. */
  heading: boolean;
  groups: RichTool[][];
  /** The "+" menu, or null where the dialect has none. */
  insert: InsertGroup[] | null;
};

/** The bar for a dialect: its layout, less what the dialect cannot hold. */
export function toolbarFor(dialect: DialectName): Toolbar {
  const layout = dialect === "showcase" ? SHOWCASE : REVIEW;
  const keep = (tools: RichTool[]) =>
    tools.filter((tool) => toolAvailable(dialect, tool));
  const groups = layout.groups.map(keep).filter((group) => group.length);
  const insert = layout.insert
    ?.map((group) => ({ ...group, tools: keep(group.tools) }))
    .filter((group) => group.tools.length);
  return {
    heading: dialectHas(dialect, "heading"),
    groups,
    insert: insert?.length ? insert : null,
  };
}

/** Every tool a dialect's bar or menu offers, once each. */
export function toolsOf(toolbar: Toolbar) {
  return [
    ...new Set([
      ...toolbar.groups.flat(),
      ...(toolbar.insert ?? []).flatMap((group) => group.tools),
    ]),
  ];
}

/**
 * The keys of the shortcuts the labels name (TipTap's key names: `Mod` is
 * Ctrl, or Cmd on a Mac). Bold, italic, inline code and strikethrough are
 * every source field's (`SourceShortcuts`); the link, the lists and the code
 * block are the long editor's own (`SourceToolShortcuts`), each where the
 * dialect's bar offers the tool.
 */
export const TOOL_SHORTCUTS: Partial<Record<RichTool, string>> = {
  bold: "Mod-b",
  italic: "Mod-i",
  link: "Mod-k",
  code: "Mod-e",
  strikethrough: "Mod-Shift-x",
  ul: "Mod-Shift-l",
  ol: "Mod-Shift-o",
  codeblock: "Mod-Shift-c",
};

/**
 * A shortcut's keys as a label writes them: `Mod-Shift-x` is
 * `Ctrl+Shift+X`. `Mod` is Cmd on a Mac; the labels say Ctrl, as the
 * buttons' tooltips always have, since the server draws them. The
 * formatting guide, drawn in the browser alone, asks for an Apple
 * keyboard's (`apple`), written as the Studio's shortcut list writes them:
 * `⌘Shift+X`.
 */
export function shortcutKeys(shortcut: string, apple = false) {
  return shortcut
    .split("-")
    .map((key) =>
      key === "Mod"
        ? apple
          ? "⌘"
          : "Ctrl"
        : key.length === 1
          ? key.toUpperCase()
          : key,
    )
    .join("+")
    .replace("⌘+", "⌘");
}

/** The tools whose label names their keys. */
const KEYS_IN_LABEL = new Set<RichTool>([
  "bold",
  "italic",
  "strikethrough",
  "link",
]);

/**
 * A tool's name, as its button's label and tooltip say it: with its keys
 * where the label names them, and the spoiler's syntax.
 */
export function toolLabel(tool: RichTool, lang: UiLang): string {
  const name = toolName(tool, lang);
  // The syntax in the name, so the button teaches it: typing it works too.
  if (tool === "spoiler")
    return `${name} (${tri(lang, "||texto||", "||text||", "||texto||")})`;
  const keys = KEYS_IN_LABEL.has(tool) ? TOOL_SHORTCUTS[tool] : undefined;
  return keys ? `${name} (${shortcutKeys(keys)})` : name;
}

/**
 * A tool's name alone, without the keys or the syntax its label adds: the
 * label's, and the formatting guide's (`format-help.ts`).
 */
export function toolName(tool: RichTool, lang: UiLang): string {
  const t = uiText(lang);
  const names: Record<RichTool, string> = {
    bold: tri(lang, "Negrito", "Bold", "Negrita"),
    italic: tri(lang, "Itálico", "Italic", "Cursiva"),
    strikethrough: tri(lang, "Riscado", "Strikethrough", "Tachado"),
    link: "Link",
    image: tri(lang, "Imagem", "Image", "Imagen"),
    imagesize: tri(
      lang,
      "Imagem com tamanho",
      "Sized image",
      "Imagen con tamaño",
    ),
    youtube: "YouTube",
    code: tri(lang, "Código em linha", "Inline code", "Código en línea"),
    codeblock: tri(lang, "Bloco de código", "Code block", "Bloque de código"),
    ul: t.list,
    ol: tri(lang, "Lista numerada", "Numbered list", "Lista numerada"),
    checklist: "Checklist",
    quote: tri(lang, "Citação", "Quote", "Cita"),
    spoiler: "Spoiler",
    spoilerimage: tri(
      lang,
      "Imagem com spoiler",
      "Spoiler image",
      "Imagen con spoiler",
    ),
    hr: tri(lang, "Separador", "Divider", "Separador"),
    alert: tri(lang, "Destaque", "Callout", "Destacado"),
    center: tri(lang, "Centralizar", "Center", "Centrar"),
    theme: tri(lang, "Texto por tema", "Text per theme", "Texto por tema"),
    desktop: tri(lang, "Somente desktop", "Desktop only", "Solo escritorio"),
    mobile: tri(lang, "Somente mobile", "Mobile only", "Solo móvil"),
    mention: tri(lang, "Mencionar", "Mention", "Mencionar"),
    game: tri(lang, "Card de jogo", "Game card", "Tarjeta de juego"),
    gamemini: tri(lang, "Card compacto", "Compact card", "Tarjeta compacta"),
    gamegrid: tri(lang, "Grade de jogos", "Game grid", "Cuadrícula de juegos"),
    gamegridauto: tri(
      lang,
      "Carrossel de jogos",
      "Game carousel",
      "Carrusel de juegos",
    ),
    table: tri(lang, "Tabela", "Table", "Tabla"),
    details: tri(
      lang,
      "Seção recolhível",
      "Collapsible section",
      "Sección plegable",
    ),
    lang: tri(
      lang,
      "Texto por idioma",
      "Text per language",
      "Texto por idioma",
    ),
  };
  return names[tool];
}
