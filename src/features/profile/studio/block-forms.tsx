"use client";

import {
  ArrowUpRight,
  CircleCheck,
  Clock3,
  Filter,
  Gamepad2,
  Gift,
  Grid3x3,
  Heart,
  History,
  Layers3,
  LayoutGrid,
  ListOrdered,
  Pin,
  Star,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { FullEditor } from "@/components/shared/rich-text/lazy-full-editor";
import {
  GAME_SOURCES,
  HEATMAP_PERIODS,
  METRICS,
  SHORTCUTS,
  blockConfigs,
  blockStyleApplies,
  type BlockOf,
  type BlockType,
} from "@/features/profile/layout/layout-blocks";
import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import {
  LAYOUT_LIMITS,
  blockBorder,
  type BlockStyle,
} from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  BackgroundField,
  ChoiceChips,
  CornersField,
  Field,
  ImageSourceField,
  Segmented,
  Stepper,
  SwitchRow,
  TextField,
  type PickImage,
} from "./studio-controls";
import { FolderSelect, GamePicker, OptionSelect } from "./studio-pickers";
import { barButtonClass } from "./studio-ui";
import { bodyText } from "./studio-blocks";

/**
 * Each block type's properties form, one per entry of the registry: a type
 * added there is a compile error here until it has one.
 *
 * Every field reads its limits from the block's zod configuration (a count's
 * minimum and maximum, a title's length), so the form cannot offer a value
 * the server would refuse. Text fields send a field key with the change, so
 * a run of keystrokes is one undo step.
 */

export type FormProps<T extends BlockType> = {
  block: BlockOf<T>;
  lang: UiLang;
  username: string;
  update: (patch: Partial<BlockOf<T>["config"]>, field?: string) => void;
  /** Opens the workspace's image picker (uploads, shots, covers). */
  pickImage: PickImage;
  /** The owner's uploads by id, for an uploaded image's picture. */
  media?: LayoutMediaMap;
};

export { ImageSourceField, type PickImage } from "./studio-controls";

type Tri = readonly [string, string, string];
const pick = (lang: UiLang, [pt, en, es]: Tri) => tri(lang, pt, en, es);

/** The bounds of a whole-number field, read from its schema. */
function bounds<T extends BlockType>(type: T, field: string) {
  const shape = (
    blockConfigs[type] as unknown as {
      shape: Record<
        string,
        { minValue?: number | null; maxValue?: number | null }
      >;
    }
  ).shape;
  const schema = shape[field];
  return {
    min: Number(schema?.minValue ?? 1),
    max: Number(schema?.maxValue ?? 99),
  };
}

function TitleField<T extends BlockType>({
  block,
  lang,
  update,
  placeholder,
}: FormProps<T> & { placeholder?: string }) {
  const config = block.config as { title: string };
  return (
    <TextField
      label={tri(lang, "Título", "Title", "Título")}
      value={config.title}
      maxLength={LAYOUT_LIMITS.title}
      lang={lang}
      placeholder={placeholder}
      hint={tri(
        lang,
        "Em branco, o bloco usa o título padrão.",
        "Left blank, the block uses its usual title.",
        "En blanco, el bloque usa su título habitual.",
      )}
      onChange={(title) =>
        update({ title } as unknown as Partial<BlockOf<T>["config"]>, "title")
      }
    />
  );
}

function CountStepper<T extends BlockType>({
  block,
  lang,
  update,
  label,
}: FormProps<T> & { label: string }) {
  const config = block.config as { count: number };
  const { min, max } = bounds(block.type, "count");
  return (
    <Stepper
      label={label}
      value={config.count}
      min={min}
      max={max}
      lang={lang}
      onChange={(count) =>
        update({ count } as unknown as Partial<BlockOf<T>["config"]>, "count")
      }
    />
  );
}

const SHORTCUT_NAMES: Record<(typeof SHORTCUTS)[number], Tri> = {
  games: ["Biblioteca", "Library", "Biblioteca"],
  reviews: ["Avaliações", "Reviews", "Reseñas"],
  sessions: ["Sessões", "Sessions", "Sesiones"],
  lists: ["Listas", "Lists", "Listas"],
  shots: ["Galeria", "Gallery", "Galería"],
  wallet: ["Carteira", "Wallet", "Cartera"],
  wrapped: ["Retrospectiva", "Year in review", "Resumen del año"],
  numbers: ["Estatísticas", "Stats", "Estadísticas"],
  ...shelfNames(),
};

