"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  GripVertical,
  Plus,
  Trash2,
} from "lucide-react";
import {
  memo,
  useContext,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { getMediaUrl } from "@/features/media/media-url";
import {
  LayoutBlockFrame,
  LayoutColumn,
  LayoutPage,
  LayoutSection,
  layoutOwnsPageBanner,
  layoutPageStyle,
} from "@/features/profile/components/layout/layout-grid";
import {
  BLOCKS,
  type CanvasSection as CanvasSectionModel,
  type FlowSection,
  type LayoutColumn as LayoutColumnModel,
  type LayoutSection as LayoutSectionModel,
  type ProfileBlock,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import {
  ALL_DEVICES,
  MIN_COLUMN_SPAN,
  resolveSectionGrid,
  sectionStacksOn,
  type ColumnPlacement,
  type Device,
} from "@/features/profile/layout/profile-layout";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cssUrl } from "@/shared/utils/css-url";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { CanvasBlockBody } from "./canvas-block-body";
import { CanvasDataContext, useCanvasBlockData } from "./canvas-data";
import { IconButton } from "./studio-controls";
import { useStudioActions } from "./studio-context";
import { blockCommand, dividerStep } from "./studio-keys";
import { hiddenEverywhere } from "./studio-blocks";
import { aspectLabel, canvasLabel } from "./studio-element-text";
import { CanvasArtboard, type ElementDrag } from "./studio-elements";
import { previewSpans, spanDelta } from "./studio-geometry";
import { MoveToMenu, SectionTemplateItems, SpansGlyph } from "./studio-menus";
import { blockLabel, deviceName, spansText } from "./studio-text";
import type { DragPayload } from "./use-canvas-drag";

/**
 * The profile as the owner is arranging it.
 *
 * Drawn with the renderer's own page, section, column and block frames, so
 * the canvas lays out exactly as the public page does: the breakpoints are
 * container queries on the page, and a canvas 390px wide is a phone. Around
 * that the editor adds only what floats: an outline on what is selected, a
 * label and a handle above a block, a toolbar on the selected one, a tab on
 * each section and a divider between columns. None of it takes space, so the
 * page under it keeps the public page's spacing. While editing, the blocks'
 * own content is inert: a link in a review or a card's quick action does
 * nothing here. In preview the editor's layer goes and what is left is what
 * a visitor sees on that device, empty and hidden blocks left out, drawn for
 * a visitor (no owner's links, a Follow button) and just as inert: a link in
 * it would leave the editor with the edit unsaved.
 *
 * Sections and blocks are memoised by identity (the workspace keeps unchanged
 * ones as the same objects), so typing into one block redraws that block.
 */

export const BLOCK_HINT_ID = "studio-block-hint";

/**
 * The variable the workspace sets on a zoomed-out device frame (one over its
 * zoom), and the class that undoes that zoom. The page shrinks to fit the
 * device; the editor's own controls floating over it keep their real size,
 * or, zoomed to fit beside both open panels on a 1024px window (under 40%),
 * they would be 4px text and 14px targets.
 */
export const UNZOOM_VAR = "--studio-unzoom";
const UNZOOM = "[zoom:var(--studio-unzoom,1)]";

type StartDrag = (payload: DragPayload, x: number, y: number) => void;

export function StudioCanvas({
  layout,
  device,
  preview,
  gutter,
  selectedBlockId,
  selectedSectionId,
  selectedElementIds,
  draggingId,
  dragActive,
  startDrag,
  elementDrag,
  elementDragActive,
  canPaste,
  grid,
  lang,
  measureRef,
}: {
  layout: ProfileLayout;
  device: Device;
  preview: boolean;
  /**
   * The page's side margin in pixels when the canvas is a device frame, or
   * null for the page's own margins (the canvas is the whole screen).
   */
  gutter: number | null;
  selectedBlockId: string | null;
  /** The section that is selected, or the one holding the selected block or elements. */
  selectedSectionId: string | null;
  /** The selected elements of a canvas, in the order they were picked. */
  selectedElementIds: readonly string[];
  draggingId: string | null;
  dragActive: boolean;
  startDrag: StartDrag;
  elementDrag: ElementDrag;
  elementDragActive: boolean;
  /** Something was copied, so the element menus offer "Paste". */
  canPaste: boolean;
  /** The grid overlay is on over the canvases. */
  grid: boolean;
  lang: UiLang;
  /** The page's box, whose width decides the device below lg. */
  measureRef?: Ref<HTMLDivElement>;
}) {
  const actions = useStudioActions();
  const data = useContext(CanvasDataContext);
  const banner =
    data?.bundle.profile.banner_url && layoutOwnsPageBanner(layout)
      ? cssUrl(getMediaUrl(data.bundle.profile.banner_url))
      : null;
  return (
    <div
      ref={measureRef}
      // The public page's own box: its classes are what the profile's views
      // are styled under. Its pull under the site header and its top margin
      // are the page's, not the canvas's; inline because those rules are
      // unlayered and would beat a utility.
      className={cn(
        "profile-page",
        preview
          ? "[--studio-top:1rem]"
          : "[--studio-top:2.5rem] pointer-coarse:[--studio-top:3.75rem]",
      )}
      data-has-banner={banner ? true : undefined}
      data-dragging={dragActive || undefined}
      // A press on the page itself, between sections, lets go of the
      // selection, as a press beside the canvas does.
      onClick={(event) => {
        const target = event.target as HTMLElement;
        if (
          !preview &&
          (target === event.currentTarget ||
            target.parentElement === event.currentTarget ||
            target.hasAttribute("data-profile-layout"))
        )
          actions.selectPage();
      }}
      style={
        {
          marginTop: 0,
          // Room above the first section for its tab and the bar of a
          // selected block, which keep their size when the frame is zoomed.
          paddingTop: `calc(var(--studio-top) * var(${UNZOOM_VAR}, 1))`,
          ...(gutter === null
            ? {}
            : {
                paddingInline: gutter,
                "--profile-page-gutter": `${gutter}px`,
              }),
          ...layoutPageStyle(layout.page),
          ...(banner
            ? {
                "--profile-banner-image": banner,
              }
            : {}),
        } as CSSProperties
      }
    >
      <LayoutPage page={layout.page} images={data?.images}>
        {layout.sections.map((section, index) => (
          <CanvasSection
            key={section.id}
            section={section}
            index={index}
            total={layout.sections.length}
            device={device}
            preview={preview}
            selected={
              !selectedBlockId &&
              !selectedElementIds.length &&
              selectedSectionId === section.id
            }
            holdsSelection={selectedSectionId === section.id}
            selectedBlockId={
              selectedSectionId === section.id ? selectedBlockId : null
            }
            selectedElementIds={
              selectedSectionId === section.id ? selectedElementIds : EMPTY
            }
            draggingId={draggingId}
            dragActive={dragActive}
            startDrag={startDrag}
            elementDrag={elementDrag}
            elementDragActive={elementDragActive}
            canPaste={canPaste}
            grid={grid}
            lang={lang}
          />
        ))}
        {!preview && (
          <AddSection
            lang={lang}
            onAdd={actions.addSection}
            onAddCanvas={() => actions.addCanvas()}
          />
        )}
      </LayoutPage>
    </div>
  );
}

const EMPTY: readonly string[] = [];

function AddSection({
  lang,
  onAdd,
  onAddCanvas,
}: {
  lang: UiLang;
  onAdd: (spans: readonly number[]) => void;
  onAddCanvas: () => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <button
          type="button"
          data-ui
          data-add-section
          className={cn(
            "flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-12 border border-dashed border-line-strong bg-transparent text-12 font-semibold text-dim transition-colors duration-(--motion-quick) hover:border-brand/50 hover:bg-brand-wash hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
            UNZOOM,
          )}
        >
          <Plus size={16} aria-hidden />
          {tri(lang, "Adicionar seção", "Add section", "Añadir sección")}
        </button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side="top" sideOffset={8} className="w-64">
          <DropdownMenu.Label>
            {tri(
              lang,
              "Colunas da nova seção",
              "Columns of the new section",
              "Columnas de la nueva sección",
            )}
          </DropdownMenu.Label>
          <SectionTemplateItems
            lang={lang}
            onPick={onAdd}
            onAddCanvas={onAddCanvas}
          />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** A canvas's aspect drawn small: a box of that shape. */
export function AspectGlyph({
  aspect,
  className,
}: {
  aspect: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden
      className={cn("grid h-4 w-12 flex-none place-items-center", className)}
    >
      <span
        className="max-h-full max-w-full rounded-2 border-[1.5px] border-current opacity-70"
        style={{
          aspectRatio: `1 / ${aspect}`,
          width: aspect <= 1 ? "100%" : undefined,
          height: aspect > 1 ? "100%" : undefined,
        }}
      />
    </span>
  );
}

type SectionProps = {
  section: LayoutSectionModel;
  index: number;
  total: number;
  device: Device;
  preview: boolean;
  selected: boolean;
  holdsSelection: boolean;
  selectedBlockId: string | null;
  selectedElementIds: readonly string[];
  draggingId: string | null;
  dragActive: boolean;
  startDrag: StartDrag;
  elementDrag: ElementDrag;
  elementDragActive: boolean;
  canPaste: boolean;
  grid: boolean;
  lang: UiLang;
};

const CanvasSection = memo(function CanvasSection(props: SectionProps) {
  return props.section.kind === "canvas" ? (
    <ArtboardSection {...props} section={props.section} />
  ) : (
    <FlowSectionView {...props} section={props.section} />
  );
});

/**
 * A canvas section on the page: the artboard with its editor chrome in a
 * wrapper that holds the section's tab, as a flow section holds its own.
 */
function ArtboardSection({
  section,
  index,
  total,
  device,
  preview,
  selected,
  holdsSelection,
  selectedElementIds,
  elementDrag,
  elementDragActive,
  canPaste,
  grid,
  lang,
}: Omit<SectionProps, "section"> & { section: CanvasSectionModel }) {
  const actions = useStudioActions();
  const pressedBackground = useRef(false);
  if (preview)
    return (
      <CanvasArtboard
        section={section}
        index={index}
        device={device}
        preview
        selectedIds={EMPTY}
        dragActive={false}
        drag={elementDrag}
        canPaste={false}
        grid={false}
        lang={lang}
      />
    );
  const label = tri(
    lang,
    `Seção ${index + 1}`,
    `Section ${index + 1}`,
    `Sección ${index + 1}`,
  );
  return (
    <div
      data-section-id={section.id}
      data-canvas-wrapper
      className={cn(
        "relative outline-1 outline-offset-6 outline-transparent transition-[outline-color] duration-(--motion-quick)",
        // An element's rotate handle and toolbar can hang past the canvas's
        // bottom edge, where the next section's tab (z-5) would cover them.
        holdsSelection && "z-6 outline-dashed outline-line-strong",
        selected && "outline-2 outline-solid outline-brand-bright",
      )}
      // A press on the artboard's own background picks the section. Where
      // the press began is what counts: one on an element selects it and
      // draws its handles under the pointer, so the release lands on a
      // handle and the click on this wrapper, their common ancestor, which
      // must not then pick the section over the element.
      onPointerDownCapture={(event) => {
        pressedBackground.current = isArtboardBackground(
          event.target,
          event.currentTarget,
        );
      }}
      onClick={(event) => {
        if (
          pressedBackground.current &&
          isArtboardBackground(event.target, event.currentTarget)
        )
          actions.selectSection(section.id);
      }}
    >
      {(selected || !holdsSelection) && (
        <SectionTab
          sectionId={section.id}
          index={index}
          total={total}
          outside
          glyph={<AspectGlyph aspect={section.aspect} className="h-3 w-7" />}
          label={label}
          note={`${canvasLabel(lang, index)} ${aspectLabel(section.aspect)}${
            section.phone === "stack" && device === "mobile"
              ? tri(
                  lang,
                  ", empilhado no celular",
                  ", stacked on phones",
                  ", apilado en el móvil",
                )
              : ""
          }`}
          selected={selected}
          lang={lang}
        />
      )}
      <CanvasArtboard
        section={section}
        index={index}
        device={device}
        preview={false}
        selectedIds={selectedElementIds}
        dragActive={elementDragActive}
        drag={elementDrag}
        canPaste={canPaste}
        grid={grid}
        lang={lang}
      />
    </div>
  );
}

/** Whether a pointer event's target is a canvas section's own background. */
function isArtboardBackground(target: EventTarget, wrapper: EventTarget) {
  return (
    target === wrapper ||
    (target instanceof HTMLElement && target.hasAttribute("data-studio-canvas"))
  );
}

function FlowSectionView({
  section,
  index,
  total,
  device,
  preview,
  selected,
  holdsSelection,
  selectedBlockId,
  draggingId,
  dragActive,
  startDrag,
  lang,
}: Omit<SectionProps, "section"> & { section: FlowSection }) {
  const actions = useStudioActions();
  const data = useContext(CanvasDataContext);
  const [resize, setResize] = useState<{
    divider: number;
    delta: number;
  } | null>(null);
  const spans = section.columns.map((column) => column.span);
  const shownSpans = resize
    ? previewSpans(spans, resize.divider, resize.delta)
    : spans;
  const placements = resolveSectionGrid({
    tablet: section.tablet,
    stackOrder: section.stackOrder,
    columns: shownSpans.map((span) => ({ span })),
  });
  const stacked =
    section.columns.length > 1 && sectionStacksOn(section, device);
  const showDividers =
    !preview && device === "desktop" && section.columns.length > 1;
  const fullWidth = section.columns.length === 1;

  // The divider follows the pointer in whole twelfths, drawn live through
  // this section's state alone; the document changes once, on release.
  function startResize(event: PointerEvent<HTMLDivElement>, divider: number) {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.focus();
    handle.setPointerCapture(event.pointerId);
    const width =
      handle.closest("[data-section-id]")?.getBoundingClientRect().width ?? 0;
    const startX = event.clientX;
    let delta = 0;
    setResize({ divider, delta: 0 });
    const move = (moveEvent: globalThis.PointerEvent) => {
      const next = spanDelta(moveEvent.clientX - startX, width);
      if (next === delta) return;
      delta = next;
      setResize({ divider, delta });
    };
    const end = (commit: boolean) => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", cancel);
      handle.removeEventListener("keydown", escape);
      setResize(null);
      if (!commit) return;
      // What the preview showed, so the drop lands where the label said.
      const applied =
        previewSpans(spans, divider, delta)[divider] - spans[divider];
      if (applied !== 0) actions.resizeColumns(section.id, divider, applied);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const escape = (keyEvent: globalThis.KeyboardEvent) => {
      if (keyEvent.key !== "Escape") return;
      keyEvent.stopPropagation();
      end(false);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", cancel);
    handle.addEventListener("keydown", escape);
  }

  const sectionLabel = tri(
    lang,
    `Seção ${index + 1}`,
    `Section ${index + 1}`,
    `Sección ${index + 1}`,
  );
  // A press on the section's own background (its gaps, its padding) picks
  // the section, as its tab does.
  const pickSection = (event: MouseEvent<HTMLElement>) => {
    if (!preview && event.target === event.currentTarget)
      actions.selectSection(section.id);
  };

  return (
    <LayoutSection
      section={section}
      images={data?.images}
      data-section-id={section.id}
      aria-label={preview ? undefined : sectionLabel}
      onClick={pickSection}
      className={cn(
        !preview &&
          "relative outline-1 outline-offset-6 outline-transparent transition-[outline-color] duration-(--motion-quick)",
        !preview && holdsSelection && "outline-dashed outline-line-strong",
        !preview && selected && "outline-2 outline-solid outline-brand-bright",
      )}
    >
      {/* While one of its blocks is selected, the block's own bar holds the
          section's top edge and the dashed outline says which section it is;
          the tab steps aside rather than sit under or over that bar. */}
      {!preview && (selected || !holdsSelection) && (
        <SectionTab
          sectionId={section.id}
          index={index}
          total={total}
          glyph={<SpansGlyph spans={shownSpans} className="h-3 w-7" />}
          label={sectionLabel}
          note={
            stacked
              ? tri(
                  lang,
                  `empilhada no ${deviceName(lang, device).toLowerCase()}`,
                  `stacked on ${deviceName(lang, device).toLowerCase()}`,
                  `apilada en ${deviceName(lang, device).toLowerCase()}`,
                )
              : null
          }
          selected={selected}
          lang={lang}
        />
      )}
      {section.columns.map((column, columnIndex) => (
        <CanvasColumn
          key={column.id}
          column={column}
          columnIndex={columnIndex}
          section={section}
          sectionIndex={index}
          placement={placements[columnIndex]}
          fullWidth={fullWidth}
          device={device}
          preview={preview}
          outlined={holdsSelection || dragActive}
          stretch={dragActive}
          selectedBlockId={selectedBlockId}
          draggingId={draggingId}
          startDrag={startDrag}
          onPick={pickSection}
          lang={lang}
          divider={
            showDividers && columnIndex < section.columns.length - 1 ? (
              <ColumnDivider
                lang={lang}
                spans={shownSpans}
                divider={columnIndex}
                active={resize?.divider === columnIndex}
                onPointerDown={(event) => startResize(event, columnIndex)}
                onStep={(step) =>
                  actions.resizeColumns(section.id, columnIndex, step)
                }
              />
            ) : null
          }
        />
      ))}
    </LayoutSection>
  );
}

/**
 * A section's handle, on the end of its top edge: its name, a note (whether
 * it stacks on the device on screen; a canvas's shape), and its moves once
 * it is selected. It floats, so the sections keep the public page's spacing,
 * and it sits at the end, where its own actions are and away from the start
 * of the first block (a heading, the hover label of a block), which a
 * centred tab covered in a column split down the middle.
 */
function SectionTab({
  sectionId,
  index,
  total,
  outside = false,
  glyph,
  label,
  note,
  selected,
  lang,
}: {
  sectionId: string;
  index: number;
  total: number;
  /**
   * A canvas's: below the lg breakpoint it sits wholly above the canvas's
   * edge, where a phone's small artboard has no room to spare for it.
   */
  outside?: boolean;
  glyph: ReactNode;
  label: string;
  note: string | null;
  selected: boolean;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  return (
    <div
      className={cn(
        "absolute top-0 right-3 z-5 flex max-w-[calc(100%-24px)] -translate-y-1/2 items-center gap-0.5 rounded-full border bg-panel p-0.5 text-left shadow-[0_2px_10px_var(--shadow-soft)]",
        outside && "max-lg:-translate-y-[calc(100%+2px)]",
        UNZOOM,
        selected ? "border-brand/50" : "border-line",
      )}
    >
      <button
        type="button"
        data-ui
        data-motion="none"
        aria-pressed={selected}
        data-section-tab={sectionId}
        onClick={() => actions.selectSection(sectionId)}
        className="inline-flex min-h-6 min-w-0 cursor-pointer items-center gap-1.5 rounded-full px-2 text-10 font-semibold tracking-[0.04em] text-dim uppercase transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright aria-pressed:bg-brand-wash aria-pressed:text-brand-bright pointer-coarse:min-h-10"
      >
        {glyph}
        <span className="truncate">{label}</span>
      </button>
      {note && !selected && (
        <span className="hidden truncate pr-2 text-10 text-muted sm:inline">
          {note}
        </span>
      )}
      {selected && (
        <>
          <IconButton
            label={tri(lang, "Subir seção", "Move section up", "Subir sección")}
            disabled={index === 0}
            onClick={() => actions.stepSection(sectionId, -1)}
            className="size-6 rounded-full"
          >
            <ArrowUp size={13} aria-hidden />
          </IconButton>
          <IconButton
            label={tri(
              lang,
              "Descer seção",
              "Move section down",
              "Bajar sección",
            )}
            disabled={index === total - 1}
            onClick={() => actions.stepSection(sectionId, 1)}
            className="size-6 rounded-full"
          >
            <ArrowDown size={13} aria-hidden />
          </IconButton>
          <IconButton
            label={tri(
              lang,
              "Duplicar seção",
              "Duplicate section",
              "Duplicar sección",
            )}
            onClick={() => actions.duplicateSection(sectionId)}
            className="size-6 rounded-full"
          >
            <Copy size={12} aria-hidden />
          </IconButton>
          <IconButton
            label={tri(
              lang,
              "Remover seção",
              "Remove section",
              "Quitar sección",
            )}
            tone="danger"
            onClick={() => actions.removeSection(sectionId)}
            className="size-6 rounded-full"
          >
            <Trash2 size={13} aria-hidden />
          </IconButton>
        </>
      )}
    </div>
  );
}

function ColumnDivider({
  lang,
  spans,
  divider,
  active,
  onPointerDown,
  onStep,
}: {
  lang: UiLang;
  spans: readonly number[];
  divider: number;
  active: boolean;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onStep: (step: number) => void;
}) {
  const left = spans[divider];
  const right = spans[divider + 1];
  const text = spansText(lang, [left, right]);
  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={tri(
        lang,
        `Largura das colunas ${divider + 1} e ${divider + 2}`,
        `Width of columns ${divider + 1} and ${divider + 2}`,
        `Ancho de las columnas ${divider + 1} y ${divider + 2}`,
      )}
      aria-valuenow={left}
      aria-valuemin={MIN_COLUMN_SPAN}
      aria-valuemax={left + right - MIN_COLUMN_SPAN}
      aria-valuetext={text}
      data-active={active || undefined}
      onPointerDown={onPointerDown}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
        const step = dividerStep(event);
        if (step === null) return;
        event.preventDefault();
        onStep(step);
      }}
      // Placed in the page's units (the middle of the gap), but as wide to
      // the pointer as at full size, however far the frame is zoomed out.
      className="group/divider absolute top-0 right-[calc(var(--layout-gap)/-2)] bottom-0 z-2 flex w-[calc(1rem*var(--studio-unzoom,1))] translate-x-1/2 cursor-col-resize touch-none items-center justify-center outline-none"
    >
      <span
        aria-hidden
        className="h-full w-0.5 rounded-full bg-line-strong/70 transition-colors duration-(--motion-quick) group-hover/divider:bg-brand-bright group-focus-visible/divider:bg-brand-bright group-data-active/divider:bg-brand-bright"
      />
      <span
        aria-hidden
        className={cn(
          "absolute top-1/2 grid h-8 w-3 -translate-y-1/2 place-items-center rounded-full border border-line-strong bg-overlay shadow-[0_2px_8px_var(--shadow-soft)] group-hover/divider:border-brand-bright group-focus-visible/divider:border-brand-bright group-data-active/divider:border-brand-bright",
          UNZOOM,
        )}
      >
        <GripVertical size={10} className="text-muted" />
      </span>
      <span
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-2 hidden rounded-6 bg-brand px-1.5 py-0.5 text-10 font-semibold whitespace-nowrap text-white tabular-nums group-focus-visible/divider:block group-data-active/divider:block",
          UNZOOM,
        )}
      >
        {left} / {right}
      </span>
    </div>
  );
}

