"use client";

import {
  Frame,
  Image as ImageIcon,
  LayoutTemplate,
  Search,
  Type,
  X,
} from "lucide-react";
import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  BLOCKS,
  BLOCK_CATEGORIES,
  BLOCK_TYPES,
  CATEGORY_NAMES,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  EMBEDDABLE_BLOCK_TYPES,
  type EmbeddableBlockType,
} from "@/features/profile/layout/layout-canvas";
import {
  cannotAdd,
  countOfType,
} from "@/features/profile/layout/layout-operations";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { searchBlockTypes } from "./studio-blocks";
import { IconButton, Segmented } from "./studio-controls";
import { ShapeGlyph } from "./studio-elements";
import { MediaLibraryPanel, type Picked } from "./studio-media-library";
import { inputClass, panelHeadingClass } from "./studio-ui";
import { langIndex, refusalMessage } from "./studio-text";
import type { DragPayload } from "./use-canvas-drag";

/** How far a pointer travels before a press on a palette item is a drag. */
const DRAG_THRESHOLD = 6;

/** What the "Canvas" tab can put on a canvas. */
export type NewElementChoice =
  | { type: "image" }
  | { type: "text" }
  | { type: "shape"; shape: "rect" | "circle" | "line" }
  | { type: "block"; block: EmbeddableBlockType };

export type PaletteTab = "blocks" | "canvas" | "images";

/**
 * The palette: every block type by category, with what it shows, and a
 * search over their names and descriptions in the reader's language.
 *
 * A click adds the block after the selected one (or where the empty column's
 * "Add" pointed); dragging it with a mouse or a pen puts it where it is
 * dropped. A type the profile cannot take any more of stays in the list,
 * marked, with the reason in words, so it is clear why it does nothing.
 */
export function InsertPanel({
  layout,
  lang,
  username,
  tab,
  onTab,
  targetLabel,
  onClearTarget,
  onInsert,
  onRefused,
  startDrag,
  onTemplates,
  canvasTarget,
  onAddCanvas,
  onAddElement,
  onPickImage,
}: {
  layout: ProfileLayout;
  lang: UiLang;
  username: string;
  /** Blocks, canvas elements or images; the workspace keeps the choice. */
  tab: PaletteTab;
  onTab: (tab: PaletteTab) => void;
  /** Where a click will put the block, when an empty column asked for it. */
  targetLabel: string | null;
  onClearTarget: () => void;
  onInsert: (type: BlockType) => void;
  onRefused: (message: string) => void;
  /** Present on the desktop workspace, where the canvas is beside the palette. */
  startDrag?: (payload: DragPayload, x: number, y: number) => void;
  /** Offers the layout templates at the top, while the layout is the default. */
  onTemplates?: () => void;
  /** The canvas a new element lands on, in words; null when a new canvas will be made. */
  canvasTarget: string | null;
  onAddCanvas: () => void;
  onAddElement: (choice: NewElementChoice) => void;
  /** An image picked in the library: placed on a canvas, or as an image block. */
  onPickImage: Picked;
}) {
  return (
    <div className="flex flex-col">
      <div className="mx-3 mt-3">
        <Segmented
          label={tri(lang, "Adicionar", "Add", "Añadir")}
          value={tab}
          options={[
            {
              value: "blocks",
              label: tri(lang, "Blocos", "Blocks", "Bloques"),
            },
            { value: "canvas", label: tri(lang, "Canvas", "Canvas", "Lienzo") },
            {
              value: "images",
              label: tri(lang, "Imagens", "Images", "Imágenes"),
            },
          ]}
          onChange={onTab}
        />
      </div>
      {tab === "blocks" && (
        <BlockPalette
          layout={layout}
          lang={lang}
          targetLabel={targetLabel}
          onClearTarget={onClearTarget}
          onInsert={onInsert}
          onRefused={onRefused}
          startDrag={startDrag}
          onTemplates={onTemplates}
        />
      )}
      {tab === "canvas" && (
        <CanvasPalette
          layout={layout}
          lang={lang}
          canvasTarget={canvasTarget}
          onAddCanvas={onAddCanvas}
          onAddElement={onAddElement}
          onRefused={onRefused}
        />
      )}
      {tab === "images" && (
        <div className="flex flex-col gap-2 px-3 pt-4">
          <p className="text-11 leading-normal text-muted">
            {canvasTarget
              ? tri(
                  lang,
                  `Escolha uma imagem para colocá-la em ${canvasTarget}.`,
                  `Pick an image to put it on ${canvasTarget}.`,
                  `Elige una imagen para ponerla en ${canvasTarget}.`,
                )
              : tri(
                  lang,
                  "Escolha uma imagem para colocá-la como bloco de imagem; num canvas, ela fica livre para mover.",
                  "Pick an image to place it as an image block; on a canvas, it is free to move.",
                  "Elige una imagen para colocarla como bloque de imagen; en un lienzo, queda libre para mover.",
                )}
          </p>
          <MediaLibraryPanel
            lang={lang}
            username={username}
            onPick={onPickImage}
          />
        </div>
      )}
    </div>
  );
}

