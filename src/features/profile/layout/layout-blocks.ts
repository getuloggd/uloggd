import { z } from "zod";
import {
  ALL_DEVICES,
  BLOCK_STYLE_ADDITIONS,
  GAME_SLUG,
  LAYOUT_ID,
  LAYOUT_LIMITS,
  PUBLIC_REF,
  blockStyleSchema,
  blockVisibilitySchema,
  imageSourceSchema,
  layoutSchemaFor,
  bodyText,
  lineText,
  type BlockStyle,
} from "./profile-layout";

/**
 * Every kind of block a profile can hold, in one place.
 *
 * A definition says what the editor and the server need to know about a type
 * without saying how it looks: its name, its category, how many a profile may
 * have, whether it can be removed, its configuration and that configuration's
 * defaults. The renderer and the editor each keep a map from type to their own
 * implementation, typed as `Record<BlockType, ...>`, so adding a type here is
 * a compile error until both have one.
 *
 * Every type here is native: drawn by uloggd from uloggd's own data. Nothing
 * a block is configured with is markup, script or a URL; content is either the
 * owner's text, rendered through the same sanitizer as the showcase, or a
 * reference (a slug, a public id) that the renderer resolves through the
 * normal read path and its permissions. `docs/architecture/profile-studio.md`
 * describes how integrations and third-party widgets would be added later.
 */

type Tri = readonly [pt: string, en: string, es: string];

/**
 * The palette's groups, in its order. Only the palette reads them; a stored
 * layout names block types, never a category, so one can go or change
 * without touching a saved profile. The profile's counts ("Números") had a
 * category of their own, with that one block in it: titled, it said the
 * word twice, and untitled it read as part of the group above (2026-10-26).
 * They sit with the profile's other facts, under "Identidade".
 */
export const BLOCK_CATEGORIES = [
  "identity",
  "games",
  "charts",
  "community",
  "presentation",
] as const;
export type BlockCategory = (typeof BLOCK_CATEGORIES)[number];

export const CATEGORY_NAMES: Record<BlockCategory, Tri> = {
  identity: ["Identidade", "Identity", "Identidad"],
  // Not "Jogos": its first block is named that, and the title over it said
  // the word twice (owner, 2026-10-26).
  games: ["Biblioteca", "Library", "Biblioteca"],
  // What the profile's numbers look like drawn: the activity map and the
  // genre chart (2026-12-01). The counts stay under "Identidade", above.
  charts: ["Gráficos", "Charts", "Gráficos"],
  community: ["Comunidade", "Community", "Comunidad"],
  presentation: ["Apresentação", "Presentation", "Presentación"],
};

/**
 * The text rules (control characters refused, no line breaks on a single
 * line) live with the shared pieces in `profile-layout.ts`.
 */
const line = lineText;
const title = line(LAYOUT_LIMITS.title);
export { GAME_SLUG, PUBLIC_REF };

/**
 * Values are only ever added to these lists, at the end. A stored layout
 * names the ones it uses, so every document saved before an addition still
 * parses; a replica that predates one drops only the block that uses it
 * (`readStoredLayout`), and the database checks no more than the document's
 * outline, so neither needs a schema bump or a migration.
 */
export const SHORTCUTS = [
  "games",
  "reviews",
  "sessions",
  "lists",
  "shots",
  "wallet",
  "wrapped",
  "numbers",
  // The library by shelf, counted from the profile summary.
  "played",
  "playing",
  "backlog",
  "wishlist",
] as const;

/**
 * The row a new profile starts with: the eight it always had. The shelves
 * are there to pick, not added to every header that never asked for them.
 */
const DEFAULT_SHORTCUTS: (typeof SHORTCUTS)[number][] = [
  "games",
  "reviews",
  "sessions",
  "lists",
  "shots",
  "wallet",
  "wrapped",
  "numbers",
];

export const METRICS = [
  "library",
  "reviews",
  "diary",
  "journeys",
  "lists",
  "screenshots",
  "followers",
  "following",
  "played",
  "playing",
  "backlog",
  "wishlist",
] as const;

export const GAME_SOURCES = [
  "recent",
  "rated",
  "playing",
  "completed",
  "backlog",
  "wishlist",
  "liked",
  "selected",
] as const;

/** How many badges the badge block shows, at most. */
export const BADGE_BLOCK_LIMIT = { min: 4, max: 24 } as const;