const CanvasColumn = memo(function CanvasColumn({
  column,
  columnIndex,
  section,
  sectionIndex,
  placement,
  fullWidth,
  device,
  preview,
  outlined,
  stretch,
  selectedBlockId,
  draggingId,
  startDrag,
  onPick,
  lang,
  divider,
}: {
  column: LayoutColumnModel;
  columnIndex: number;
  section: FlowSection;
  sectionIndex: number;
  placement: ColumnPlacement;
  fullWidth: boolean;
  device: Device;
  preview: boolean;
  outlined: boolean;
  /** While dragging the column reaches the section's foot, so all of it takes a drop. */
  stretch: boolean;
  selectedBlockId: string | null;
  draggingId: string | null;
  startDrag: StartDrag;
  onPick: (event: MouseEvent<HTMLElement>) => void;
  lang: UiLang;
  divider: ReactNode;
}) {
  const actions = useStudioActions();
  return (
    <LayoutColumn
      section={section}
      placement={placement}
      data-drop-column={preview ? undefined : column.id}
      onClick={onPick}
      className={cn(
        !preview &&
          "relative outline-1 outline-offset-2 outline-transparent transition-[outline-color] duration-(--motion-quick)",
        !preview && outlined && "outline-dashed outline-line",
        stretch && "self-stretch",
      )}
    >
      {column.blocks.map((block, index) => (
        <CanvasBlock
          key={block.id}
          block={block}
          index={index}
          count={column.blocks.length}
          sectionIndex={sectionIndex}
          columnIndex={columnIndex}
          fullWidth={fullWidth}
          // The renderer's `blockPlacement`, without the whole document.
          pageBanner={
            fullWidth &&
            sectionIndex === 0 &&
            index === 0 &&
            section.surface === "none" &&
            block.type === "identity"
          }
          device={device}
          preview={preview}
          selected={block.id === selectedBlockId}
          dragged={block.id === draggingId}
          startDrag={startDrag}
          lang={lang}
        />
      ))}
      {!preview && !column.blocks.length && (
        // Editor-only, so it takes its real size even in a zoomed frame.
        <div
          className={cn(
            "flex min-h-28 flex-col items-center justify-center gap-2 rounded-10 border border-dashed border-line-strong p-4 text-center",
            UNZOOM,
          )}
        >
          <span className="text-12 text-muted">
            {tri(
              lang,
              "Solte um bloco aqui",
              "Drop a block here",
              "Suelta un bloque aquí",
            )}
          </span>
          <button
            type="button"
            data-ui
            onClick={() => actions.insertInto(column.id)}
            className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-8 border border-line bg-panel px-3 text-11 font-semibold text-fg transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-11"
          >
            <Plus size={14} aria-hidden />
            {tri(lang, "Adicionar bloco", "Add block", "Añadir bloque")}
          </button>
        </div>
      )}
      {divider}
    </LayoutColumn>
  );
});

