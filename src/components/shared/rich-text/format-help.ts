import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  DIALECTS,
  dialectHas,
  writesFormat,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import {
  shortcutKeys,
  TOOL_SHORTCUTS,
  toolbarFor,
  toolName,
  toolsOf,
  type RichTool,
} from "./toolbar-tools";

/*
 * The formatting guide behind a rich text field's "?" button
 * (docs/architecture/rich-text.md, section 3, "The formatting guide"): what
 * the field's page draws, how to write each, its keys where the field has
 * them, and the field's limit. Every answer is read from the field's
 * dialect (`dialects.ts`), never written per field, so a comment's guide
 * and a review's cannot drift from what their pages draw.
 * `format-help.test.mts` holds each format to the page's own reading of
 * its sample (`reading.ts`) in every dialect: what is listed is drawn, and
 * what is left out does what the guide's last line says (`restNote`).
 *
 * Plain data and words, with no React and no reading in it: the guide's
 * chunk (`format-help-body.tsx`) loads only when the button is pressed.
 */

/** Which shell the field is: the compact field or the long editor. */
export type FormatSurface = "compact" | "full";

/** The formats no bar tool writes, named by the guide itself (`OWN_NAMES`). */
type OwnFormatId = "heading" | "emoji" | "footnote" | "html";

export type FormatId = RichTool | OwnFormatId;

export type FormatGroupId = "text" | "blocks" | "media" | "games" | "uloggd";

type Words = (lang: UiLang) => string;

type Format = {
  id: FormatId;
  group: FormatGroupId;
  /** Whether the dialect's page draws it. */
  drawn: (dialect: DialectName) => boolean;
  /** What to type, in the reader's language, as the field's page reads it. */
  source: (lang: UiLang, dialect: DialectName) => string;
  /** What the page is given to show the look, where it is not the source. */
  shown?: Words;
  /**
   * The look in words, where no sample can show it: a picture, a player
   * or a game's card need what the author links to, and a theme's, a
   * language's or a screen's text shows in one place only.
   */
  look?: Words;
  /** A line under the name: how to bring it up, or what else it takes. */
  hint?: (lang: UiLang, dialect: DialectName) => string | null;
  /**
   * Whether its look takes the entry's whole width, under what to type,
   * rather than the half beside it: the page draws a table at least 320px
   * wide (`.markdown-body table`), which the half cut off on a phone and
   * on a computer alike. On a 320px phone the whole width is 280px, and an
   * inert look cannot scroll, so there the guide's table takes the width
   * it has (`format-help-body.tsx`).
   */
  wide?: true;
};

const disabled = (dialect: DialectName, construct: string) =>
  (DIALECTS[dialect].disabledConstructs as readonly string[]).includes(
    construct,
  );

/** Drawn by a full renderer (`MarkdownContent`): the note, the review, the showcase. */
const fullPage = (dialect: DialectName) =>
  DIALECTS[dialect].renderer !== "compact";

/**
 * Drawn by the showcase's renderer, the only one whose sanitizer keeps a
 * table, a box to tick, a callout, `<details>`, the site's own tags and the
 * games, and the only one that turns a YouTube address into a player.
 */
const showcasePage = (dialect: DialectName) =>
  DIALECTS[dialect].renderer === "showcase";

/**
 * Whether the page colours a code block by the language its fence names.
 * The compact renderer (`RichText`) draws each block through `CodeBlock`,
 * which loads the highlighter for a language it knows (`highlight.ts`);
 * `MarkdownContent`, the review's, the note's and the showcase's, draws the
 * code as read, in one colour, whatever the fence names.
 * `format-help.test.mts` holds this to the two renderers.
 */
const highlightsCode = (dialect: DialectName) =>
  DIALECTS[dialect].renderer === "compact";

