"use client";

import Link from "next/link";
import { Tooltip } from "@/components/ui/tooltip";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import { getMediaUrl } from "@/features/media/media-url";

import { useListEditing } from "./list-mode";
import { GripVertical } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS, SPRING } from "@/shared/constants/motion";
import { useRouter } from "next/navigation";
import { api } from "@/shared/api/api-client";
import { useEffect, useRef, useState } from "react";
import { edgeScrollDelta } from "@/shared/utils/edge-scroll";
import type { ComponentProps } from "react";
import type { Game } from "@/integrations/igdb/igdb";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { ListItemTools } from "./list-item-tools";
import { RemoveListItem } from "./list-owner-controls";
import { ListItemMark } from "./list-item-mark";
import type { ItemMark } from "@/features/lists/list-marks";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export type ListGridItem = {
  id: string;
  igdbId: number;
  note: string | null;
  /**
   * The note's words as plain text, worked out on the server, for the
   * tooltip that holds it whole (no Markdown is read in the browser).
   */
  noteText?: string | null;
  /** Whose pick it was, on a shared list; null elsewhere. */
  addedBy?: {
    username: string;
    display_name: string | null;
    avatar_url?: string | null;
  } | null;
  /**
   * How this item looks in this list, and nothing about what it means: the
   * author says that in the list's own description.
   */
  mark_mode: ItemMark["mark_mode"];
  mark_color: ItemMark["mark_color"];
  /** Whether the reader may change this game: the owner, or who added it. */
  mine?: boolean;
};
type QuickGameInitial = ComponentProps<typeof QuickGameCard>["initial"];

/**
 * An item's note under its cover, on the inset well, four lines and no
 * more. The text is a `RichText` in this wrapper, which carries the look the
 * plain `p` had: the clamp counts the lines of the paragraphs inside it, and
 * the vertical inset is a transparent border rather than padding, since the
 * clamp clips at the padding edge and a fifth line peeked out under the
 * fourth. A dimmed item's note fades with its title, as the `p` did.
 */
const noteClass =
  "mt-2 line-clamp-4 rounded-8 border-y-7 border-transparent bg-inset px-2.25 text-11 leading-[1.45] text-dim [overflow-wrap:anywhere] in-data-[mark=DIM]:opacity-68";

/**
 * Inside the clamp, the note's blocks follow one another as lines: no blank
 * line between paragraphs or extra spacer, which the clamp does not count
 * and would have grown the box past four lines, and lists drawn as blocks,
 * since a grid's lines are not counted either.
 */
const noteTextClass =
  "[&>:not(br):not(:first-child)]:mt-0 [&>br]:hidden [&_ol]:block [&_ul]:block";

/**
 * `ranked` decides the item chrome: only a ranking paints the numbered badge.
 * Dragging is for any owner, because both formats store a position and both
 * already expose the same reorder through the up/down tools, withholding the
 * handle from collections just made the tools the only way to do it.
 */