const CanvasBlock = memo(function CanvasBlock({
  block,
  index,
  count,
  sectionIndex,
  columnIndex,
  fullWidth,
  pageBanner,
  device,
  preview,
  selected,
  dragged,
  startDrag,
  lang,
}: {
  block: ProfileBlock;
  index: number;
  count: number;
  sectionIndex: number;
  columnIndex: number;
  fullWidth: boolean;
  pageBanner: boolean;
  device: Device;
  preview: boolean;
  selected: boolean;
  dragged: boolean;
  startDrag: StartDrag;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const data = useContext(CanvasDataContext);
  const state = useCanvasBlockData(block);
  const placement = useMemo(
    () => ({ fullWidth, pageBanner }),
    [fullWidth, pageBanner],
  );
  const body = (
    <CanvasBlockBody
      block={block}
      state={state}
      placement={placement}
      preview={preview}
      lang={lang}
    />
  );

  if (preview) {
    // What a visitor on this device gets: a block hidden here, or with
    // nothing to show, is not on the page at all.
    if (!block.visibility[device]) return null;
    if (state.status === "ready" && state.data === null) return null;
    return (
      <LayoutBlockFrame
        block={block}
        images={data?.images}
        data-block-id={block.id}
      >
        <div inert className="min-w-0">
          {body}
        </div>
      </LayoutBlockFrame>
    );
  }

  const label = blockLabel(lang, block);
  const hiddenHere = !block.visibility[device];
  const hiddenAll = hiddenEverywhere(block);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    const command = blockCommand(event);
    if (!command) return;
    event.preventDefault();
    if (command === "select") actions.selectBlock(block.id);
    else if (command === "move-up") actions.stepBlock(block.id, -1);
    else if (command === "move-down") actions.stepBlock(block.id, 1);
    else if (command === "remove") actions.removeBlock(block.id);
    else actions.selectPage();
  }

  return (
    <LayoutBlockFrame
      // Shown on every device while editing: a block hidden on the device on
      // screen is dimmed and marked rather than gone.
      block={{ ...block, visibility: ALL_DEVICES }}
      images={data?.images}
      data-block-id={block.id}
      data-selected={selected || undefined}
      role="group"
      tabIndex={0}
      aria-label={tri(
        lang,
        `${label}, bloco ${index + 1} de ${count}, seção ${sectionIndex + 1}, coluna ${columnIndex + 1}`,
        `${label}, block ${index + 1} of ${count}, section ${sectionIndex + 1}, column ${columnIndex + 1}`,
        `${label}, bloque ${index + 1} de ${count}, sección ${sectionIndex + 1}, columna ${columnIndex + 1}`,
      )}
      aria-describedby={BLOCK_HINT_ID}
      aria-current={selected || undefined}
      onClick={(event) => {
        event.stopPropagation();
        actions.selectBlock(block.id);
      }}
      onKeyDown={onKeyDown}
      className={cn(
        "group/block relative outline-1 outline-offset-4 outline-transparent transition-[outline-color,opacity] duration-(--motion-quick)",
        // Room above for the selected block's bar, which keeps its real size
        // in a zoomed frame, so scrolling to a block that moved shows it.
        "scroll-mt-[calc(2.75rem*var(--studio-unzoom,1))] pointer-coarse:scroll-mt-[calc(3.75rem*var(--studio-unzoom,1))]",
        "hover:z-4 hover:outline-line-strong focus-visible:z-4 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright",
        selected &&
          "z-4 outline-2 outline-brand-bright hover:outline-brand-bright",
        dragged && "opacity-35",
      )}
    >
      {/* The page's content, inert while editing: nothing in it navigates,
          plays or takes the focus. A failed read keeps its retry button. */}
      <div
        inert={state.status !== "error"}
        className={cn(
          "min-w-0 transition-opacity duration-(--motion-quick)",
          hiddenHere && "opacity-40",
        )}
      >
        {body}
      </div>
      {hiddenHere && (
        <span
          className={cn(
            "pointer-events-none absolute top-2 left-2 z-1 inline-flex items-center gap-1 rounded-6 border border-line bg-overlay px-1.5 py-0.5 text-10 font-semibold text-dim shadow-[0_2px_8px_var(--shadow-soft)]",
            UNZOOM,
          )}
        >
          <EyeOff size={11} aria-hidden />
          {hiddenAll
            ? tri(lang, "Oculto", "Hidden", "Oculto")
            : tri(
                lang,
                `Oculto no ${deviceName(lang, device).toLowerCase()}`,
                `Hidden on ${deviceName(lang, device).toLowerCase()}`,
                `Oculto en ${deviceName(lang, device).toLowerCase()}`,
              )}
        </span>
      )}
      {selected ? (
        <SelectedBar
          block={block}
          label={label}
          hidden={hiddenAll}
          startDrag={startDrag}
          lang={lang}
        />
      ) : (
        <HoverChip
          block={block}
          label={label}
          startDrag={startDrag}
          lang={lang}
        />
      )}
    </LayoutBlockFrame>
  );
});