/** The library's shelves, in the words its own filter chips use. */
function shelfNames() {
  return {
    played: ["Jogados", "Played", "Jugados"],
    playing: ["Jogando", "Playing", "Jugando"],
    backlog: ["Backlog", "Backlog", "Backlog"],
    wishlist: ["Lista de desejos", "Wishlist", "Lista de deseos"],
  } as const satisfies Record<string, Tri>;
}

const METRIC_NAMES: Record<(typeof METRICS)[number], Tri> = {
  library: ["Biblioteca", "Library", "Biblioteca"],
  reviews: ["Avaliações", "Reviews", "Reseñas"],
  diary: ["Diário", "Journal", "Diario"],
  journeys: ["Jornadas", "Runs", "Recorridos"],
  lists: ["Listas", "Lists", "Listas"],
  screenshots: ["Galeria", "Gallery", "Galería"],
  followers: ["Seguidores", "Followers", "Seguidores"],
  following: ["Seguindo", "Following", "Siguiendo"],
  ...shelfNames(),
};

/** The mark of each source, as the library's actions and filters draw it. */
const SOURCE_ICONS: Record<(typeof GAME_SOURCES)[number], LucideIcon> = {
  recent: History,
  rated: Star,
  playing: Gamepad2,
  completed: CircleCheck,
  backlog: Clock3,
  wishlist: Gift,
  liked: Heart,
  selected: Pin,
};

const SOURCE_NAMES: Record<(typeof GAME_SOURCES)[number], Tri> = {
  recent: ["Jogados recentemente", "Recently played", "Jugados recientemente"],
  rated: ["Mais bem avaliados", "Highest rated", "Mejor valorados"],
  playing: ["Jogando agora", "Playing now", "Jugando ahora"],
  completed: ["Jogados", "Played", "Jugados"],
  backlog: ["Backlog", "Backlog", "Backlog"],
  wishlist: ["Lista de desejos", "Wishlist", "Lista de deseos"],
  liked: ["Favoritos", "Favorites", "Favoritos"],
  selected: ["Escolhidos por mim", "Picked by me", "Elegidos por mí"],
};

const sizeOptions = (lang: UiLang) =>
  [
    { value: "sm", label: tri(lang, "Pequeno", "Small", "Pequeño") },
    { value: "md", label: tri(lang, "Médio", "Medium", "Mediano") },
    { value: "lg", label: tri(lang, "Grande", "Large", "Grande") },
  ] as const;

function IdentityForm({ block, lang, update }: FormProps<"identity">) {
  const config = block.config;
  return (
    <>
      <Segmented
        label={tri(lang, "Formato", "Format", "Formato")}
        value={config.variant}
        options={[
          { value: "hero", label: tri(lang, "Destaque", "Hero", "Destacado") },
          { value: "card", label: tri(lang, "Cartão", "Card", "Tarjeta") },
          {
            value: "centered",
            label: tri(lang, "Centralizado", "Centred", "Centrado"),
          },
        ]}
        onChange={(variant) => update({ variant })}
      />
      <SwitchRow
        label={tri(lang, "Banner", "Banner", "Banner")}
        checked={config.banner}
        onChange={(banner) => update({ banner })}
      />
      <SwitchRow
        label={tri(lang, "Bio", "Bio", "Bio")}
        checked={config.bio}
        onChange={(bio) => update({ bio })}
      />
      <SwitchRow
        label={tri(
          lang,
          "Seguidores e seguindo",
          "Followers and following",
          "Seguidores y seguidos",
        )}
        checked={config.connections}
        onChange={(connections) => update({ connections })}
      />
      <SwitchRow
        label={tri(lang, "Redes sociais", "Social links", "Redes sociales")}
        checked={config.social}
        onChange={(social) => update({ social })}
      />
    </>
  );
}

