"use client";

import { Layers, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import { defaultLayout } from "@/features/profile/layout/default-layout";
import {
  BLOCKS,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  addBlock,
  addSection,
  duplicateBlock,
  findBlock,
  findColumn,
  moveBlock,
  removeBlock,
  removeSection,
  resizeColumns,
  setBlockHidden,
  stepBlock,
  stepSection,
} from "@/features/profile/layout/layout-operations";
import {
  LAYOUT_LIMITS,
  type Device,
} from "@/features/profile/layout/profile-layout";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { CanvasDataContext, CanvasReads } from "./canvas-data";
import { BLOCK_HINT_ID, StudioCanvas, UNZOOM_VAR } from "./studio-canvas";
import {
  IncompleteNotice,
  MobileToolbar,
  NoticeToast,
  type ToolSheet,
} from "./studio-chrome";
import {
  StudioActionsContext,
  type ColumnChoice,
  type StudioActions,
} from "./studio-context";
import { Sheet } from "./studio-controls";
import {
  ConflictDialog,
  DiscardDialog,
  LeaveDialog,
  PublishIncompleteDialog,
  RemoveBlockDialog,
  RemoveSectionDialog,
  ResetDialog,
} from "./studio-dialogs";
import { InsertPanel } from "./studio-insert";
import { LayersPanel } from "./studio-layers";
import { PropertiesPanel } from "./studio-properties";
import {
  DeviceSwitch,
  ExitEditorButton,
  PreviewToggle,
  PublishButton,
  SaveStatusView,
  StudioMenu,
  StudioTitle,
  UndoRedo,
  ViewProfileLink,
} from "./studio-top-bar";
import { hasAuthoredContent, hiddenEverywhere } from "./studio-blocks";
import {
  FRAME_BORDER,
  deviceForWidth,
  deviceFrame,
  pageGutter,
} from "./studio-geometry";
import { typingTarget, workspaceCommand } from "./studio-keys";
import {
  addedMessage,
  blockLabel,
  leaveWarning,
  movedMessage,
  spansText,
} from "./studio-text";
import { useCanvasDrag, type DragPayload } from "./use-canvas-drag";
import { layoutKey, useStudio, type StudioInitial } from "./use-studio";

const DESKTOP_QUERY = "(min-width: 1024px)";
/** Wide enough for "View profile" on the bar as well; below, it is in the menu. */
const WIDE_QUERY = "(min-width: 1280px)";

function subscribeDesktop(change: () => void) {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

function subscribeWide(change: () => void) {
  const query = window.matchMedia(WIDE_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

function subscribeOnline(change: () => void) {
  window.addEventListener("online", change);
  window.addEventListener("offline", change);
  return () => {
    window.removeEventListener("online", change);
    window.removeEventListener("offline", change);
  };
}

const noSubscription = () => () => undefined;

/**
 * Which copy of a block holds the focus, the canvas's or the layers', so a
 * keyboard move can give it back to the same one after the move.
 */
function focusedCopy(id: string) {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return null;
  if (active.closest(`[data-block-id="${id}"]`))
    return `[data-block-id="${id}"]`;
  // In the layers a block's row and its buttons are siblings in one item.
  const row = active
    .closest("li")
    ?.querySelector(":scope > [data-layer-block]")
    ?.getAttribute("data-layer-block");
  if (row === id) return `[data-layer-block="${id}"]`;
  return null;
}

/**
 * Where the focus goes when a block that holds it is removed: the same copy
 * (canvas or layers) of the next block in its column, or of the one before.
 * Removing the focused element would otherwise drop the keyboard at the top
 * of the page.
 */
function focusAfterRemoving(layout: ProfileLayout, id: string) {
  const copy = focusedCopy(id);
  const place = findBlock(layout, id);
  if (!copy || !place) return null;
  const blocks = place.column.blocks;
  const next = (blocks[place.index + 1] ?? blocks[place.index - 1])?.id;
  if (!next) return null;
  return copy.startsWith("[data-layer-block")
    ? `[data-layer-block="${next}"]`
    : `[data-block-id="${next}"]`;
}

/**
 * Where the focus goes when a section is removed: the next section's handle,
 * or the one before, in the layers when that is where the keyboard was.
 */
function focusAfterRemovingSection(layout: ProfileLayout, id: string) {
  const index = layout.sections.findIndex((one) => one.id === id);
  const next = layout.sections[index + 1] ?? layout.sections[index - 1];
  if (!next) return "[data-add-section]";
  return document.activeElement?.closest("[data-studio-layers]")
    ? `[data-layer-section="${next.id}"]`
    : `[data-section-tab="${next.id}"]`;
}

/**
 * The focus a confirmation gives back when it closes: the button that opened
 * it while `still` (the thing it asked about) is on the page, the neighbour
 * chosen before the removal once it is gone.
 */
function returnFocus(still: string, neighbour: string | null) {
  return () => {
    if (document.querySelector(still)) return true;
    return (
      (neighbour && document.querySelector<HTMLElement>(neighbour)) || false
    );
  };
}

function columnLabel(
  lang: UiLang,
  section: number,
  column: number,
  columns: number,
) {
  return columns > 1
    ? tri(
        lang,
        `Seção ${section + 1}, coluna ${column + 1}`,
        `Section ${section + 1}, column ${column + 1}`,
        `Sección ${section + 1}, columna ${column + 1}`,
      )
    : tri(
        lang,
        `Seção ${section + 1}`,
        `Section ${section + 1}`,
        `Sección ${section + 1}`,
      );
}

/**
 * Profile Studio: the owner's workspace for composing their profile.
 *
 * Three panels on a desktop (insert and layers, the canvas, properties) and a
 * full-width canvas with a bottom toolbar and sheets below that. One document,
 * edited through the pure operations, autosaved as a draft and published on
 * request; see docs/architecture/profile-studio.md.
 */
export function StudioWorkspace({
  initial,
  lang,
  username,
  bundle,
}: {
  initial: StudioInitial;
  lang: UiLang;
  username: string;
  /** What the profile's blocks share, read by the page as the owner. */
  bundle: ProfileBundle;
}) {
  const studio = useStudio(initial, lang);
  const router = useRouter();
  const {
    layout,
    selection,
    setSelection,
    status,
    run,
    say,
    published,
    undo,
    redo,
  } = studio;
  const still = useStill();

  // One cache of block reads for the session, so the canvas asks for a
  // block's data only when what it reads changes.
  const [reads] = useState(() => new CanvasReads());
  const canvasData = useMemo(() => ({ bundle, reads }), [bundle, reads]);

  const isDesktop = useSyncExternalStore(
    subscribeDesktop,
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
  const isWide = useSyncExternalStore(
    subscribeWide,
    () => window.matchMedia(WIDE_QUERY).matches,
    () => true,
  );
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const mounted = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );

  const [chosenDevice, setChosenDevice] = useState<Device>("desktop");
  const [preview, setPreview] = useState(false);
  const [panel, setPanel] = useState<"insert" | "layers">("insert");
  const [sheet, setSheet] = useState<ToolSheet | null>(null);
  const [insertTarget, setInsertTarget] = useState<string | null>(null);
  // A removal waiting for its confirmation, with where the focus goes after.
  const [confirmRemove, setConfirmRemove] = useState<{
    id: string;
    focus: string | null;
  } | null>(null);
  const [confirmSection, setConfirmSection] = useState<{
    id: string;
    focus: string;
  } | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [incompleteHidden, setIncompleteHidden] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [conflictHidden, setConflictHidden] = useState(false);
  // Leaving: saving first, then the reason it could not, when it could not.
  const [leaving, setLeaving] = useState(false);
  const [leaveReason, setLeaveReason] = useState<string | null>(null);
  const [available, setAvailable] = useState(0);
  const [pageWidth, setPageWidth] = useState(0);

  // A new conflict always asks, even if the previous one was set aside.
  const [lastStatus, setLastStatus] = useState(status);
  if (status !== lastStatus) {
    setLastStatus(status);
    if (status.state === "conflict") setConflictHidden(false);
  }

  const scrollerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);

  // The canvas's room, which sizes the device frame on a desktop, and the
  // page's own width, which decides the device below lg exactly as the
  // renderer's container queries do.
  useEffect(() => {
    const scroller = scrollerRef.current;
    const page = pageRef.current;
    if (!scroller || !page) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const width = Math.floor(entry.contentRect.width);
        if (entry.target === scroller) setAvailable(width);
        else setPageWidth(width);
      }
    });
    observer.observe(scroller);
    observer.observe(page);
    return () => observer.disconnect();
  }, []);

  const device: Device = isDesktop
    ? chosenDevice
    : pageWidth > 0
      ? deviceForWidth(pageWidth)
      : "mobile";
  // On a desktop the canvas is a frame as wide as the device plus the page's
  // own margins and the frame's border, zoomed out when the room is narrower
  // than that, so the profile inside lays out as that device.
  const gutter = pageGutter(device, layout.page);
  const chrome = 2 * (gutter + FRAME_BORDER);
  const fit = deviceFrame(device, Math.max(available - chrome, 1));
  const frame =
    isDesktop && available > 0
      ? {
          width: fit.width + chrome,
          zoom: Math.min(
            1,
            Math.round((available / (fit.width + chrome)) * 1000) / 1000,
          ),
        }
      : { width: 0, zoom: 1 };

  // What visitors see as a string once per published copy, the draft's once
  // per edit.
  const publishedKey = useMemo(
    () => layoutKey(published.layout ?? defaultLayout()),
    [published.layout],
  );
  const differs = useMemo(
    () => layoutKey(layout) !== publishedKey,
    [layout, publishedKey],
  );

  const selectedPlace =
    selection?.kind === "block" ? findBlock(layout, selection.id) : null;
  const selectedSectionId =
    selection?.kind === "section"
      ? selection.id
      : (selectedPlace?.section.id ?? null);
  const validSelection =
    selection?.kind === "block"
      ? selectedPlace
        ? selection
        : null
      : selection?.kind === "section"
        ? layout.sections.some((section) => section.id === selection.id)
          ? selection
          : null
        : null;

  const targetLabel = useMemo(() => {
    if (!insertTarget) return null;
    for (const [s, section] of layout.sections.entries())
      for (const [c, column] of section.columns.entries())
        if (column.id === insertTarget)
          return columnLabel(lang, s, c, section.columns.length).toLowerCase();
    return null;
  }, [insertTarget, layout, lang]);

  /** Where a click in the palette puts a block. */
  const insertPlace = useCallback(() => {
    if (insertTarget && findColumn(layout, insertTarget))
      return { columnId: insertTarget };
    if (selectedPlace)
      return {
        columnId: selectedPlace.column.id,
        index: selectedPlace.index + 1,
      };
    if (selection?.kind === "section") {
      const section = layout.sections.find((one) => one.id === selection.id);
      const column = section?.columns.at(-1);
      if (column) return { columnId: column.id };
    }
    return undefined;
  }, [insertTarget, layout, selectedPlace, selection]);

  // Everything the canvas, the layers and the palette ask for, as one object
  // made once; each function reads the latest state through this ref.
  const latest = useRef({ layout, lang, isDesktop, still });
  useLayoutEffect(() => {
    latest.current = { layout, lang, isDesktop, still };
  });

  // After a keyboard move or a removal the focus goes back to the block, or
  // its neighbour: changing the document remounts or reorders elements,
  // which drops focus otherwise.
  useLayoutEffect(() => {
    const selector = focusAfter.current;
    if (!selector) return;
    focusAfter.current = null;
    const element = document.querySelector<HTMLElement>(selector);
    element?.focus({ preventScroll: true });
    element?.scrollIntoView({ block: "nearest" });
  });

  /** Scrolls a block into view, smoothly unless the reader asked for less motion. */
  const reveal = useCallback((id: string) => {
    requestAnimationFrame(() =>
      document.querySelector(`[data-block-id="${id}"]`)?.scrollIntoView({
        block: "nearest",
        behavior: latest.current.still ? "auto" : "smooth",
      }),
    );
  }, []);

  /** Removes a block now, saying so, and keeps the keyboard's place. */
  const removeNow = useCallback(
    (id: string, focus: string | null) => {
      const { layout: current, lang: language } = latest.current;
      const place = findBlock(current, id);
      if (!place) return;
      const name = blockLabel(language, place.block);
      const outcome = run((doc) => removeBlock(doc, id), {
        type: place.block.type,
        message: () =>
          tri(
            language,
            `${name} removido.`,
            `${name} removed.`,
            `${name} quitado.`,
          ),
      });
      if (!outcome) return;
      focusAfter.current = focus;
      setSelection((selected) =>
        selected?.kind === "block" && selected.id === id ? null : selected,
      );
    },
    [run, setSelection],
  );

  /** Removes a section now, saying so, and keeps the keyboard's place. */
  const removeSectionNow = useCallback(
    (id: string, focus: string) => {
      const outcome = run((doc) => removeSection(doc, id), {
        message: () =>
          tri(
            latest.current.lang,
            "Seção removida.",
            "Section removed.",
            "Sección quitada.",
          ),
      });
      if (!outcome) return;
      focusAfter.current = focus;
      setSelection(null);
    },
    [run, setSelection],
  );

  const actions = useMemo<StudioActions>(() => {
    const addAt = (
      type: BlockType,
      at: { columnId: string; index?: number } | undefined,
    ) => {
      const language = latest.current.lang;
      const outcome = run((doc) => addBlock(doc, type, at), {
        type,
        message: (doc, focus) =>
          focus ? addedMessage(language, doc, focus) : "",
      });
      if (outcome?.ok && outcome.focus) {
        setSelection({ kind: "block", id: outcome.focus });
        setInsertTarget(null);
        reveal(outcome.focus);
      }
      return outcome;
    };
    return {
      selectBlock: (id) => setSelection({ kind: "block", id }),
      selectSection: (id) => setSelection({ kind: "section", id }),
      selectPage: () => setSelection(null),
      stepBlock: (id, direction) => {
        focusAfter.current = focusedCopy(id) ?? focusAfter.current;
        const language = latest.current.lang;
        const type = findBlock(latest.current.layout, id)?.block.type;
        run((doc) => stepBlock(doc, id, direction), {
          type,
          message: (doc) => movedMessage(language, doc, id),
        });
        reveal(id);
      },
      duplicateBlock: (id) => {
        const language = latest.current.lang;
        const type = findBlock(latest.current.layout, id)?.block.type;
        const outcome = run((doc) => duplicateBlock(doc, id), {
          type,
          message: (doc, focus) =>
            focus ? addedMessage(language, doc, focus) : "",
        });
        if (outcome?.ok && outcome.focus) {
          setSelection({ kind: "block", id: outcome.focus });
          reveal(outcome.focus);
        }
      },
      toggleHidden: (id) => {
        const { layout: current, lang: language } = latest.current;
        const place = findBlock(current, id);
        if (!place) return;
        const hide = !hiddenEverywhere(place.block);
        const name = blockLabel(language, place.block);
        run((doc) => setBlockHidden(doc, id, hide), {
          type: place.block.type,
          message: () =>
            hide
              ? tri(
                  language,
                  `${name} oculto em todos os aparelhos.`,
                  `${name} hidden on every device.`,
                  `${name} oculto en todos los dispositivos.`,
                )
              : tri(
                  language,
                  `${name} visível em todos os aparelhos.`,
                  `${name} visible on every device.`,
                  `${name} visible en todos los dispositivos.`,
                ),
        });
      },
      removeBlock: (id) => {
        const place = findBlock(latest.current.layout, id);
        if (!place) return;
        // The header is refused by the operation, with its reason, before
        // anybody is asked to confirm.
        if (BLOCKS[place.block.type].required) {
          run((doc) => removeBlock(doc, id), { type: place.block.type });
          return;
        }
        // Where the focus goes is decided now, while it is still on the
        // block; the confirmation takes it away until it closes.
        const focus = focusAfterRemoving(latest.current.layout, id);
        if (hasAuthoredContent(place.block)) setConfirmRemove({ id, focus });
        else removeNow(id, focus);
      },
      moveBlockTo: (id, columnId) => {
        const language = latest.current.lang;
        run((doc) => moveBlock(doc, id, { columnId, before: null }), {
          message: (doc) => movedMessage(language, doc, id),
        });
        reveal(id);
      },
      insertInto: (columnId) => {
        setInsertTarget(columnId);
        setPreview(false);
        if (latest.current.isDesktop) setPanel("insert");
        else setSheet("add");
      },
      addBlockAt: (type, columnId, index) => {
        addAt(type, { columnId, index });
      },
      moveBlockBefore: (id, columnId, before) => {
        const language = latest.current.lang;
        run((doc) => moveBlock(doc, id, { columnId, before }), {
          message: (doc) => movedMessage(language, doc, id),
        });
      },
      resizeColumns: (sectionId, divider, delta) => {
        const language = latest.current.lang;
        run((doc) => resizeColumns(doc, sectionId, divider, delta), {
          key: `resize:${sectionId}`,
          message: (doc) => {
            const section = doc.sections.find((one) => one.id === sectionId);
            return section
              ? spansText(
                  language,
                  section.columns.map((column) => column.span),
                )
              : "";
          },
        });
      },
      stepSection: (id, direction) => {
        const language = latest.current.lang;
        run((doc) => stepSection(doc, id, direction), {
          message: (doc) => {
            const index = doc.sections.findIndex((one) => one.id === id);
            return tri(
              language,
              `Seção agora na posição ${index + 1}.`,
              `Section now at position ${index + 1}.`,
              `Sección ahora en la posición ${index + 1}.`,
            );
          },
        });
      },
      removeSection: (id) => {
        const section = latest.current.layout.sections.find(
          (one) => one.id === id,
        );
        if (!section) return;
        const holds = section.columns.some((column) => column.blocks.length);
        // The header's section is refused by the operation, with its reason,
        // before anybody is asked to confirm.
        const required = section.columns.some((column) =>
          column.blocks.some((block) => BLOCKS[block.type].required),
        );
        const focus = focusAfterRemovingSection(latest.current.layout, id);
        if (holds && !required) setConfirmSection({ id, focus });
        else removeSectionNow(id, focus);
      },
      addSection: (spans, index) => {
        const language = latest.current.lang;
        const outcome = run((doc) => addSection(doc, spans, index), {
          message: (doc, focus) => {
            const at = doc.sections.findIndex((one) => one.id === focus);
            return tri(
              language,
              `Nova seção na posição ${at + 1}.`,
              `New section at position ${at + 1}.`,
              `Nueva sección en la posición ${at + 1}.`,
            );
          },
        });
        if (outcome?.ok && outcome.focus) {
          const focus = outcome.focus;
          setSelection({ kind: "section", id: focus });
          requestAnimationFrame(() =>
            document
              .querySelector(`[data-section-id="${focus}"]`)
              ?.scrollIntoView({
                block: "nearest",
                behavior: latest.current.still ? "auto" : "smooth",
              }),
          );
        }
      },
      showProperties: () => {
        if (!latest.current.isDesktop) setSheet("properties");
      },
      columnChoices: (blockId): ColumnChoice[] => {
        const { layout: current, lang: language } = latest.current;
        const place = findBlock(current, blockId);
        return current.sections.flatMap((section, s) =>
          section.columns.map((column, c) => ({
            id: column.id,
            label: columnLabel(language, s, c, section.columns.length),
            spans: section.columns.map((one) => one.span),
            column: c,
            current: place?.column.id === column.id,
            full: column.blocks.length >= LAYOUT_LIMITS.blocksPerColumn,
          })),
        );
      },
    };
  }, [run, setSelection, reveal, removeNow, removeSectionNow]);

  const insertClick = useCallback(
    (type: BlockType) => {
      const at = insertPlace();
      const outcome = run((doc) => addBlock(doc, type, at), {
        type,
        message: (doc, focus) => (focus ? addedMessage(lang, doc, focus) : ""),
      });
      if (outcome?.ok && outcome.focus) {
        const focus = outcome.focus;
        setSelection({ kind: "block", id: focus });
        setInsertTarget(null);
        setSheet(null);
        reveal(focus);
      }
    },
    [insertPlace, lang, run, setSelection, reveal],
  );

  const onDrop = useCallback(
    (
      payload: DragPayload,
      target: { columnId: string; before: string | null; index: number },
    ) => {
      if (payload.kind === "block")
        actions.moveBlockBefore(payload.id, target.columnId, target.before);
      else actions.addBlockAt(payload.type, target.columnId, target.index);
    },
    [actions],
  );
  const onCancelDrag = useCallback(
    () =>
      say(
        tri(
          lang,
          "Movimento cancelado.",
          "Move cancelled.",
          "Movimiento cancelado.",
        ),
      ),
    [lang, say],
  );
  const {
    dragging,
    start: startDrag,
    ghostRef,
    lineRef,
  } = useCanvasDrag({
    canvasRef,
    scrollerRef,
    onDrop,
    onCancel: onCancelDrag,
  });

  // The workspace's keys: undo and redo, and Escape to leave the preview or
  // let go of the selection.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Somebody nearer used the key already: an open suggestion list in the
      // Markdown editor closes on Escape and must not also deselect.
      if (event.defaultPrevented) return;
      const command = workspaceCommand(event, typingTarget(event.target));
      if (!command) return;
      if (command === "escape") {
        const target = event.target as Element | null;
        if (
          target?.closest?.('[role="dialog"], [role="menu"], [role="listbox"]')
        )
          return;
        if (preview) setPreview(false);
        else setSelection(null);
        return;
      }
      event.preventDefault();
      if (command === "undo") undo();
      else redo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, setSelection, undo, redo]);

  const profileHref = `/${lang}/u/${encodeURIComponent(username)}`;
  /**
   * Leaves edit mode for the owner's profile, where the site's shell is back.
   * What is waiting is sent now rather than after the pause; when that fails
   * (offline, a conflict, a refused change, an ended session) the owner is
   * asked with the reason before anything is left behind.
   */
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    const saved = await studio.flush();
    setLeaving(false);
    if (saved) router.push(profileHref);
    else
      setLeaveReason(leaveWarning(lang, studio.saveStatus(), navigator.onLine));
  };
  const loginHref = `/${lang}/login?next=${encodeURIComponent(`/${lang}/studio`)}`;
  const editing = !preview;
  const removing = confirmRemove ? findBlock(layout, confirmRemove.id) : null;
  const removingSection = confirmSection
    ? layout.sections.find((one) => one.id === confirmSection.id)
    : null;
  // A save conflict halts the saver; a refused publish only asks. Either way
  // it is the same question, with the version the server holds.
  const conflictOpen =
    status.state === "conflict"
      ? !conflictHidden
      : studio.publishConflict !== null;
  const conflictVersion =
    status.state === "conflict"
      ? status.serverVersion
      : (studio.publishConflict ?? -1);
  const deselect = (event: MouseEvent) => {
    if (event.target === event.currentTarget) setSelection(null);
  };

  const insertPanel = (
    <InsertPanel
      layout={layout}
      lang={lang}
      targetLabel={targetLabel}
      onClearTarget={() => setInsertTarget(null)}
      onInsert={insertClick}
      onRefused={(message) => say(message, "error")}
      startDrag={isDesktop ? startDrag : undefined}
    />
  );
  const layersPanel = (
    <LayersPanel layout={layout} selection={validSelection} lang={lang} />
  );
  const propertiesPanel = (
    <PropertiesPanel
      layout={layout}
      selection={validSelection}
      device={device}
      lang={lang}
      username={username}
      run={run}
    />
  );

  return (
    <StudioActionsContext.Provider value={actions}>
      <CanvasDataContext.Provider value={canvasData}>
        <main
          // The whole of the editor's frame (`(editor)/layout.tsx`), which is
          // the window: the panels and the canvas scroll inside it.
          className="flex min-h-0 min-w-0 flex-1 flex-col bg-canvas"
          data-studio
          aria-label={tri(
            lang,
            "Studio do perfil",
            "Profile Studio",
            "Studio del perfil",
          )}
        >
          <UnsavedChangesGuard lang={lang} dirty={status.state !== "saved"} />
          <p id={BLOCK_HINT_ID} className="sr-only">
            {tri(
              lang,
              "Enter seleciona. Alt com seta para cima ou para baixo move. Delete remove.",
              "Enter selects. Alt with the up or down arrow moves. Delete removes.",
              "Enter selecciona. Alt con la flecha arriba o abajo mueve. Suprimir quita.",
            )}
          </p>
          <header className="flex min-h-13 flex-none items-center gap-2 border-b border-line bg-panel px-2 py-1.5 sm:px-3">
            <StudioTitle lang={lang} username={username} />
            <ExitEditorButton
              lang={lang}
              compact={!isDesktop}
              leaving={leaving}
              onExit={() => void leave()}
            />
            <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
            <UndoRedo
              lang={lang}
              canUndo={studio.canUndo}
              canRedo={studio.canRedo}
              onUndo={studio.undo}
              onRedo={studio.redo}
              className="hidden lg:flex"
            />
            <span className="hidden h-6 w-px bg-line lg:block" aria-hidden />
            <div className="min-w-0 flex-1">
              <SaveStatusView
                lang={lang}
                status={status}
                online={online}
                differs={differs}
                onResolve={() => setConflictHidden(false)}
                loginHref={loginHref}
              />
            </div>
            {isDesktop && (
              <DeviceSwitch
                lang={lang}
                device={chosenDevice}
                onChange={setChosenDevice}
                zoom={frame.zoom}
              />
            )}
            <div className="hidden items-center gap-2 lg:flex">
              <PreviewToggle
                lang={lang}
                preview={preview}
                onChange={setPreview}
              />
              {isWide && <ViewProfileLink lang={lang} href={profileHref} />}
            </div>
            <StudioMenu
              lang={lang}
              profileHref={profileHref}
              canDiscard={differs}
              onDiscard={() => setConfirmDiscard(true)}
              onReset={() => setConfirmReset(true)}
              showProfileLink={!isWide}
            />
            <PublishButton
              lang={lang}
              status={status}
              differs={differs}
              publishing={studio.publishing}
              onPublish={() => {
                // Publishing an incomplete draft as stored would put live the
                // part this build cannot show; ask, then publish what is on
                // screen.
                if (studio.incomplete) setConfirmPublish(true);
                else void studio.publish();
              }}
            />
          </header>
          {studio.incomplete && !incompleteHidden && (
            <IncompleteNotice
              lang={lang}
              onDismiss={() => setIncompleteHidden(true)}
            />
          )}

          <div className="flex min-h-0 flex-1">
            {isDesktop && editing && (
              <aside
                aria-label={tri(
                  lang,
                  "Blocos e camadas",
                  "Blocks and layers",
                  "Bloques y capas",
                )}
                className="flex w-68 flex-none flex-col border-r border-line bg-panel"
              >
                <div
                  role="tablist"
                  aria-label={tri(lang, "Painel", "Panel", "Panel")}
                  className={tabBarClass({ className: "flex-none px-2" })}
                >
                  {(["insert", "layers"] as const).map((one) => (
                    <button
                      key={one}
                      type="button"
                      role="tab"
                      id={`studio-tab-${one}`}
                      aria-controls={`studio-panel-${one}`}
                      aria-selected={panel === one}
                      data-ui
                      onClick={() => setPanel(one)}
                      className={tabClass({ fill: true })}
                    >
                      {one === "insert" ? (
                        <Plus size={14} aria-hidden />
                      ) : (
                        <Layers size={14} aria-hidden />
                      )}
                      {one === "insert"
                        ? tri(lang, "Adicionar", "Add", "Añadir")
                        : tri(lang, "Camadas", "Layers", "Capas")}
                    </button>
                  ))}
                </div>
                <div
                  role="tabpanel"
                  id={`studio-panel-${panel}`}
                  aria-labelledby={`studio-tab-${panel}`}
                  className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4"
                >
                  {panel === "insert" ? insertPanel : layersPanel}
                </div>
              </aside>
            )}

            <section
              aria-label={tri(
                lang,
                "Tela do perfil",
                "Profile canvas",
                "Lienzo del perfil",
              )}
              className="relative flex min-h-0 min-w-0 flex-1 flex-col"
            >
              <div
                ref={scrollerRef}
                className={cn(
                  "min-h-0 flex-1 overflow-auto overscroll-contain",
                  isDesktop && "bg-page p-4 xl:p-6",
                )}
                onClick={deselect}
              >
                <div
                  ref={canvasRef}
                  className={cn(
                    "min-h-full bg-canvas",
                    isDesktop &&
                      "mx-auto overflow-clip rounded-14 border border-line shadow-[0_10px_40px_var(--shadow-soft)]",
                  )}
                  style={
                    isDesktop && frame.width
                      ? ({
                          width: frame.width,
                          zoom: frame.zoom,
                          [UNZOOM_VAR]: Math.round(1000 / frame.zoom) / 1000,
                        } as CSSProperties)
                      : undefined
                  }
                  onClick={deselect}
                >
                  <StudioCanvas
                    layout={layout}
                    device={device}
                    preview={preview}
                    gutter={isDesktop ? gutter : null}
                    selectedBlockId={
                      validSelection?.kind === "block"
                        ? validSelection.id
                        : null
                    }
                    selectedSectionId={selectedSectionId}
                    draggingId={dragging?.kind === "block" ? dragging.id : null}
                    dragActive={dragging !== null}
                    startDrag={startDrag}
                    lang={lang}
                    measureRef={pageRef}
                  />
                </div>
              </div>
              <NoticeToast notice={studio.notice} />
            </section>

            {isDesktop && editing && (
              <aside
                aria-label={tri(
                  lang,
                  "Propriedades",
                  "Properties",
                  "Propiedades",
                )}
                className="flex w-76 flex-none flex-col overflow-y-auto overscroll-contain border-l border-line bg-panel xl:w-80"
              >
                {propertiesPanel}
              </aside>
            )}
          </div>

          {!isDesktop && (
            <>
              <MobileToolbar
                lang={lang}
                preview={preview}
                canUndo={studio.canUndo}
                canRedo={studio.canRedo}
                onSheet={setSheet}
                onPreview={() => setPreview((value) => !value)}
                onUndo={studio.undo}
                onRedo={studio.redo}
              />
              <Sheet
                open={sheet === "add"}
                onOpenChange={(open) => {
                  if (!open) setSheet(null);
                }}
                title={tri(
                  lang,
                  "Adicionar bloco",
                  "Add a block",
                  "Añadir un bloque",
                )}
                lang={lang}
              >
                {insertPanel}
              </Sheet>
              <Sheet
                open={sheet === "layers"}
                onOpenChange={(open) => {
                  if (!open) setSheet(null);
                }}
                title={tri(lang, "Camadas", "Layers", "Capas")}
                lang={lang}
              >
                {layersPanel}
              </Sheet>
              <Sheet
                open={sheet === "properties"}
                onOpenChange={(open) => {
                  if (!open) setSheet(null);
                }}
                title={tri(lang, "Propriedades", "Properties", "Propiedades")}
                lang={lang}
              >
                {propertiesPanel}
              </Sheet>
            </>
          )}

          <RemoveBlockDialog
            open={removing !== null}
            onOpenChange={(open) => {
              if (!open) setConfirmRemove(null);
            }}
            lang={lang}
            name={removing ? blockLabel(lang, removing.block) : ""}
            finalFocus={returnFocus(
              `[data-block-id="${confirmRemove?.id}"]`,
              confirmRemove?.focus ?? null,
            )}
            onConfirm={() => {
              if (confirmRemove)
                removeNow(confirmRemove.id, confirmRemove.focus);
            }}
          />
          <RemoveSectionDialog
            open={Boolean(removingSection)}
            onOpenChange={(open) => {
              if (!open) setConfirmSection(null);
            }}
            lang={lang}
            blocks={
              removingSection?.columns.reduce(
                (sum, column) => sum + column.blocks.length,
                0,
              ) ?? 0
            }
            finalFocus={returnFocus(
              `[data-section-id="${confirmSection?.id}"]`,
              confirmSection?.focus ?? null,
            )}
            onConfirm={() => {
              if (confirmSection)
                removeSectionNow(confirmSection.id, confirmSection.focus);
            }}
          />
          <DiscardDialog
            open={confirmDiscard}
            onOpenChange={setConfirmDiscard}
            lang={lang}
            published={published.layout !== null}
            onConfirm={studio.discardDraft}
          />
          <ResetDialog
            open={confirmReset}
            onOpenChange={setConfirmReset}
            lang={lang}
            onConfirm={() => void studio.resetToDefault()}
          />
          <PublishIncompleteDialog
            open={confirmPublish}
            onOpenChange={setConfirmPublish}
            lang={lang}
            onConfirm={() => void studio.publish({ rewrite: true })}
          />
          <LeaveDialog
            open={leaveReason !== null}
            onOpenChange={(open) => {
              if (!open) setLeaveReason(null);
            }}
            lang={lang}
            reason={leaveReason ?? ""}
            onConfirm={() => router.push(profileHref)}
          />
          <ConflictDialog
            lang={lang}
            open={conflictOpen}
            onClose={() => {
              if (status.state === "conflict") setConflictHidden(true);
              else studio.dismissPublishConflict();
            }}
            onReload={() => void studio.reload()}
            onKeep={() => void studio.keepMine(conflictVersion)}
          />
        </main>
        {mounted &&
          createPortal(
            <>
              <div
                ref={lineRef}
                aria-hidden
                className="pointer-events-none fixed top-0 left-0 z-(--layer-popover) hidden h-0.75 rounded-full bg-brand-bright shadow-[0_0_0_3px_var(--brand-blurple-wash)]"
              />
              <div
                ref={ghostRef}
                aria-hidden
                className="pointer-events-none fixed top-0 left-0 z-(--layer-popover) hidden max-w-60 items-center gap-2 rounded-9 border border-brand/50 bg-overlay px-3 py-2 text-12 font-semibold text-fg shadow-[0_12px_32px_var(--overlay-shadow)] data-[over=false]:opacity-60"
              >
                <span data-ghost-label className="truncate" />
              </div>
            </>,
            document.body,
          )}
      </CanvasDataContext.Provider>
    </StudioActionsContext.Provider>
  );
}