const FORMATS: readonly Format[] = [
  {
    id: "bold",
    group: "text",
    drawn: (dialect) => writesFormat(dialect, "strong"),
    source: (lang) => tri(lang, "**negrito**", "**bold**", "**negrita**"),
  },
  {
    id: "italic",
    group: "text",
    drawn: (dialect) => writesFormat(dialect, "emphasis"),
    source: (lang) => tri(lang, "*itálico*", "*italic*", "*cursiva*"),
  },
  {
    id: "strikethrough",
    group: "text",
    drawn: (dialect) => writesFormat(dialect, "strike"),
    source: (lang) => tri(lang, "~~riscado~~", "~~struck~~", "~~tachado~~"),
  },
  {
    id: "code",
    group: "text",
    drawn: (dialect) => writesFormat(dialect, "code"),
    source: (lang) => tri(lang, "`código`", "`code`", "`código`"),
  },
  {
    id: "spoiler",
    group: "text",
    drawn: (dialect) => writesFormat(dialect, "spoiler"),
    source: (lang) => tri(lang, "||texto||", "||text||", "||texto||"),
    hint: (lang) =>
      tri(
        lang,
        "Fica coberto até quem lê pedir para ver.",
        "Stays covered until the reader asks to see it.",
        "Queda cubierto hasta que quien lee pida verlo.",
      ),
  },
  {
    id: "link",
    group: "text",
    drawn: (dialect) =>
      fullPage(dialect) && !disabled(dialect, "labelStartLink"),
    source: () => "[uloggd](https://uloggd.com)",
    // GitHub's syntax links a bare address (`https://...`, `www.`).
    hint: (lang, dialect) =>
      DIALECTS[dialect].gfm
        ? tri(
            lang,
            "Um endereço escrito sozinho também vira link.",
            "An address written on its own becomes a link too.",
            "Una dirección escrita sola también se vuelve enlace.",
          )
        : null,
  },
  {
    id: "mention",
    group: "text",
    drawn: (dialect) => dialectHas(dialect, "mention"),
    source: () => "@ana",
    hint: (lang) =>
      tri(
        lang,
        "Digite @ e o começo do nome para escolher a pessoa.",
        "Type @ and the start of a name to pick the person.",
        "Escribe @ y el comienzo del nombre para elegir a la persona.",
      ),
  },
  {
    // Every renderer draws the emoji in the text as Twemoji (`rehypeEmoji`),
    // and every field writes the emoji itself, from `:` or the button.
    id: "emoji",
    group: "text",
    drawn: () => true,
    source: () => ":fire:",
    shown: () => "🔥",
    hint: (lang) =>
      tri(
        lang,
        "Digite : e duas letras do nome em inglês para escolher, ou use o botão de emoji.",
        "Type : and two letters of its name to pick one, or use the emoji button.",
        "Escribe : y dos letras del nombre en inglés para elegir uno, o usa el botón de emoji.",
      ),
  },
  {
    // The showcase's sanitizer keeps GitHub's tags (`sanitizeSchema`, built
    // on `defaultSchema`); the review's keeps only those of the formats
    // above, so its page and the note's drop the rest (`restNote`).
    id: "html",
    group: "text",
    drawn: showcasePage,
    source: () => "x<sup>2</sup> H<sub>2</sub>O <kbd>Enter</kbd>",
    hint: (lang) =>
      tri(
        lang,
        "Também valem <b>, <i>, <ins>, <s> e <q>, entre outras.",
        "<b>, <i>, <ins>, <s> and <q> work too, among others.",
        "También valen <b>, <i>, <ins>, <s> y <q>, entre otras.",
      ),
  },
  {
    id: "heading",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "headingAtx"),
    source: (lang) => tri(lang, "# Título", "# Heading", "# Encabezado"),
    hint: (lang) =>
      tri(
        lang,
        "De # a ######, do maior ao menor.",
        "From # to ######, largest to smallest.",
        "De # a ######, del más grande al más pequeño.",
      ),
  },
  {
    id: "quote",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "blockQuote"),
    source: (lang) => tri(lang, "> Uma citação", "> A quote", "> Una cita"),
  },
  {
    id: "ul",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "list"),
    source: (lang) => tri(lang, "- Um\n- Dois", "- One\n- Two", "- Uno\n- Dos"),
  },
  {
    id: "ol",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "list"),
    source: (lang) =>
      tri(lang, "1. Um\n2. Dois", "1. One\n2. Two", "1. Uno\n2. Dos"),
  },
  {
    id: "checklist",
    group: "blocks",
    drawn: (dialect) => showcasePage(dialect) && DIALECTS[dialect].gfm,
    source: (lang) =>
      tri(
        lang,
        "- [ ] A fazer\n- [x] Feito",
        "- [ ] To do\n- [x] Done",
        "- [ ] Pendiente\n- [x] Hecho",
      ),
  },
  {
    // A language after the fence, and the line saying what it does, only
    // where the page colours by it: elsewhere the name changes nothing the
    // reader sees, and the sample would promise colours the page never draws.
    id: "codeblock",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "codeFenced"),
    source: (lang, dialect) =>
      [
        `\`\`\`${highlightsCode(dialect) ? "js" : ""}`,
        tri(lang, "const nota = 10;", "const score = 10;", "const nota = 10;"),
        "```",
      ].join("\n"),
    hint: (lang, dialect) =>
      highlightsCode(dialect)
        ? tri(
            lang,
            "O nome de uma linguagem depois de ```, como js ou py, colore o código.",
            "A language's name after ```, such as js or py, colours the code.",
            "El nombre de un lenguaje tras ```, como js o py, colorea el código.",
          )
        : null,
  },
  {
    id: "hr",
    group: "blocks",
    drawn: (dialect) => !disabled(dialect, "thematicBreak"),
    source: () => "---",
  },
  {
    id: "table",
    group: "blocks",
    drawn: (dialect) => showcasePage(dialect) && DIALECTS[dialect].gfm,
    wide: true,
    source: (lang) =>
      tri(
        lang,
        "| Jogo | Nota |\n| --- | --- |\n| Celeste | 10 |",
        "| Game | Score |\n| --- | --- |\n| Celeste | 10 |",
        "| Juego | Nota |\n| --- | --- |\n| Celeste | 10 |",
      ),
  },
  {
    // The words the bar's tool writes (`toolSource`).
    id: "alert",
    group: "blocks",
    drawn: showcasePage,
    source: (lang) =>
      `:::info\n${tri(lang, "Texto do alerta", "Alert text", "Texto del aviso")}\n:::`,
    hint: (lang) =>
      tri(
        lang,
        "Troque info por tip, warning ou danger para mudar a cor.",
        "Swap info for tip, warning or danger to change its colour.",
        "Cambia info por tip, warning o danger para cambiar el color.",
      ),
  },
  {
    id: "details",
    group: "blocks",
    drawn: showcasePage,
    source: (lang) =>
      `<details>\n<summary>${tri(lang, "Título da seção", "Section title", "Título de la sección")}</summary>\n\n${tri(lang, "texto", "text", "texto")}\n\n</details>`,
  },
  {
    // GitHub's footnote: the full renderers read it with the rest of that
    // syntax, the compact ones none of it. The number does not take the
    // reader to the note (the sanitizer prefixes the note's id a second
    // time), so the hint says where it shows and no more.
    id: "footnote",
    group: "blocks",
    drawn: (dialect) => fullPage(dialect) && DIALECTS[dialect].gfm,
    source: (lang) =>
      tri(
        lang,
        "Uma frase[^1]\n\n[^1]: A nota.",
        "A sentence[^1]\n\n[^1]: The note.",
        "Una frase[^1]\n\n[^1]: La nota.",
      ),
    hint: (lang) =>
      tri(
        lang,
        "A nota aparece numerada no fim do texto.",
        "The note shows, numbered, at the end of the text.",
        "La nota aparece numerada al final del texto.",
      ),
  },
  {
    id: "image",
    group: "media",
    drawn: (dialect) =>
      fullPage(dialect) && !disabled(dialect, "labelStartImage"),
    source: (lang) => `![${uiText(lang).description}](https://…)`,
    look: (lang) =>
      tri(
        lang,
        "A imagem, de um endereço https",
        "The picture, from an https address",
        "La imagen, desde una dirección https",
      ),
  },
  {
    id: "imagesize",
    group: "media",
    drawn: (dialect) => DIALECTS[dialect].imageSize,
    source: () => '<img src="https://…" width="300" />',
    look: (lang) =>
      tri(
        lang,
        "A imagem com 300 pixels de largura",
        "The picture, 300 pixels wide",
        "La imagen, de 300 píxeles de ancho",
      ),
  },
  {
    id: "spoilerimage",
    group: "media",
    drawn: fullPage,
    source: (lang) =>
      `<spoilerimg src="https://…" alt="${uiText(lang).description}" />`,
    look: (lang) =>
      tri(
        lang,
        "A imagem coberta até quem lê pedir para ver",
        "The picture, covered until the reader asks to see it",
        "La imagen cubierta hasta que quien lee pida verla",
      ),
  },
  {
    id: "youtube",
    group: "media",
    drawn: showcasePage,
    source: () => "https://www.youtube.com/watch?v=…",
    look: (lang) =>
      tri(
        lang,
        "O vídeo, num player",
        "The video, in a player",
        "El video, en un reproductor",
      ),
    hint: (lang) =>
      tri(
        lang,
        "O endereço sozinho na linha.",
        "The address on a line of its own.",
        "La dirección sola en su línea.",
      ),
  },
  {
    id: "game",
    group: "games",
    drawn: showcasePage,
    source: () => "!game(celeste)",
    look: (lang) =>
      tri(lang, "O card do jogo", "The game's card", "La tarjeta del juego"),
    hint: (lang) =>
      tri(
        lang,
        "Entre parênteses, o jogo como aparece no endereço da página dele.",
        "In the parentheses, the game as its page's address writes it.",
        "Entre paréntesis, el juego como aparece en la dirección de su página.",
      ),
  },
  {
    id: "gamemini",
    group: "games",
    drawn: showcasePage,
    source: () => "!game:mini(celeste)",
    look: (lang) =>
      tri(
        lang,
        "Um card menor do jogo",
        "A smaller card of the game",
        "Una tarjeta más pequeña del juego",
      ),
  },
  {
    id: "gamegrid",
    group: "games",
    drawn: showcasePage,
    source: () => "!game:grid(celeste, hades+)",
    look: (lang) =>
      tri(
        lang,
        "Os jogos em grade; um + depois do jogo o marca como favorito",
        "The games in a grid; a + after a game marks it as a favourite",
        "Los juegos en cuadrícula; un + tras el juego lo marca como favorito",
      ),
  },
  {
    id: "gamegridauto",
    group: "games",
    drawn: showcasePage,
    source: () => "!game:grid-auto(celeste, hades)",
    look: (lang) =>
      tri(
        lang,
        "Os jogos num carrossel que passa sozinho",
        "The games in a carousel that moves by itself",
        "Los juegos en un carrusel que avanza solo",
      ),
  },
  {
    // The bar's wrapper: a blank line inside the tags, or the page reads the
    // Markdown in them as the tag's HTML.
    id: "center",
    group: "uloggd",
    drawn: showcasePage,
    source: (lang) =>
      `<center>\n\n${tri(lang, "texto", "text", "texto")}\n\n</center>`,
  },
  {
    id: "lang",
    group: "uloggd",
    drawn: showcasePage,
    source: () =>
      "<pt>\n\nOlá\n\n</pt>\n<en>\n\nHello\n\n</en>\n<es>\n\nHola\n\n</es>",
    look: (lang) =>
      tri(
        lang,
        "Cada um aparece só para quem lê o site nesse idioma",
        "Each shows only to readers of the site in that language",
        "Cada uno se muestra solo a quien lee el sitio en ese idioma",
      ),
  },
  {
    id: "theme",
    group: "uloggd",
    drawn: showcasePage,
    source: (lang) =>
      tri(
        lang,
        "<dark>\n\nNo tema escuro\n\n</dark>\n<light>\n\nNo tema claro\n\n</light>",
        "<dark>\n\nOn the dark theme\n\n</dark>\n<light>\n\nOn the light theme\n\n</light>",
        "<dark>\n\nEn el tema oscuro\n\n</dark>\n<light>\n\nEn el tema claro\n\n</light>",
      ),
    look: (lang) =>
      tri(
        lang,
        "Cada um aparece só no seu tema",
        "Each shows only on its theme",
        "Cada uno se muestra solo en su tema",
      ),
  },
  {
    id: "desktop",
    group: "uloggd",
    drawn: showcasePage,
    source: (lang) =>
      `<desktop>\n\n${tri(lang, "texto", "text", "texto")}\n\n</desktop>`,
    look: (lang) =>
      tri(
        lang,
        "Só aparece em telas largas, no computador e no tablet",
        "Shows only on wide screens, a computer's or a tablet's",
        "Solo se muestra en pantallas anchas, en el ordenador y la tableta",
      ),
  },
  {
    id: "mobile",
    group: "uloggd",
    drawn: showcasePage,
    source: (lang) =>
      `<mobile>\n\n${tri(lang, "texto", "text", "texto")}\n\n</mobile>`,
    look: (lang) =>
      tri(
        lang,
        "Só aparece no celular",
        "Shows only on phones",
        "Solo se muestra en el móvil",
      ),
  },
];