function ShortcutsForm({ block, lang, update }: FormProps<"shortcuts">) {
  return (
    <>
      <ChoiceChips
        label={tri(lang, "Atalhos", "Shortcuts", "Atajos")}
        values={block.config.items}
        options={SHORTCUTS.map((value) => ({
          value,
          label: pick(lang, SHORTCUT_NAMES[value]),
        }))}
        onChange={(items) => update({ items })}
      />
      <Segmented
        label={tri(lang, "Arranjo", "Arrangement", "Disposición")}
        value={block.config.variant}
        options={[
          { value: "row", label: tri(lang, "Linha", "Row", "Fila") },
          { value: "grid", label: tri(lang, "Grade", "Grid", "Cuadrícula") },
        ]}
        onChange={(variant) => update({ variant })}
      />
    </>
  );
}

function StatsForm(props: FormProps<"stats">) {
  const { block, lang, update } = props;
  return (
    <>
      <TitleField {...props} />
      <ChoiceChips
        label={tri(lang, "Números", "Numbers", "Números")}
        values={block.config.metrics}
        options={METRICS.map((value) => ({
          value,
          label: pick(lang, METRIC_NAMES[value]),
        }))}
        onChange={(metrics) => update({ metrics })}
      />
      <Segmented
        label={tri(lang, "Formato", "Format", "Formato")}
        value={block.config.variant}
        options={[
          { value: "tiles", label: tri(lang, "Blocos", "Tiles", "Bloques") },
          {
            value: "inline",
            label: tri(lang, "Em linha", "Inline", "En línea"),
          },
        ]}
        onChange={(variant) => update({ variant })}
      />
    </>
  );
}

function SocialForm({ block, lang, update }: FormProps<"social">) {
  return (
    <Segmented
      label={tri(lang, "Formato", "Format", "Formato")}
      value={block.config.variant}
      options={[
        { value: "icons", label: tri(lang, "Ícones", "Icons", "Iconos") },
        { value: "list", label: uiText(lang).list },
      ]}
      onChange={(variant) => update({ variant })}
      hint={tri(
        lang,
        "Os links vêm das suas configurações de perfil.",
        "The links come from your profile settings.",
        "Los enlaces vienen de la configuración de tu perfil.",
      )}
    />
  );
}

function ShowcaseForm(props: FormProps<"showcase">) {
  const { lang } = props;
  return (
    <>
      <TitleField {...props} />
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "O texto da vitrine é editado nas configurações do perfil.",
          "The showcase's text is edited in your profile settings.",
          "El texto de la vitrina se edita en la configuración del perfil.",
        )}
      </p>
      <Link
        href={`/${lang}/settings?tab=profile`}
        data-ui
        className={barButtonClass}
      >
        {tri(
          lang,
          "Editar a vitrine",
          "Edit the showcase",
          "Editar la vitrina",
        )}
        <ArrowUpRight size={14} aria-hidden />
      </Link>
    </>
  );
}

function GamesForm(props: FormProps<"games">) {
  const { block, lang, update } = props;
  const config = block.config;
  return (
    <>
      <TitleField {...props} />
      <OptionSelect
        label={tri(lang, "Quais jogos", "Which games", "Qué juegos")}
        value={config.source}
        options={GAME_SOURCES.map((value) => ({
          value,
          label: pick(lang, SOURCE_NAMES[value]),
          icon: SOURCE_ICONS[value],
        }))}
        onChange={(source) =>
          update(
            source === "selected" && config.slugs.length
              ? { source, count: config.slugs.length }
              : { source },
          )
        }
      />
      {config.source === "selected" ? (
        <GamePicker
          slugs={config.slugs}
          lang={lang}
          // The shelf shows every picked game: its count follows the picks,
          // or a twelfth pick would be saved and never drawn.
          onChange={(slugs) =>
            update({
              slugs,
              count: Math.min(LAYOUT_LIMITS.games, Math.max(1, slugs.length)),
            })
          }
        />
      ) : (
        <CountStepper
          {...props}
          label={tri(lang, "Quantidade", "How many", "Cantidad")}
        />
      )}
      <Segmented
        label={tri(lang, "Arranjo", "Arrangement", "Disposición")}
        value={config.variant}
        options={[
          {
            value: "shelf",
            label: tri(lang, "Prateleira", "Shelf", "Estante"),
          },
          { value: "grid", label: tri(lang, "Grade", "Grid", "Cuadrícula") },
        ]}
        onChange={(variant) => update({ variant })}
      />
      <Segmented
        label={tri(
          lang,
          "Tamanho das capas",
          "Cover size",
          "Tamaño de las portadas",
        )}
        value={config.size}
        options={sizeOptions(lang)}
        onChange={(size) => update({ size })}
      />
    </>
  );
}

