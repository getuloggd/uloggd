import {
  createBlock,
  type BlockOf,
  type BlockType,
  type CanvasElement,
  type CanvasSection,
  type FlowSection,
  type ProfileBlock,
  type ProfileLayout,
} from "./layout-blocks";
import {
  createElement,
  type ElementBox,
  type ElementConfig,
  type EmbeddableBlockType,
} from "./layout-canvas";
import {
  ALL_DEVICES,
  DEFAULT_BACKGROUND,
  DEFAULT_CANVAS,
  DEFAULT_PAGE,
  DEFAULT_SECTION,
  LAYOUT_SCHEMA,
  type LayoutBackground,
} from "./profile-layout";

/**
 * Whole layouts to start from.
 *
 * Arranging blocks one by one is the slow way to discover what the model can
 * do; a template shows a finished composition in one step and is then edited
 * like any other layout. Each is built from the same registry defaults as
 * the default layout, with configurations chosen to make it read as its own
 * page, and is applied through `applyTemplate`, which keeps the owner's own
 * header and checks the result like every other edit.
 *
 * Two of them open with a canvas. Their pictures wait for the owner: an
 * image element with no source, or a canvas background with no image yet,
 * which the editor marks as such and visitors do not see until the owner
 * picks one; the words on them are the owner's to change, written in the
 * language the editor is read in.
 *
 * Text has no colour of its own (it is the theme's, following the tone of
 * the background behind it), so every template has to read in the light,
 * dark, gray and onyx themes both before and after its pictures are
 * chosen. Words never sit on a dark shape, which a shape cannot tone; they
 * sit on the page, on a faint tint of the accent, or on a canvas background
 * picture darkened enough (`backgroundTone`) to turn them light.
 */

type Tri = readonly [pt: string, en: string, es: string];
type NewId = () => string;

export type TemplateLocale = "pt-BR" | "en" | "es";

/** A flow section's column spans, or a canvas with its aspect, for the gallery's thumbnails. */
export type SectionOutline = readonly number[] | { readonly canvas: number };

export type LayoutTemplate = {
  id: string;
  name: Tri;
  description: Tri;
  outline: readonly SectionOutline[];
  build: (id: NewId, locale?: TemplateLocale) => ProfileLayout;
};

const localeIndex: Record<TemplateLocale, 0 | 1 | 2> = {
  "pt-BR": 0,
  en: 1,
  es: 2,
};

function block<T extends BlockType>(
  id: NewId,
  type: T,
  config: Partial<BlockOf<T>["config"]> = {},
  style: Partial<ProfileBlock["style"]> = {},
): BlockOf<T> {
  const made = createBlock(type, id());
  return {
    ...made,
    config: { ...made.config, ...config },
    style: { ...made.style, ...style },
  };
}

function section(
  id: NewId,
  columns: { span: number; blocks: ProfileBlock[] }[],
  settings: Partial<Omit<FlowSection, "id" | "columns" | "kind">> = {},
): FlowSection {
  return {
    id: id(),
    ...DEFAULT_SECTION,
    ...settings,
    columns: columns.map((column) => ({ id: id(), ...column })),
  };
}

type MakeElement = (id: NewId, locale: TemplateLocale) => CanvasElement;

function canvas(
  id: NewId,
  locale: TemplateLocale,
  aspect: number,
  elements: MakeElement[],
  settings: Partial<Pick<CanvasSection, "phone" | "background">> = {},
): CanvasSection {
  return {
    id: id(),
    ...DEFAULT_CANVAS,
    aspect,
    ...settings,
    elements: elements.map((make) => make(id, locale)),
  };
}

type Placed = {
  box: ElementBox;
  rotation?: number;
  opacity?: number;
};