/** The groups in the order the guide shows them, named as the "+" menu names its own. */
const GROUPS: readonly { id: FormatGroupId; title: Words }[] = [
  { id: "text", title: (lang) => tri(lang, "Texto", "Text", "Texto") },
  { id: "blocks", title: (lang) => tri(lang, "Blocos", "Blocks", "Bloques") },
  { id: "media", title: (lang) => tri(lang, "Mídia", "Media", "Medios") },
  { id: "games", title: (lang) => uiText(lang).games },
  { id: "uloggd", title: () => "uloggd" },
];

/** The heading's name, as the long editor's heading menu says it. */
/**
 * The names of the formats no bar tool writes. The heading's is the long
 * editor's heading menu's.
 */
const OWN_NAMES: Record<OwnFormatId, Words> = {
  heading: (lang) => tri(lang, "Título", "Heading", "Encabezado"),
  emoji: () => "Emoji",
  footnote: (lang) => tri(lang, "Nota de rodapé", "Footnote", "Nota al pie"),
  html: () => "HTML",
};

const ownFormat = (id: FormatId): id is OwnFormatId => id in OWN_NAMES;

/** Every source field's keys (`SourceShortcuts`), where the page draws the format. */
const FIELD_KEYS = new Set<FormatId>([
  "bold",
  "italic",
  "code",
  "strikethrough",
]);