function ReviewsForm(props: FormProps<"reviews">) {
  const { block, lang, update } = props;
  return (
    <>
      <TitleField {...props} />
      <Segmented
        label={tri(lang, "Mostrar", "Show", "Mostrar")}
        value={block.config.kinds}
        options={[
          {
            value: "reviews",
            label: uiText(lang).reviews,
          },
          { value: "journal", label: tri(lang, "Diário", "Journal", "Diario") },
          { value: "both", label: tri(lang, "Os dois", "Both", "Ambos") },
        ]}
        onChange={(kinds) => update({ kinds })}
      />
      <CountStepper
        {...props}
        label={tri(lang, "Quantidade", "How many", "Cantidad")}
      />
    </>
  );
}

function ActivityForm(props: FormProps<"activity">) {
  return (
    <>
      <TitleField {...props} />
      <CountStepper
        {...props}
        label={tri(props.lang, "Itens", "Items", "Elementos")}
      />
    </>
  );
}

function ListsForm(props: FormProps<"lists">) {
  const { block, lang, update, username } = props;
  const config = block.config;
  return (
    <>
      <TitleField {...props} />
      <FolderSelect
        username={username}
        value={config.folder}
        lang={lang}
        onChange={(folder) => update({ folder })}
      />
      <OptionSelect
        label={tri(lang, "Tipo", "Kind", "Tipo")}
        value={config.mode}
        options={[
          {
            value: "ALL",
            icon: Filter,
            label: tri(lang, "Todos os tipos", "Every kind", "Todos los tipos"),
          },
          {
            value: "COLLECTION",
            icon: Layers3,
            label: tri(lang, "Coleções", "Collections", "Colecciones"),
          },
          {
            value: "RANKED",
            icon: ListOrdered,
            label: tri(lang, "Rankings", "Rankings", "Rankings"),
          },
          // Pyramids are tier lists of another shape, and come with them.
          {
            value: "TIERLIST",
            icon: LayoutGrid,
            label: tri(lang, "Tier lists", "Tier lists", "Tier lists"),
          },
          {
            value: "BINGO",
            icon: Grid3x3,
            label: tri(lang, "Bingos", "Bingo cards", "Bingos"),
          },
        ]}
        onChange={(mode) => update({ mode })}
      />
      <Segmented
        label={tri(lang, "Ordem", "Order", "Orden")}
        value={config.sort}
        options={[
          {
            value: "recent",
            label: tri(lang, "Recentes", "Recent", "Recientes"),
          },
          {
            value: "likes",
            label: tri(lang, "Mais curtidas", "Most liked", "Más gustadas"),
          },
        ]}
        onChange={(sort) => update({ sort })}
      />
      <CountStepper
        {...props}
        label={tri(lang, "Quantidade", "How many", "Cantidad")}
      />
    </>
  );
}

function ScreenshotsForm(props: FormProps<"screenshots">) {
  const { block, lang, update } = props;
  return (
    <>
      <TitleField {...props} />
      <CountStepper
        {...props}
        label={tri(lang, "Quantidade", "How many", "Cantidad")}
      />
      <Segmented
        label={tri(lang, "Spoilers", "Spoilers", "Spoilers")}
        value={block.config.spoilers}
        options={[
          {
            value: "safe",
            label: tri(lang, "Sem spoilers", "No spoilers", "Sin spoilers"),
          },
          { value: "all", label: uiText(lang).all },
        ]}
        onChange={(spoilers) => update({ spoilers })}
        hint={
          block.config.spoilers === "all"
            ? tri(
                lang,
                "Shots e clips com spoiler aparecem cobertos até alguém escolher ver.",
                "Spoiler shots and clips stay covered until someone chooses to see them.",
                "Los shots y clips con spoiler quedan cubiertos hasta que alguien elija verlos.",
              )
            : undefined
        }
      />
      <Segmented
        label={tri(lang, "Arranjo", "Arrangement", "Disposición")}
        value={block.config.variant}
        options={[
          { value: "grid", label: tri(lang, "Grade", "Grid", "Cuadrícula") },
          { value: "strip", label: tri(lang, "Faixa", "Strip", "Franja") },
        ]}
        onChange={(variant) => update({ variant })}
      />
    </>
  );
}

