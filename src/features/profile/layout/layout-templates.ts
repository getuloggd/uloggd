import {
  createBlock,
  type BlockOf,
  type BlockType,
  type FlowSection,
  type ProfileBlock,
  type ProfileLayout,
} from "./layout-blocks";
import { DEFAULT_PAGE, DEFAULT_SECTION, LAYOUT_SCHEMA } from "./profile-layout";

/**
 * Whole layouts to start from.
 *
 * Arranging blocks one by one is the slow way to discover what the model can
 * do; a template shows a finished composition in one step and is then edited
 * like any other layout. Each is built from the same registry defaults as
 * the default layout, with configurations chosen to make it read as its own
 * page, and is applied through `applyTemplate`, which keeps the owner's own
 * header and checks the result like every other edit.
 */

type Tri = readonly [pt: string, en: string, es: string];
type NewId = () => string;

/** A section's column spans, for the gallery's thumbnails. */
export type SectionOutline = readonly number[];

export type LayoutTemplate = {
  id: string;
  name: Tri;
  description: Tri;
  outline: readonly SectionOutline[];
  build: (id: NewId) => ProfileLayout;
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

const layout = (sections: FlowSection[]): ProfileLayout => ({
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
                block(id, "badges"),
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
              block(id, "badges"),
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
      "Capa, vitrine e os melhores jogos em destaque, com números e a galeria ao lado.",
      "Banner, showcase and your best games up front, numbers and the gallery alongside.",
      "Portada, vitrina y tus mejores juegos al frente, con números y la galería al lado.",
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
              block(id, "badges"),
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
      "Sua biblioteca em grade, uma faixa de números e sua galeria.",
      "Your library as a grid, a row of numbers and your gallery.",
      "Tu biblioteca en cuadrícula, una franja de números y tu galería.",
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

export function findTemplate(templateId: string) {
  return LAYOUT_TEMPLATES.find((template) => template.id === templateId);
}