/** One row of the "Canvas" tab: an icon, a name, what it is. */
function PaletteRow({
  icon,
  name,
  description,
  refused,
  onClick,
  ...data
}: {
  icon: ReactNode;
  name: string;
  description: string;
  refused?: string | null;
  onClick: () => void;
} & Record<`data-${string}`, string>) {
  return (
    <button
      type="button"
      data-ui
      data-motion="none"
      aria-disabled={refused ? true : undefined}
      onClick={onClick}
      {...data}
      className={cn(
        "group/insert grid w-full cursor-pointer grid-cols-[36px_minmax(0,1fr)] items-start gap-3 rounded-10 border border-transparent p-2 text-left transition-colors duration-(--motion-quick) hover:border-line hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright",
        refused && "cursor-not-allowed opacity-60 hover:bg-transparent",
      )}
    >
      <span
        aria-hidden
        className="grid size-9 place-items-center rounded-8 border border-line bg-inset text-dim group-hover/insert:text-fg"
      >
        {icon}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-12 font-semibold text-fg">{name}</span>
        <span className="text-11 leading-normal text-muted">
          {refused ?? description}
        </span>
      </span>
    </button>
  );
}

/**
 * The "Canvas" tab: a new canvas, and what goes on one (a text, a shape, an
 * empty picture frame to fill, and the blocks a canvas can hold). Without a
 * canvas to put it on, an element makes one first, in the same step.
 */
function CanvasPalette({
  layout,
  lang,
  canvasTarget,
  onAddCanvas,
  onAddElement,
  onRefused,
}: {
  layout: ProfileLayout;
  lang: UiLang;
  canvasTarget: string | null;
  onAddCanvas: () => void;
  onAddElement: (choice: NewElementChoice) => void;
  onRefused: (message: string) => void;
}) {
  const index = langIndex(lang);
  const sectionsFull = layout.sections.length >= 12;
  const fullText = refusalMessage(lang, "limit");
  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-1 px-3 pt-4 pb-1">
        <h3 className={cn(panelHeadingClass, "px-1 pb-1")}>
          {tri(lang, "Canvas", "Canvas", "Lienzo")}
        </h3>
        <PaletteRow
          data-insert-canvas=""
          icon={<Frame size={17} />}
          name={tri(lang, "Novo canvas", "New canvas", "Nuevo lienzo")}
          description={tri(
            lang,
            "Uma área livre: coloque imagens, textos e formas onde quiser.",
            "A free area: put images, text and shapes wherever you like.",
            "Un área libre: pon imágenes, textos y formas donde quieras.",
          )}
          refused={sectionsFull ? fullText : null}
          onClick={() => (sectionsFull ? onRefused(fullText) : onAddCanvas())}
        />
        <p className="px-1 pt-1 text-11 leading-normal text-muted">
          {canvasTarget
            ? tri(
                lang,
                `Os elementos abaixo vão para ${canvasTarget}.`,
                `The elements below go on ${canvasTarget}.`,
                `Los elementos de abajo van a ${canvasTarget}.`,
              )
            : tri(
                lang,
                "Ainda não há canvas: o primeiro elemento cria um.",
                "There is no canvas yet: the first element makes one.",
                "Todavía no hay lienzo: el primer elemento crea uno.",
              )}
        </p>
      </section>
      <section className="flex flex-col gap-1 px-3 pt-3 pb-1">
        <h3 className={cn(panelHeadingClass, "px-1 pb-1")}>
          {tri(lang, "Elementos", "Elements", "Elementos")}
        </h3>
        <PaletteRow
          data-insert-element="text"
          icon={<Type size={17} />}
          name={tri(lang, "Texto", "Text", "Texto")}
          description={tri(
            lang,
            "Uma frase sua, com fonte, tamanho e cor.",
            "A line of yours, with a font, size and colour.",
            "Una frase tuya, con fuente, tamaño y color.",
          )}
          onClick={() => onAddElement({ type: "text" })}
        />
        <PaletteRow
          data-insert-element="image"
          icon={<ImageIcon size={17} />}
          name={tri(
            lang,
            "Moldura de imagem",
            "Picture frame",
            "Marco de imagen",
          )}
          description={tri(
            lang,
            "Um espaço para uma imagem, que você escolhe depois.",
            "A space for a picture you pick afterwards.",
            "Un espacio para una imagen que eliges después.",
          )}
          onClick={() => onAddElement({ type: "image" })}
        />
        {(["rect", "circle", "line"] as const).map((shape) => (
          <PaletteRow
            key={shape}
            data-insert-element={shape}
            icon={<ShapeGlyph shape={shape} size={17} />}
            name={
              shape === "rect"
                ? tri(lang, "Retângulo", "Rectangle", "Rectángulo")
                : shape === "circle"
                  ? tri(lang, "Círculo", "Circle", "Círculo")
                  : tri(lang, "Linha", "Line", "Línea")
            }
            description={tri(
              lang,
              "Uma forma para emoldurar, separar ou dar cor.",
              "A shape to frame, divide or add colour.",
              "Una forma para enmarcar, separar o dar color.",
            )}
            onClick={() => onAddElement({ type: "shape", shape })}
          />
        ))}
      </section>
      <section className="flex flex-col gap-1 px-3 pt-3 pb-1">
        <h3 className={cn(panelHeadingClass, "px-1 pb-1")}>
          {tri(
            lang,
            "Blocos no canvas",
            "Blocks on a canvas",
            "Bloques en el lienzo",
          )}
        </h3>
        {EMBEDDABLE_BLOCK_TYPES.map((type) => {
          const Icon = BLOCK_ICONS[type];
          const refusal = cannotAdd(layout, type);
          const reason = refusal
            ? refusalMessage(lang, refusal, { type })
            : null;
          return (
            <PaletteRow
              key={type}
              data-insert-element={`block-${type}`}
              icon={<Icon size={17} />}
              name={BLOCKS[type].name[index]}
              description={BLOCKS[type].description[index]}
              refused={reason}
              onClick={() =>
                reason
                  ? onRefused(reason)
                  : onAddElement({ type: "block", block: type })
              }
            />
          );
        })}
      </section>
    </div>
  );
}