function ImageForm({
  block,
  lang,
  update,
  pickImage,
  media,
}: FormProps<"image">) {
  const config = block.config;
  return (
    <>
      <ImageSourceField
        source={config.source}
        alt={config.alt}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={(source) => update({ source })}
        onAltChange={(alt) => update({ alt }, "alt")}
      />
      <Segmented
        label={tri(lang, "Proporção", "Aspect ratio", "Proporción")}
        value={config.aspect}
        options={[
          {
            value: "auto",
            label: tri(lang, "Original", "Original", "Original"),
          },
          { value: "16/9", label: "16:9" },
          { value: "4/3", label: "4:3" },
          { value: "1/1", label: "1:1" },
          { value: "21/9", label: "21:9" },
        ]}
        onChange={(aspect) => update({ aspect })}
      />
      <Segmented
        label={tri(lang, "Enquadramento", "Fit", "Encuadre")}
        value={config.fit}
        options={[
          { value: "cover", label: tri(lang, "Preencher", "Fill", "Rellenar") },
          { value: "contain", label: tri(lang, "Inteira", "Whole", "Entera") },
        ]}
        onChange={(fit) => update({ fit })}
      />
      <TextField
        label={tri(lang, "Legenda", "Caption", "Leyenda")}
        value={config.caption}
        maxLength={LAYOUT_LIMITS.caption}
        lang={lang}
        onChange={(caption) => update({ caption }, "caption")}
      />
    </>
  );
}

const PERIOD_NAMES: Record<(typeof HEATMAP_PERIODS)[number], Tri> = {
  30: ["30 dias", "30 days", "30 días"],
  90: ["90 dias", "90 days", "90 días"],
  180: ["6 meses", "6 months", "6 meses"],
  365: ["1 ano", "1 year", "1 año"],
};

function HeatmapForm(props: FormProps<"heatmap">) {
  const { block, lang, update } = props;
  return (
    <>
      <TitleField
        {...props}
        placeholder={tri(
          lang,
          "Mapa de atividade",
          "Activity map",
          "Mapa de actividad",
        )}
      />
      <Segmented
        label={tri(lang, "Período", "Period", "Período")}
        value={String(block.config.days)}
        options={HEATMAP_PERIODS.map((days) => ({
          value: String(days),
          label: pick(lang, PERIOD_NAMES[days]),
        }))}
        onChange={(value) => {
          const days = HEATMAP_PERIODS.find((one) => String(one) === value);
          if (days) update({ days });
        }}
        hint={tri(
          lang,
          "Cada dia conta as sessões de jogo, as avaliações e os shots que você publicou nele.",
          "Each day counts the play sessions, reviews and shots you posted on it.",
          "Cada día cuenta las sesiones de juego, las reseñas y los shots que publicaste en él.",
        )}
      />
    </>
  );
}

function BadgesForm(props: FormProps<"badges">) {
  const { lang } = props;
  return (
    <>
      <TitleField
        {...props}
        placeholder={tri(lang, "Insígnias", "Badges", "Insignias")}
      />
      <CountStepper
        {...props}
        label={tri(lang, "Insígnias", "Badges", "Insignias")}
      />
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "As insígnias aparecem da mais recente para a mais antiga. Todas elas ficam na página de insígnias do seu perfil.",
          "Badges show from the newest to the oldest. All of them are on your profile's badges page.",
          "Las insignias aparecen de la más reciente a la más antigua. Todas están en la página de insignias de tu perfil.",
        )}
      </p>
    </>
  );
}

