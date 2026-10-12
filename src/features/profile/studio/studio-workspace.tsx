"use client";

import {
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  SlidersHorizontal,
} from "lucide-react";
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
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent,
} from "react";
import { createPortal } from "react-dom";
import { UnsavedChangesGuard } from "@/components/ui/unsaved-changes";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import {
  addCanvasSection,
  addElement as addElementOp,
  copyElements as copyElementsOp,
  duplicateElements as duplicateElementsOp,
  fitImageToPicture,
  hugElement as hugElementOp,
  setLineThickness,
  moveElements as moveElementsOp,
  pasteElements as pasteElementsOp,
  removeElements as removeElementsOp,
  reorderElement as reorderElementOp,
  resizeElement as resizeElementOp,
  rotateElement as rotateElementOp,
  setElementHidden,
  setElementLocked,
  setElementOpacity as setElementOpacityOp,
  updateElementBox,
  updateElementConfig,
  type CanvasClipboard,
  type NewElementSpec,
} from "@/features/profile/layout/canvas-operations";
import { defaultLayout } from "@/features/profile/layout/default-layout";
import {
  BLOCKS,
  isCanvasSection,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  DEFAULT_ELEMENT_BOX,
  LINE_THICKNESS,
  isLine,
  type ElementBox,
} from "@/features/profile/layout/layout-canvas";
import {
  addBlock,
  addSection,
  applyTemplate,
  duplicateBlock,
  duplicateSection,
  findBlock,
  findColumn,
  findElement,
  moveBlock,
  removeBlock,
  removeSection,
  resizeColumns,
  sectionBlocks,
  setBlockHidden,
  stepBlock,
  stepSection,
  updateBlockConfig,
  updateBlockStyle,
  type ElementPlace,
  type Outcome,
} from "@/features/profile/layout/layout-operations";
import { findTemplate } from "@/features/profile/layout/layout-templates";
import {
  LAYOUT_LIMITS,
  type Device,
  type ImageSource,
} from "@/features/profile/layout/profile-layout";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  CanvasDataContext,
  CanvasReads,
  useLayoutBackgroundImages,
} from "./canvas-data";
import {
  chooseCanvasAid,
  parseCanvasAids,
  readCanvasAids,
  subscribeCanvasAids,
} from "./canvas-aids";
import {
  dropBox,
  newElementBox,
  nextInCycle,
  pictureSize,
  toggleInSelection,
  visibleCanvasRect,
  type UnitRect,
} from "./element-geometry";
import { BLOCK_HINT_ID, StudioCanvas, UNZOOM_VAR } from "./studio-canvas";
import {
  IncompleteNotice,
  MobileToolbar,
  NoticeToast,
  SidePanel,
  type PanelState,
  type ToolSheet,
} from "./studio-chrome";
import {
  StudioActionsContext,
  type ColumnChoice,
  type StudioActions,
} from "./studio-context";
import { IconButton, Sheet, type PickImage } from "./studio-controls";
import {
  ConflictDialog,
  DiscardDialog,
  ExitDraftDialog,
  LeaveDialog,
  PublishIncompleteDialog,
  RemoveBlockDialog,
  RemoveSectionDialog,
  ResetDialog,
  ShortcutsDialog,
} from "./studio-dialogs";
import { ELEMENT_HINT_ID, lastCanvasPointer } from "./studio-elements";
import {
  elementAddedMessage,
  elementHiddenMessage,
  elementMovedMessage,
  elementOrderMessage,
  elementRotatedMessage,
  canvasLabel,
} from "./studio-element-text";
import {
  InsertPanel,
  type NewElementChoice,
  type PaletteTab,
} from "./studio-insert";
import { MediaLibraryContext, useMediaLibrary } from "./studio-media-library";
import { ImagePickerDialog } from "./studio-pickers";
import { LayersPanel } from "./studio-layers";
import {
  choosePanel,
  panelOpen,
  panelWidth,
  parsePanelPrefs,
  readPanelPrefs,
  subscribePanelPrefs,
  type PanelSide,
} from "./studio-panels";
import { PropertiesPanel } from "./studio-properties";
import { TemplatesDialog } from "./studio-templates";
import {
  CanvasAids,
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
  NUDGE_UNIT,
  canvasFrame,
  deviceForWidth,
  pageGutter,
  type Alignment,
  type ZoomChoice,
} from "./studio-geometry";
import { differsFromPublished } from "./layout-history";
import {
  alignItems,
  contentFollowsAlignment,
  distributeItems,
  naturalSizes,
  textAlignFor,
  visualItem,
  type VisualItem,
} from "./element-visual";
import {
  elementCommand,
  escapeAction,
  typingTarget,
  workspaceCommand,
} from "./studio-keys";
import {
  addedMessage,
  blockLabel,
  langIndex,
  leaveWarning,
  movedMessage,
  refusalMessage,
  spansText,
} from "./studio-text";
import { panelHeadingClass } from "./studio-ui";
import { useCanvasDrag, type DragPayload } from "./use-canvas-drag";
import { useElementDrag } from "./use-element-drag";
import {
  layoutKey,
  useStudio,
  type Selection,
  type StudioInitial,
} from "./use-studio";

const DESKTOP_QUERY = "(min-width: 1024px)";
/**
 * Wide enough for "View profile" on the bar and for both panels open by
 * default; below, the link is in the menu and the palette starts folded.
 */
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

/** Where a key press belongs to something open over the editor. */
const OVERLAYS = '[role="dialog"], [role="menu"], [role="listbox"]';

/**
 * Stands in for the viewer in the preview: somebody signed in who is not the
 * owner, so the header draws Follow instead of the owner's links, as a
 * visitor gets it. Nothing in the preview can be used (it is inert), so this
 * id never reaches a request.
 */
const PREVIEW_VISITOR = "studio-preview-visitor";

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

const PANEL_TABS = ["insert", "layers"] as const;

const EMPTY_IDS: readonly string[] = [];

/** `canvasForInsert` for the render: the same answer from the values on screen. */
function canvasForInsertNow(layout: ProfileLayout, selected: Selection) {
  if (selected?.kind === "element") {
    const place = findElement(layout, selected.ids[0]);
    if (place) return place.section.id;
  }
  if (selected?.kind === "section") {
    const section = layout.sections.find((one) => one.id === selected.id);
    if (section?.kind === "canvas") return section.id;
  }
  return layout.sections.findLast(isCanvasSection)?.id ?? null;
}

/**
 * One operation per item, each on the last one's result, as one step: the
 * first refusal stops it and is the answer. Several elements locked, aligned
 * or distributed at once are one undo.
 */
function chain<T>(
  layout: ProfileLayout,
  items: readonly T[],
  step: (layout: ProfileLayout, item: T) => Outcome,
): Outcome {
  let outcome: Outcome = { ok: true, layout };
  for (const item of items) {
    if (!outcome.ok) return outcome;
    outcome = step(outcome.layout, item);
  }
  return outcome;
}

/** Elements that exist, in the order given. */
function placesOf(layout: ProfileLayout, ids: readonly string[]) {
  return ids
    .map((id) => findElement(layout, id))
    .filter((place): place is ElementPlace => place !== null);
}

function countText(lang: UiLang, count: number, one: string[], many: string[]) {
  return count === 1
    ? tri(lang, one[0], one[1], one[2])
    : tri(lang, many[0], many[1], many[2]);
}

