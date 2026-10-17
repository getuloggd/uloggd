import type { CSSProperties, ComponentPropsWithoutRef, Ref } from "react";
import type {
  CanvasElement,
  CanvasSection,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type { ResolvedImage } from "@/features/profile/layout/block-data";
import { CANVAS_REFERENCE_REM } from "@/features/profile/layout/layout-canvas";
import {
  imageSourceKey,
  type BlockStyle,
  type BlockVisibility,
  type CanvasSettings,
  type ColumnPlacement,
  type LayoutBackground,
  type LayoutPage,
  type SectionSettings,
} from "@/features/profile/layout/profile-layout";
import { cssUrl } from "@/shared/utils/css-url";
import { cn } from "@/shared/utils/utils";

/**
 * How a layout document becomes boxes: the page, its sections, their columns
 * and the frame around each block.
 *
 * Plain functions and plain components, with no data and no client state, so
 * the public profile (a server component) and the Studio's canvas (a client
 * one) draw the same boxes from the same document. The editor passes its own
 * attributes and handlers through the components' props; nothing here knows
 * an editor exists.
 *
 * Every breakpoint is a container query on the layout's root (`profile`),
 * never the viewport: the canvas previews a phone by being narrow, and a
 * profile beside an expanded sidebar lays out by the room it really has. The
 * thresholds are the ones `resolveSectionGrid` is written for: a tablet from
 * 48rem, a desktop from 64rem.
 *
 * What the owner chose freely (a picture, a shape's colour, an element's
 * place on a canvas) is written as inline style from the validated
 * document, never as a class: Tailwind only generates the classes it can
 * see, and user values are not in the markup. The geometry goes into custom properties that fixed
 * classes read (`--el-x`, `--canvas-aspect`), so a container query can still
 * override it, which is how a canvas stacks on a phone.
 */

/** Background images already resolved, by `imageSourceKey`. */
export type ResolvedImages = ReadonlyMap<string, ResolvedImage>;

/** The image a background draws: resolved by the read and accepted by `cssUrl`. */
function drawnImageUrl(background: LayoutBackground, images?: ResolvedImages) {
  const image = background.media
    ? images?.get(imageSourceKey(background.media))
    : undefined;
  return image ? cssUrl(image.url) : null;
}

/**
 * A background as inline style: its image when the read resolved it,
 * darkened by `dim` with a gradient layer over it (one declaration, no
 * overlay element to keep above the content). An image the read did not
 * resolve, or whose URL `cssUrl` refuses, draws nothing.
 */
export function backgroundStyle(
  background: LayoutBackground | null | undefined,
  images?: ResolvedImages,
): CSSProperties | undefined {
  if (!background) return undefined;
  const url = drawnImageUrl(background, images);
  if (!url) return undefined;
  const dim = background.dim / 100;
  return {
    backgroundImage:
      dim > 0
        ? `linear-gradient(rgb(0 0 0 / ${dim}), rgb(0 0 0 / ${dim})), ${url}`
        : url,
    backgroundSize: background.fit,
    backgroundPosition: background.position,
    backgroundRepeat: "no-repeat",
  };
}

/**
 * Whether a background names a picture, which is what the frames make room
 * for; one still waiting for its picture (a template's) changes nothing.
 */
function hasPicture(background: LayoutBackground | null | undefined) {
  return Boolean(background?.media);
}

/** An image darkened by this much or more counts as a dark background. */
const DARK_DIM = 50;

export type BackgroundTone = "light" | "dark";

/**
 * Which theme the site's own colours take over a background: the owner's
 * choice, or, on `auto`, what is drawn decides: an image darkened by half
 * or more is dark, and anything lighter leaves the visitor's theme alone,
 * since nothing says which way an undarkened picture leans. Only a
 * background that draws something has a tone: one waiting for its picture,
 * or whose image the read did not resolve, leaves the theme alone whatever
 * the choice says.
 */
export function backgroundTone(
  background: LayoutBackground | null | undefined,
  images?: ResolvedImages,
): BackgroundTone | null {
  if (!background || drawnImageUrl(background, images) === null) return null;
  if (background.tone !== "auto") return background.tone;
  return background.dim >= DARK_DIM ? "dark" : null;
}

/**
 * A toned frame: the attribute that scopes that theme's tokens onto it
 * (`tokens.css`), and (the frames add `TONED_CLASS`) its text colour read
 * again from them, since a colour inherited from the page was resolved
 * against the page's theme.
 */
export function backgroundToneProps(tone: BackgroundTone | null) {
  return tone ? { "data-tone": tone } : {};
}

const TONED_CLASS = "text-fg";

/**
 * Space between sections, from the page's density. Comfortable is the space
 * the profile always had under its shortcuts: 32px on a phone, 40px from a
 * width of 32rem.
 */
const DENSITY: Record<LayoutPage["density"], string> = {
  compact: "gap-6",
  comfortable: "gap-8 @lg/profile:gap-10",
  spacious: "gap-12 @lg/profile:gap-16",
};

/**
 * Space between columns and between the blocks of a column, in px: below a
 * profile width of 32rem, and from it. md is the space the header always had
 * above the shortcuts (22px on a phone, 30px wider), lg the space between the
 * parts of the profile below them, so the default layout keeps today's
 * rhythm. Exported for the Studio, which draws its column dividers in the
 * middle of this space.
 */
export const SECTION_GAP_PX: Record<
  SectionSettings["gap"],
  { narrow: number; wide: number }
> = {
  sm: { narrow: 20, wide: 20 },
  md: { narrow: 22, wide: 30 },
  lg: { narrow: 40, wide: 40 },
};

/**
 * The variable a section and its columns carry their gap in, so anything
 * drawn inside a section (the Studio's dividers) can use the same length
 * with `var(--layout-gap)` instead of repeating the numbers.
 */
export const LAYOUT_GAP_VAR = "--layout-gap";

/** Fixed strings, because Tailwind only generates the classes it can see. */
const GAP: Record<SectionSettings["gap"], string> = {
  sm: "[--layout-gap:20px] gap-(--layout-gap)",
  md: "[--layout-gap:22px] @lg/profile:[--layout-gap:30px] gap-(--layout-gap)",
  lg: "[--layout-gap:40px] gap-(--layout-gap)",
};

const VALIGN: Record<SectionSettings["valign"], string> = {
  start: "items-start",
  center: "items-center",
  stretch: "items-stretch",
};

/**
 * The root of a layout: the query container every breakpoint reads. Only
 * that; the sections are stacked by the element inside it
 * (`layoutStackClass`), because a container query never applies to the
 * container itself, and the density's wider gap would never switch on.
 */
export function layoutPageClass() {
  return "@container/profile min-w-0";
}

/** The sections, one under another, as far apart as the density says. */
export function layoutStackClass(page: LayoutPage) {
  return cn("flex min-w-0 flex-col", DENSITY[page.density]);
}

/**
 * What "wide" changes. Standard is the page as it always was; wide trades the
 * page's side gutter for a narrow one so the sections use the whole content
 * area: the phone's, 12px, the narrowest the site has. The gutter is the
 * legacy page padding, set inline because that rule is unlayered and would
 * beat a utility; `--profile-page-gutter` moves with it so the banner still
 * bleeds exactly to the edge.
 */
export function layoutPageStyle(page: LayoutPage): CSSProperties | undefined {
  return page.width === "wide"
    ? ({
        paddingInline: 12,
        "--profile-page-gutter": "12px",
      } as CSSProperties)
    : undefined;
}

/**
 * The page's own background is painted by the layout's container, bled
 * into the page's gutters so it reaches the edges the banner reaches, with
 * a little room above and below the sections so nothing touches its edge.
 */
export function layoutPageBackgroundClass(
  page: Pick<LayoutPage, "background">,
) {
  return cn(
    hasPicture(page.background) &&
      "mx-[calc(var(--profile-page-gutter,0px)*-1)] px-[var(--profile-page-gutter,0px)] py-6 @3xl/profile:py-8",
  );
}

/**
 * A phone always stacks, so its grid is one track; twelve tracks only from a
 * tablet up. Twelve tracks on a phone would still carry eleven gaps between
 * them, 440px of them at the large gap, wider than the phone itself. A
 * section with a background of its own but no surface takes the panel's
 * room and corners, so its content does not touch the picture's edge.
 */
export function layoutSectionClass(
  section: Pick<SectionSettings, "gap" | "valign" | "surface"> & {
    background?: LayoutBackground | null;
  },
) {
  return cn(
    "grid min-w-0 grid-cols-1 @3xl/profile:grid-cols-12",
    GAP[section.gap],
    VALIGN[section.valign],
    section.surface === "panel" &&
      "rounded-12 border border-line bg-panel p-4 @3xl/profile:p-6",
    section.surface !== "panel" &&
      hasPicture(section.background) &&
      "rounded-12 p-4 @3xl/profile:p-6",
  );
}

/**
 * A column's place on each device, as variables the classes below read. The
 * classes are fixed strings (Tailwind only generates what it can see); the
 * numbers come from `resolveSectionGrid` through the style. A phone's span is
 * always the whole row, so it is written as that (`--span-m` stays in the
 * style for the editor to read).
 */
export function layoutColumnStyle(placement: ColumnPlacement): CSSProperties {
  return {
    "--span-m": placement.mobile.span,
    "--span-t": placement.tablet.span,
    "--span-d": placement.desktop.span,
    "--order-m": placement.mobile.order,
    "--order-t": placement.tablet.order,
    "--order-d": placement.desktop.order,
  } as CSSProperties;
}

/**
 * Stretched columns are as tall as the tallest one in their row; their last
 * block grows into the room, so blocks with a surface end level with each
 * other instead of the columns only being invisibly equal.
 */
export function layoutColumnClass(
  section: Pick<SectionSettings, "gap"> &
    Partial<Pick<SectionSettings, "valign">>,
) {
  return cn(
    "flex min-w-0 flex-col",
    "col-span-full order-(--order-m)",
    "@3xl/profile:col-span-(--span-t) @3xl/profile:order-(--order-t)",
    "@5xl/profile:col-span-(--span-d) @5xl/profile:order-(--order-d)",
    GAP[section.gap],
    section.valign === "stretch" && "[&>:last-child]:grow",
  );
}

/**
 * Hidden on the devices the owner turned the block off for. Only the changes
 * are written: a block visible everywhere carries no class at all.
 */
export function blockVisibilityClass(visibility: BlockVisibility) {
  return cn(
    !visibility.mobile && "hidden",
    visibility.tablet !== visibility.mobile &&
      (visibility.tablet ? "@3xl/profile:block" : "@3xl/profile:hidden"),
    visibility.desktop !== visibility.tablet &&
      (visibility.desktop ? "@5xl/profile:block" : "@5xl/profile:hidden"),
  );
}

const SURFACE: Record<BlockStyle["surface"], string> = {
  none: "",
  panel: "rounded-12 border border-line bg-panel",
  outline: "rounded-12 border border-line",
};

const PADDING: Record<BlockStyle["padding"], string> = {
  none: "",
  sm: "p-3",
  md: "p-4 @3xl/profile:p-5",
  lg: "p-5 @3xl/profile:p-8",
};

const ALIGN: Record<BlockStyle["align"], string> = {
  start: "",
  center: "text-center",
  end: "text-end",
};

const HEIGHT: Record<BlockStyle["height"], string> = {
  auto: "",
  sm: "min-h-24",
  md: "min-h-40",
  lg: "min-h-64",
  xl: "min-h-96",
};

/** none keeps the surface's own corners; the rest replace them (later classes win in `cn`). */
const RADIUS: Record<BlockStyle["radius"], string> = {
  none: "",
  sm: "rounded-6",
  md: "rounded-12",
  lg: "rounded-16",
  xl: "rounded-[24px]",
};

const BORDER: Record<BlockStyle["border"], string> = {
  none: "",
  subtle: "border border-line",
  strong: "border border-line-strong",
};

/** The site's own elevation scale, as the dialogs and menus draw it. */
export const ELEVATION: Record<BlockStyle["shadow"], string> = {
  none: "",
  sm: "shadow-[0_2px_8px_var(--shadow-soft)]",
  md: "shadow-[0_4px_14px_var(--shadow-soft)]",
  lg: "shadow-[0_10px_30px_var(--overlay-shadow)]",
};

/**
 * The frame around one block: its surface, padding, alignment, minimum
 * height, corners, border, shadow and per-device visibility. It is also a
 * query container of its own (`block`), so a view adapts to the column it
 * was put in: a games shelf in a third of the page lays out for a third of
 * the page. A frame with a background of its own and no padding gets the
 * small padding, so its content does not sit on the picture's edge.
 */
export function blockFrameClass(
  style: BlockStyle,
  visibility: BlockVisibility,
) {
  return cn(
    "@container/block min-w-0",
    SURFACE[style.surface],
    PADDING[style.padding],
    hasPicture(style.background) && style.padding === "none" && PADDING.sm,
    ALIGN[style.align],
    HEIGHT[style.height],
    RADIUS[style.radius],
    BORDER[style.border],
    ELEVATION[style.shadow],
    blockVisibilityClass(visibility),
  );
}

/** The frame's inline part: the owner's background picture. */
export function blockFrameStyle(
  style: Pick<BlockStyle, "background">,
  images?: ResolvedImages,
): CSSProperties | undefined {
  return backgroundStyle(style.background, images);
}

/**
 * A canvas: a box of its aspect, a query container of its own (`canvas`, so
 * a text's size can follow its width in `cqw`), with its elements placed
 * absolutely inside. Below a tablet's width a canvas in "stack" mode is a
 * column instead: its elements follow each other at the page's width, in
 * their order, and its shapes (decoration placed around other elements)
 * are left out. A stacked column on a background of its own keeps some room
 * inside it, as a section's does, so its words do not touch the picture's
 * edge.
 */
export function layoutCanvasClass(
  section: Pick<CanvasSettings, "phone"> & {
    background?: LayoutBackground | null;
  },
) {
  return cn(
    "@container/canvas relative w-full min-w-0 overflow-hidden rounded-12 aspect-(--canvas-aspect)",
    section.phone === "stack" &&
      "@max-3xl/profile:flex @max-3xl/profile:flex-col @max-3xl/profile:gap-3 @max-3xl/profile:overflow-visible @max-3xl/profile:aspect-auto",
    section.phone === "stack" &&
      hasPicture(section.background) &&
      "@max-3xl/profile:p-4",
  );
}

export function layoutCanvasStyle(
  section: Pick<CanvasSettings, "aspect"> & {
    background?: LayoutBackground | null;
  },
  images?: ResolvedImages,
): CSSProperties {
  return {
    "--canvas-aspect": `1 / ${section.aspect}`,
    ...backgroundStyle(section.background, images),
  } as CSSProperties;
}

const percent = (fraction: number) =>
  `${Math.round(fraction * 100000) / 1000}%`;

/** A length in canvas units at the reference width, in rem. */
export const referenceLength = (fraction: number) =>
  `${Math.round(fraction * CANVAS_REFERENCE_REM * 10000) / 10000}rem`;

/** What an element frame may know beyond the document: a picture's own size, its place in a stacked column. */
export type ElementFrameExtras = {
  /** The picture's size in pixels, whose proportions a stacked column keeps. */
  natural?: { width: number; height: number } | null;
  /** Its place in the phone's stacked column (`stackOrder`). */
  order?: number;
};

/**
 * Where an element sits, as the variables the classes below read: its box
 * in percentages of the canvas (y and h over the aspect, since the canvas's
 * height is aspect times its width), its rotation, its size at the
 * reference width (`--el-bw`, `--el-bh`, which texts and blocks are set
 * in), and, for the stacked phone column, its proportions (the picture's own
 * when known) and its place.
 */
export function canvasElementStyle(
  element: Pick<CanvasElement, "box" | "rotation" | "opacity">,
  aspect: number,
  { natural, order }: ElementFrameExtras = {},
): CSSProperties {
  const { x, y, w, h } = element.box;
  const picture =
    natural && natural.width > 0 && natural.height > 0 ? natural : null;
  return {
    "--el-x": percent(x),
    "--el-y": percent(y / aspect),
    "--el-w": percent(w),
    "--el-h": percent(h / aspect),
    "--el-r": `${element.rotation}deg`,
    "--el-bw": referenceLength(w),
    "--el-bh": referenceLength(h),
    "--el-a": picture ? `${picture.width} / ${picture.height}` : `${w} / ${h}`,
    ...(picture && {
      "--el-ar": Math.round((picture.width / picture.height) * 1000) / 1000,
    }),
    ...(order !== undefined && { "--el-o": order }),
    ...(element.opacity < 1 && { opacity: element.opacity }),
  } as CSSProperties;
}

/**
 * An element's box: absolute at its variables, rotated around its centre,
 * hidden on the devices the owner turned it off for. Nothing is clipped
 * here: the editor's handles hang from the same box. An embedded block is
 * clipped by its own frame inside (`EMBEDDED_FRAME_CLASS`), to a box that
 * hugs its content once the editor has measured it; a text is not clipped
 * at all, so no word is ever cut. In the stacked phone column
 * it is static and as wide as the page, in the order it is seen
 * (`--el-o`): an image at its picture's proportions, never taller than most
 * of the screen, a text and a block at their natural height, a shape left
 * out.
 */
export function canvasElementClass(
  element: Pick<CanvasElement, "type" | "visibility">,
  phone: CanvasSettings["phone"],
) {
  const stacked = phone === "stack";
  return cn(
    "absolute top-(--el-y) left-(--el-x) h-(--el-h) w-(--el-w) min-w-0 rotate-(--el-r)",
    stacked &&
      (element.type === "shape"
        ? "@max-3xl/profile:hidden"
        : "@max-3xl/profile:static @max-3xl/profile:order-(--el-o) @max-3xl/profile:h-auto @max-3xl/profile:w-full @max-3xl/profile:rotate-none"),
    stacked &&
      element.type === "image" &&
      "@max-3xl/profile:mx-auto @max-3xl/profile:aspect-(--el-a) @max-3xl/profile:max-w-[calc(70svh*var(--el-ar,1))]",
    blockVisibilityClass(element.visibility),
  );
}

/**
 * What a text or an embedded block is drawn in on a canvas: a box as wide
 * as its element at the reference width (`--el-bw`, in rem), where it is
 * laid out (a text at its size times that width, a block's views at their
 * real size), scaled as one picture to the canvas's width: `100cqw` over the
 * reference, as a number (`tan(atan2())` divides two lengths), from the top
 * left. So a text wraps and a block reflows the same way in the editor, the
 * preview and the visitor's page at every width, and the server's first
 * paint is already right. The canvas is the nearest container (nothing
 * between it and this box is one).
 *
 * Its type is the site's own face (Inter) whatever face the reader chose
 * for the interface: the boxes hug what is laid out, so it has to be laid
 * out the same for every editor and every visitor. The interface's face is
 * a variable the blocks' stylesheet reads too, so it is set again here. Its
 * lines are the face's own height (`line-height: normal`, which for Inter
 * is the height of its letters), not the page's roomier leading, so a box
 * that hugs a heading or a row of numbers ends where their letters do and
 * lines up flush. In the phone's stacked column it is real text at the
 * column's width instead, in the reader's own face and the page's leading.
 */
export function canvasContentClass(phone: CanvasSettings["phone"]) {
  return cn(
    "w-(--el-bw) origin-top-left [scale:tan(atan2(100cqw,62.5rem))] [--interface-font-family:var(--font-inter),sans-serif] font-(family-name:--interface-font-family) [line-height:normal]",
    phone === "stack" &&
      "@max-3xl/profile:w-full @max-3xl/profile:scale-none @max-3xl/profile:[--interface-font-family:inherit] @max-3xl/profile:[line-height:inherit]",
  );
}

/** An embedded block's frame on the page: the whole box, its content from the top, clipped. */
export const EMBEDDED_FRAME_CLASS = "h-full overflow-hidden";

/**
 * An embedded block's box at the reference width: as tall as its element
 * (`--el-bh`), so a block with a surface of its own fills its box, its
 * content from the top, clipped, as it always was; the editor keeps the box
 * as tall as the content. In the stacked column, its own height.
 */
export function canvasBlockClass(phone: CanvasSettings["phone"]) {
  return cn(
    canvasContentClass(phone),
    "h-(--el-bh)",
    phone === "stack" && "@max-3xl/profile:h-auto",
  );
}

type Div = ComponentPropsWithoutRef<"div">;

/**
 * The query container, and inside it the element that holds the sections.
 * That inner element is the layout's root for everybody else: it carries
 * `data-profile-layout` and whatever the caller passes, so a press in the
 * space between two sections lands on the element with the attribute. The
 * page's background is the container's, behind every section, and so is its
 * tone.
 */
export function LayoutPage({
  page,
  images,
  className,
  ...props
}: Div & { page: LayoutPage; images?: ResolvedImages }) {
  const tone = backgroundTone(page.background, images);
  return (
    <div
      {...backgroundToneProps(tone)}
      className={cn(
        layoutPageClass(),
        layoutPageBackgroundClass(page),
        tone && TONED_CLASS,
      )}
      style={backgroundStyle(page.background, images)}
    >
      <div
        data-profile-layout=""
        {...props}
        className={cn(layoutStackClass(page), className)}
      />
    </div>
  );
}

export function LayoutSection({
  section,
  images,
  className,
  style,
  ...props
}: ComponentPropsWithoutRef<"section"> & {
  section: Pick<SectionSettings, "gap" | "valign" | "surface"> & {
    background?: LayoutBackground | null;
  };
  images?: ResolvedImages;
}) {
  const tone = backgroundTone(section.background, images);
  return (
    <section
      data-layout-section=""
      {...backgroundToneProps(tone)}
      {...props}
      className={cn(
        layoutSectionClass(section),
        tone && TONED_CLASS,
        className,
      )}
      style={{ ...backgroundStyle(section.background, images), ...style }}
    />
  );
}

/** A canvas section's box; the elements go inside, each in a `CanvasElementFrame`. */
export function LayoutCanvas({
  section,
  images,
  className,
  style,
  ...props
}: ComponentPropsWithoutRef<"section"> & {
  section: Pick<CanvasSection, "aspect" | "phone" | "background">;
  images?: ResolvedImages;
}) {
  const tone = backgroundTone(section.background, images);
  return (
    <section
      data-layout-section=""
      data-layout-canvas=""
      {...backgroundToneProps(tone)}
      {...props}
      className={cn(layoutCanvasClass(section), tone && TONED_CLASS, className)}
      style={{ ...layoutCanvasStyle(section, images), ...style }}
    />
  );
}

/**
 * One element's box on a canvas. `ref` is a plain prop (React 19): the
 * editor's context menu renders through this frame and needs the element
 * itself to anchor to and to listen on.
 */
export function CanvasElementFrame({
  element,
  aspect,
  phone,
  natural,
  order,
  className,
  style,
  ref,
  ...props
}: Div &
  ElementFrameExtras & {
    element: Pick<
      CanvasElement,
      "id" | "type" | "box" | "rotation" | "opacity" | "visibility"
    >;
    aspect: number;
    phone: CanvasSettings["phone"];
    ref?: Ref<HTMLDivElement>;
  }) {
  return (
    <div
      ref={ref}
      data-layout-element={element.type}
      {...props}
      className={cn(canvasElementClass(element, phone), className)}
      style={{
        ...canvasElementStyle(element, aspect, { natural, order }),
        ...style,
      }}
    />
  );
}

export function LayoutColumn({
  section,
  placement,
  className,
  style,
  ...props
}: Div & {
  section: Pick<SectionSettings, "gap"> &
    Partial<Pick<SectionSettings, "valign">>;
  placement: ColumnPlacement;
}) {
  return (
    <div
      data-layout-column=""
      {...props}
      className={cn(layoutColumnClass(section), className)}
      style={{ ...layoutColumnStyle(placement), ...style }}
    />
  );
}

export function LayoutBlockFrame({
  block,
  images,
  className,
  style,
  ...props
}: Div & {
  block: {
    id: string;
    type: string;
    style: BlockStyle;
    visibility: BlockVisibility;
  };
  images?: ResolvedImages;
}) {
  const tone = backgroundTone(block.style.background, images);
  return (
    <div
      data-layout-block={block.type}
      {...backgroundToneProps(tone)}
      {...props}
      className={cn(
        blockFrameClass(block.style, block.visibility),
        tone && TONED_CLASS,
        className,
      )}
      style={{ ...blockFrameStyle(block.style, images), ...style }}
    />
  );
}

/**
 * Where a block sits, for the views whose look depends on it (the header).
 * A column is full width when the section has only it; the page banner
 * belongs to an identity block that opens the first section of the page when
 * that section is one full-width column with no surface of its own, which is
 * exactly the place the profile's header has always had. Anywhere else the
 * header sits in the flow and draws its banner in its own box.
 */
export type PlacementLayout = {
  sections: {
    kind?: "flow" | "canvas";
    surface?: SectionSettings["surface"];
    /** Absent on a canvas, whose blocks are placed by their elements. */
    columns?: { span: number; blocks: { id: string; type: string }[] }[];
  }[];
};

/** Where a block embedded in a canvas sits: in its own box, never full width, never the page's top. */
export const EMBEDDED_PLACEMENT = {
  fullWidth: false,
  pageBanner: false,
  embedded: true,
};

export function blockPlacement(
  layout: PlacementLayout,
  blockId: string,
): { fullWidth: boolean; pageBanner: boolean } {
  for (const [s, section] of layout.sections.entries()) {
    const columns = section.columns ?? [];
    for (const column of columns) {
      const index = column.blocks.findIndex((block) => block.id === blockId);
      if (index < 0) continue;
      const fullWidth = columns.length === 1;
      return {
        fullWidth,
        pageBanner:
          fullWidth &&
          s === 0 &&
          index === 0 &&
          (section.surface ?? "none") === "none" &&
          column.blocks[0].type === "identity",
      };
    }
  }
  return { fullWidth: false, pageBanner: false };
}

/**
 * Where a block sits when the page draws only part of its layout (a blocked
 * viewer gets the header and the shortcuts). Its width is the drawn one, the
 * column it really ends up in; whether it owns the page banner is the whole
 * layout's answer, the one the page gave `layoutOwnsPageBanner` when it
 * decided whether to pull itself up under the site header. A hero header
 * after a heading that was left out is still not the page's banner.
 */
export function drawnBlockPlacement(
  drawn: PlacementLayout,
  whole: PlacementLayout,
  blockId: string,
): { fullWidth: boolean; pageBanner: boolean } {
  return {
    fullWidth: blockPlacement(drawn, blockId).fullWidth,
    pageBanner: blockPlacement(whole, blockId).pageBanner,
  };
}

/**
 * Whether a layout's header owns the top of the page: a hero header with its
 * banner in the place `blockPlacement` reserves for the page banner. Only
 * then does the page pull itself up under the site header and paint the
 * banner behind it (`profile-page`, `data-has-banner`); every other layout
 * starts below the site header like any page.
 */
export function layoutOwnsPageBanner(layout: ProfileLayout) {
  const first = layout.sections[0];
  const block =
    first?.kind === "flow" ? first.columns[0]?.blocks[0] : undefined;
  return (
    block?.type === "identity" &&
    block.config.variant === "hero" &&
    block.config.banner &&
    blockPlacement(layout, block.id).pageBanner
  );
}