function GenresForm(props: FormProps<"genres">) {
  const { lang } = props;
  return (
    <>
      <TitleField
        {...props}
        placeholder={tri(
          lang,
          "Principais gêneros",
          "Top genres",
          "Géneros principales",
        )}
      />
      <CountStepper {...props} label={uiText(lang).genres} />
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "Os gêneros vêm do catálogo dos jogos que você jogou na sua biblioteca: os que não estão no backlog nem na lista de desejos, ou que têm sessões.",
          "The genres come from the catalogue entries of the games you played in your library: the ones not in the backlog or the wishlist, or that have sessions.",
          "Los géneros vienen del catálogo de los juegos que jugaste en tu biblioteca: los que no están en el backlog ni en la lista de deseos, o que tienen sesiones.",
        )}
      </p>
    </>
  );
}

function CommentsForm(props: FormProps<"comments">) {
  return <TitleField {...props} />;
}

function TextForm(props: FormProps<"text">) {
  const { block, lang, update } = props;
  return (
    <>
      <TitleField {...props} />
      {/* No count beside the label: the editor counts at its foot, and
          warns there as the limit nears. Its undo is the text's own; the
          Studio's undo and redo load the body from outside it. */}
      <Field label={tri(lang, "Texto", "Text", "Texto")}>
        {(_, labelId) => (
          <FullEditor
            labelledBy={labelId}
            value={block.config.body}
            onChange={(body) => update({ body: bodyText(body) }, "body")}
            dialect="showcase"
            maxLength={LAYOUT_LIMITS.textBody}
            lang={lang}
            placeholder={tri(
              lang,
              "Escreva em Markdown: títulos, listas, links e spoilers.",
              "Write in Markdown: headings, lists, links and spoilers.",
              "Escribe en Markdown: títulos, listas, enlaces y spoilers.",
            )}
          />
        )}
      </Field>
    </>
  );
}

function HeadingForm({ block, lang, update }: FormProps<"heading">) {
  return (
    <>
      <TextField
        label={tri(lang, "Texto", "Text", "Texto")}
        value={block.config.text}
        maxLength={LAYOUT_LIMITS.heading}
        lang={lang}
        placeholder={tri(
          lang,
          "Meus favoritos",
          "My favourites",
          "Mis favoritos",
        )}
        onChange={(text) => update({ text }, "text")}
      />
      <Segmented
        label={tri(lang, "Tamanho", "Size", "Tamaño")}
        value={block.config.size}
        options={[
          { value: "md", label: tri(lang, "Médio", "Medium", "Mediano") },
          { value: "lg", label: tri(lang, "Grande", "Large", "Grande") },
          { value: "xl", label: tri(lang, "Enorme", "Huge", "Enorme") },
        ]}
        onChange={(size) => update({ size })}
      />
    </>
  );
}

function DividerForm({ block, lang, update }: FormProps<"divider">) {
  return (
    <Segmented
      label={tri(lang, "Estilo", "Style", "Estilo")}
      value={block.config.variant}
      options={[
        { value: "line", label: tri(lang, "Linha", "Line", "Línea") },
        { value: "dots", label: tri(lang, "Pontos", "Dots", "Puntos") },
        { value: "fade", label: tri(lang, "Esmaecida", "Fade", "Difuminada") },
      ]}
      onChange={(variant) => update({ variant })}
    />
  );
}

function SpacerForm({ block, lang, update }: FormProps<"spacer">) {
  return (
    <Segmented
      label={tri(lang, "Altura", "Height", "Altura")}
      value={block.config.size}
      options={[
        ...sizeOptions(lang),
        { value: "xl", label: tri(lang, "Enorme", "Huge", "Enorme") },
      ]}
      onChange={(size) => update({ size })}
    />
  );
}

const BLOCK_RADII = ["none", "sm", "md", "lg", "xl"] as const;

/**
 * A block's look: its surface and spacing as before, and what schema 2
 * added (a background picture of its own, corners, a border and a shadow).
 * Its text is always the theme's colour. Every control does what it says on
 * every type that shows it: a field a type has no use for is left out
 * (`blockStyleApplies`), and an outline, being its line, offers no "none"
 * border (`blockBorder`).
 */