/**
 * The long editor's own keys (`SourceToolShortcuts`), where its bar offers
 * the tool.
 */
const LONG_KEYS = new Set<FormatId>(["link", "ul", "ol", "codeblock"]);

/** The formats a dialect's page draws, in the guide's order. */
export function formatIds(dialect: DialectName): FormatId[] {
  return FORMATS.filter((format) => format.drawn(dialect)).map(
    (format) => format.id,
  );
}

/** Every format the guide knows, drawn or not, for the tests. */
export const FORMAT_IDS: readonly FormatId[] = FORMATS.map(
  (format) => format.id,
);

/** A format's sample as typed in a dialect's field, for the tests. */
export function formatSource(id: FormatId, lang: UiLang, dialect: DialectName) {
  const format = FORMATS.find((one) => one.id === id);
  if (!format) throw new Error(`no format ${id}`);
  return {
    source: format.source(lang, dialect),
    shown: format.shown?.(lang) ?? null,
  };
}

/** The keys that write a format in this field, or null. */
function keysFor(
  id: FormatId,
  dialect: DialectName,
  surface: FormatSurface,
  apple: boolean,
): string | null {
  if (ownFormat(id)) return null;
  const shortcut = TOOL_SHORTCUTS[id];
  if (!shortcut) return null;
  if (FIELD_KEYS.has(id)) return shortcutKeys(shortcut, apple);
  if (
    surface === "full" &&
    LONG_KEYS.has(id) &&
    toolsOf(toolbarFor(dialect)).includes(id)
  )
    return shortcutKeys(shortcut, apple);
  return null;
}