function DragHandle({
  block,
  label,
  startDrag,
  lang,
  className,
}: {
  block: ProfileBlock;
  label: string;
  startDrag: StartDrag;
  lang: UiLang;
  className?: string;
}) {
  const actions = useStudioActions();
  return (
    <Tooltip
      label={tri(
        lang,
        "Arraste para mover (no teclado: Alt + setas)",
        "Drag to move (keyboard: Alt + arrows)",
        "Arrastra para mover (teclado: Alt + flechas)",
      )}
    >
      <button
        type="button"
        data-ui
        data-motion="none"
        tabIndex={-1}
        aria-label={tri(
          lang,
          `Arrastar ${label}`,
          `Drag ${label}`,
          `Arrastrar ${label}`,
        )}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          actions.selectBlock(block.id);
          startDrag(
            { kind: "block", id: block.id, label },
            event.clientX,
            event.clientY,
          );
        }}
        onClick={(event) => event.stopPropagation()}
        // Only the handle starts a drag, and it takes no touch gestures, so a
        // finger anywhere else on the canvas still scrolls it.
        className={cn(
          "grid size-6 flex-none cursor-grab touch-none place-items-center rounded-6 active:cursor-grabbing pointer-coarse:size-11",
          className,
        )}
      >
        <GripVertical size={14} aria-hidden />
      </button>
    </Tooltip>
  );
}

