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
import { defaultLayout } from "@/features/profile/layout/default-layout";
import {
  BLOCKS,
  type BlockType,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  addBlock,
  addSection,
  applyTemplate,
  duplicateBlock,
  duplicateSection,
  findBlock,
  findColumn,
  moveBlock,
  removeBlock,
  removeSection,
  resizeColumns,
  sectionBlocks,
  setBlockHidden,
  stepBlock,
  stepSection,
  updateBlockConfig,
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
import { InsertPanel, type PaletteTab } from "./studio-insert";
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
  canvasFrame,
  deviceForWidth,
  pageGutter,
  type ZoomChoice,
} from "./studio-geometry";
import { differsFromPublished } from "./layout-history";
import { escapeAction, typingTarget, workspaceCommand } from "./studio-keys";
import {
  addedMessage,
  blockLabel,
  langIndex,
  leaveWarning,
  movedMessage,
  spansText,
} from "./studio-text";
import { StageSkeleton } from "./studio-skeleton";
import {
  panelHeadingClass,
  stageFrameClass,
  stageRoomClass,
} from "./studio-ui";
import { useCanvasDrag, type DragPayload } from "./use-canvas-drag";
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
  // its place (drawn at the wrong width it would jump into the frame), and
  // the stage shows the loading state's own drawing of it in its stead.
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
  const selectedSectionId =
    selection?.kind === "section"
      ? selection.id
      : (selectedPlace?.section.id ?? null);
  // What is selected and still exists (an undo may have taken it away).
  const validSelection: Selection =
    selection?.kind === "block"
      ? selectedPlace
        ? selection
        : null
      : selection?.kind === "section"
        ? layout.sections.some((section) => section.id === selection.id)
          ? selection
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
    /** A picked or uploaded image, as an image block where a click on the palette puts one. */
    const placeImageNow = (source: ImageSource) => {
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
        const count = sectionBlocks(section).length;
        // The header's section is refused by the operation, with its reason,
        // before anybody is asked to confirm.
        const required = sectionBlocks(section).some(
          (block) => BLOCKS[block.type].required,
        );
        const focus = focusAfterRemovingSection(latest.current.layout, id);
        if (count > 0 && !required)
          setConfirmSection({ id, focus, count, open: true });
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
      placeImage: placeImageNow,
      dropFiles: (files) => {
        void latest.current.library
          .upload(files)
          .then((landed) =>
            landed.forEach((image) =>
              placeImageNow({ kind: "media", id: image.id }),
            ),
          );
      },
    };
  }, [run, setSelection, reveal, revealSection, removeNow, removeSectionNow]);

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
      const outcome = run((doc) => applyTemplate(doc, templateId), {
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

  // The workspace's keys: undo and redo, the shortcuts' help, and Escape to
  // leave the preview, go back to what is selected or let go of it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Somebody nearer used the key already, so it must not also deselect.
      // The text block's long editor leaves a plain Escape uncancelled
      // (`EscapeGoesOn`; ProseMirror alone cancels every one), so it gives
      // the focus back to the block, as CodeMirror's did; the Escape that
      // closes its people or emoji list is stopped before it gets here.
      if (event.defaultPrevented) return;
      const target = event.target as Element | null;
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
  }, [preview, setSelection, undo, redo]);

  // A paste of an image on the system clipboard: uploaded and added as an
  // image block where a click on the palette would put one. Never while
  // typing, in an open menu, or in the preview.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      if (preview || typingTarget(event.target)) return;
      const target = event.target as Element | null;
      if (target?.closest?.(OVERLAYS)) return;
      const files = Array.from(event.clipboardData?.files ?? []).filter(
        (file) => file.type.startsWith("image/"),
      );
      if (!files.length) return;
      event.preventDefault();
      actions.dropFiles(files);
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
      onPickImage={(source) => actions.placeImage(source)}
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
                  className={stageRoomClass}
                  onClick={deselect}
                >
                  <div
                    ref={canvasRef}
                    className={cn(
                      stageFrameClass,
                      // The frame itself is drawn from the first paint; the
                      // page in it (StudioCanvas's `.profile-page`) waits
                      // unseen under the skeleton until the room is known.
                      !measured && "relative [&>.profile-page]:invisible",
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
                    {!measured && (
                      <StageSkeleton className="absolute inset-x-0 top-0" />
                    )}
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
                      draggingId={
                        dragging?.kind === "block" ? dragging.id : null
                      }
                      dragActive={dragging !== null}
                      startDrag={startDrag}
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
                  className="pointer-events-none fixed top-0 left-0 z-(--layer-float) hidden h-0.75 rounded-full bg-brand-bright shadow-[0_0_0_3px_var(--brand-blurple-wash)]"
                />
                <div
                  ref={ghostRef}
                  aria-hidden
                  className="pointer-events-none fixed top-0 left-0 z-(--layer-float) hidden max-w-60 items-center gap-2 rounded-9 border border-brand/50 bg-overlay px-3 py-2 text-12 font-semibold text-fg shadow-[0_12px_32px_var(--overlay-shadow)] data-[over=false]:opacity-60"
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