export type FormatEntry = {
  id: FormatId;
  name: string;
  /** What to type, as the field holds it. */
  source: string;
  /** What the page draws for the look, or null where `look` says it. */
  shown: string | null;
  look: string | null;
  keys: string | null;
  hint: string | null;
  /** Whether the look sits under what to type, the entry's whole width. */
  wide: boolean;
};

export type FormatGroup = {
  id: FormatGroupId;
  title: string;
  entries: FormatEntry[];
};

export type FormatGuide = {
  groups: FormatGroup[];
  /** The field's other rules, after the formats: the limit last but one. */
  notes: string[];
};

/** How the limit is counted, as the dialect's own count does (`measureText`). */
function limitNote(dialect: DialectName, limit: number, lang: UiLang) {
  const { unit, measured } = DIALECTS[dialect].limit;
  const count = limit.toLocaleString(lang);
  const parts = [
    tri(
      lang,
      `Até ${count} caracteres`,
      `Up to ${count} characters`,
      `Hasta ${count} caracteres`,
    ),
  ];
  if (measured !== "asIs")
    parts.push(
      tri(
        lang,
        "espaços e linhas em branco no começo e no fim não contam",
        "spaces and blank lines at the start and the end do not count",
        "los espacios y las líneas en blanco al principio y al final no cuentan",
      ),
    );
  if (unit === "utf16")
    parts.push(
      tri(
        lang,
        "um emoji conta como 2 ou mais",
        "an emoji counts as 2 or more",
        "un emoji cuenta como 2 o más",
      ),
    );
  return `${parts.join("; ")}.`;
}

/**
 * What the page does with the formatting the guide leaves out, its last
 * line, as each renderer does it. A compact renderer reads no other syntax
 * (section 6), so the rest shows as typed. The full ones read all of
 * Markdown and HTML, and their sanitizers drop each element they do not
 * keep, leaving its text: the review's (a review's page and a note's) keeps
 * the formats it lists alone, the showcase's GitHub's tags as well. The
 * review's examples work on the showcase's page and not on its own, which
 * is where a writer would look for them. `format-help.test.mts` reads the
 * rest and the tags named here through each page.
 */