/**
 * The name above a block while the pointer is on it (or the keyboard), with
 * its handle, so a block can be dragged without selecting it first. A finger
 * has no hover: on a touch screen a tap selects, and the handle comes with
 * the selection.
 */
function HoverChip({
  block,
  label,
  startDrag,
  lang,
}: {
  block: ProfileBlock;
  label: string;
  startDrag: StartDrag;
  lang: UiLang;
}) {
  const Icon = BLOCK_ICONS[block.type];
  return (
    // The transparent foot bridges the gap to the block, so moving onto the
    // handle never leaves the block's hover.
    <div
      className={cn(
        "absolute bottom-full left-0 hidden max-w-full pb-1.5 text-left group-hover/block:flex group-focus-visible/block:flex pointer-coarse:hidden!",
        UNZOOM,
      )}
    >
      <span className="flex h-6 min-w-0 items-center gap-1 rounded-7 border border-line-strong bg-overlay pr-2 text-10 font-semibold text-dim shadow-[0_2px_8px_var(--shadow-soft)]">
        <DragHandle
          block={block}
          label={label}
          startDrag={startDrag}
          lang={lang}
          className="text-muted hover:text-fg"
        />
        <Icon size={12} aria-hidden className="flex-none" />
        <span className="min-w-0 truncate">{label}</span>
      </span>
    </div>
  );
}