/** The windows the activity map can cover, in days. */
export const HEATMAP_PERIODS = [30, 90, 180, 365] as const;
export type HeatmapPeriod = (typeof HEATMAP_PERIODS)[number];

/**
 * How many genres the genre chart draws. Three is the fewest that make a
 * shape; past eight the labels around it no longer fit a column.
 */
export const GENRE_LIMIT = { min: 3, max: 8 } as const;

function unique<T extends z.ZodType>(item: T, min: number, max: number) {
  return z
    .array(item)
    .min(min)
    .max(max)
    .refine((values) => new Set(values).size === values.length, {
      message: "Values must not repeat.",
    });
}

export const blockConfigs = {
  identity: z.strictObject({
    /** hero: banner across the top; card: a compact column; centered: one axis. */
    variant: z.enum(["hero", "card", "centered"]),
    banner: z.boolean(),
    bio: z.boolean(),
    connections: z.boolean(),
    social: z.boolean(),
  }),
  shortcuts: z.strictObject({
    items: unique(z.enum(SHORTCUTS), 1, SHORTCUTS.length),
    variant: z.enum(["row", "grid"]),
  }),
  stats: z.strictObject({
    title,
    metrics: unique(z.enum(METRICS), 1, METRICS.length),
    variant: z.enum(["tiles", "inline"]),
  }),
  social: z.strictObject({
    variant: z.enum(["icons", "list"]),
  }),
  showcase: z.strictObject({ title }),
  games: z.strictObject({
    title,
    source: z.enum(GAME_SOURCES),
    /** Only read when the source is `selected`; kept so switching back keeps the picks. */
    slugs: unique(z.string().regex(GAME_SLUG), 0, LAYOUT_LIMITS.games),
    count: z.number().int().min(1).max(LAYOUT_LIMITS.games),
    variant: z.enum(["shelf", "grid"]),
    size: z.enum(["sm", "md", "lg"]),
  }),
  reviews: z.strictObject({
    title,
    kinds: z.enum(["reviews", "journal", "both"]),
    count: z.number().int().min(1).max(10),
  }),
  activity: z.strictObject({
    title,
    count: z.number().int().min(5).max(30),
  }),
  lists: z.strictObject({
    title,
    mode: z.enum(["ALL", "COLLECTION", "RANKED", "TIERLIST", "BINGO"]),
    sort: z.enum(["recent", "likes"]),
    /** A folder's public id, to feature a hand-picked set of lists. */
    folder: z.string().regex(PUBLIC_REF).nullable(),
    count: z.number().int().min(1).max(12),
  }),
  screenshots: z.strictObject({
    title,
    count: z.number().int().min(2).max(12),
    spoilers: z.enum(["safe", "all"]),
    variant: z.enum(["grid", "strip"]),
  }),
  image: z.strictObject({
    /**
     * A layout media, one of the owner's shots or a game's cover
     * (`imageSourceSchema`): every one already uploaded, screened and
     * moderated, or the catalogue's own. Null is a block with nothing to show.
     */
    source: imageSourceSchema.nullable(),
    /** For assistive technology; a shot or a cover has a fallback of its own. */
    alt: line(LAYOUT_LIMITS.alt),
    aspect: z.enum(["auto", "16/9", "4/3", "1/1", "21/9"]),
    fit: z.enum(["cover", "contain"]),
    caption: line(LAYOUT_LIMITS.caption),
  }),
  comments: z.strictObject({ title }),
  heatmap: z.strictObject({
    title,
    days: z.literal(HEATMAP_PERIODS),
  }),
  genres: z.strictObject({
    title,
    count: z.number().int().min(GENRE_LIMIT.min).max(GENRE_LIMIT.max),
  }),
  badges: z.strictObject({
    title,
    count: z
      .number()
      .int()
      .min(BADGE_BLOCK_LIMIT.min)
      .max(BADGE_BLOCK_LIMIT.max),
  }),
  text: z.strictObject({
    title,
    /** Markdown, rendered through the showcase's sanitizer. */
    body: bodyText(LAYOUT_LIMITS.textBody),
  }),
  heading: z.strictObject({
    text: line(LAYOUT_LIMITS.heading),
    size: z.enum(["md", "lg", "xl"]),
  }),
  divider: z.strictObject({
    variant: z.enum(["line", "dots", "fade"]),
  }),
  spacer: z.strictObject({
    size: z.enum(["sm", "md", "lg", "xl"]),
  }),
} as const;

