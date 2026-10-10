"use client";

import { X } from "lucide-react";
import { useRef, type PointerEvent as ReactPointerEvent } from "react";
import {
  BLOCKS,
  BLOCK_CATEGORIES,
  BLOCK_TYPES,
  CATEGORY_NAMES,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  cannotAdd,
  countOfType,
} from "@/features/profile/layout/layout-operations";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { IconButton } from "./studio-controls";
import { panelHeadingClass } from "./studio-ui";
import { langIndex, refusalMessage } from "./studio-text";
import type { DragPayload } from "./use-canvas-drag";

/** How far a pointer travels before a press on a palette item is a drag. */
const DRAG_THRESHOLD = 6;

/**
 * The palette: every block type by category, with what it shows.
 *
 * A click adds the block after the selected one (or where the empty column's
 * "Add" pointed); dragging it with a mouse or a pen puts it where it is
 * dropped. A type the profile cannot take any more of stays in the list,
 * marked, with the reason in words, so it is clear why it does nothing.
 */
export function InsertPanel({
  layout,
  lang,
  targetLabel,
  onClearTarget,
  onInsert,
  onRefused,
  startDrag,
}: {
  layout: ProfileLayout;
  lang: UiLang;
  /** Where a click will put the block, when an empty column asked for it. */
  targetLabel: string | null;
  onClearTarget: () => void;
  onInsert: (type: BlockType) => void;
  onRefused: (message: string) => void;
  /** Present on the desktop workspace, where the canvas is beside the palette. */
  startDrag?: (payload: DragPayload, x: number, y: number) => void;
}) {
  const index = langIndex(lang);
  const dragged = useRef(false);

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
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
  }

  return (
    <div className="flex flex-col">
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
          (type) => BLOCKS[type].category === category,
        );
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
                    "group/insert grid w-full cursor-pointer grid-cols-[36px_minmax(0,1fr)] items-start gap-3 rounded-10 border border-transparent p-2 text-left transition-colors duration-(--motion-quick) hover:border-line hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-brand-bright",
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
    </div>
  );
}