// The boxes above are written for the canvas they sit in; the aspect given
// to `createElement` here is the largest, so the clamp changes none of them.
const image =
  (placed: Placed, config: Partial<ElementConfig<"image">> = {}): MakeElement =>
  (id) => ({
    ...createElement("image", id(), 3, { box: placed.box, config }),
    rotation: placed.rotation ?? 0,
    opacity: placed.opacity ?? 1,
  });

const text =
  (
    placed: Placed,
    words: Tri,
    config: Partial<ElementConfig<"text">> = {},
  ): MakeElement =>
  (id, locale) => ({
    ...createElement("text", id(), 3, {
      box: placed.box,
      config: { ...config, text: words[localeIndex[locale]] },
    }),
    rotation: placed.rotation ?? 0,
    opacity: placed.opacity ?? 1,
  });

const shape =
  (placed: Placed, config: Partial<ElementConfig<"shape">> = {}): MakeElement =>
  (id) => ({
    ...createElement("shape", id(), 3, { box: placed.box, config }),
    rotation: placed.rotation ?? 0,
    opacity: placed.opacity ?? 1,
  });

const embedded =
  <T extends EmbeddableBlockType>(
    placed: Placed,
    type: T,
    config: Partial<BlockOf<T>["config"]> = {},
  ): MakeElement =>
  (id) => ({
    id: id(),
    type: "block",
    box: placed.box,
    rotation: placed.rotation ?? 0,
    opacity: placed.opacity ?? 1,
    locked: false,
    visibility: { ...ALL_DEVICES },
    config: { block: block(id, type, config) },
  });

/**
 * A canvas background waiting for the owner's picture, already darkened by
 * 60%: past the half that tones it dark on `auto`, so once a picture is
 * chosen the words and blocks on it turn light in every theme, with the
 * contrast body text needs even on a white picture. Until then it draws
 * nothing and has no tone, and they read as on the page.
 */
const PICTURE_BACKDROP: LayoutBackground = {
  ...DEFAULT_BACKGROUND,
  dim: 60,
};

/**
 * The card behind the "Cartão" template: the site's accent, faint enough
 * (12%) to be a tint of whatever theme is behind it rather than a colour of
 * its own, so the theme's text keeps its contrast on it in all four.
 */
const CARD_TINT = { fill: "#5865f2", opacity: 0.12 } as const;

const layout = (sections: (FlowSection | CanvasSection)[]): ProfileLayout => ({
  schema: LAYOUT_SCHEMA,
  page: { ...DEFAULT_PAGE },
  sections,
});