export type BlockType = keyof typeof blockConfigs;
export type BlockConfig<T extends BlockType> = z.infer<
  (typeof blockConfigs)[T]
>;

export type BlockDefinition<T extends BlockType = BlockType> = {
  type: T;
  category: BlockCategory;
  name: Tri;
  description: Tri;
  /** How many a profile may hold; 1 makes it a singleton. */
  max: number;
  /** Always present, always visible, never removed: the profile's own header. */
  required: boolean;
  defaults: () => BlockConfig<T>;
  style: BlockStyle;
};

const plain: BlockStyle = {
  surface: "none",
  padding: "none",
  align: "start",
  height: "auto",
  ...BLOCK_STYLE_ADDITIONS,
};
/**
 * A panel with its line, written out: border none means none since
 * 2026-12-06, so a framed block names the subtle border it always showed.
 */
const framed: BlockStyle = {
  ...plain,
  surface: "panel",
  padding: "md",
  border: "subtle",
};

export const BLOCKS: { [T in BlockType]: BlockDefinition<T> } = {
  identity: {
    type: "identity",
    category: "identity",
    name: ["Cabeçalho do perfil", "Profile header", "Encabezado del perfil"],
    description: [
      "Avatar, nome, bio e as ações de seguir.",
      "Avatar, name, bio and the follow actions.",
      "Avatar, nombre, bio y las acciones de seguir.",
    ],
    max: 1,
    required: true,
    defaults: () => ({
      variant: "hero",
      banner: true,
      bio: true,
      connections: true,
      social: true,
    }),
    style: plain,
  },
  shortcuts: {
    type: "shortcuts",
    category: "identity",
    name: ["Atalhos", "Shortcuts", "Atajos"],
    description: [
      "Biblioteca, avaliações, listas, galeria e mais, com contagens.",
      "Library, reviews, lists, gallery and more, with counts.",
      "Biblioteca, reseñas, listas, galería y más, con recuentos.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ items: [...DEFAULT_SHORTCUTS], variant: "row" }),
    style: plain,
  },
  social: {
    type: "social",
    category: "identity",
    name: ["Redes sociais", "Social links", "Redes sociales"],
    description: [
      "Os links de YouTube, Instagram, X, Twitch e Steam do perfil.",
      "The profile's YouTube, Instagram, X, Twitch and Steam links.",
      "Los enlaces de YouTube, Instagram, X, Twitch y Steam del perfil.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ variant: "list" }),
    style: framed,
  },
  stats: {
    type: "stats",
    category: "identity",
    name: ["Números", "Numbers", "Números"],
    description: [
      "Contagens reais do perfil: jogos, avaliações, sessões e mais.",
      "The profile's real counts: games, reviews, sessions and more.",
      "Recuentos reales del perfil: juegos, reseñas, sesiones y más.",
    ],
    max: 4,
    required: false,
    defaults: () => ({
      title: "",
      metrics: ["library", "reviews", "diary", "lists"],
      variant: "tiles",
    }),
    style: plain,
  },
  badges: {
    type: "badges",
    category: "identity",
    name: ["Insígnias", "Badges", "Insignias"],
    description: [
      "As insígnias que você conquistou no uloggd, com um link para todas, e a sua sequência de missões.",
      "The badges you earned on uloggd, with a link to all of them, and your mission streak.",
      "Las insignias que conseguiste en uloggd, con un enlace a todas, y tu racha de misiones.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "", count: 8 }),
    style: framed,
  },
  showcase: {
    type: "showcase",
    category: "presentation",
    name: ["Vitrine", "Showcase", "Vitrina"],
    description: [
      "A vitrine em Markdown que você edita nas configurações do perfil.",
      "The Markdown showcase you edit in your profile settings.",
      "La vitrina en Markdown que editas en la configuración del perfil.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "" }),
    style: plain,
  },
  games: {
    type: "games",
    category: "games",
    name: ["Jogos", "Games", "Juegos"],
    description: [
      "Recentes, favoritos, zerados, desejados ou jogos escolhidos por você.",
      "Recent, liked, completed, wishlisted or games you pick yourself.",
      "Recientes, favoritos, completados, deseados o juegos que tú eliges.",
    ],
    max: 6,
    required: false,
    defaults: () => ({
      title: "",
      source: "recent",
      slugs: [],
      count: 12,
      variant: "shelf",
      size: "md",
    }),
    style: plain,
  },
  reviews: {
    type: "reviews",
    category: "games",
    name: ["Avaliações", "Reviews", "Reseñas"],
    description: [
      "Suas avaliações e entradas de diário mais recentes.",
      "Your latest reviews and journal entries.",
      "Tus reseñas y entradas de diario más recientes.",
    ],
    max: 3,
    required: false,
    defaults: () => ({ title: "", kinds: "reviews", count: 3 }),
    style: plain,
  },
  activity: {
    type: "activity",
    category: "community",
    name: ["Atividade", "Activity", "Actividad"],
    description: [
      "Tudo o que você fez por último no uloggd.",
      "Everything you did lately on uloggd.",
      "Todo lo que hiciste últimamente en uloggd.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "", count: 20 }),
    style: plain,
  },
  lists: {
    type: "lists",
    category: "games",
    name: ["Listas", "Lists", "Listas"],
    description: [
      "Suas listas públicas, de uma pasta ou de um tipo.",
      "Your public lists, from one folder or of one kind.",
      "Tus listas públicas, de una carpeta o de un tipo.",
    ],
    max: 4,
    required: false,
    defaults: () => ({
      title: "",
      mode: "ALL",
      sort: "recent",
      folder: null,
      count: 5,
    }),
    style: plain,
  },
  screenshots: {
    type: "screenshots",
    category: "games",
    // Stored as "screenshots", the id every saved layout already carries.
    name: ["Galeria", "Gallery", "Galería"],
    description: [
      "Seus shots e clips mais recentes.",
      "Your latest shots and clips.",
      "Tus shots y clips más recientes.",
    ],
    max: 3,
    required: false,
    defaults: () => ({
      title: "",
      count: 6,
      spoilers: "safe",
      variant: "grid",
    }),
    style: plain,
  },
  image: {
    type: "image",
    category: "presentation",
    name: ["Imagem", "Image", "Imagen"],
    description: [
      "Uma imagem sua, um shot ou a capa de um jogo, em destaque.",
      "An image of yours, a shot or a game's cover, featured.",
      "Una imagen tuya, un shot o la portada de un juego, destacada.",
    ],
    max: 8,
    required: false,
    defaults: () => ({
      source: null,
      alt: "",
      aspect: "16/9",
      fit: "cover",
      caption: "",
    }),
    style: plain,
  },
  comments: {
    type: "comments",
    category: "community",
    name: ["Comentários", "Comments", "Comentarios"],
    description: [
      "O mural de comentários do perfil.",
      "The profile's comment wall.",
      "El muro de comentarios del perfil.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "" }),
    style: plain,
  },
  heatmap: {
    type: "heatmap",
    category: "charts",
    name: ["Mapa de atividade", "Activity map", "Mapa de actividad"],
    description: [
      "Cada dia dos últimos meses, mais forte nos dias em que você jogou, avaliou ou postou mais.",
      "Each day of the last months, stronger on the days you played, reviewed or posted most.",
      "Cada día de los últimos meses, más intenso en los días en que jugaste, reseñaste o publicaste más.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "", days: 90 }),
    // Centred, as the map was drawn before it followed the alignment.
    style: { ...framed, align: "center" },
  },
  genres: {
    type: "genres",
    category: "charts",
    name: ["Principais gêneros", "Top genres", "Géneros principales"],
    description: [
      "Um gráfico de radar com os gêneros dos jogos que você mais jogou.",
      "A radar chart of the genres of the games you played most.",
      "Un gráfico de radar con los géneros de los juegos que más jugaste.",
    ],
    max: 1,
    required: false,
    defaults: () => ({ title: "", count: 6 }),
    style: framed,
  },
  text: {
    type: "text",
    category: "presentation",
    name: ["Texto", "Text", "Texto"],
    description: [
      "Um bloco de texto com Markdown.",
      "A block of text with Markdown.",
      "Un bloque de texto con Markdown.",
    ],
    max: 8,
    required: false,
    defaults: () => ({ title: "", body: "" }),
    style: framed,
  },
  heading: {
    type: "heading",
    category: "presentation",
    name: ["Título", "Heading", "Título"],
    description: [
      "Um título para abrir uma parte do perfil.",
      "A heading to open a part of the profile.",
      "Un título para abrir una parte del perfil.",
    ],
    max: 12,
    required: false,
    defaults: () => ({ text: "", size: "lg" }),
    style: plain,
  },
  divider: {
    type: "divider",
    category: "presentation",
    name: ["Divisor", "Divider", "Divisor"],
    description: [
      "Uma linha entre partes do perfil.",
      "A rule between parts of the profile.",
      "Una línea entre partes del perfil.",
    ],
    max: 12,
    required: false,
    defaults: () => ({ variant: "line" }),
    style: plain,
  },
  spacer: {
    type: "spacer",
    category: "presentation",
    name: ["Espaço", "Spacer", "Espacio"],
    description: [
      "Espaço vazio entre blocos.",
      "Empty space between blocks.",
      "Espacio vacío entre bloques.",
    ],
    max: 12,
    required: false,
    defaults: () => ({ size: "md" }),
    style: plain,
  },
};

export const BLOCK_TYPES = Object.keys(BLOCKS) as BlockType[];

/**
 * The style fields a type has no use for, which the editor leaves out and
 * the frame ignores. Alignment: a divider's line and a spacer's room have
 * nothing to align, the comment wall is a form as wide as its block, and the
 * header is laid out by its own variant (`centered` is its centring). The
 * activity map has been drawn centred since 2026-12-02 and every stored map
 * carries the old default `start`, so letting alignment move it would
 * shift every existing map; it stays centred.
 */
const UNSTYLED: Partial<Record<BlockType, readonly (keyof BlockStyle)[]>> = {
  identity: ["align"],
  comments: ["align"],
  divider: ["align"],
  spacer: ["align"],
  heatmap: ["align"],
};

export function blockStyleApplies(type: BlockType, field: keyof BlockStyle) {
  return !UNSTYLED[type]?.includes(field);
}

/**
 * A block's style as it is drawn: what its type has no use for falls back to
 * the type's own default, so a value stored before the editor hid the field
 * (an aligned header, a map stored as `start`) cannot draw what the editor
 * no longer shows.
 */
export function drawnBlockStyle(
  type: BlockType,
  style: BlockStyle,
): BlockStyle {
  const unused = UNSTYLED[type];
  if (!unused) return style;
  return {
    ...style,
    ...Object.fromEntries(
      unused.map((field) => [field, BLOCKS[type].style[field]]),
    ),
  };
}

function blockShape<T extends BlockType>(type: T) {
  return z.strictObject({
    id: z.string().regex(LAYOUT_ID),
    type: z.literal(type),
    visibility: blockVisibilitySchema,
    style: blockStyleSchema,
    config: blockConfigs[type] as (typeof blockConfigs)[T],
  });
}

export const blockSchema = z.discriminatedUnion("type", [
  blockShape("identity"),
  blockShape("shortcuts"),
  blockShape("social"),
  blockShape("stats"),
  blockShape("showcase"),
  blockShape("games"),
  blockShape("reviews"),
  blockShape("activity"),
  blockShape("lists"),
  blockShape("screenshots"),
  blockShape("image"),
  blockShape("comments"),
  blockShape("heatmap"),
  blockShape("genres"),
  blockShape("badges"),
  blockShape("text"),
  blockShape("heading"),
  blockShape("divider"),
  blockShape("spacer"),
]);

export type ProfileBlock = z.infer<typeof blockSchema>;
export type BlockOf<T extends BlockType> = Extract<ProfileBlock, { type: T }>;

export const layoutSchema = layoutSchemaFor(blockSchema);
export type ProfileLayout = z.infer<typeof layoutSchema>;
export type LayoutSection = ProfileLayout["sections"][number];
/**
 * The one kind of section, still named for the `kind: "flow"` every stored
 * document carries (canvas sections were the other, and are gone).
 */
export type FlowSection = LayoutSection;
export type LayoutColumn = FlowSection["columns"][number];

export function blockName(type: BlockType, index: 0 | 1 | 2) {
  return BLOCKS[type].name[index];
}

/** A block of a type, with its defaults and a fresh identity. */
export function createBlock<T extends BlockType>(type: T, id: string) {
  const definition = BLOCKS[type] as BlockDefinition<T>;
  return {
    id,
    type,
    visibility: { ...ALL_DEVICES },
    style: { ...definition.style },
    config: definition.defaults(),
  } as unknown as BlockOf<T>;
}