/**
 * Profile Studio: the owner's workspace for composing their profile.
 *
 * Three panels on a desktop (insert and layers, the canvas, properties), each
 * side panel foldable to a rail, and a full-width canvas with a bottom
 * toolbar and sheets below that. One document, edited through the pure
 * operations, autosaved as a draft and published on request; see
 * docs/architecture/profile-studio.md.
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
  const studio = useStudio(initial, lang, bundle.profile.id);
  const router = useRouter();
  const {
    layout,
    selection,
    setSelection,
    status,
    run,
    amend,
    say,
    published,
    undo,
    redo,
  } = studio;
  const still = useStill();

  // The owner's layout media for the session: the read's map at first, then
  // the list, then whatever lands. A session that owes its second factor is
  // sent to the code step, as settings sends it, once what is on screen is
  // saved (it cannot be: the database refuses the writes too, so the flush
  // fails fast and the guard asks before leaving).
  const mfaHref = `/${lang}/auth/mfa?next=${encodeURIComponent(`/${lang}/studio`)}`;
  const onSecondFactor = useCallback(() => {
    router.push(mfaHref);
  }, [router, mfaHref]);
  const library = useMediaLibrary({
    initial: initial.media,
    lang,
    say,
    onSecondFactor,
  });

  // One cache of block reads for the session, so the canvas asks for a
  // block's data only when what it reads changes. The blocks read with the
  // owner's bundle and are drawn with the one for the mode on screen; both
  // carry the owner's uploads, so a `media` image draws without a read.
  const [reads] = useState(() => new CanvasReads());
  const owned = useMemo(
    () => ({ ...bundle, layoutMedia: library.map }),
    [bundle, library.map],
  );
  const images = useLayoutBackgroundImages(layout, owned, reads);
  const canvasData = useMemo(
    () => ({
      bundle: owned,
      reads,
      images,
      views: {
        editing: { ...owned, inStudio: true },
        preview: {
          ...owned,
          inStudio: true,
          isOwner: false,
          viewerId: PREVIEW_VISITOR,
        },
      },
    }),
    [owned, reads, images],
  );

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
  const storedPanels = useSyncExternalStore(
    subscribePanelPrefs,
    readPanelPrefs,
    () => null,
  );
  const panelPrefs = useMemo(
    () => parsePanelPrefs(storedPanels),
    [storedPanels],
  );

  const [chosenDevice, setChosenDevice] = useState<Device>("desktop");
  const [zoomChoice, setZoomChoice] = useState<ZoomChoice>("fit");
  const [preview, setPreview] = useState(false);
  const [panel, setPanel] = useState<"insert" | "layers">("insert");
  const [sheet, setSheet] = useState<ToolSheet | null>(null);
  const [insertTarget, setInsertTarget] = useState<string | null>(null);
  // A removal waiting for its confirmation, with where the focus goes after.
  const [confirmRemove, setConfirmRemove] = useState<{
    id: string;
    focus: string | null;
  } | null>(null);
  // What the question counts is kept with it, so the dialog's words stay
  // put while it closes over a section that is already gone.
  const [confirmSection, setConfirmSection] = useState<{
    id: string;
    focus: string;
    kind: "flow" | "canvas";
    count: number;
    open: boolean;
  } | null>(null);
  const [confirmPublish, setConfirmPublish] = useState(false);
  const [incompleteHidden, setIncompleteHidden] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [conflictHidden, setConflictHidden] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [paletteTab, setPaletteTab] = useState<PaletteTab>("blocks");
  // The guides and the grid are the owner's choice on this device, kept
  // like the panels' (`canvas-aids.ts`).
  const storedAids = useSyncExternalStore(
    subscribeCanvasAids,
    readCanvasAids,
    () => null,
  );
  const { snapping, grid } = useMemo(
    () => parseCanvasAids(storedAids),
    [storedAids],
  );
  const setSnapping = useCallback(
    (on: boolean) => chooseCanvasAid("snapping", on),
    [],
  );
  const setGrid = useCallback((on: boolean) => chooseCanvasAid("grid", on), []);
  // Copied elements live here for the session, not on the system clipboard:
  // they are document data, and a paste puts them in any canvas.
  const clipboard = useRef<CanvasClipboard | null>(null);
  const [hasClipboard, setHasClipboard] = useState(false);
  // The image picker, open for whichever form asked, with where to answer.
  const [picker, setPicker] = useState<{
    current: ImageSource | null;
    choose: (source: ImageSource) => void;
  } | null>(null);
  const pickImage = useCallback<PickImage>(
    (current, choose) => setPicker({ current, choose }),
    [],
  );
  // Leaving: saving first, then the reason it could not, when it could not,
  // or the question about a draft that is saved but not published.
  const [leaving, setLeaving] = useState(false);
  const [leaveReason, setLeaveReason] = useState<string | null>(null);
  const [exitDraft, setExitDraft] = useState(false);
  // "Publish and leave" on an incomplete draft asks that question first.
  const [leaveAfterPublish, setLeaveAfterPublish] = useState(false);
  const [available, setAvailable] = useState(0);
  const [pageWidth, setPageWidth] = useState(0);

  // A new conflict always asks, even if the previous one was set aside; a
  // save that went through answers the question about leaving without it.
  const [lastStatus, setLastStatus] = useState(status);
  if (status !== lastStatus) {
    setLastStatus(status);
    if (status.state === "conflict") setConflictHidden(false);
    if (status.state === "saved") setLeaveReason(null);
  }
  // A sheet belongs below lg and a panel above it: crossing lg closes the
  // sheet, which would otherwise come back open on the way back down.
  const [wasDesktop, setWasDesktop] = useState(isDesktop);
  if (wasDesktop !== isDesktop) {
    setWasDesktop(isDesktop);
    setSheet(null);
  }

  const scrollerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const focusAfter = useRef<string | null>(null);
  // Where the keyboard goes once the next element is made, when not on the
  // element itself: the palette sets it for one call (a new text's field).
  const createdFocus = useRef<string | null>(null);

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
  // own margins and the frame's border, zoomed to fit (or as the owner
  // chose), so the profile inside lays out as that device.
  const gutter = pageGutter(device, layout.page);
  const frame = isDesktop
    ? canvasFrame({ device, available, gutter, zoom: zoomChoice })
    : null;
  // Until the canvas's room is measured its content waits unseen, keeping
  // its place: drawn at the wrong width it would jump into the frame.
  const measured = available > 0;

  // What visitors see as a string once per published copy, the draft's once
  // per edit.
  const publishedKey = useMemo(
    () => layoutKey(published.layout ?? defaultLayout()),
    [published.layout],
  );
  const defaultKey = useMemo(() => layoutKey(defaultLayout()), []);
  const currentKey = useMemo(() => layoutKey(layout), [layout]);
  // The editor's own corrections (a box hugging its content) are not a
  // difference from what visitors see.
  const differs = differsFromPublished(
    currentKey,
    publishedKey,
    studio.corrected,
  );
  const untouched = currentKey === defaultKey;

  const selectedPlace =
    selection?.kind === "block" ? findBlock(layout, selection.id) : null;
  // Elements that still exist (an undo may have taken one away), all of one
  // canvas; an empty list is no selection.
  const selectedElementIds = useMemo(() => {
    if (selection?.kind !== "element") return EMPTY_IDS;
    const places = placesOf(layout, selection.ids);
    const canvas = places[0]?.section.id;
    const ids = places
      .filter((place) => place.section.id === canvas)
      .map((place) => place.element.id);
    return ids.length === selection.ids.length ? selection.ids : ids;
  }, [layout, selection]);
  const selectedElementSection =
    selectedElementIds.length > 0
      ? (findElement(layout, selectedElementIds[0])?.section.id ?? null)
      : null;
  const selectedSectionId =
    selection?.kind === "section"
      ? selection.id
      : selection?.kind === "element"
        ? selectedElementSection
        : (selectedPlace?.section.id ?? null);
  const validSelection: Selection =
    selection?.kind === "block"
      ? selectedPlace
        ? selection
        : null
      : selection?.kind === "section"
        ? layout.sections.some((section) => section.id === selection.id)
          ? selection
          : null
        : selection?.kind === "element"
          ? selectedElementIds.length
            ? selectedElementIds === selection.ids
              ? selection
              : { kind: "element", ids: [...selectedElementIds] }
            : null
          : null;

  const panelContext = {
    prefs: panelPrefs,
    wide: isWide,
    selected: validSelection !== null,
  };
  const insertOpen = panelOpen("insert", panelContext);
  const propertiesOpen = panelOpen("properties", panelContext);
  const panelState = (open: boolean): PanelState =>
    !mounted ? "auto" : open ? "open" : "closed";

  const targetLabel = useMemo(() => {
    if (!insertTarget) return null;
    for (const [s, section] of layout.sections.entries()) {
      if (section.kind !== "flow") continue;
      for (const [c, column] of section.columns.entries())
        if (column.id === insertTarget)
          return columnLabel(lang, s, c, section.columns.length).toLowerCase();
    }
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
      const column =
        section?.kind === "flow" ? section.columns.at(-1) : undefined;
      if (column) return { columnId: column.id };
    }
    return undefined;
  }, [insertTarget, layout, selectedPlace, selection]);

  // Everything the canvas, the layers and the palette ask for, as one object
  // made once; each function reads the latest state through this ref.
  const latest = useRef({
    layout,
    lang,
    isDesktop,
    still,
    differs,
    insertOpen,
    propertiesOpen,
    selection: validSelection,
    library,
    insertPlace,
  });
  useLayoutEffect(() => {
    latest.current = {
      layout,
      lang,
      isDesktop,
      still,
      differs,
      insertOpen,
      propertiesOpen,
      selection: validSelection,
      library,
      insertPlace,
    };
  });

  /**
   * The canvas a new element, a picked image or a paste goes on: the one
   * the selection is in, the selected canvas, or the last one; null when
   * the layout has none (the caller then makes one, in the same step).
   */
  const canvasForInsert = useCallback((): string | null => {
    const { layout: current, selection: selected } = latest.current;
    if (selected?.kind === "element") {
      const place = findElement(current, selected.ids[0]);
      if (place) return place.section.id;
    }
    if (selected?.kind === "section") {
      const section = current.sections.find((one) => one.id === selected.id);
      if (section?.kind === "canvas") return section.id;
    }
    return current.sections.findLast(isCanvasSection)?.id ?? null;
  }, []);

  // After a keyboard move or a removal the focus goes back to the block, or
  // its neighbour: changing the document remounts or reorders elements,
  // which drops focus otherwise. Folding a panel hands the focus to the
  // control that unfolds it, the same way.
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
        inline: "nearest",
        behavior: latest.current.still ? "auto" : "smooth",
      }),
    );
  }, []);

  const revealElement = useCallback((id: string) => {
    requestAnimationFrame(() =>
      document.querySelector(`[data-element-id="${id}"]`)?.scrollIntoView({
        block: "nearest",
        inline: "nearest",
        behavior: latest.current.still ? "auto" : "smooth",
      }),
    );
  }, []);

  /**
   * The part of a canvas the owner can see, in its units: the artboard cut
   * by the scrolling room and the window. Null when it is out of sight or
   * not drawn yet (a canvas made in the same step), and new elements then
   * go to the canvas's middle.
   */
  const visiblePart = useCallback((sectionId: string): UnitRect | null => {
    const artboard = document.querySelector<HTMLElement>(
      `[data-studio-canvas="${sectionId}"]`,
    );
    const scroller = scrollerRef.current;
    if (!artboard || !scroller) return null;
    const room = scroller.getBoundingClientRect();
    return visibleCanvasRect(artboard.getBoundingClientRect(), {
      left: Math.max(room.left, 0),
      top: Math.max(room.top, 0),
      right: Math.min(room.right, window.innerWidth),
      bottom: Math.min(room.bottom, window.innerHeight),
    });
  }, []);

  const revealSection = useCallback((id: string) => {
    requestAnimationFrame(() =>
      document.querySelector(`[data-section-id="${id}"]`)?.scrollIntoView({
        block: "nearest",
        behavior: latest.current.still ? "auto" : "smooth",
      }),
    );
  }, []);

  /**
   * Opens or folds a side panel, as the owner's choice for this device, and
   * puts the focus on `focus` once it is drawn.
   */
  const setPanelOpen = useCallback(
    (side: PanelSide, open: boolean, focus: string) => {
      focusAfter.current = focus;
      choosePanel(side, open);
    },
    [],
  );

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
    /** Selects what an element operation created, with the keyboard on it. */
    const selectCreated = (ids: readonly string[], focus?: string) => {
      if (!ids.length) return;
      setSelection({ kind: "element", ids: [...ids] });
      focusAfter.current = focus ?? `[data-element-id="${ids[0]}"]`;
      revealElement(ids[0]);
    };
    /**
     * A new element's place, when the caller gave only its size (the
     * palette, a picked image): centred on the part of the canvas on
     * screen, stepped aside from an element already there
     * (`newElementBox`). Worked out on the document the operation gets, so
     * several added in one go (a few uploads landing) each see the others.
     */
    const placed = (
      doc: ProfileLayout,
      sectionId: string,
      spec: NewElementSpec,
      visible: UnitRect | null,
    ): NewElementSpec => {
      if (spec.box?.x !== undefined && spec.box.y !== undefined) return spec;
      const section = doc.sections.find((one) => one.id === sectionId);
      if (section?.kind !== "canvas") return spec;
      const size = { ...DEFAULT_ELEMENT_BOX[spec.type], ...spec.box };
      const box = newElementBox(
        size,
        section.aspect,
        section.elements.map((element) => element.box),
        visible,
      );
      return { ...spec, box };
    };
    /** An element on a canvas, or on a new canvas made in the same step. */
    const addElementTo = (
      sectionId: string | null,
      spec: NewElementSpec,
      focus?: string,
    ) => {
      const language = latest.current.lang;
      const visible = sectionId ? visiblePart(sectionId) : null;
      const outcome = run(
        (doc) => {
          if (sectionId)
            return addElementOp(
              doc,
              sectionId,
              placed(doc, sectionId, spec, visible),
            );
          const made = addCanvasSection(doc);
          if (!made.ok || !made.focus) return made;
          return addElementOp(
            made.layout,
            made.focus,
            placed(made.layout, made.focus, spec, null),
          );
        },
        {
          type: spec.type === "block" ? spec.block : undefined,
          message: (doc, id) =>
            id ? elementAddedMessage(language, doc, id) : "",
        },
      );
      if (outcome?.ok && outcome.focus) {
        setInsertTarget(null);
        setSheet(null);
        selectCreated([outcome.focus], focus);
      }
      return outcome;
    };
    /** A picked or uploaded image: on a canvas when there is one, else an image block. */
    const placeImageNow = (
      source: ImageSource,
      options: {
        sectionId?: string | null;
        at?: { x: number; y: number };
        size?: { width: number; height: number } | null;
      } = {},
    ) => {
      const current = latest.current.layout;
      const sectionId =
        options.sectionId === undefined ? canvasForInsert() : options.sectionId;
      const canvas = sectionId
        ? current.sections.find((one) => one.id === sectionId)
        : undefined;
      if (canvas?.kind === "canvas") {
        // Where it was dropped, or, picked from a list, where new elements go.
        addElementTo(canvas.id, {
          type: "image",
          box: options.at
            ? dropBox(options.at, canvas.aspect, options.size)
            : pictureSize(canvas.aspect, options.size),
          config: { source },
        });
        return;
      }
      const language = latest.current.lang;
      const at = latest.current.insertPlace();
      const outcome = run(
        (doc) => {
          const added = addBlock(doc, "image", at);
          if (!added.ok || !added.focus) return added;
          return updateBlockConfig(added.layout, added.focus, { source });
        },
        {
          type: "image",
          message: (doc, focus) =>
            focus ? addedMessage(language, doc, focus) : "",
        },
      );
      if (outcome?.ok && outcome.focus) {
        setSelection({ kind: "block", id: outcome.focus });
        setInsertTarget(null);
        setSheet(null);
        reveal(outcome.focus);
      }
    };
    const said = (one: string[], many: string[], count: number) =>
      countText(latest.current.lang, count, one, many);
    const removeElementsNow = (ids: readonly string[]) => {
      const count = placesOf(latest.current.layout, ids).length;
      const outcome = run((doc) => removeElementsOp(doc, ids), {
        message: () =>
          said(
            ["Elemento removido.", "Element removed.", "Elemento quitado."],
            [
              `${count} elementos removidos.`,
              `${count} elements removed.`,
              `${count} elementos quitados.`,
            ],
            count,
          ),
      });
      if (outcome)
        setSelection((selected) =>
          selected?.kind === "element" &&
          selected.ids.some((id) => ids.includes(id))
            ? null
            : selected,
        );
    };
    const copyNow = (ids: readonly string[]) => {
      const copied = copyElementsOp(latest.current.layout, ids);
      if (!copied) return false;
      clipboard.current = copied;
      setHasClipboard(true);
      return true;
    };
    /**
     * Moves elements to boxes worked out from what they draw (align,
     * distribute), as one step. Locked ones count and stay. Aligned to a
     * side, a text's words, and the content of a block that can be
     * narrower than its box (`contentFollowsAlignment`), go there too.
     */
    const arrangeElements = (
      ids: readonly string[],
      arrange: (items: VisualItem[], aspect: number) => Map<string, ElementBox>,
      how?: Alignment,
    ) => {
      const places = placesOf(latest.current.layout, ids);
      if (!places.length) return;
      if (places.every((place) => place.element.locked)) {
        say(refusalMessage(latest.current.lang, "locked"), "error");
        return;
      }
      const boxes = arrange(
        places.map(({ element }) =>
          visualItem(element, naturalSizes.get(element.id)),
        ),
        places[0].section.aspect,
      );
      const words = how ? textAlignFor(how) : null;
      run((doc) =>
        chain(doc, places, (current, { element }) => {
          const box = boxes.get(element.id);
          let outcome: Outcome = box
            ? updateElementBox(current, element.id, box)
            : { ok: true, layout: current };
          if (!outcome.ok || !words || element.locked) return outcome;
          if (element.type === "text" && element.config.align !== words)
            outcome = updateElementConfig(outcome.layout, element.id, {
              align: words,
            });
          else if (
            element.type === "block" &&
            contentFollowsAlignment(element.config.block) &&
            element.config.block.style.align !== words
          )
            outcome = updateBlockStyle(
              outcome.layout,
              element.config.block.id,
              { align: words },
            );
          return outcome;
        }),
      );
    };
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
      revealBlock: reveal,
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
        if (latest.current.isDesktop) {
          setPanel("insert");
          if (!latest.current.insertOpen) choosePanel("insert", true);
        } else setSheet("add");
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
            return section?.kind === "flow"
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
        // Asked like a section with blocks when a canvas holds elements:
        // either way, what goes with it is something the owner made.
        const count =
          section.kind === "flow"
            ? sectionBlocks(section).length
            : section.elements.length;
        // The header's section is refused by the operation, with its reason,
        // before anybody is asked to confirm.
        const required = sectionBlocks(section).some(
          (block) => BLOCKS[block.type].required,
        );
        const focus = focusAfterRemovingSection(latest.current.layout, id);
        if (count > 0 && !required)
          setConfirmSection({
            id,
            focus,
            kind: section.kind,
            count,
            open: true,
          });
        else removeSectionNow(id, focus);
      },
      duplicateSection: (id) => {
        const language = latest.current.lang;
        const outcome = run((doc) => duplicateSection(doc, id), {
          message: (doc, focus) => {
            const at = doc.sections.findIndex((one) => one.id === focus);
            return tri(
              language,
              `Seção copiada para a posição ${at + 1}.`,
              `Section copied to position ${at + 1}.`,
              `Sección copiada en la posición ${at + 1}.`,
            );
          },
        });
        if (outcome?.ok && outcome.focus) {
          setSelection({ kind: "section", id: outcome.focus });
          revealSection(outcome.focus);
        }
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
          setSelection({ kind: "section", id: outcome.focus });
          revealSection(outcome.focus);
        }
      },
      showProperties: () => {
        if (!latest.current.isDesktop) setSheet("properties");
        else if (!latest.current.propertiesOpen)
          choosePanel("properties", true);
      },
      columnChoices: (blockId): ColumnChoice[] => {
        const { layout: current, lang: language } = latest.current;
        const place = findBlock(current, blockId);
        return current.sections.flatMap((section, s) =>
          section.kind !== "flow"
            ? []
            : section.columns.map((column, c) => ({
                id: column.id,
                label: columnLabel(language, s, c, section.columns.length),
                spans: section.columns.map((one) => one.span),
                column: c,
                current: place?.column.id === column.id,
                full: column.blocks.length >= LAYOUT_LIMITS.blocksPerColumn,
              })),
        );
      },
      addCanvas: (index) => {
        const language = latest.current.lang;
        const outcome = run((doc) => addCanvasSection(doc, { index }), {
          message: (doc, focus) => {
            const at = doc.sections.findIndex((one) => one.id === focus);
            return tri(
              language,
              `Novo canvas na posição ${at + 1}.`,
              `New canvas at position ${at + 1}.`,
              `Nuevo lienzo en la posición ${at + 1}.`,
            );
          },
        });
        if (outcome?.ok && outcome.focus) {
          setSelection({ kind: "section", id: outcome.focus });
          revealSection(outcome.focus);
        }
      },
      selectElement: (id, extend = false) =>
        setSelection((current) => {
          if (!extend || current?.kind !== "element")
            return { kind: "element", ids: [id] };
          const doc = latest.current.layout;
          const canvas = findElement(doc, id)?.section.id;
          const same = current.ids.every(
            (one) => findElement(doc, one)?.section.id === canvas,
          );
          return {
            kind: "element",
            ids: same ? toggleInSelection(current.ids, id, true) : [id],
          };
        }),
      selectElements: (ids) =>
        setSelection(ids.length ? { kind: "element", ids: [...ids] } : null),
      selectAllIn: (sectionId) => {
        const section = latest.current.layout.sections.find(
          (one) => one.id === sectionId,
        );
        if (section?.kind !== "canvas" || !section.elements.length) return;
        setSelection({
          kind: "element",
          ids: section.elements.map((element) => element.id),
        });
      },
      revealElement,
      addElement: (sectionId, spec) => {
        const focus = createdFocus.current ?? undefined;
        createdFocus.current = null;
        addElementTo(sectionId, spec, focus);
      },
      placeImage: (source, options) => placeImageNow(source, options),
      dropFiles: (files, sectionId, at) => {
        void latest.current.library.upload(files).then((landed) =>
          landed.forEach((image, n) =>
            placeImageNow(
              { kind: "media", id: image.id },
              {
                sectionId,
                // Several files fan out a little from the pointer.
                at: at ? { x: at.x + n * 0.03, y: at.y + n * 0.03 } : undefined,
                size: image,
              },
            ),
          ),
        );
      },
      moveElements: (ids, dx, dy) => {
        const language = latest.current.lang;
        run((doc) => moveElementsOp(doc, ids, dx, dy), {
          message: (doc, focus) =>
            focus ? elementMovedMessage(language, doc, focus) : "",
        });
      },
      nudgeElements: (ids, dx, dy) => {
        const language = latest.current.lang;
        run(
          (doc) => moveElementsOp(doc, ids, dx * NUDGE_UNIT, dy * NUDGE_UNIT),
          {
            // A run of key presses is one step to undo.
            key: `nudge:${ids.join(",")}`,
            message: (doc, focus) =>
              focus ? elementMovedMessage(language, doc, focus) : "",
          },
        );
      },
      resizeElement: (id, box) => {
        run((doc) => resizeElementOp(doc, id, box));
      },
      rotateElement: (id, degrees) => {
        const language = latest.current.lang;
        run((doc) => rotateElementOp(doc, id, degrees), {
          message: (doc) => {
            const place = findElement(doc, id);
            return place ? elementRotatedMessage(language, place.element) : "";
          },
        });
      },
      setElementOpacity: (id, opacity) => {
        run((doc) => setElementOpacityOp(doc, id, opacity), {
          key: `opacity:${id}`,
        });
      },
      reorderElement: (id, to) => {
        const language = latest.current.lang;
        run((doc) => reorderElementOp(doc, id, to), {
          message: (doc) => elementOrderMessage(language, doc, id),
        });
        focusAfter.current ??= document.activeElement?.closest(
          "[data-layer-element]",
        )
          ? `[data-layer-element="${id}"]`
          : null;
      },
      duplicateElements: (ids) => {
        const outcome = run((doc) => duplicateElementsOp(doc, ids), {
          message: (doc, focus) =>
            focus ? elementAddedMessage(latest.current.lang, doc, focus) : "",
        });
        if (outcome?.ok) selectCreated(outcome.created ?? []);
      },
      removeElements: removeElementsNow,
      copyElements: (ids) => {
        if (!copyNow(ids)) return;
        say(
          said(
            ["Elemento copiado.", "Element copied.", "Elemento copiado."],
            [
              `${ids.length} elementos copiados.`,
              `${ids.length} elements copied.`,
              `${ids.length} elementos copiados.`,
            ],
            ids.length,
          ),
        );
      },
      cutElements: (ids) => {
        if (copyNow(ids)) removeElementsNow(ids);
      },
      pasteElements: (sectionId, at) => {
        const copied = clipboard.current;
        if (!copied) {
          say(
            tri(
              latest.current.lang,
              "Nada copiado para colar.",
              "Nothing copied to paste.",
              "Nada copiado para pegar.",
            ),
          );
          return;
        }
        const target = sectionId ?? canvasForInsert();
        const language = latest.current.lang;
        const outcome = run(
          (doc) => {
            if (target) return pasteElementsOp(doc, target, copied, at);
            const made = addCanvasSection(doc, { aspect: copied.aspect });
            if (!made.ok || !made.focus) return made;
            return pasteElementsOp(made.layout, made.focus, copied, at);
          },
          {
            message: () =>
              countText(
                language,
                copied.elements.length,
                ["Elemento colado.", "Element pasted.", "Elemento pegado."],
                [
                  `${copied.elements.length} elementos colados.`,
                  `${copied.elements.length} elements pasted.`,
                  `${copied.elements.length} elementos pegados.`,
                ],
              ),
          },
        );
        if (outcome?.ok) selectCreated(outcome.created ?? []);
      },
      canPaste: () => clipboard.current !== null,
      setElementsLocked: (ids, locked) => {
        const language = latest.current.lang;
        run(
          (doc) =>
            chain(doc, ids, (current, id) =>
              setElementLocked(current, id, locked),
            ),
          {
            message: () =>
              locked
                ? tri(language, "Bloqueado.", "Locked.", "Bloqueado.")
                : tri(language, "Desbloqueado.", "Unlocked.", "Desbloqueado."),
          },
        );
      },
      toggleElementHidden: (id) => {
        const place = findElement(latest.current.layout, id);
        if (!place) return;
        const { mobile, tablet, desktop } = place.element.visibility;
        const hide = mobile || tablet || desktop;
        const language = latest.current.lang;
        run((doc) => setElementHidden(doc, id, hide), {
          message: () => elementHiddenMessage(language, place.element, hide),
        });
      },
      alignElements: (ids, how) =>
        arrangeElements(
          ids,
          (items, aspect) => alignItems(items, how, aspect),
          how,
        ),
      distributeElements: (ids, axis) =>
        arrangeElements(ids, (items, aspect) =>
          distributeItems(items, axis, aspect),
        ),
      hugElement: (id, height) =>
        amend((doc) => {
          // A line hugs its stroke around its middle, and keeps the
          // thickness as its own from then on.
          const place = findElement(doc, id);
          return place && isLine(place.element)
            ? setLineThickness(doc, id, height)
            : hugElementOp(doc, id, height);
        }),
      fitImage: (id, natural) =>
        amend((doc) => fitImageToPicture(doc, id, natural)),
      cycleElement: (id, direction) => {
        const place = findElement(latest.current.layout, id);
        if (!place) return;
        const next = nextInCycle(
          place.section.elements.map((element) => element.id),
          id,
          direction,
        );
        if (!next) return;
        setSelection({ kind: "element", ids: [next] });
        focusAfter.current = `[data-element-id="${next}"]`;
        revealElement(next);
      },
    };
  }, [
    run,
    say,
    setSelection,
    reveal,
    revealElement,
    revealSection,
    removeNow,
    removeSectionNow,
    canvasForInsert,
    visiblePart,
    amend,
  ]);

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

  /** A whole template in place of the layout, as one step undo takes back. */
  const applyLayoutTemplate = useCallback(
    (templateId: string) => {
      const name = findTemplate(templateId)?.name[langIndex(lang)] ?? "";
      const outcome = run((doc) => applyTemplate(doc, templateId, lang), {
        message: () =>
          tri(
            lang,
            `Modelo ${name} aplicado. Desfazer traz o layout anterior de volta.`,
            `${name} template applied. Undo brings the previous layout back.`,
            `Plantilla ${name} aplicada. Deshacer recupera el diseño anterior.`,
          ),
      });
      if (!outcome) return;
      setSelection(null);
      setInsertTarget(null);
      scrollerRef.current?.scrollTo({
        top: 0,
        left: 0,
        behavior: still ? "auto" : "smooth",
      });
    },
    [lang, run, setSelection, still],
  );
  const openTemplates = useCallback(() => {
    setSheet(null);
    setTemplatesOpen(true);
  }, []);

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

  // Moving, resizing and rotating elements, and the marquee; the document
  // changes on the drop, through the same actions the keyboard uses.
  const onMarquee = useCallback(
    (sectionId: string, ids: string[], extend: boolean) =>
      setSelection((current) => {
        const doc = latest.current.layout;
        const kept =
          extend && current?.kind === "element"
            ? current.ids.filter(
                (id) => findElement(doc, id)?.section.id === sectionId,
              )
            : [];
        const merged = [...new Set([...kept, ...ids])];
        return merged.length
          ? { kind: "element", ids: merged }
          : { kind: "section", id: sectionId };
      }),
    [setSelection],
  );
  const {
    dragging: elementDragging,
    startMove,
    startResize,
    startRotate,
    startMarquee,
  } = useElementDrag({
    scrollerRef,
    snapping,
    onMove: actions.moveElements,
    onResize: actions.resizeElement,
    onRotate: actions.rotateElement,
    onMarquee,
  });
  const elementDrag = useMemo(
    () => ({ startMove, startResize, startRotate, startMarquee }),
    [startMove, startResize, startRotate, startMarquee],
  );

  /**
   * A choice from the palette's "Canvas" tab, on the canvas it names, in
   * the size it starts at; where it lands is the workspace's
   * (`newElementBox`: the middle of what is on screen, stepped aside from
   * whatever is already there).
   */
  const addFromPalette = useCallback(
    (choice: NewElementChoice) => {
      const target = canvasForInsert();
      if (choice.type === "text") {
        // On a desktop the keyboard goes straight into its field, which the
        // properties draw in the same pass as the selection; a phone's sheet
        // opens with the field in it and focuses as its dialog does.
        if (latest.current.isDesktop)
          createdFocus.current = "[data-studio-element-text]";
        actions.addElement(target, {
          type: "text",
          box: { w: 0.5, h: 0.1 },
        });
      } else if (choice.type === "image")
        actions.addElement(target, {
          type: "image",
          box: { w: 0.3, h: 0.3 },
        });
      else if (choice.type === "shape")
        actions.addElement(target, {
          type: "shape",
          // A line's box is its stroke.
          box:
            choice.shape === "line"
              ? { w: 0.4, h: LINE_THICKNESS.default }
              : { w: 0.25, h: 0.25 },
          config:
            choice.shape === "line"
              ? { shape: "line", thickness: LINE_THICKNESS.default }
              : { shape: choice.shape },
        });
      else
        actions.addElement(target, {
          type: "block",
          block: choice.block,
          box: { w: 0.4, h: 0.25 },
        });
      // A new text waits for its words: the field is ready for them.
      if (choice.type === "text") {
        if (!latest.current.isDesktop) setSheet("properties");
        else if (!latest.current.propertiesOpen)
          choosePanel("properties", true);
      }
    },
    [actions, canvasForInsert],
  );

  // The workspace's keys: undo and redo, the shortcuts' help, and Escape to
  // leave the preview, go back to what is selected or let go of it.
  useEffect(() => {
    /**
     * The keys of the elements on a canvas: nudges, removal, copies, the
     * z-order, Tab through the canvas. Only from the canvas, the layers, the
     * element toolbar or nowhere in particular, never from a field or an
     * open menu; a paste is the paste event's (it may carry an image).
     */
    const elementKeys = (event: KeyboardEvent, target: Element | null) => {
      const command = elementCommand(event, typingTarget(event.target));
      if (!command || command.kind === "deselect" || command.kind === "paste")
        return false;
      const inScope =
        !target ||
        target === document.body ||
        target.closest?.(
          "[data-canvas-wrapper], [data-layer-element], [data-element-toolbar]",
        );
      if (!inScope) return false;
      const { selection: selected, layout: doc } = latest.current;
      if (selected?.kind === "section" && command.kind === "select-all") {
        const section = doc.sections.find((one) => one.id === selected.id);
        if (section?.kind !== "canvas") return false;
        event.preventDefault();
        actions.selectAllIn(section.id);
        return true;
      }
      if (selected?.kind !== "element") return false;
      const ids = selected.ids;
      switch (command.kind) {
        case "nudge":
          actions.nudgeElements(ids, command.dx, command.dy);
          break;
        case "remove":
          actions.removeElements(ids);
          break;
        case "duplicate":
          actions.duplicateElements(ids);
          break;
        case "copy":
          actions.copyElements(ids);
          break;
        case "cut":
          actions.cutElements(ids);
          break;
        case "select-all": {
          const place = findElement(doc, ids[0]);
          if (!place) return false;
          actions.selectAllIn(place.section.id);
          break;
        }
        case "cycle":
          // Tab walks the canvas only from an element; elsewhere it is Tab.
          if (!target?.closest?.("[data-element-id]")) return false;
          actions.cycleElement(ids.at(-1)!, command.direction);
          break;
        case "order":
          if (ids.length !== 1) return false;
          actions.reorderElement(ids[0], command.to);
          break;
        case "lock": {
          const locked = placesOf(doc, ids).every(
            (place) => place.element.locked,
          );
          actions.setElementsLocked(ids, !locked);
          break;
        }
      }
      event.preventDefault();
      return true;
    };
    const onKey = (event: KeyboardEvent) => {
      // Somebody nearer used the key already: an open suggestion list in the
      // Markdown editor closes on Escape and must not also deselect.
      if (event.defaultPrevented) return;
      const target = event.target as Element | null;
      if (
        !preview &&
        !target?.closest?.(OVERLAYS) &&
        elementKeys(event, target)
      )
        return;
      const command = workspaceCommand(event, typingTarget(event.target));
      if (!command) return;
      // A dialog or menu owns the keys while it is open: an undo behind the
      // exit question would change what it just said was saved.
      if (target?.closest?.(OVERLAYS)) return;
      if (command === "help") {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      if (command === "escape") {
        const selected = latest.current.selection;
        const action = escapeAction({
          preview,
          selected: selected !== null,
          inProperties: Boolean(target?.closest?.("[data-studio-properties]")),
        });
        if (action === "leave-preview") setPreview(false);
        else if (action === "return-to-canvas" && selected) {
          const element = document.querySelector<HTMLElement>(
            selected.kind === "block"
              ? `[data-block-id="${selected.id}"]`
              : selected.kind === "element"
                ? `[data-element-id="${selected.ids[0]}"]`
                : `[data-section-tab="${selected.id}"]`,
          );
          if (element) {
            event.preventDefault();
            element.focus({ preventScroll: true });
            element.scrollIntoView({ block: "nearest", inline: "nearest" });
          } else setSelection(null);
        } else setSelection(null);
        return;
      }
      event.preventDefault();
      if (command === "undo") undo();
      else redo();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [actions, preview, setSelection, undo, redo]);

  // A paste: an image on the system clipboard is uploaded and placed under
  // the pointer (or on the canvas in use); otherwise copied elements are
  // pasted there. Never while typing, in an open menu, or in the preview.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (preview || typingTarget(event.target)) return;
      const target = event.target as Element | null;
      if (target?.closest?.(OVERLAYS)) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith("image/"),
      );
      const pointer = lastCanvasPointer.current;
      if (files.length) {
        event.preventDefault();
        actions.dropFiles(
          files,
          pointer?.sectionId,
          pointer ? { x: pointer.x, y: pointer.y } : undefined,
        );
        return;
      }
      if (!actions.canPaste()) return;
      event.preventDefault();
      actions.pasteElements(
        pointer?.sectionId,
        pointer ? { x: pointer.x, y: pointer.y } : undefined,
      );
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, [actions, preview]);

  const profileHref = `/${lang}/u/${encodeURIComponent(username)}`;
  /** Goes to the owner's profile; the button stays busy until it is gone. */
  const leaveNow = () => {
    setLeaving(true);
    router.push(profileHref);
  };
  /**
   * Goes to the owner's profile once everything on screen is saved: an edit
   * made while a publish was on the wire, or behind the exit question, would
   * otherwise be dropped with the page. A failed save asks, as `leave` does.
   */
  const goToProfile = async () => {
    setLeaving(true);
    if (await studio.flush()) {
      router.push(profileHref);
      return;
    }
    setLeaving(false);
    if (studio.saveStatus().state === "conflict") setConflictHidden(false);
    else
      setLeaveReason(leaveWarning(lang, studio.saveStatus(), navigator.onLine));
  };
  /**
   * Leaves edit mode for the owner's profile, where the site's shell is back.
   * What is waiting is sent now rather than after the pause; when that fails
   * (offline, a refused change, an ended session) the owner is asked with
   * the reason before anything is left behind, and a conflict asks its own
   * question instead. A draft that is saved but not published asks whether
   * to publish first: the profile shows the published copy.
   */
  const leave = async () => {
    if (leaving) return;
    setLeaving(true);
    const saved = await studio.flush();
    if (saved && !latest.current.differs) {
      router.push(profileHref);
      return;
    }
    setLeaving(false);
    if (saved) setExitDraft(true);
    else if (studio.saveStatus().state === "conflict") setConflictHidden(false);
    else
      setLeaveReason(leaveWarning(lang, studio.saveStatus(), navigator.onLine));
  };
  const publishAndLeave = async () => {
    if (studio.incomplete) {
      // Publishing would drop the part this build cannot show; that has its
      // own question, and leaving follows its answer.
      setExitDraft(false);
      setLeaveAfterPublish(true);
      setConfirmPublish(true);
      return;
    }
    const done = await studio.publish();
    setExitDraft(false);
    if (done) await goToProfile();
  };
  // Signing in again happens in another tab, which lands on the profile:
  // a second editor there could only conflict with this one.
  const loginHref = `/${lang}/login?next=${encodeURIComponent(profileHref)}`;
  const editing = !preview;
  const removing = confirmRemove ? findBlock(layout, confirmRemove.id) : null;
  const removingSection = confirmSection?.open
    ? layout.sections.find((one) => one.id === confirmSection.id)
    : null;
  const canvasTarget = (() => {
    const target = canvasForInsertNow(layout, validSelection);
    if (!target) return null;
    const index = layout.sections.findIndex((one) => one.id === target);
    return canvasLabel(lang, index).toLowerCase();
  })();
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
  // Before the script knows the window both the desktop's panels and the
  // phone's toolbar are drawn, and CSS shows the right ones.
  const showDesktop = isDesktop || !mounted;
  const showMobile = !isDesktop || !mounted;

  /** The panel tabs follow the arrow keys, as tabs do. */
  const moveTab = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const at = PANEL_TABS.indexOf(panel);
    const next =
      event.key === "Home"
        ? PANEL_TABS[0]
        : event.key === "End"
          ? PANEL_TABS[PANEL_TABS.length - 1]
          : PANEL_TABS[
              (at + (event.key === "ArrowRight" ? 1 : -1) + PANEL_TABS.length) %
                PANEL_TABS.length
            ];
    setPanel(next);
    focusAfter.current = `#studio-tab-${next}`;
  };

  const insertPanel = (
    <InsertPanel
      layout={layout}
      lang={lang}
      username={username}
      tab={paletteTab}
      onTab={setPaletteTab}
      targetLabel={targetLabel}
      onClearTarget={() => setInsertTarget(null)}
      onInsert={insertClick}
      onRefused={(message) => say(message, "error")}
      startDrag={isDesktop ? startDrag : undefined}
      onTemplates={untouched ? openTemplates : undefined}
      canvasTarget={canvasTarget}
      onAddCanvas={() => actions.addCanvas()}
      onAddElement={addFromPalette}
      onPickImage={(source, size) => actions.placeImage(source, { size })}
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
      pickImage={pickImage}
      media={library.map}
    />
  );
  const panelLabels = {
    collapse: tri(lang, "Recolher painel", "Collapse panel", "Contraer panel"),
    expand: tri(lang, "Expandir painel", "Expand panel", "Expandir panel"),
    add: tri(lang, "Adicionar bloco", "Add a block", "Añadir un bloque"),
    layers: tri(lang, "Camadas", "Layers", "Capas"),
    properties: tri(lang, "Propriedades", "Properties", "Propiedades"),
  };

  return (
    <StudioActionsContext.Provider value={actions}>
      <MediaLibraryContext.Provider value={library}>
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
                "Enter seleciona. Alt com seta para cima ou para baixo move. Delete remove. Interrogação mostra os atalhos.",
                "Enter selects. Alt with the up or down arrow moves. Delete removes. Question mark shows the shortcuts.",
                "Enter selecciona. Alt con la flecha arriba o abajo mueve. Suprimir quita. El signo de interrogación muestra los atajos.",
              )}
            </p>
            <p id={ELEMENT_HINT_ID} className="sr-only">
              {tri(
                lang,
                "Enter seleciona. As setas movem, com Shift mais longe. Delete remove. Control D duplica. Tab passa ao próximo elemento do canvas. Esc solta a seleção.",
                "Enter selects. The arrows move it, with Shift further. Delete removes. Control D duplicates. Tab goes to the next element of the canvas. Escape lets go of the selection.",
                "Enter selecciona. Las flechas lo mueven, con Shift más lejos. Suprimir quita. Control D duplica. Tab pasa al siguiente elemento del lienzo. Esc suelta la selección.",
              )}
            </p>
            <header className="flex min-h-13 flex-none items-center gap-2 border-b border-line bg-panel px-2 py-1.5 sm:px-3">
              <StudioTitle lang={lang} username={username} />
              <ExitEditorButton
                lang={lang}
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
                  onResume={() => void studio.resume()}
                  loginHref={loginHref}
                />
              </div>
              {showDesktop && (
                <DeviceSwitch
                  lang={lang}
                  device={chosenDevice}
                  onChange={setChosenDevice}
                  frame={frame}
                  zoom={zoomChoice}
                  onZoom={setZoomChoice}
                  className="max-lg:hidden"
                />
              )}
              {showDesktop && (
                <CanvasAids
                  lang={lang}
                  snapping={snapping}
                  onSnappingChange={setSnapping}
                  grid={grid}
                  onGridChange={setGrid}
                  className="max-xl:hidden"
                />
              )}
              <div className="hidden items-center gap-2 lg:flex">
                <PreviewToggle
                  lang={lang}
                  preview={preview}
                  onChange={setPreview}
                />
                <ViewProfileLink
                  lang={lang}
                  href={profileHref}
                  className="max-xl:hidden"
                />
              </div>
              <StudioMenu
                lang={lang}
                profileHref={profileHref}
                canDiscard={differs}
                onDiscard={() => setConfirmDiscard(true)}
                onReset={() => setConfirmReset(true)}
                onTemplates={openTemplates}
                onShortcuts={() => setShortcutsOpen(true)}
                showProfileLink={!isWide}
                aids={{
                  snapping,
                  onSnappingChange: setSnapping,
                  grid,
                  onGridChange: setGrid,
                }}
                showAids={!isWide}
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
              {showDesktop && editing && (
                <SidePanel
                  side="insert"
                  state={panelState(insertOpen)}
                  lang={lang}
                  width={panelWidth("insert", panelPrefs)}
                  label={tri(
                    lang,
                    "Blocos e camadas",
                    "Blocks and layers",
                    "Bloques y capas",
                  )}
                  rail={
                    <>
                      <div className="flex w-full flex-none justify-center border-b border-line">
                        <div className="flex min-h-10.5 items-center">
                          <IconButton
                            label={panelLabels.expand}
                            aria-expanded={false}
                            data-panel-expand="insert"
                            tooltipSide="right"
                            onClick={() =>
                              setPanelOpen(
                                "insert",
                                true,
                                '[data-panel-collapse="insert"]',
                              )
                            }
                            className="size-8"
                          >
                            <PanelLeftOpen size={16} aria-hidden />
                          </IconButton>
                        </div>
                      </div>
                      <div className="flex flex-col items-center gap-1 py-2">
                        <IconButton
                          label={panelLabels.add}
                          aria-expanded={false}
                          tooltipSide="right"
                          onClick={() => {
                            setPanel("insert");
                            setPaletteTab("blocks");
                            setPanelOpen(
                              "insert",
                              true,
                              "[data-insert-search]",
                            );
                          }}
                        >
                          <Plus size={17} aria-hidden />
                        </IconButton>
                        <IconButton
                          label={panelLabels.layers}
                          aria-expanded={false}
                          tooltipSide="right"
                          onClick={() => {
                            setPanel("layers");
                            setPanelOpen("insert", true, "#studio-tab-layers");
                          }}
                        >
                          <Layers size={16} aria-hidden />
                        </IconButton>
                      </div>
                    </>
                  }
                >
                  <div className="flex flex-none items-stretch border-b border-line pr-1">
                    <div
                      role="tablist"
                      aria-label={tri(lang, "Painel", "Panel", "Panel")}
                      onKeyDown={moveTab}
                      className={tabBarClass({
                        className: "min-w-0 flex-1 border-b-0 px-2",
                      })}
                    >
                      {PANEL_TABS.map((one) => (
                        <button
                          key={one}
                          type="button"
                          role="tab"
                          id={`studio-tab-${one}`}
                          aria-controls={`studio-panel-${one}`}
                          aria-selected={panel === one}
                          tabIndex={panel === one ? 0 : -1}
                          data-ui
                          onClick={() => {
                            setPanel(one);
                            // A click on Add is a wish to add: the search is
                            // ready for typing.
                            if (one === "insert" && panel !== one)
                              focusAfter.current = "[data-insert-search]";
                          }}
                          className={tabClass({ fill: true })}
                        >
                          {one === "insert" ? (
                            <Plus size={14} aria-hidden />
                          ) : (
                            <Layers size={14} aria-hidden />
                          )}
                          {one === "insert"
                            ? tri(lang, "Adicionar", "Add", "Añadir")
                            : panelLabels.layers}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center">
                      <IconButton
                        label={panelLabels.collapse}
                        aria-expanded
                        data-panel-collapse="insert"
                        onClick={() =>
                          setPanelOpen(
                            "insert",
                            false,
                            '[data-panel-expand="insert"]',
                          )
                        }
                        className="size-8"
                      >
                        <PanelLeftClose size={16} aria-hidden />
                      </IconButton>
                    </div>
                  </div>
                  {PANEL_TABS.map((one) => (
                    <div
                      key={one}
                      role="tabpanel"
                      id={`studio-panel-${one}`}
                      aria-labelledby={`studio-tab-${one}`}
                      hidden={panel !== one}
                      className="min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4"
                    >
                      {one === "insert" ? insertPanel : layersPanel}
                    </div>
                  ))}
                </SidePanel>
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
                  // The gutter is kept even without a scrollbar: a scrollbar
                  // that came and went would change the room, and with it the
                  // zoom, and with that the height that made it come.
                  className="min-h-0 flex-1 overflow-auto overscroll-contain [scrollbar-gutter:stable] lg:bg-page lg:p-4 xl:p-6"
                  onClick={deselect}
                >
                  <div
                    ref={canvasRef}
                    className={cn(
                      "min-h-full bg-canvas lg:mx-auto lg:overflow-clip lg:rounded-14 lg:border lg:border-line lg:shadow-[0_10px_40px_var(--shadow-soft)]",
                      !measured && "invisible",
                    )}
                    style={
                      frame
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
                      selectedElementIds={selectedElementIds}
                      draggingId={
                        dragging?.kind === "block" ? dragging.id : null
                      }
                      dragActive={dragging !== null}
                      startDrag={startDrag}
                      elementDrag={elementDrag}
                      elementDragActive={elementDragging !== null}
                      canPaste={hasClipboard}
                      grid={grid}
                      lang={lang}
                      measureRef={pageRef}
                    />
                  </div>
                </div>
                <NoticeToast notice={studio.notice} />
              </section>

              {showDesktop && editing && (
                <SidePanel
                  side="properties"
                  state={panelState(propertiesOpen)}
                  lang={lang}
                  width={panelWidth("properties", panelPrefs)}
                  label={panelLabels.properties}
                  rail={
                    <>
                      <div className="flex w-full flex-none justify-center border-b border-line">
                        <div className="flex min-h-10.5 items-center">
                          <IconButton
                            label={panelLabels.expand}
                            aria-expanded={false}
                            data-panel-expand="properties"
                            tooltipSide="left"
                            onClick={() =>
                              setPanelOpen(
                                "properties",
                                true,
                                '[data-panel-collapse="properties"]',
                              )
                            }
                            className="size-8"
                          >
                            <PanelRightOpen size={16} aria-hidden />
                          </IconButton>
                        </div>
                      </div>
                      <div className="flex flex-col items-center gap-1 py-2">
                        <IconButton
                          label={panelLabels.properties}
                          aria-expanded={false}
                          tooltipSide="left"
                          onClick={() =>
                            setPanelOpen(
                              "properties",
                              true,
                              '[data-panel-collapse="properties"]',
                            )
                          }
                          className="relative"
                        >
                          <SlidersHorizontal size={16} aria-hidden />
                          {/* Something is selected: its properties are here. */}
                          {validSelection && (
                            <span
                              aria-hidden
                              className="absolute top-1.5 right-1.5 size-1.5 rounded-full bg-brand-bright"
                            />
                          )}
                        </IconButton>
                      </div>
                    </>
                  }
                >
                  <div className="flex flex-none items-center justify-between gap-2 border-b border-line pr-1 pl-4">
                    <span
                      className={cn(
                        panelHeadingClass,
                        "flex min-h-10.5 items-center",
                      )}
                    >
                      {panelLabels.properties}
                    </span>
                    <IconButton
                      label={panelLabels.collapse}
                      aria-expanded
                      data-panel-collapse="properties"
                      onClick={() =>
                        setPanelOpen(
                          "properties",
                          false,
                          '[data-panel-expand="properties"]',
                        )
                      }
                      className="size-8"
                    >
                      <PanelRightClose size={16} aria-hidden />
                    </IconButton>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
                    {propertiesPanel}
                  </div>
                </SidePanel>
              )}
            </div>

            {showMobile && (
              <MobileToolbar
                lang={lang}
                preview={preview}
                canUndo={studio.canUndo}
                canRedo={studio.canRedo}
                onSheet={setSheet}
                onPreview={() => setPreview((value) => !value)}
                onUndo={studio.undo}
                onRedo={studio.redo}
                className="lg:hidden"
              />
            )}
            {!isDesktop && (
              <>
                <Sheet
                  open={sheet === "add"}
                  onOpenChange={(open) => {
                    if (!open) setSheet(null);
                  }}
                  title={panelLabels.add}
                  lang={lang}
                >
                  {insertPanel}
                </Sheet>
                <Sheet
                  open={sheet === "layers"}
                  onOpenChange={(open) => {
                    if (!open) setSheet(null);
                  }}
                  title={panelLabels.layers}
                  lang={lang}
                >
                  {layersPanel}
                </Sheet>
                <Sheet
                  open={sheet === "properties"}
                  onOpenChange={(open) => {
                    if (!open) setSheet(null);
                  }}
                  title={panelLabels.properties}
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
                if (!open)
                  setConfirmSection((current) =>
                    current ? { ...current, open: false } : null,
                  );
              }}
              lang={lang}
              kind={confirmSection?.kind ?? "flow"}
              count={confirmSection?.count ?? 0}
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
              onOpenChange={(open) => {
                setConfirmPublish(open);
                if (!open) setLeaveAfterPublish(false);
              }}
              lang={lang}
              onConfirm={() => {
                const thenLeave = leaveAfterPublish;
                void studio.publish().then((done) => {
                  if (done && thenLeave) void goToProfile();
                });
              }}
            />
            <TemplatesDialog
              open={templatesOpen}
              onOpenChange={setTemplatesOpen}
              lang={lang}
              onApply={applyLayoutTemplate}
            />
            <ShortcutsDialog
              open={shortcutsOpen}
              onOpenChange={setShortcutsOpen}
              lang={lang}
            />
            <ImagePickerDialog
              open={picker !== null}
              current={picker?.current ?? null}
              lang={lang}
              username={username}
              onPick={(source) => {
                picker?.choose(source);
                setPicker(null);
              }}
              onClose={() => setPicker(null)}
            />
            <ExitDraftDialog
              open={exitDraft}
              onOpenChange={(open) => {
                // A publish on its way leaves when it lands; closing the
                // question then would not stop it.
                if (!open && studio.publishing) return;
                setExitDraft(open);
              }}
              lang={lang}
              publishing={studio.publishing}
              onPublish={() => void publishAndLeave()}
              onLeave={() => {
                if (studio.publishing) return;
                setExitDraft(false);
                void goToProfile();
              }}
            />
            <LeaveDialog
              // A conflict asks its own question; two at once would be one too
              // many.
              open={leaveReason !== null && status.state !== "conflict"}
              onOpenChange={(open) => {
                if (!open) setLeaveReason(null);
              }}
              lang={lang}
              reason={leaveReason ?? ""}
              onConfirm={leaveNow}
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
      </MediaLibraryContext.Provider>
    </StudioActionsContext.Provider>
  );
}