/**
 * Above the selected block: its handle and name on the left, its actions on
 * the right. The name gives way first; on a touch screen every action is a
 * 44px target, and in a column too narrow for all of them they wrap onto a
 * second row rather than leave the block.
 */
function SelectedBar({
  block,
  label,
  hidden,
  startDrag,
  lang,
}: {
  block: ProfileBlock;
  label: string;
  hidden: boolean;
  startDrag: StartDrag;
  lang: UiLang;
}) {
  const Icon = BLOCK_ICONS[block.type];
  return (
    <div
      className={cn(
        "pointer-events-none absolute inset-x-0 bottom-full z-1 mb-1.5 flex flex-wrap items-end justify-between gap-1 text-left",
        UNZOOM,
      )}
      onClick={(event) => event.stopPropagation()}
    >
      {/* Sized from nothing, so the name truncates before the actions wrap. */}
      <span className="flex min-w-11 flex-1 basis-0">
        <span className="pointer-events-auto flex h-7 max-w-full min-w-0 items-center gap-1 rounded-8 bg-brand pr-2 text-11 font-semibold text-white shadow-[0_4px_14px_var(--shadow-soft)] pointer-coarse:h-11 pointer-coarse:pr-0">
          <DragHandle
            block={block}
            label={label}
            startDrag={startDrag}
            lang={lang}
            className="size-7 text-white/80 hover:text-white"
          />
          <Icon
            size={12}
            aria-hidden
            className="flex-none pointer-coarse:hidden"
          />
          <span className="min-w-0 truncate pointer-coarse:hidden">
            {label}
          </span>
        </span>
      </span>
      <BlockToolbar
        block={block}
        label={label}
        required={BLOCKS[block.type].required}
        hidden={hidden}
        lang={lang}
      />
    </div>
  );
}

