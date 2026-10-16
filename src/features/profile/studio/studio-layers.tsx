"use client";

import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileText,
  GripVertical,
  Lock,
  Trash2,
} from "lucide-react";
import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  BLOCKS,
  type CanvasSection,
  type FlowSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { IconButton } from "./studio-controls";
import { useStudioActions } from "./studio-context";
import { AspectGlyph } from "./studio-canvas";
import { elementIcon } from "./studio-elements";
import { elementLabel } from "./studio-element-text";
import { SpansGlyph } from "./studio-menus";
import { hiddenEverywhere } from "./studio-blocks";
import { blockCommand } from "./studio-keys";
import { blockLabel } from "./studio-text";
import type { Selection } from "./use-studio";

const rowClass =
  "flex min-h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-8 px-2 text-left text-12 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-11";

/**
 * The document as a tree: the page, its sections, their columns and their
 * blocks, and each canvas's elements in their order, which is both the
 * z-order (the last is in front) and the reading order. Everything the
 * canvas does by pointer is here as buttons and keys, which is also how
 * somebody with a keyboard or a screen reader moves things; elements can
 * be dragged by their grip to another place in the order.
 */
export function LayersPanel({
  layout,
  selection,
  lang,
}: {
  layout: ProfileLayout;
  selection: Selection;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  return (
    <nav
      aria-label={tri(lang, "Camadas", "Layers", "Capas")}
      data-studio-layers
      className="flex flex-col gap-0.5 p-3"
    >
      <button
        type="button"
        data-ui
        aria-pressed={selection === null}
        // The page's own settings: on a phone this opens them in their sheet.
        onClick={() => {
          actions.selectPage();
          actions.showProperties();
        }}
        className={rowClass}
      >
        <FileText size={14} aria-hidden className="flex-none" />
        <span className="truncate font-semibold">
          {tri(lang, "Página", "Page", "Página")}
        </span>
      </button>
      <ol className="flex flex-col gap-1">
        {layout.sections.map((section, sectionIndex) => {
          const sectionSelected =
            selection?.kind === "section" && selection.id === section.id;
          return (
            <li key={section.id} className="flex flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-0.5">
                <button
                  type="button"
                  data-ui
                  aria-pressed={sectionSelected}
                  data-layer-section={section.id}
                  onClick={() => actions.selectSection(section.id)}
                  className={cn(rowClass, "font-semibold")}
                >
                  {section.kind === "canvas" ? (
                    <AspectGlyph aspect={section.aspect} className="h-3 w-7" />
                  ) : (
                    <SpansGlyph
                      spans={section.columns.map((column) => column.span)}
                      className="h-3 w-7"
                    />
                  )}
                  <span className="truncate">
                    {tri(
                      lang,
                      `Seção ${sectionIndex + 1}`,
                      `Section ${sectionIndex + 1}`,
                      `Sección ${sectionIndex + 1}`,
                    )}
                    {section.kind === "canvas" && (
                      <span className="font-normal text-muted">
                        {tri(lang, ", canvas", ", canvas", ", lienzo")}
                      </span>
                    )}
                  </span>
                </button>
                {sectionSelected && (
                  <SectionActions
                    sectionId={section.id}
                    index={sectionIndex}
                    total={layout.sections.length}
                    lang={lang}
                  />
                )}
              </div>
              {section.kind === "canvas" ? (
                <CanvasLayers
                  section={section}
                  selection={selection}
                  lang={lang}
                />
              ) : (
                <FlowLayers
                  section={section}
                  selection={selection}
                  lang={lang}
                />
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function SectionActions({
  sectionId,
  index,
  total,
  lang,
}: {
  sectionId: string;
  index: number;
  total: number;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  return (
    <>
      <IconButton
        label={tri(lang, "Subir seção", "Move section up", "Subir sección")}
        disabled={index === 0}
        onClick={() => actions.stepSection(sectionId, -1)}
        className="size-8"
      >
        <ArrowUp size={14} aria-hidden />
      </IconButton>
      <IconButton
        label={tri(lang, "Descer seção", "Move section down", "Bajar sección")}
        disabled={index === total - 1}
        onClick={() => actions.stepSection(sectionId, 1)}
        className="size-8"
      >
        <ArrowDown size={14} aria-hidden />
      </IconButton>
      <IconButton
        label={tri(
          lang,
          "Duplicar seção",
          "Duplicate section",
          "Duplicar sección",
        )}
        onClick={() => actions.duplicateSection(sectionId)}
        className="size-8"
      >
        <Copy size={14} aria-hidden />
      </IconButton>
      <IconButton
        label={tri(lang, "Remover seção", "Remove section", "Quitar sección")}
        tone="danger"
        onClick={() => actions.removeSection(sectionId)}
        className="size-8"
      >
        <Trash2 size={14} aria-hidden />
      </IconButton>
    </>
  );
}

function FlowLayers({
  section,
  selection,
  lang,
}: {
  section: FlowSection;
  selection: Selection;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  return (
    <ol className="ml-3.5 flex flex-col gap-0.5 border-l border-line pl-2">
      {section.columns.map((column, columnIndex) => (
        <li key={column.id} className="flex flex-col gap-0.5">
          {section.columns.length > 1 && (
            <span className="flex items-center gap-2 px-2 pt-1 text-10 font-semibold tracking-[0.04em] text-muted uppercase">
              {tri(
                lang,
                `Coluna ${columnIndex + 1}`,
                `Column ${columnIndex + 1}`,
                `Columna ${columnIndex + 1}`,
              )}
              <span className="tracking-normal normal-case tabular-nums">
                {column.span}/12
              </span>
            </span>
          )}
          {column.blocks.length === 0 && (
            <span className="px-2 py-1 text-11 text-muted italic">
              {tri(lang, "Vazia", "Empty", "Vacía")}
            </span>
          )}
          <ol className="flex flex-col gap-0.5">
            {column.blocks.map((block) => {
              const Icon = BLOCK_ICONS[block.type];
              const selected =
                selection?.kind === "block" && selection.id === block.id;
              const hidden = hiddenEverywhere(block);
              const required = BLOCKS[block.type].required;
              const label = blockLabel(lang, block);
              return (
                <li
                  key={block.id}
                  className="flex min-w-0 items-center gap-0.5"
                >
                  <button
                    type="button"
                    data-ui
                    data-layer-block={block.id}
                    aria-pressed={selected}
                    aria-describedby="studio-block-hint"
                    onClick={() => {
                      actions.selectBlock(block.id);
                      actions.revealBlock(block.id);
                    }}
                    onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                      const command = blockCommand(event);
                      if (command === "move-up" || command === "move-down") {
                        event.preventDefault();
                        actions.stepBlock(
                          block.id,
                          command === "move-up" ? -1 : 1,
                        );
                      } else if (command === "remove") {
                        event.preventDefault();
                        actions.removeBlock(block.id);
                      }
                    }}
                    className={cn(rowClass, hidden && "opacity-55")}
                  >
                    <Icon size={14} aria-hidden className="flex-none" />
                    <span className="truncate">{label}</span>
                  </button>
                  {!required && (
                    <IconButton
                      label={
                        hidden
                          ? tri(
                              lang,
                              `Mostrar ${label}`,
                              `Show ${label}`,
                              `Mostrar ${label}`,
                            )
                          : tri(
                              lang,
                              `Ocultar ${label}`,
                              `Hide ${label}`,
                              `Ocultar ${label}`,
                            )
                      }
                      aria-pressed={hidden}
                      onClick={() => actions.toggleHidden(block.id)}
                      className="size-8"
                    >
                      {hidden ? (
                        <EyeOff size={14} aria-hidden />
                      ) : (
                        <Eye size={14} aria-hidden />
                      )}
                    </IconButton>
                  )}
                  {selected && (
                    <>
                      <IconButton
                        label={tri(
                          lang,
                          "Mover para cima",
                          "Move up",
                          "Mover arriba",
                        )}
                        onClick={() => actions.stepBlock(block.id, -1)}
                        className="size-8"
                      >
                        <ArrowUp size={14} aria-hidden />
                      </IconButton>
                      <IconButton
                        label={tri(
                          lang,
                          "Mover para baixo",
                          "Move down",
                          "Mover abajo",
                        )}
                        onClick={() => actions.stepBlock(block.id, 1)}
                        className="size-8"
                      >
                        <ArrowDown size={14} aria-hidden />
                      </IconButton>
                      {!required && (
                        <IconButton
                          label={uiText(lang).remove}
                          tone="danger"
                          onClick={() => actions.removeBlock(block.id)}
                          className="size-8"
                        >
                          <Trash2 size={14} aria-hidden />
                        </IconButton>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ol>
        </li>
      ))}
    </ol>
  );
}

/** Where a dragged row would go: the index among the canvas's elements. */
function dropIndex(rows: readonly DOMRect[], y: number) {
  const at = rows.findIndex((rect) => y < rect.top + rect.height / 2);
  return at < 0 ? rows.length : at;
}

/**
 * A canvas's elements in their order, from the back to the front. A row's
 * grip drags it to another place (a mouse or a pen; on a touch screen the
 * buttons do it), Alt with an arrow steps it, and the selected row has its
 * steps and its removal as buttons.
 */
function CanvasLayers({
  section,
  selection,
  lang,
}: {
  section: CanvasSection;
  selection: Selection;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const list = useRef<HTMLOListElement>(null);
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const selectedIds = selection?.kind === "element" ? selection.ids : [];

  function startDrag(event: ReactPointerEvent<HTMLElement>, id: string) {
    if (event.button !== 0 || event.pointerType === "touch") return;
    const rows = Array.from(
      list.current?.querySelectorAll<HTMLElement>(":scope > li") ?? [],
    );
    if (!rows.length) return;
    event.preventDefault();
    const from = section.elements.findIndex((element) => element.id === id);
    let to = from;
    setDrag({ id, to });
    const move = (moveEvent: PointerEvent) => {
      const rects = rows.map((row) => row.getBoundingClientRect());
      const slot = dropIndex(rects, moveEvent.clientY);
      // A slot after the row itself means one less once it is taken out.
      const next = slot > from ? slot - 1 : slot;
      if (next !== to) {
        to = next;
        setDrag({ id, to });
      }
    };
    const stop = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", escape, true);
      setDrag(null);
      if (commit && to !== from) actions.reorderElement(id, to);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    const escape = (keyEvent: globalThis.KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.preventDefault();
      keyEvent.stopPropagation();
      stop(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", escape, true);
  }

  if (!section.elements.length)
    return (
      <p className="ml-3.5 border-l border-line px-4 py-1 text-11 text-muted italic">
        {tri(lang, "Vazio", "Empty", "Vacío")}
      </p>
    );

  return (
    <div className="ml-3.5 flex flex-col gap-0.5 border-l border-line pl-2">
      <span className="px-2 pt-1 text-10 text-muted">
        {tri(
          lang,
          "De trás para a frente; também a ordem de leitura",
          "Back to front; also the reading order",
          "De atrás hacia adelante; también el orden de lectura",
        )}
      </span>
      <ol ref={list} className="flex flex-col gap-0.5">
        {section.elements.map((element, index) => {
          const selected = selectedIds.includes(element.id);
          const hidden =
            !element.visibility.mobile &&
            !element.visibility.tablet &&
            !element.visibility.desktop;
          const label = elementLabel(lang, element);
          const dragging = drag?.id === element.id;
          const target =
            drag && !dragging && drag.to === index ? "before" : null;
          return (
            <li
              key={element.id}
              className={cn(
                "relative flex min-w-0 items-center gap-0.5",
                dragging && "opacity-50",
                target &&
                  "before:absolute before:inset-x-0 before:-top-0.5 before:h-0.5 before:rounded-full before:bg-brand-bright",
              )}
            >
              <span
                aria-hidden
                data-layer-grip
                onPointerDown={(event) => startDrag(event, element.id)}
                className="grid size-6 flex-none cursor-grab touch-none place-items-center rounded-6 text-muted hover:text-fg active:cursor-grabbing pointer-coarse:hidden"
              >
                <GripVertical size={13} />
              </span>
              <button
                type="button"
                data-ui
                data-layer-element={element.id}
                aria-pressed={selected}
                aria-label={tri(
                  lang,
                  `${label}, camada ${index + 1} de ${section.elements.length}`,
                  `${label}, layer ${index + 1} of ${section.elements.length}`,
                  `${label}, capa ${index + 1} de ${section.elements.length}`,
                )}
                aria-describedby="studio-element-hint"
                onClick={(event) => {
                  actions.selectElement(element.id, event.shiftKey);
                  actions.revealElement(element.id);
                }}
                onKeyDown={(event: KeyboardEvent<HTMLButtonElement>) => {
                  const command = blockCommand(event);
                  if (command === "move-up" || command === "move-down") {
                    event.preventDefault();
                    actions.reorderElement(
                      element.id,
                      command === "move-up" ? "backward" : "forward",
                    );
                  } else if (command === "remove") {
                    event.preventDefault();
                    actions.removeElements([element.id]);
                  }
                }}
                className={cn(rowClass, hidden && "opacity-55")}
              >
                <span className="flex-none">{elementIcon(element)}</span>
                <span className="truncate">{label}</span>
                {element.locked && (
                  <Lock
                    size={12}
                    aria-hidden
                    className="ml-auto flex-none text-muted"
                  />
                )}
              </button>
              <IconButton
                label={
                  hidden
                    ? tri(
                        lang,
                        `Mostrar ${label}`,
                        `Show ${label}`,
                        `Mostrar ${label}`,
                      )
                    : tri(
                        lang,
                        `Ocultar ${label}`,
                        `Hide ${label}`,
                        `Ocultar ${label}`,
                      )
                }
                aria-pressed={hidden}
                onClick={() => actions.toggleElementHidden(element.id)}
                className="size-8"
              >
                {hidden ? (
                  <EyeOff size={14} aria-hidden />
                ) : (
                  <Eye size={14} aria-hidden />
                )}
              </IconButton>
              {selected && (
                <>
                  <IconButton
                    label={tri(
                      lang,
                      "Recuar uma camada",
                      "Send backward",
                      "Bajar una capa",
                    )}
                    disabled={index === 0}
                    onClick={() =>
                      actions.reorderElement(element.id, "backward")
                    }
                    className="size-8"
                  >
                    <ChevronUp size={14} aria-hidden />
                  </IconButton>
                  <IconButton
                    label={tri(
                      lang,
                      "Avançar uma camada",
                      "Bring forward",
                      "Subir una capa",
                    )}
                    disabled={index === section.elements.length - 1}
                    onClick={() =>
                      actions.reorderElement(element.id, "forward")
                    }
                    className="size-8"
                  >
                    <ChevronDown size={14} aria-hidden />
                  </IconButton>
                  <IconButton
                    label={uiText(lang).remove}
                    tone="danger"
                    onClick={() => actions.removeElements([element.id])}
                    className="size-8"
                  >
                    <Trash2 size={14} aria-hidden />
                  </IconButton>
                </>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