export const LAYOUT_TEMPLATES: readonly LayoutTemplate[] = [
  {
    id: "classic",
    name: ["Clássico", "Classic", "Clásico"],
    description: [
      "O perfil de sempre: capa, atalhos e tudo numa coluna.",
      "The usual profile: banner, shortcuts and everything in one column.",
      "El perfil de siempre: portada, atajos y todo en una columna.",
    ],
    outline: [[12], [12]],
    build: (id) =>
      layout([
        section(id, [
          {
            span: 12,
            blocks: [block(id, "identity"), block(id, "shortcuts")],
          },
        ]),
        section(
          id,
          [
            {
              span: 12,
              blocks: [
                block(id, "showcase"),
                block(id, "games"),
                block(id, "activity"),
                block(id, "lists"),
                block(id, "comments"),
              ],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
  {
    id: "sidebar",
    name: ["Barra lateral", "Sidebar", "Barra lateral"],
    description: [
      "Você numa coluna estreita à esquerda, seus jogos em destaque ao lado.",
      "You in a narrow column on the left, your games featured beside it.",
      "Tú en una columna estrecha a la izquierda, tus juegos destacados al lado.",
    ],
    outline: [[4, 8], [12]],
    build: (id) =>
      layout([
        section(id, [
          {
            span: 4,
            blocks: [
              block(id, "identity", { variant: "card", social: false }),
              block(id, "stats", {
                metrics: ["library", "reviews", "diary", "lists"],
              }),
              block(id, "social", { variant: "list" }),
            ],
          },
          {
            span: 8,
            blocks: [
              block(id, "showcase"),
              block(id, "games", { variant: "grid", count: 12 }),
              block(id, "reviews", { count: 3 }),
              block(id, "lists", { count: 4 }),
            ],
          },
        ]),
        section(
          id,
          [
            {
              span: 12,
              blocks: [block(id, "activity"), block(id, "comments")],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
  {
    id: "centered",
    name: ["Coluna central", "Centred", "Columna central"],
    description: [
      "Tudo centralizado e enxuto: quem você é, o que ama e o que achou.",
      "Everything centred and lean: who you are, what you love, what you thought.",
      "Todo centrado y ligero: quién eres, qué amas y qué te pareció.",
    ],
    outline: [[12]],
    build: (id) =>
      layout([
        section(
          id,
          [
            {
              span: 12,
              blocks: [
                block(id, "identity", { variant: "centered" }),
                block(id, "shortcuts", { variant: "grid" }),
                block(id, "showcase"),
                block(id, "games", { source: "liked", count: 12 }),
                block(id, "reviews", { kinds: "both", count: 5 }),
                block(id, "comments"),
              ],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
  {
    id: "spotlight",
    name: ["Vitrine em destaque", "Spotlight", "Vitrina destacada"],
    description: [
      "Capa, vitrine e os melhores jogos em destaque, com números e capturas ao lado.",
      "Banner, showcase and your best games up front, numbers and screenshots alongside.",
      "Portada, vitrina y tus mejores juegos al frente, con números y capturas al lado.",
    ],
    outline: [[12], [8, 4], [12]],
    build: (id) =>
      layout([
        section(id, [
          {
            span: 12,
            blocks: [block(id, "identity"), block(id, "shortcuts")],
          },
        ]),
        section(id, [
          {
            span: 8,
            blocks: [
              block(id, "showcase"),
              block(id, "games", {
                source: "rated",
                variant: "grid",
                count: 9,
              }),
            ],
          },
          {
            span: 4,
            blocks: [
              block(id, "stats", {
                metrics: ["library", "reviews", "diary", "screenshots"],
                variant: "inline",
              }),
              block(id, "screenshots", { count: 6 }),
              block(id, "lists", { count: 3 }),
            ],
          },
        ]),
        section(
          id,
          [
            {
              span: 12,
              blocks: [block(id, "activity"), block(id, "comments")],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
  {
    id: "collection",
    name: ["Coleção", "Collection", "Colección"],
    description: [
      "Sua biblioteca em grade, uma faixa de números e suas capturas.",
      "Your library as a grid, a row of numbers and your screenshots.",
      "Tu biblioteca en cuadrícula, una franja de números y tus capturas.",
    ],
    outline: [[12], [4, 4, 4], [12]],
    build: (id) =>
      layout([
        section(id, [
          {
            span: 12,
            blocks: [
              block(id, "identity"),
              block(id, "games", { variant: "grid", count: 24 }),
            ],
          },
        ]),
        section(
          id,
          [
            {
              span: 4,
              blocks: [block(id, "stats", { metrics: ["library", "diary"] })],
            },
            {
              span: 4,
              blocks: [block(id, "stats", { metrics: ["reviews", "lists"] })],
            },
            {
              span: 4,
              blocks: [
                block(id, "stats", { metrics: ["followers", "following"] }),
              ],
            },
          ],
          { tablet: "columns" },
        ),
        section(
          id,
          [
            {
              span: 12,
              blocks: [
                block(id, "screenshots", { count: 12 }),
                block(id, "comments"),
              ],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
];

export const CANVAS_TEMPLATES: readonly LayoutTemplate[] = [
  {
    id: "poster",
    name: ["Pôster", "Poster", "Póster"],
    description: [
      "Uma imagem grande com uma frase sua, seus números e suas redes por cima.",
      "One big picture with a line of yours, your numbers and your links over it.",
      "Una imagen grande con una frase tuya, tus números y tus redes encima.",
    ],
    outline: [[12], { canvas: 0.5 }, [12]],
    build: (id, locale = "pt-BR") =>
      layout([
        section(id, [
          {
            span: 12,
            blocks: [block(id, "identity"), block(id, "shortcuts")],
          },
        ]),
        canvas(
          id,
          locale,
          0.5,
          [
            // The picture is the canvas's background (`PICTURE_BACKDROP`).
            // Room for two lines at this size (1.2 each), beside the numbers.
            text(
              { box: { x: 0.05, y: 0.27, w: 0.46, h: 0.18 } },
              [
                "Jogando desde sempre",
                "Playing since forever",
                "Jugando desde siempre",
              ],
              { size: 0.06 },
            ),
            embedded({ box: { x: 0.05, y: 0.05, w: 0.3, h: 0.1 } }, "social", {
              variant: "icons",
            }),
            embedded({ box: { x: 0.55, y: 0.3, w: 0.4, h: 0.17 } }, "stats", {
              variant: "inline",
              metrics: ["library", "reviews", "lists"],
            }),
          ],
          { background: PICTURE_BACKDROP },
        ),
        section(
          id,
          [
            {
              span: 12,
              blocks: [
                block(id, "showcase"),
                block(id, "games", { variant: "grid", count: 12 }),
                block(id, "activity"),
                block(id, "comments"),
              ],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
  {
    id: "card",
    name: ["Cartão", "Card", "Tarjeta"],
    description: [
      "Um cartão de apresentação: uma foto, duas linhas suas e seus atalhos.",
      "A calling card: a picture, two lines of yours and your shortcuts.",
      "Una tarjeta de presentación: una foto, dos líneas tuyas y tus atajos.",
    ],
    outline: [[12], { canvas: 0.6667 }, [12]],
    build: (id, locale = "pt-BR") =>
      layout([
        section(id, [{ span: 12, blocks: [block(id, "identity")] }]),
        canvas(
          id,
          locale,
          0.6667,
          [
            shape(
              {
                box: { x: 0, y: 0, w: 1, h: 0.6667 },
                opacity: CARD_TINT.opacity,
              },
              { fill: CARD_TINT.fill, radius: "lg" },
            ),
            image(
              { box: { x: 0.04, y: 0.1533, w: 0.36, h: 0.36 } },
              { radius: "md" },
            ),
            text(
              { box: { x: 0.44, y: 0.15, w: 0.52, h: 0.09 } },
              ["Olá, eu sou...", "Hi, I am...", "Hola, soy..."],
              { size: 0.05 },
            ),
            text(
              { box: { x: 0.44, y: 0.26, w: 0.52, h: 0.1 } },
              [
                "Jogos, avaliações e listas, do meu jeito.",
                "Games, reviews and lists, my way.",
                "Juegos, reseñas y listas, a mi manera.",
              ],
              { size: 0.025, font: "body", weight: "regular" },
            ),
            embedded(
              { box: { x: 0.44, y: 0.4, w: 0.52, h: 0.22 } },
              "shortcuts",
              { items: ["games", "reviews", "lists", "shots"] },
            ),
          ],
          { phone: "stack" },
        ),
        section(
          id,
          [
            {
              span: 12,
              blocks: [
                block(id, "showcase"),
                block(id, "reviews", { count: 3 }),
                block(id, "lists", { count: 4 }),
                block(id, "comments"),
              ],
            },
          ],
          { gap: "lg" },
        ),
      ]),
  },
];

/** Every template the editor offers: the flow ones, then the canvas ones. */
export const ALL_TEMPLATES: readonly LayoutTemplate[] = [
  ...LAYOUT_TEMPLATES,
  ...CANVAS_TEMPLATES,
];

export function findTemplate(templateId: string) {
  return ALL_TEMPLATES.find((template) => template.id === templateId);
}
