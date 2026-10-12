"use client";

import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ChevronDown,
  ChevronUp,
  Copy,
  EyeOff,
  GripVertical,
  Image as ImageIcon,
  Lock,
  LockOpen,
  RotateCw,
  Trash2,
  Type,
} from "lucide-react";
import {
  memo,
  useContext,
  useMemo,
  useRef,
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { ElementSkeleton } from "@/features/profile/components/layout/block-skeletons";
import {
  ImageElement,
  ShapeElement,
  TextElement,
} from "@/features/profile/components/layout/canvas-elements";
import {
  CanvasElementFrame,
  EMBEDDED_PLACEMENT,
  LayoutBlockFrame,
  LayoutCanvas,
  canvasElementClass,
  canvasElementStyle,
} from "@/features/profile/components/layout/layout-grid";
import {
  elementIsEmpty,
  type ResolvedImage,
} from "@/features/profile/layout/block-data";
import type {
  CanvasElement,
  CanvasSection,
  ElementOf,
} from "@/features/profile/layout/layout-blocks";
import {
  ALL_DEVICES,
  type Device,
} from "@/features/profile/layout/profile-layout";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { BLOCK_ICONS } from "./block-icons";
import { CanvasBlockBody } from "./canvas-block-body";
import {
  CanvasDataContext,
  useCanvasBlockData,
  useCanvasElementData,
} from "./canvas-data";
import {
  RESIZE_HANDLES,
  pointInCanvas,
  rotatedBounds,
  selectionBounds,
  type ResizeHandle,
} from "./element-geometry";
import { elementMenuText } from "./studio-chrome-text";
import { IconButton } from "./studio-controls";
import { useStudioActions, type StudioActions } from "./studio-context";
import { elementLabel } from "./studio-element-text";
import type { Alignment } from "./studio-geometry";
import { ElementContextMenu } from "./studio-menus";
import { deviceName } from "./studio-text";
import type { DragStart, useElementDrag } from "./use-element-drag";

/**
 * A canvas as the owner is arranging it: the renderer's own artboard and
 * element frames, with the editor's chrome floating over them in a layer of
 * its own, outside the artboard's clipping: a box on every selected element
 * (eight resize handles and a rotate handle on a single one), the guide
 * lines a snap draws, the marquee, the grid when it is on, and a toolbar
 * above the selection (the rotate handle hangs below its element, so the
 * two never meet). The handles and the toolbar keep their real size
 * however far the device frame is zoomed out.
 *
 * While editing the artboard is always the artboard, whatever the phone
 * mode: the stacked column is what the preview shows. Elements hidden on the
 * device on screen are dimmed and marked rather than gone, and locked ones
 * wear a lock and refuse the pointer.
 */

export const ELEMENT_HINT_ID = "studio-element-hint";

const UNZOOM = "[zoom:var(--studio-unzoom,1)]";

/**
 * Where the pointer last was over a canvas, in canvas units, so a paste
 * lands under it. Written on every move, read on demand; no React in
 * between.
 */
export const lastCanvasPointer: {
  current: { sectionId: string; x: number; y: number } | null;
} = { current: null };

export type ElementDrag = Pick<
  ReturnType<typeof useElementDrag>,
  "startMove" | "startResize" | "startRotate" | "startMarquee"
>;

/**
 * Where each handle sits on the box. To a finger a side handle steps aside
 * on a box too small to hold it between the corners (each takes 40px), so
 * the corners alone resize a small element instead of eight handles
 * covering it: the box is a size container (`el`) for this.
 */
const HANDLE_PLACE: Record<ResizeHandle, string> = {
  nw: "top-0 left-0",
  n: "top-0 left-1/2 pointer-coarse:@max-[6rem]/el:hidden",
  ne: "top-0 left-full",
  e: "top-1/2 left-full pointer-coarse:[@container_el_(height_<_6rem)]:hidden",
  se: "top-full left-full",
  s: "top-full left-1/2 pointer-coarse:@max-[6rem]/el:hidden",
  sw: "top-full left-0",
  w: "top-1/2 left-0 pointer-coarse:[@container_el_(height_<_6rem)]:hidden",
};

const HANDLE_CURSOR: Record<ResizeHandle, string> = {
  nw: "cursor-nwse-resize",
  n: "cursor-ns-resize",
  ne: "cursor-nesw-resize",
  e: "cursor-ew-resize",
  se: "cursor-nwse-resize",
  s: "cursor-ns-resize",
  sw: "cursor-nesw-resize",
  w: "cursor-ew-resize",
};

const percent = (fraction: number) =>
  `${Math.round(fraction * 100000) / 1000}%`;

function dragStart(event: PointerEvent): DragStart {
  return {
    clientX: event.clientX,
    clientY: event.clientY,
    shiftKey: event.shiftKey,
    altKey: event.altKey,
  };
}

function hasFiles(event: DragEvent) {
  return Array.from(event.dataTransfer?.types ?? []).includes("Files");
}

/** The artboard a piece of chrome belongs to: the sibling its wrapper holds. */
function canvasOf(node: HTMLElement) {
  return (
    node
      .closest("[data-canvas-wrapper]")
      ?.querySelector<HTMLElement>("[data-studio-canvas]") ?? null
  );
}

/** The element menu's callbacks for a set of elements, shared by both of its triggers. */
function menuFor(
  actions: StudioActions,
  sectionId: string,
  chosen: readonly CanvasElement[],
  canPaste: boolean,
  lang: UiLang,
) {
  const ids = chosen.map((element) => element.id);
  const first = chosen[0];
  const locked = chosen.length > 0 && chosen.every((element) => element.locked);
  const opacities = new Set(chosen.map((element) => element.opacity));
  return {
    lang,
    locked,
    canPaste,
    count: chosen.length,
    opacity: opacities.size === 1 ? first?.opacity : undefined,
    onDuplicate: () => actions.duplicateElements(ids),
    onCopy: () => actions.copyElements(ids),
    onCut: () => actions.cutElements(ids),
    onPaste: () => actions.pasteElements(sectionId),
    onLock: (next: boolean) => actions.setElementsLocked(ids, next),
    onBringToFront: () => first && actions.reorderElement(first.id, "front"),
    onBringForward: () => first && actions.reorderElement(first.id, "forward"),
    onSendBackward: () => first && actions.reorderElement(first.id, "backward"),
    onSendToBack: () => first && actions.reorderElement(first.id, "back"),
    onOpacity: (value: number) => {
      for (const id of ids) actions.setElementOpacity(id, value);
    },
    onDelete: () => actions.removeElements(ids),
  };
}

export function CanvasArtboard({
  section,
  index,
  device,
  preview,
  selectedIds,
  dragActive,
  drag,
  canPaste,
  grid,
  lang,
}: {
  section: CanvasSection;
  index: number;
  device: Device;
  preview: boolean;
  /** The selected elements of this canvas, in the order they were picked. */
  selectedIds: readonly string[];
  dragActive: boolean;
  drag: ElementDrag;
  /** Something was copied, so the menus offer "Paste". */
  canPaste: boolean;
  /** The grid overlay is on. */
  grid: boolean;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  // The canvas's own background image, resolved with the rest of the
  // document's backgrounds, so it is drawn (and its dim can set the tone)
  // here as on the public page.
  const images = useContext(CanvasDataContext)?.images;
  const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
  const label = tri(
    lang,
    `Canvas ${index + 1}`,
    `Canvas ${index + 1}`,
    `Lienzo ${index + 1}`,
  );

  if (preview)
    return (
      <LayoutCanvas
        section={section}
        images={images}
        data-section-id={section.id}
      >
        {section.elements.map((element) =>
          element.type === "block" ? (
            <PreviewBlockElement
              key={element.id}
              element={element}
              section={section}
              device={device}
              lang={lang}
            />
          ) : (
            <PreviewElement
              key={element.id}
              element={element}
              section={section}
              device={device}
              lang={lang}
            />
          ),
        )}
      </LayoutCanvas>
    );

  /** A press on empty canvas: a marquee with a mouse or a pen; a tap picks the section. */
  const pressCanvas = (event: PointerEvent<HTMLElement>) => {
    if (event.button !== 0 || event.target !== event.currentTarget) return;
    if (event.pointerType === "touch") return;
    event.preventDefault();
    drag.startMarquee(dragStart(event), event.currentTarget, section);
  };
  const trackPointer = (event: PointerEvent<HTMLElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const at = pointInCanvas(event.clientX, event.clientY, rect);
    lastCanvasPointer.current = { sectionId: section.id, x: at.x, y: at.y };
  };
  const drop = (event: DragEvent<HTMLElement>) => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    const files = Array.from(event.dataTransfer.files).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (!files.length) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const at = pointInCanvas(event.clientX, event.clientY, rect);
    actions.dropFiles(files, section.id, at);
  };

  return (
    <>
      <LayoutCanvas
        section={{ ...section, phone: "scale" }}
        images={images}
        data-section-id={section.id}
        data-studio-canvas={section.id}
        aria-label={label}
        data-dragging={dragActive || undefined}
        onPointerDown={pressCanvas}
        onPointerMove={trackPointer}
        onPointerLeave={() => {
          if (lastCanvasPointer.current?.sectionId === section.id)
            lastCanvasPointer.current = null;
        }}
        onDragOver={(event) => {
          if (!hasFiles(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "copy";
        }}
        onDrop={drop}
        className={cn(
          "outline-1 outline-line-strong/60 outline-dashed",
          !section.background && "bg-inset/40",
        )}
      >
        {section.elements.map((element, order) => (
          <EditableElement
            key={element.id}
            element={element}
            order={order}
            count={section.elements.length}
            section={section}
            device={device}
            selected={selected.has(element.id)}
            selectedIds={selectedIds}
            drag={drag}
            canPaste={canPaste}
            lang={lang}
          />
        ))}
        {!section.elements.length && (
          <div
            className={cn(
              "pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1 p-4 text-center",
              UNZOOM,
            )}
          >
            <span className="text-12 font-semibold text-dim">
              {tri(lang, "Canvas vazio", "Empty canvas", "Lienzo vacío")}
            </span>
            <span className="max-w-80 text-11 text-muted">
              {tri(
                lang,
                "Adicione imagens, textos e formas pelo painel Adicionar, ou solte uma imagem aqui.",
                "Add images, text and shapes from the Add panel, or drop an image here.",
                "Añade imágenes, textos y formas desde el panel Añadir, o suelta una imagen aquí.",
              )}
            </span>
          </div>
        )}
      </LayoutCanvas>
      <div
        data-canvas-chrome
        aria-hidden
        className="pointer-events-none absolute inset-0 z-3"
      >
        {grid && (
          <span
            data-canvas-grid
            className="absolute inset-0 rounded-12 bg-[linear-gradient(to_right,var(--color-line)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-line)_1px,transparent_1px)] opacity-70"
            // Square cells a twentieth of the width wide: the height's share
            // depends on the canvas's aspect, so it is written here.
            style={{ backgroundSize: `5% ${5 / section.aspect}%` }}
          />
        )}
        {section.elements.map((element) => (
          <ChromeBox
            key={element.id}
            element={element}
            selected={selected.has(element.id)}
            alone={selected.size === 1 && selected.has(element.id)}
            section={section}
            drag={drag}
            lang={lang}
          />
        ))}
        <span
          data-snap-guide="x"
          className="absolute top-0 bottom-0 hidden w-px bg-brand-bright"
        />
        <span
          data-snap-guide="y"
          className="absolute right-0 left-0 hidden h-px bg-brand-bright"
        />
        <span
          data-marquee
          className="absolute hidden rounded-2 border border-brand-bright bg-brand-wash/40"
        />
      </div>
      {selectedIds.length > 0 && !dragActive && (
        <SelectionToolbar
          section={section}
          selectedIds={selectedIds}
          drag={drag}
          canPaste={canPaste}
          lang={lang}
        />
      )}
    </>
  );
}

/** An element as a visitor on this device gets it, inert. */
function PreviewElement({
  element,
  section,
  device,
  lang,
}: {
  element: Exclude<CanvasElement, { type: "block" }>;
  section: CanvasSection;
  device: Device;
  lang: UiLang;
}) {
  const state = useCanvasElementData(element);
  if (elementIsEmpty(element) || !element.visibility[device]) return null;
  if (state.status !== "ready" || state.data === null) return null;
  return (
    <CanvasElementFrame
      element={element}
      aspect={section.aspect}
      phone={section.phone}
      aria-hidden={element.type === "shape" || undefined}
    >
      <div inert className="size-full">
        {element.type === "image" ? (
          <ImageElement
            element={element}
            data={state.data as ResolvedImage}
            lang={lang}
          />
        ) : element.type === "text" ? (
          <TextElement element={element} data={state.data as string} />
        ) : (
          <ShapeElement element={element} />
        )}
      </div>
    </CanvasElementFrame>
  );
}

/** A block element in the preview: its block as a visitor gets it, or nothing when empty. */
function PreviewBlockElement({
  element,
  section,
  device,
  lang,
}: {
  element: ElementOf<"block">;
  section: CanvasSection;
  device: Device;
  lang: UiLang;
}) {
  const block = element.config.block;
  const state = useCanvasBlockData(block);
  const context = useContext(CanvasDataContext);
  if (!element.visibility[device]) return null;
  if (state.status === "ready" && state.data === null) return null;
  return (
    <CanvasElementFrame
      element={element}
      aspect={section.aspect}
      phone={section.phone}
    >
      <LayoutBlockFrame
        block={block}
        images={context?.images}
        data-block-id={block.id}
        className="h-full overflow-hidden"
      >
        <div inert className="min-w-0">
          <CanvasBlockBody
            block={block}
            state={state}
            placement={EMBEDDED_PLACEMENT}
            preview
            lang={lang}
          />
        </div>
      </LayoutBlockFrame>
    </CanvasElementFrame>
  );
}

const EditableElement = memo(function EditableElement({
  element,
  order,
  count,
  section,
  device,
  selected,
  selectedIds,
  drag,
  canPaste,
  lang,
}: {
  element: CanvasElement;
  order: number;
  count: number;
  section: CanvasSection;
  device: Device;
  selected: boolean;
  selectedIds: readonly string[];
  drag: ElementDrag;
  canPaste: boolean;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const label = elementLabel(lang, element);
  const hiddenHere = !element.visibility[device];
  // A mouse or pen press selects on the way down; the click after it is
  // that press's, not a second toggle of a Shift selection.
  const pressed = useRef(false);

  /** Selects as a click would, and says which ids a drag then moves. */
  const pick = (extend: boolean) => {
    if (selected && !extend) return selectedIds;
    actions.selectElement(element.id, extend);
    if (!extend) return [element.id];
    return selected
      ? selectedIds.filter((id) => id !== element.id)
      : [...selectedIds, element.id];
  };

  const press = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    // A finger selects on tap and drags only from the selection's grip, so
    // it never takes over scrolling.
    if (event.pointerType === "touch") return;
    pressed.current = true;
    const ids = pick(event.shiftKey);
    // The keys that follow (arrows, Delete, copy) are this element's.
    event.currentTarget.focus({ preventScroll: true });
    if (element.locked || event.shiftKey) return;
    const canvas = event.currentTarget.parentElement;
    if (!canvas) return;
    event.preventDefault();
    drag.startMove(dragStart(event), canvas, section, ids, element.id);
  };

  // The menu acts on the selection when this element is in it, on this
  // element alone otherwise (a right-click selects it first).
  const chosen = selected
    ? section.elements.filter((one) => selectedIds.includes(one.id))
    : [element];

  return (
    <ElementContextMenu
      {...menuFor(actions, section.id, chosen, canPaste, lang)}
    >
      <CanvasElementFrame
        // Shown on every device while editing: hidden here is dimmed, not gone.
        element={{ ...element, visibility: ALL_DEVICES }}
        aspect={section.aspect}
        phone="scale"
        data-element-id={element.id}
        data-element-type={element.type}
        data-selected={selected || undefined}
        role="group"
        tabIndex={0}
        aria-label={tri(
          lang,
          `${label}, camada ${order + 1} de ${count}${element.locked ? ", bloqueado" : ""}`,
          `${label}, layer ${order + 1} of ${count}${element.locked ? ", locked" : ""}`,
          `${label}, capa ${order + 1} de ${count}${element.locked ? ", bloqueado" : ""}`,
        )}
        aria-describedby={ELEMENT_HINT_ID}
        aria-current={selected || undefined}
        onPointerDown={press}
        onClick={(event: MouseEvent<HTMLDivElement>) => {
          event.stopPropagation();
          // A tap selects here; a mouse press did already, on the way down.
          if (pressed.current) pressed.current = false;
          else pick(event.shiftKey);
        }}
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          if (event.target !== event.currentTarget) return;
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          pick(event.shiftKey);
        }}
        onContextMenu={() => {
          if (!selected) actions.selectElement(element.id);
        }}
        onDoubleClick={(event: MouseEvent<HTMLDivElement>) => {
          event.stopPropagation();
          actions.showProperties();
        }}
        className={cn(
          "group/element outline-1 outline-transparent transition-[outline-color] duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-brand-bright",
          !selected && "hover:outline-line-strong",
          element.locked ? "cursor-default" : "cursor-move",
          "scroll-mt-[calc(3rem*var(--studio-unzoom,1))]",
        )}
      >
        <div
          inert
          className={cn(
            "size-full transition-opacity duration-(--motion-quick)",
            hiddenHere && "opacity-40",
          )}
        >
          <EditableBody element={element} lang={lang} />
        </div>
        {(hiddenHere || element.locked) && (
          <span
            className={cn(
              "pointer-events-none absolute top-1 left-1 z-1 inline-flex items-center gap-1 rounded-6 border border-line bg-overlay px-1.5 py-0.5 text-10 font-semibold text-dim shadow-[0_2px_8px_var(--shadow-soft)]",
              UNZOOM,
            )}
          >
            {element.locked && <Lock size={11} aria-hidden />}
            {hiddenHere && <EyeOff size={11} aria-hidden />}
            {hiddenHere &&
              tri(
                lang,
                `Oculto no ${deviceName(lang, device).toLowerCase()}`,
                `Hidden on ${deviceName(lang, device).toLowerCase()}`,
                `Oculto en ${deviceName(lang, device).toLowerCase()}`,
              )}
          </span>
        )}
      </CanvasElementFrame>
    </ElementContextMenu>
  );
});

/** The element's content while editing, with the editor's own placeholders. */
function EditableBody({
  element,
  lang,
}: {
  element: CanvasElement;
  lang: UiLang;
}) {
  switch (element.type) {
    case "block":
      return <EmbeddedBlockBody element={element} lang={lang} />;
    case "shape":
      return <ShapeElement element={element} />;
    case "text":
      return element.config.text.trim() ? (
        <TextElement element={element} data={element.config.text} />
      ) : (
        <Placeholder
          icon={<Type size={16} aria-hidden />}
          text={tri(
            lang,
            "Escreva o texto nas propriedades.",
            "Write the text in the properties.",
            "Escribe el texto en las propiedades.",
          )}
        />
      );
    case "image":
      return <ImageElementBody element={element} lang={lang} />;
  }
}

function ImageElementBody({
  element,
  lang,
}: {
  element: ElementOf<"image">;
  lang: UiLang;
}) {
  const state = useCanvasElementData(element);
  if (!element.config.source)
    return (
      <Placeholder
        icon={<ImageIcon size={16} aria-hidden />}
        text={tri(
          lang,
          "Escolha uma imagem nas propriedades, ou solte uma aqui.",
          "Pick an image in the properties, or drop one here.",
          "Elige una imagen en las propiedades, o suelta una aquí.",
        )}
      />
    );
  if (state.status === "loading") return <ElementSkeleton />;
  if (state.status === "error" || state.data === null)
    return (
      <Placeholder
        icon={<ImageIcon size={16} aria-hidden />}
        text={tri(
          lang,
          "Imagem indisponível. Escolha outra nas propriedades.",
          "Image unavailable. Pick another in the properties.",
          "Imagen no disponible. Elige otra en las propiedades.",
        )}
      />
    );
  return <ImageElement element={element} data={state.data} lang={lang} />;
}

function EmbeddedBlockBody({
  element,
  lang,
}: {
  element: ElementOf<"block">;
  lang: UiLang;
}) {
  const block = element.config.block;
  const state = useCanvasBlockData(block);
  const context = useContext(CanvasDataContext);
  return (
    <LayoutBlockFrame
      block={{ ...block, visibility: ALL_DEVICES }}
      images={context?.images}
      data-block-id={block.id}
      className="h-full overflow-hidden"
    >
      <CanvasBlockBody
        block={block}
        state={state}
        placement={EMBEDDED_PLACEMENT}
        preview={false}
        lang={lang}
      />
    </LayoutBlockFrame>
  );
}

/** The editor's stand-in for an element with nothing to show; visitors see nothing. */
function Placeholder({ icon, text }: { icon: ReactNode; text: string }) {
  return (
    <span
      data-studio-empty
      className="flex size-full flex-col items-center justify-center gap-1 overflow-hidden rounded-10 border border-dashed border-line-strong bg-inset/60 p-2 text-center text-dim"
    >
      {icon}
      <span className="text-11 leading-tight text-balance">{text}</span>
    </span>
  );
}

/**
 * The editor's box over one element, in the chrome layer: an outline while
 * selected (or touched by the marquee), and on the only selected element the
 * resize and rotate handles, which keep their size when the frame is zoomed.
 */
function ChromeBox({
  element,
  selected,
  alone,
  section,
  drag,
  lang,
}: {
  element: CanvasElement;
  selected: boolean;
  alone: boolean;
  section: CanvasSection;
  drag: ElementDrag;
  lang: UiLang;
}) {
  const startResize = (
    event: PointerEvent<HTMLElement>,
    handle: ResizeHandle,
  ) => {
    const canvas = canvasOf(event.currentTarget);
    if (event.button !== 0 || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    drag.startResize(dragStart(event), canvas, section, element, handle);
  };
  const startRotate = (event: PointerEvent<HTMLElement>) => {
    const canvas = canvasOf(event.currentTarget);
    if (event.button !== 0 || !canvas) return;
    event.preventDefault();
    event.stopPropagation();
    drag.startRotate(dragStart(event), canvas, section, element);
  };
  const handles = alone && !element.locked;
  return (
    <div
      data-element-chrome={element.id}
      className={cn(
        canvasElementClass(
          { type: element.type, visibility: ALL_DEVICES },
          "scale",
        ),
        "@container-[size]/el outline-2 outline-transparent transition-[outline-color] duration-(--motion-quick)",
        selected && "outline-brand-bright",
        !selected &&
          "data-[marqueed=true]:outline-brand/60 data-[marqueed=true]:outline-dashed",
      )}
      style={canvasElementStyle({ ...element, opacity: 1 }, section.aspect)}
    >
      {handles &&
        RESIZE_HANDLES.map((handle) => (
          // The outer span sits at its percentage of the box, which only
          // works unzoomed; the handle inside keeps its real size.
          <span
            key={handle}
            className={cn("absolute size-0", HANDLE_PLACE[handle])}
          >
            <span
              data-resize-handle={handle}
              onPointerDown={(event) => startResize(event, handle)}
              className={cn(
                // The handle is small to the eye; its reach is 34px, 40px to a
                // finger.
                "pointer-events-auto absolute size-2.5 -translate-x-1/2 -translate-y-1/2 touch-none rounded-2 border border-brand-bright bg-overlay shadow-[0_1px_3px_var(--shadow-soft)] before:absolute before:-inset-3 pointer-coarse:size-4",
                HANDLE_CURSOR[handle],
                UNZOOM,
              )}
            />
          </span>
        ))}
      {handles && (
        // Below the element, on its stem: the toolbar sits above the
        // selection (or below it, once a half turn points this up), so the
        // two never meet, whatever the element's size, the zoom or the
        // screen. The stem clears the bottom handle's reach.
        <span
          className={cn(
            "absolute top-full left-1/2 flex -translate-x-1/2 flex-col items-center",
            UNZOOM,
          )}
        >
          <span className="h-4 w-px bg-brand-bright pointer-coarse:h-7" />
          <Tooltip
            label={tri(
              lang,
              "Arraste para girar (Shift vai de 15 em 15 graus)",
              "Drag to rotate (Shift goes 15 degrees at a time)",
              "Arrastra para girar (Shift va de 15 en 15 grados)",
            )}
          >
            <button
              type="button"
              data-ui
              data-motion="none"
              tabIndex={-1}
              data-rotate-handle
              aria-label={tri(lang, "Girar", "Rotate", "Girar")}
              onPointerDown={startRotate}
              className="pointer-events-auto relative grid size-5 cursor-grab touch-none place-items-center rounded-full border border-brand-bright bg-overlay text-brand-bright shadow-[0_1px_3px_var(--shadow-soft)] before:absolute before:-inset-2 active:cursor-grabbing pointer-coarse:size-10"
            >
              <RotateCw size={11} aria-hidden />
            </button>
          </Tooltip>
        </span>
      )}
    </div>
  );
}

/**
 * Above the selection: its grip (the only way a finger drags), alignment
 * and distribution, a step through the z-order, a copy, the lock, the
 * removal and the element menu, named as the menu names them. Every action
 * is also in the properties and the layers.
 */
function SelectionToolbar({
  section,
  selectedIds,
  drag,
  canPaste,
  lang,
}: {
  section: CanvasSection;
  selectedIds: readonly string[];
  drag: ElementDrag;
  canPaste: boolean;
  lang: UiLang;
}) {
  const actions = useStudioActions();
  const chosen = section.elements.filter((element) =>
    selectedIds.includes(element.id),
  );
  // What the selection covers on screen, turned elements' corners included.
  const bounds = selectionBounds(
    chosen.map((element) => rotatedBounds(element.box, element.rotation)),
  );
  if (!bounds || !chosen.length) return null;
  const ids = chosen.map((element) => element.id);
  const first = chosen[0];
  const allLocked = chosen.every((element) => element.locked);
  const text = elementMenuText(lang, {
    count: chosen.length,
    locked: allLocked,
  });
  const label =
    chosen.length === 1
      ? elementLabel(lang, first)
      : tri(
          lang,
          `${chosen.length} elementos`,
          `${chosen.length} elements`,
          `${chosen.length} elementos`,
        );
  const button = "size-7 rounded-7 pointer-coarse:size-11";
  // On a phone the bar keeps the grip, the alignment, the removal and the
  // menu; the menu holds the rest under the same names.
  const roomy = cn(button, "max-sm:hidden");
  const grab = (event: PointerEvent<HTMLButtonElement>) => {
    const canvas = canvasOf(event.currentTarget);
    if (event.button !== 0 || !canvas || allLocked) return;
    event.preventDefault();
    event.stopPropagation();
    drag.startMove(dragStart(event), canvas, section, ids, first.id);
  };
  // Above the selection, from its left edge; below it when the single
  // element's rotate handle, which hangs under it, has been turned to point
  // up. Across, a spacer as wide as the selection's left gives way first,
  // so the bar slides back rather than leave the canvas, and it wraps when
  // it is wider than the canvas itself. The bar keeps its real size.
  const below =
    chosen.length === 1 && !first.locked && Math.abs(first.rotation) > 90;
  return (
    <div
      style={{
        top: percent((below ? bounds.y + bounds.h : bounds.y) / section.aspect),
      }}
      className={cn(
        "pointer-events-none absolute inset-x-0 z-4 flex h-0",
        below ? "items-start" : "items-end",
      )}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
    >
      <span
        aria-hidden
        style={{ flex: `0 1 ${percent(Math.max(0, bounds.x))}` }}
      />
      <div
        data-element-toolbar
        role="group"
        aria-label={tri(
          lang,
          `Ações de ${label}`,
          `${label} actions`,
          `Acciones de ${label}`,
        )}
        className={cn(
          "pointer-events-auto flex w-max max-w-full flex-none flex-wrap items-center gap-0.5 rounded-9 border border-control bg-overlay p-0.5 shadow-[0_4px_14px_var(--shadow-soft)]",
          // Clear of the handles on that side, and inside the room the page
          // keeps above its first section (40px, 60px to a finger).
          below
            ? "mt-1.5 pointer-coarse:mt-2.5"
            : "mb-1.5 pointer-coarse:mb-2.5",
          UNZOOM,
        )}
      >
        <Tooltip
          label={tri(
            lang,
            "Arraste para mover (no teclado: setas)",
            "Drag to move (keyboard: arrows)",
            "Arrastra para mover (teclado: flechas)",
          )}
        >
          <button
            type="button"
            data-ui
            data-motion="none"
            tabIndex={-1}
            data-element-grip
            aria-label={tri(
              lang,
              `Arrastar ${label}`,
              `Drag ${label}`,
              `Arrastrar ${label}`,
            )}
            disabled={allLocked}
            onPointerDown={grab}
            className="grid size-7 flex-none cursor-grab touch-none place-items-center rounded-7 bg-brand text-white active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50 pointer-coarse:size-11"
          >
            <GripVertical size={14} aria-hidden />
          </button>
        </Tooltip>
        <span className="hidden max-w-32 truncate px-1 text-11 font-semibold text-fg sm:inline">
          {label}
        </span>
        <AlignMenu
          lang={lang}
          count={chosen.length}
          onAlign={(how) => actions.alignElements(ids, how)}
          onDistribute={(axis) => actions.distributeElements(ids, axis)}
        />
        {chosen.length === 1 && (
          <>
            <IconButton
              label={text.forward}
              onClick={() => actions.reorderElement(first.id, "forward")}
              className={roomy}
            >
              <ChevronUp size={15} aria-hidden />
            </IconButton>
            <IconButton
              label={text.backward}
              onClick={() => actions.reorderElement(first.id, "backward")}
              className={roomy}
            >
              <ChevronDown size={15} aria-hidden />
            </IconButton>
          </>
        )}
        <IconButton
          label={text.duplicate}
          onClick={() => actions.duplicateElements(ids)}
          className={roomy}
        >
          <Copy size={14} aria-hidden />
        </IconButton>
        <IconButton
          label={text.lock}
          aria-pressed={allLocked}
          onClick={() => actions.setElementsLocked(ids, !allLocked)}
          className={roomy}
        >
          {allLocked ? (
            <Lock size={14} aria-hidden />
          ) : (
            <LockOpen size={14} aria-hidden />
          )}
        </IconButton>
        <IconButton
          label={text.remove}
          tone="danger"
          onClick={() => actions.removeElements(ids)}
          className={button}
        >
          <Trash2 size={15} aria-hidden />
        </IconButton>
        <ElementContextMenu
          trigger="button"
          className={button}
          {...menuFor(actions, section.id, chosen, canPaste, lang)}
        />
      </div>
    </div>
  );
}

function AlignMenu({
  lang,
  count,
  onAlign,
  onDistribute,
}: {
  lang: UiLang;
  count: number;
  onAlign: (how: Alignment) => void;
  onDistribute: (axis: "x" | "y") => void;
}) {
  const label =
    count > 1
      ? tri(lang, "Alinhar entre si", "Align to each other", "Alinear entre sí")
      : tri(
          lang,
          "Alinhar ao canvas",
          "Align to the canvas",
          "Alinear al lienzo",
        );
  const items: { how: Alignment; icon: ReactNode; text: string }[] = [
    {
      how: "left",
      icon: <AlignStartVertical size={14} aria-hidden />,
      text: tri(lang, "Esquerda", "Left", "Izquierda"),
    },
    {
      how: "center",
      icon: <AlignCenterVertical size={14} aria-hidden />,
      text: tri(lang, "Centro", "Centre", "Centro"),
    },
    {
      how: "right",
      icon: <AlignEndVertical size={14} aria-hidden />,
      text: tri(lang, "Direita", "Right", "Derecha"),
    },
    {
      how: "top",
      icon: <AlignStartHorizontal size={14} aria-hidden />,
      text: tri(lang, "Topo", "Top", "Arriba"),
    },
    {
      how: "middle",
      icon: <AlignCenterHorizontal size={14} aria-hidden />,
      text: tri(lang, "Meio", "Middle", "Medio"),
    },
    {
      how: "bottom",
      icon: <AlignEndHorizontal size={14} aria-hidden />,
      text: tri(lang, "Base", "Bottom", "Abajo"),
    },
  ];
  return (
    <DropdownMenu.Root>
      <Tooltip label={label}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            data-ui
            data-motion="none"
            aria-label={label}
            className="inline-grid size-7 flex-none cursor-pointer place-items-center rounded-7 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:bg-hover pointer-coarse:size-11"
          >
            <AlignCenterVertical size={14} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="start" sideOffset={6} className="w-56">
          <DropdownMenu.Label>{label}</DropdownMenu.Label>
          {items.map((item) => (
            <DropdownMenu.Item
              key={item.how}
              onSelect={() => onAlign(item.how)}
            >
              {item.icon}
              {item.text}
            </DropdownMenu.Item>
          ))}
          {count >= 3 && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.Label>
                {tri(lang, "Distribuir", "Distribute", "Distribuir")}
              </DropdownMenu.Label>
              <DropdownMenu.Item onSelect={() => onDistribute("x")}>
                <AlignHorizontalDistributeCenter size={14} aria-hidden />
                {tri(lang, "Na horizontal", "Horizontally", "En horizontal")}
              </DropdownMenu.Item>
              <DropdownMenu.Item onSelect={() => onDistribute("y")}>
                <AlignVerticalDistributeCenter size={14} aria-hidden />
                {tri(lang, "Na vertical", "Vertically", "En vertical")}
              </DropdownMenu.Item>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

/** The icon the palette, the layers and the properties draw for an element. */
export function elementIcon(element: CanvasElement, size = 14) {
  if (element.type === "block") {
    const Icon = BLOCK_ICONS[element.config.block.type];
    return <Icon size={size} aria-hidden />;
  }
  if (element.type === "image") return <ImageIcon size={size} aria-hidden />;
  if (element.type === "text") return <Type size={size} aria-hidden />;
  return <ShapeGlyph shape={element.config.shape} size={size} />;
}

/** A shape drawn small, for lists. */
export function ShapeGlyph({
  shape,
  size = 14,
}: {
  shape: "rect" | "circle" | "line";
  size?: number;
}) {
  return (
    <span
      aria-hidden
      className="inline-grid flex-none place-items-center"
      style={{ width: size, height: size }}
    >
      <span
        className={cn(
          "block bg-current",
          shape === "circle" && "rounded-full",
          shape === "rect" && "rounded-2",
        )}
        style={
          shape === "line"
            ? { width: size, height: 2 }
            : { width: size - 2, height: size - 2 }
        }
      />
    </span>
  );
}