export function ListItemsGrid({
  listId,
  items,
  games,
  isOwner,
  ordersList = isOwner,
  ranked,
  lang,
  viewerEnabled,
  initialById,
}: {
  listId: string;
  items: ListGridItem[];
  games: Record<number, Game>;
  isOwner: boolean;
  /**
   * Whether the reader orders the list. On a shared list only the owner
   * does: with several people dragging, nobody's order would hold.
   */
  ordersList?: boolean;
  ranked: boolean;
  lang: UiLang;
  viewerEnabled: boolean;
  initialById: Record<number, QuickGameInitial>;
}) {
  const pt = lang === "pt-BR";
  const router = useRouter();
  const [localItems, setLocalItems] = useState(items);
  const [prevItems, setPrevItems] = useState(items);
  if (items !== prevItems) {
    setPrevItems(items);
    setLocalItems(items);
  }
  const [drag, setDrag] = useState<{
    index: number;
    insertIndex: number;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const gridRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<typeof drag>(null);
  const pointerRef = useRef({ x: 0, y: 0 });
  const rafRef = useRef(0);

  useEffect(() => {
    dragRef.current = drag;
  }, [drag]);

  useEffect(
    () => () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  function slotFromPoint(clientX: number, clientY: number) {
    const target = document
      .elementFromPoint(clientX, clientY)
      ?.closest<HTMLElement>("[data-item-index]");
    if (!target) return null;
    const index = Number(target.dataset.itemIndex);
    if (!Number.isInteger(index)) return null;
    const rect = target.getBoundingClientRect();
    const after = clientX - rect.left > rect.width / 2;
    return index + (after ? 1 : 0);
  }

  function headerBottom() {
    const header = document.querySelector<HTMLElement>(".content-header");
    return header ? header.getBoundingClientRect().bottom : 0;
  }

  function applyPointerPosition(x: number, y: number) {
    const current = dragRef.current;
    if (!current) return;
    const slot = slotFromPoint(x, Math.max(y, headerBottom() + 6));
    if (slot !== null && slot !== current.insertIndex) {
      const next = { index: current.index, insertIndex: slot };
      dragRef.current = next;
      setDrag(next);
    }
  }

  // When the pointer entered an edge band, and the last frame's time.
  const edgeRef = useRef({ since: 0, frame: 0 });

  function autoScroll(now: number) {
    if (!dragRef.current) {
      rafRef.current = 0;
      edgeRef.current = { since: 0, frame: 0 };
      return;
    }
    const { x, y } = pointerRef.current;
    const elapsed = now - (edgeRef.current.frame || now);
    edgeRef.current.frame = now;
    const delta = edgeScrollDelta({
      y,
      top: headerBottom(),
      bottom: window.innerHeight,
      heldMs: edgeRef.current.since ? now - edgeRef.current.since : 0,
      elapsedMs: elapsed || 16,
    });
    if (delta) {
      edgeRef.current.since ||= now;
      window.scrollBy(0, delta);
      applyPointerPosition(x, y);
    } else edgeRef.current.since = 0;
    rafRef.current = requestAnimationFrame(autoScroll);
  }

  function trackPointer(x: number, y: number) {
    pointerRef.current = { x, y };
    if (!rafRef.current) rafRef.current = requestAnimationFrame(autoScroll);
  }

  function stopDragging() {
    dragRef.current = null;
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = 0;
    setDrag(null);
  }

  async function drop(fromIndex: number, insertIndex: number) {
    const finalIndex = insertIndex > fromIndex ? insertIndex - 1 : insertIndex;
    if (finalIndex === fromIndex) return;
    const next = [...localItems];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(finalIndex, 0, moved);
    setLocalItems(next);
    setPending(true);
    try {
      await api.patch(`/lists/${listId}/items/${moved.id}`, {
        position: finalIndex,
      });
    } catch {
      // Only a failure needs the server's word on the order; a success is
      // already on screen, and asking for the whole page again after every
      // drag made each one wait for the list, its covers and the library.
      setLocalItems(localItems);
      router.refresh();
    }
    setPending(false);
  }

  // Owner tools only while the list is being edited, which is a change of
  // address rather than a new page from the server (see useListEditing).
  const editing = useListEditing();
  const editable = isOwner && editing;
  const dragEnabled = editable && ordersList;
  /**
   * Paints an item, or stops painting it.
   *
   * On screen at once and written behind it: choosing a colour is a thing
   * people do down a whole list in one sitting, and a swatch that waits for
   * the round trip reads as a swatch that did not take.
   */
  async function applyMark(item: ListGridItem, next: ItemMark) {
    const before = { mark_mode: item.mark_mode, mark_color: item.mark_color };
    setLocalItems((current) =>
      current.map((one) => (one.id === item.id ? { ...one, ...next } : one)),
    );
    try {
      await api.patch(`/lists/${listId}/items/${item.id}`, {
        mark_mode: next.mark_mode,
        ...(next.mark_mode === "COLOR" ? { mark_color: next.mark_color } : {}),
      });
    } catch {
      setLocalItems((current) =>
        current.map((one) =>
          one.id === item.id ? { ...one, ...before } : one,
        ),
      );
    }
  }

  const still = useStill();
  return (
    <>
      <div
        ref={gridRef}
        className="library-grid list-items-grid"
        data-mode={ranked ? "ranked" : "collection"}
        data-reordering={drag ? "" : undefined}
        onPointerMove={(event) => {
          if (!drag) return;
          trackPointer(event.clientX, event.clientY);
          applyPointerPosition(event.clientX, event.clientY);
        }}
        onPointerUp={() => {
          if (!drag) return;
          const { index, insertIndex } = drag;
          stopDragging();
          void drop(index, insertIndex);
        }}
        onPointerCancel={stopDragging}
      >
        <AnimatePresence initial={false}>
          {localItems.map((item, index) => {
            const game = games[item.igdbId];
            if (!game) return null;
            const isDragged = drag?.index === index;
            const showBefore = drag && !isDragged && drag.insertIndex === index;
            const showAfter =
              drag && !isDragged && drag.insertIndex === index + 1;
            return (
              // `layout` is why this is Motion rather than a CSS transition: the
              // rows that did not move still have to slide when one is removed or
              // dropped somewhere else, and CSS cannot animate a position it was
              // never told about. Dragging opts out, since the pointer is already
              // the animation and a spring chasing it reads as lag.
              <motion.div
                layout={isDragged || still ? false : "position"}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={
                  still
                    ? { duration: 0 }
                    : {
                        ...SPRING,
                        opacity: {
                          duration: MOTION_MS.quick / 1000,
                          ease: EASE_OUT,
                        },
                      }
                }
                className="ranked-list-item"
                key={item.id}
                data-item-index={index}
                data-dragged={isDragged || undefined}
                data-mark={item.mark_mode ?? undefined}
                data-mark-color={item.mark_color ?? undefined}
                // A named colour comes from the tokens, so each theme decides
                // what red is. A literal is exactly what the author picked.
                style={
                  {
                    ...(item.mark_color?.startsWith("#")
                      ? { "--mark-ink": item.mark_color }
                      : {}),
                  } as React.CSSProperties
                }
                data-drop-before={showBefore || undefined}
                data-drop-after={showAfter || undefined}
              >
                {ranked && (
                  // Only the podium carries a medal; past third the badge stays
                  // neutral so the top three keep their meaning.
                  <span data-rank={index < 3 ? index + 1 : undefined}>
                    {String(index + 1).padStart(2, "0")}
                  </span>
                )}
                {dragEnabled && (
                  <button
                    type="button"
                    className="list-item-drag-handle"
                    data-motion="none"
                    aria-label={
                      pt
                        ? `Arrastar ${game.name} para reordenar`
                        : `Drag ${game.name} to reorder`
                    }
                    onPointerDown={(event) => {
                      event.preventDefault();
                      gridRef.current?.setPointerCapture(event.pointerId);
                      const next = { index, insertIndex: index };
                      dragRef.current = next;
                      setDrag(next);
                      trackPointer(event.clientX, event.clientY);
                    }}
                  >
                    <GripVertical size={14} />
                  </button>
                )}
                <div className="list-item-cover">
                  <QuickGameCard
                    game={game}
                    initial={initialById[item.igdbId] ?? null}
                    lang={lang}
                    enabled={viewerEnabled}
                  />
                  {/* The treatment on the cover is the signal. A badge over
                      the artwork on top of it would be the site shouting
                      about a choice whose meaning it does not know. */}
                  {item.addedBy && (
                    // Whose pick it was, on a shared list only: their face
                    // in the corner, opening their profile.
                    <Tooltip
                      label={tri(
                        lang,
                        `Adicionado por @${item.addedBy.username}`,
                        `Added by @${item.addedBy.username}`,
                        `Añadido por @${item.addedBy.username}`,
                      )}
                    >
                      <Link
                        className="list-item-credit"
                        href={`/${lang}/u/${item.addedBy.username}`}
                        aria-label={tri(
                          lang,
                          `Adicionado por @${item.addedBy.username}. Abrir perfil`,
                          `Added by @${item.addedBy.username}. Open profile`,
                          `Añadido por @${item.addedBy.username}. Abrir perfil`,
                        )}
                      >
                        {item.addedBy.avatar_url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={getMediaUrl(item.addedBy.avatar_url)}
                            alt=""
                            loading="lazy"
                          />
                        ) : (
                          (item.addedBy.display_name || item.addedBy.username)
                            .slice(0, 1)
                            .toUpperCase()
                        )}
                      </Link>
                    </Tooltip>
                  )}
                </div>
                {item.note && (
                  // Clamped to four lines in the card; the whole note is in
                  // the tooltip, as plain words.
                  <Tooltip label={item.noteText}>
                    <div className={noteClass}>
                      <RichText
                        text={item.note}
                        dialect="caption"
                        lang={lang}
                        className={noteTextClass}
                      />
                    </div>
                  </Tooltip>
                )}
                {/* Someone else's pick on a shared list has no tools for a
                    collaborator: they look after their own. */}
                {editable && item.mine !== false && (
                  <div className="list-item-owner-tools">
                    {/* Beside the arrows and the note, because it is the same
                        kind of thing: something the owner does to this item.
                        The five share the card's width, so a fifth button
                        never pushes the row past the cover. */}
                    <div className="list-item-tools-group">
                      <ListItemMark
                        mark={{
                          mark_mode: item.mark_mode,
                          mark_color: item.mark_color,
                        }}
                        gameName={game.name}
                        lang={lang}
                        onChange={(next) => void applyMark(item, next)}
                      />
                      <ListItemTools
                        listId={listId}
                        itemId={item.id}
                        note={item.note}
                        first={index === 0}
                        last={index === localItems.length - 1}
                        canMove={ordersList}
                        lang={lang}
                      />
                    </div>
                    <RemoveListItem
                      listId={listId}
                      itemId={item.id}
                      lang={lang}
                    />
                  </div>
                )}
              </motion.div>
            );
          })}
        </AnimatePresence>
        {pending && (
          <span className="sr-only">
            {tri(lang, "Salvando ordem", "Saving order", "Guardando el orden")}
          </span>
        )}
      </div>
    </>
  );
}