export function BlockStyleForm({
  type,
  style,
  lang,
  media,
  pickImage,
  onChange,
}: {
  type: BlockType;
  style: BlockStyle;
  lang: UiLang;
  media?: LayoutMediaMap;
  pickImage: PickImage;
  onChange: (patch: Partial<BlockStyle>) => void;
}) {
  const none = tri(lang, "Nenhum", "None", "Ninguno");
  return (
    <>
      <Segmented
        label={tri(lang, "Superfície", "Surface", "Superficie")}
        value={style.surface}
        options={[
          { value: "none", label: none },
          { value: "panel", label: tri(lang, "Painel", "Panel", "Panel") },
          {
            value: "outline",
            label: tri(lang, "Contorno", "Outline", "Contorno"),
          },
        ]}
        onChange={(surface) => onChange({ surface })}
      />
      <Segmented
        label={tri(lang, "Espaço interno", "Padding", "Espacio interior")}
        value={style.padding}
        options={[
          { value: "none", label: none },
          { value: "sm", label: tri(lang, "Pouco", "Little", "Poco") },
          { value: "md", label: tri(lang, "Médio", "Medium", "Medio") },
          { value: "lg", label: tri(lang, "Amplo", "Ample", "Amplio") },
        ]}
        onChange={(padding) => onChange({ padding })}
      />
      {blockStyleApplies(type, "align") && (
        <Segmented
          label={tri(lang, "Alinhamento", "Alignment", "Alineación")}
          value={style.align}
          options={[
            { value: "start", label: uiText(lang).start },
            { value: "center", label: tri(lang, "Centro", "Centre", "Centro") },
            { value: "end", label: tri(lang, "Fim", "End", "Final") },
          ]}
          onChange={(align) => onChange({ align })}
        />
      )}
      <Segmented
        label={tri(lang, "Altura mínima", "Minimum height", "Altura mínima")}
        value={style.height}
        options={[
          { value: "auto", label: tri(lang, "Livre", "Auto", "Libre") },
          { value: "sm", label: tri(lang, "Baixa", "Low", "Baja") },
          { value: "md", label: tri(lang, "Média", "Medium", "Media") },
          { value: "lg", label: tri(lang, "Alta", "Tall", "Alta") },
          { value: "xl", label: tri(lang, "Máxima", "Tallest", "Máxima") },
        ]}
        onChange={(height) => onChange({ height })}
      />
      <CornersField
        value={style.radius}
        corners={BLOCK_RADII}
        surfaceCorner="none"
        lang={lang}
        onChange={(radius) => onChange({ radius })}
      />
      <Segmented
        label={tri(lang, "Borda", "Border", "Borde")}
        value={blockBorder(style)}
        options={[
          ...(style.surface === "outline"
            ? []
            : [
                {
                  value: "none" as const,
                  label: tri(lang, "Nenhuma", "None", "Ninguno"),
                },
              ]),
          { value: "subtle", label: tri(lang, "Sutil", "Subtle", "Sutil") },
          { value: "strong", label: tri(lang, "Forte", "Strong", "Fuerte") },
        ]}
        onChange={(border) => onChange({ border })}
      />
      <Segmented
        label={tri(lang, "Sombra", "Shadow", "Sombra")}
        value={style.shadow}
        options={[
          { value: "none", label: tri(lang, "Nenhuma", "None", "Ninguna") },
          { value: "sm", label: tri(lang, "Leve", "Light", "Leve") },
          { value: "md", label: tri(lang, "Média", "Medium", "Media") },
          { value: "lg", label: tri(lang, "Forte", "Strong", "Fuerte") },
        ]}
        onChange={(shadow) => onChange({ shadow })}
      />
      <BackgroundField
        value={style.background}
        lang={lang}
        media={media}
        pickImage={pickImage}
        onChange={(background) => onChange({ background })}
      />
    </>
  );
}

export const BLOCK_FORMS: { [T in BlockType]: ComponentType<FormProps<T>> } = {
  identity: IdentityForm,
  shortcuts: ShortcutsForm,
  social: SocialForm,
  stats: StatsForm,
  showcase: ShowcaseForm,
  games: GamesForm,
  reviews: ReviewsForm,
  activity: ActivityForm,
  lists: ListsForm,
  screenshots: ScreenshotsForm,
  image: ImageForm,
  comments: CommentsForm,
  heatmap: HeatmapForm,
  genres: GenresForm,
  badges: BadgesForm,
  text: TextForm,
  heading: HeadingForm,
  divider: DividerForm,
  spacer: SpacerForm,
};