function restNote(dialect: DialectName, lang: UiLang) {
  switch (DIALECTS[dialect].renderer) {
    case "compact":
      return tri(
        lang,
        "Outras formatações aparecem aqui como foram escritas.",
        "Other formatting shows here as typed.",
        "Otros formatos se muestran aquí tal como se escribieron.",
      );
    case "review":
      return tri(
        lang,
        "Outras formatações, como tabelas, destaques e as tags <sup> e <center>, não funcionam aqui: aparece só o texto.",
        "Other formatting, such as tables, callouts and the <sup> and <center> tags, does not work here: only the text shows.",
        "Otros formatos, como tablas, destacados y las etiquetas <sup> y <center>, no funcionan aquí: solo se ve el texto.",
      );
    case "showcase":
      return tri(
        lang,
        "Outras tags HTML, como <u> e <mark>, não funcionam aqui: aparece só o texto.",
        "Other HTML tags, such as <u> and <mark>, do not work here: only the text shows.",
        "Otras etiquetas HTML, como <u> y <mark>, no funcionan aquí: solo se ve el texto.",
      );
  }
}

/**
 * The guide for one field: the formats its page draws, by group, and its
 * other rules. `limit` is the field's own (a caption's differs by field),
 * or null where it has none. `apple` writes the keys as an Apple keyboard
 * does (`shortcutKeys`).
 */
export function formatGuide(
  dialect: DialectName,
  surface: FormatSurface,
  lang: UiLang,
  limit: number | null,
  apple = false,
): FormatGuide {
  const ids = new Set(formatIds(dialect));
  const groups = GROUPS.map(({ id, title }) => ({
    id,
    title: title(lang),
    entries: FORMATS.filter(
      (format) => format.group === id && ids.has(format.id),
    ).map((format): FormatEntry => ({
      id: format.id,
      name: ownFormat(format.id)
        ? OWN_NAMES[format.id](lang)
        : toolName(format.id, lang),
      source: format.source(lang, dialect),
      shown: format.look
        ? null
        : (format.shown?.(lang) ?? format.source(lang, dialect)),
      look: format.look?.(lang) ?? null,
      keys: keysFor(format.id, dialect, surface, apple),
      hint: format.hint?.(lang, dialect) ?? null,
      wide: format.wide ?? false,
    })),
  })).filter((group) => group.entries.length);

  const { multiline, enter } = DIALECTS[dialect];
  const notes: string[] = [];
  if (!multiline)
    notes.push(tri(lang, "Uma linha só.", "One line only.", "Una sola línea."));
  if (enter === "send")
    notes.push(
      tri(
        lang,
        "No computador, Enter envia e Shift+Enter começa outra linha; no celular, Enter começa outra linha.",
        "On a computer, Enter sends and Shift+Enter starts a new line; on a phone, Enter starts a new line.",
        "En el ordenador, Enter envía y Shift+Enter empieza otra línea; en el móvil, Enter empieza otra línea.",
      ),
    );
  // A note naming a key says it is the computer's, as the Enter one does:
  // the list shows on a phone too, where the keys' chips are hidden.
  if (ids.has("codeblock"))
    notes.push(
      tri(
        lang,
        "No computador, dentro de um bloco de código, Tab recua a linha e Shift+Tab desfaz o recuo.",
        "On a computer, inside a code block, Tab indents the line and Shift+Tab outdents it.",
        "En el ordenador, dentro de un bloque de código, Tab sangra la línea y Shift+Tab quita la sangría.",
      ),
    );
  if (surface === "full") {
    // The long editor's own (`SourceToolShortcuts`).
    const indent = shortcutKeys("Mod-]", apple);
    const outdent = shortcutKeys("Mod-[", apple);
    notes.push(
      tri(
        lang,
        `No computador, ${indent} e ${outdent} aumentam e diminuem o recuo das linhas selecionadas.`,
        `On a computer, ${indent} and ${outdent} indent and outdent the selected lines.`,
        `En el ordenador, ${indent} y ${outdent} aumentan y reducen la sangría de las líneas seleccionadas.`,
      ),
    );
  }
  if (limit !== null) notes.push(limitNote(dialect, limit, lang));
  notes.push(restNote(dialect, lang));
  return { groups, notes };
}