function BlockPalette({
  layout,
  lang,
  targetLabel,
  onClearTarget,
  onInsert,
  onRefused,
  startDrag,
  onTemplates,
}: {
  layout: ProfileLayout;
  lang: UiLang;
  targetLabel: string | null;
  onClearTarget: () => void;
  onInsert: (type: BlockType) => void;
  onRefused: (message: string) => void;
  startDrag?: (payload: DragPayload, x: number, y: number) => void;
  onTemplates?: () => void;
}) {
  const index = langIndex(lang);
  const dragged = useRef(false);
  const [query, setQuery] = useState("");
  const found = useMemo(
    () => new Set(searchBlockTypes(query, index)),
    [query, index],
  );
  const searching = query.trim().length > 0;

  function pressStart(
    event: ReactPointerEvent<HTMLButtonElement>,
    type: BlockType,
    blocked: boolean,
  ) {
    dragged.current = false;
    if (!startDrag || blocked || event.button !== 0) return;
    if (event.pointerType === "touch") return;
    const origin = { x: event.clientX, y: event.clientY };
    const label = BLOCKS[type].name[index];
    const move = (moveEvent: PointerEvent) => {
      // The button was let go somewhere the release was never heard (outside
      // the window, over a native scrollbar): no drag without a held button.
      if (moveEvent.buttons === 0) {
        stop();
        return;
      }
      const distance = Math.hypot(
        moveEvent.clientX - origin.x,
        moveEvent.clientY - origin.y,
      );
      if (distance < DRAG_THRESHOLD) return;
      stop();
      dragged.current = true;
      startDrag(
        { kind: "new", type, label },
        moveEvent.clientX,
        moveEvent.clientY,
      );
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", stop);
  }

  const searchLabel = tri(
    lang,
    "Buscar blocos",
    "Search blocks",
    "Buscar bloques",
  );
  return (
    <div className="flex flex-col">
      <div className="relative mx-3 mt-3">
        <Search
          size={15}
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted"
        />
        <input
          type="search"
          data-insert-search
          aria-label={searchLabel}
          placeholder={searchLabel}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
            // Escape empties the search first; the workspace hears the next.
            if (event.key === "Escape" && query) {
              event.preventDefault();
              setQuery("");
            }
          }}
          className={cn(inputClass, "pl-9")}
        />
      </div>
      {onTemplates && !searching && (
        <button
          type="button"
          data-ui
          data-studio-templates-entry
          onClick={onTemplates}
          className="group/templates mx-3 mt-3 grid cursor-pointer grid-cols-[36px_minmax(0,1fr)] items-center gap-3 rounded-10 border border-dashed border-line-strong p-2 text-left transition-colors duration-(--motion-quick) hover:border-brand/50 hover:bg-brand-wash focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright"
        >
          <span
            aria-hidden
            className="grid size-9 place-items-center rounded-8 border border-line bg-inset text-dim group-hover/templates:text-brand-bright"
          >
            <LayoutTemplate size={17} />
          </span>
          <span className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-12 font-semibold text-fg">
              {tri(
                lang,
                "Começar de um modelo",
                "Start from a template",
                "Empezar con una plantilla",
              )}
            </span>
            <span className="text-11 leading-normal text-muted">
              {tri(
                lang,
                "Um layout pronto, para mudar do seu jeito depois.",
                "A finished layout, to change your way afterwards.",
                "Un diseño listo, para cambiarlo a tu manera después.",
              )}
            </span>
          </span>
        </button>
      )}
      {targetLabel && (
        <div className="mx-3 mt-3 flex items-center gap-2 rounded-9 border border-brand/35 bg-brand-wash py-1 pr-1 pl-3 text-11 text-brand-tonal">
          <span className="min-w-0 flex-1">
            {tri(
              lang,
              `Adicionando em ${targetLabel}`,
              `Adding to ${targetLabel}`,
              `Añadiendo en ${targetLabel}`,
            )}
          </span>
          <IconButton
            label={tri(
              lang,
              "Adicionar no lugar de sempre",
              "Add in the usual place",
              "Añadir en el lugar de siempre",
            )}
            onClick={onClearTarget}
            className="size-7"
          >
            <X size={14} aria-hidden />
          </IconButton>
        </div>
      )}
      {BLOCK_CATEGORIES.map((category) => {
        const types = BLOCK_TYPES.filter(
          (type) => BLOCKS[type].category === category && found.has(type),
        );
        if (!types.length) return null;
        return (
          <section
            key={category}
            aria-labelledby={`studio-insert-${category}`}
            className="flex flex-col gap-1 px-3 pt-4 pb-1"
          >
            <h3
              id={`studio-insert-${category}`}
              className={cn(panelHeadingClass, "px-1 pb-1")}
            >
              {CATEGORY_NAMES[category][index]}
            </h3>
            {types.map((type) => {
              const definition = BLOCKS[type];
              const Icon = BLOCK_ICONS[type];
              const refusal = cannotAdd(layout, type);
              const reason = refusal
                ? refusalMessage(lang, refusal, { type })
                : null;
              const count = countOfType(layout, type);
              return (
                <button
                  key={type}
                  type="button"
                  data-ui
                  data-motion="none"
                  data-insert-type={type}
                  aria-disabled={refusal ? true : undefined}
                  onPointerDown={(event) => pressStart(event, type, !!refusal)}
                  onClick={(event) => {
                    // A press that became a drag is not also a click; a key
                    // press (detail 0) always is, whatever came before it.
                    const wasDrag = dragged.current;
                    dragged.current = false;
                    if (wasDrag && event.detail > 0) return;
                    if (reason) onRefused(reason);
                    else onInsert(type);
                  }}
                  className={cn(
                    "group/insert grid w-full cursor-pointer grid-cols-[36px_minmax(0,1fr)] items-start gap-3 rounded-10 border border-transparent p-2 text-left transition-colors duration-(--motion-quick) hover:border-line hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright",
                    startDrag && !refusal && "lg:cursor-grab",
                    refusal &&
                      "cursor-not-allowed opacity-60 hover:bg-transparent",
                  )}
                >
                  <span
                    aria-hidden
                    className="grid size-9 place-items-center rounded-8 border border-line bg-inset text-dim group-hover/insert:text-fg"
                  >
                    <Icon size={17} />
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate text-12 font-semibold text-fg">
                        {definition.name[index]}
                      </span>
                      {definition.max > 1 && count > 0 && (
                        <span className="flex-none text-10 text-muted tabular-nums">
                          {count}/{definition.max}
                        </span>
                      )}
                    </span>
                    <span className="text-11 leading-normal text-muted">
                      {reason ?? definition.description[index]}
                    </span>
                  </span>
                </button>
              );
            })}
          </section>
        );
      })}
      {/* Said out loud too, so typing a word with no match is not silence. */}
      <p role="status" className="px-4">
        {found.size === 0 && (
          <span className="block py-6 text-center text-12 text-muted">
            {tri(
              lang,
              "Nenhum bloco encontrado.",
              "No blocks found.",
              "No se encontró ningún bloque.",
            )}
          </span>
        )}
      </p>
    </div>
  );
}