function BlockToolbar({
  block,
  label,
  required,
  hidden,
  lang,
}: {
  block: ProfileBlock;
  label: string;
  required: boolean;
  hidden: boolean;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const button = "size-7 rounded-7";
  return (
    <span
      role="group"
      aria-label={tri(
        lang,
        `Ações de ${label}`,
        `${label} actions`,
        `Acciones de ${label}`,
      )}
      className="pointer-events-auto flex flex-none items-center gap-0.5 rounded-9 border border-control bg-overlay p-0.5 shadow-[0_4px_14px_var(--shadow-soft)] pointer-coarse:gap-0"
    >
      <IconButton
        label={tri(lang, "Mover para cima", "Move up", "Mover arriba")}
        onClick={() => actions.stepBlock(block.id, -1)}
        className={button}
      >
        <ArrowUp size={15} aria-hidden />
      </IconButton>
      <IconButton
        label={tri(lang, "Mover para baixo", "Move down", "Mover abajo")}
        onClick={() => actions.stepBlock(block.id, 1)}
        className={button}
      >
        <ArrowDown size={15} aria-hidden />
      </IconButton>
      <MoveToMenu blockId={block.id} lang={lang} />
      <IconButton
        label={tri(lang, "Duplicar", "Duplicate", "Duplicar")}
        onClick={() => actions.duplicateBlock(block.id)}
        className={button}
      >
        <Copy size={14} aria-hidden />
      </IconButton>
      {!required && (
        <IconButton
          label={
            hidden
              ? tri(lang, "Mostrar", "Show", "Mostrar")
              : tri(lang, "Ocultar", "Hide", "Ocultar")
          }
          onClick={() => actions.toggleHidden(block.id)}
          className={button}
        >
          {hidden ? (
            <Eye size={15} aria-hidden />
          ) : (
            <EyeOff size={15} aria-hidden />
          )}
        </IconButton>
      )}
      {!required && (
        <IconButton
          label={uiText(lang).remove}
          tone="danger"
          onClick={() => actions.removeBlock(block.id)}
          className={button}
        >
          <Trash2 size={15} aria-hidden />
        </IconButton>
      )}
    </span>
  );
}
