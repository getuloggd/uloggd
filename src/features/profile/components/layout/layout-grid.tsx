import type { CSSProperties, ComponentPropsWithoutRef, Ref } from "react";
import type {
  CanvasElement,
  CanvasSection,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import type { ResolvedImage } from "@/features/profile/layout/block-data";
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
 * What the owner chose freely (a colour, a picture, an element's place on a
 * canvas) is written as inline style from the validated document, never as
 * a class: Tailwind only generates the classes it can see, and user values
 * are not in the markup. The geometry goes into custom properties that fixed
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
 * A background as inline style: its colour, and its image when the read
 * resolved it, darkened by `dim` with a gradient layer over it (one
 * declaration, no overlay element to keep above the content). An image the
 * read did not resolve, or whose URL `cssUrl` refuses, leaves the colour
 * alone.
 */
export function backgroundStyle(
  background: LayoutBackground | null | undefined,
  images?: ResolvedImages,
): CSSProperties | undefined {
  if (!background) return undefined;
  const style: CSSProperties = {};
  if (background.color) style.backgroundColor = background.color;
  const url = drawnImageUrl(background, images);
  if (url) {
    const dim = background.dim / 100;
    style.backgroundImage =
      dim > 0
        ? `linear-gradient(rgb(0 0 0 / ${dim}), rgb(0 0 0 / ${dim})), ${url}`
        : url;
    style.backgroundSize = background.fit;
    style.backgroundPosition = background.position;
    style.backgroundRepeat = "no-repeat";
  }
  return Object.keys(style).length ? style : undefined;
}

/** WCAG relative luminance of a `#rrggbb` colour, from 0 (black) to 1 (white). */
export function colorLuminance(hex: string) {
  const channel = (offset: number) => {
    const value = Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/**
 * Where a colour stops being dark: below this luminance light text has more
 * contrast on it than dark text, above it the other way round. It is the
 * point where the site's two text colours (#f4f2f6, luminance 0.894, and
 * #17191e, 0.0097) are equally legible, so whichever side a colour falls
 * on, the theme chosen for it is the more readable one.
 */
const DARK_BELOW = 0.187;

/** An image darkened by this much or more counts as a dark background. */
const DARK_DIM = 50;

export type BackgroundTone = "light" | "dark";

/** Whether a colour is light or dark, for the text the site draws on it. */
export function colorTone(hex: string): BackgroundTone {
  return colorLuminance(hex) < DARK_BELOW ? "dark" : "light";
}

/**
 * Which theme the site's own colours take over a background: the owner's
 * choice, or, on `auto`, what is drawn decides (an image darkened by half or
 * more is dark; otherwise the colour's luminance). Only a background that
 * draws something has a tone: an image the read did not resolve and no
 * colour leave the visitor's theme alone, whatever the choice says.
 */
export function backgroundTone(
  background: LayoutBackground | null | undefined,
  images?: ResolvedImages,
): BackgroundTone | null {
  if (!background) return null;
  const image = drawnImageUrl(background, images) !== null;
  if (!image && !background.color) return null;
  if (background.tone !== "auto") return background.tone;
  if (image && background.dim >= DARK_DIM) return "dark";
  return background.color ? colorTone(background.color) : null;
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
 * area. The gutter is the legacy page padding, set inline because that rule
 * is unlayered and would beat a utility; `--profile-page-gutter` moves with it
 * so the banner still bleeds exactly to the edge.
 */
export function layoutPageStyle(page: LayoutPage): CSSProperties | undefined {
  return page.width === "wide"
    ? ({
        paddingInline: 16,
        "--profile-page-gutter": "16px",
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
    page.background &&
      "mx-[calc(var(--profile-page-gutter,0px)*-1)] px-[var(--profile-page-gutter,0px)] py-6 @3xl/profile:py-8",
  );
}

/**
 * A phone always stacks, so its grid is one track; twelve tracks only from a
 * tablet up. Twelve tracks on a phone would still carry eleven gaps between
 * them, 440px of them at the large gap, wider than the phone itself. A
 * section with a background of its own but no surface takes the panel's
 * room and corners, so its content does not touch the colour's edge.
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
      section.background &&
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
 * small padding, so its content does not sit on the colour's edge.
 */
export function blockFrameClass(
  style: BlockStyle,
  visibility: BlockVisibility,
) {
  return cn(
    "@container/block min-w-0",
    SURFACE[style.surface],
    PADDING[style.padding],
    style.background && style.padding === "none" && PADDING.sm,
    ALIGN[style.align],
    HEIGHT[style.height],
    RADIUS[style.radius],
    BORDER[style.border],
    ELEVATION[style.shadow],
    blockVisibilityClass(visibility),
  );
}

/** The frame's inline part: the owner's background and text colour. */
export function blockFrameStyle(
  style: Pick<BlockStyle, "background" | "textColor">,
  images?: ResolvedImages,
): CSSProperties | undefined {
  const background = backgroundStyle(style.background, images);
  if (!background && !style.textColor) return undefined;
  return { ...background, ...(style.textColor && { color: style.textColor }) };
}

/**
 * A canvas: a box of its aspect, a query container of its own (`canvas`, so
 * a text's size can follow its width in `cqw`), with its elements placed
 * absolutely inside. Below a tablet's width a canvas in "stack" mode is a
 * column instead: its elements follow each other at the page's width, in
 * their order, and its shapes (decoration placed around other elements)
 * are left out. A stacked column on a background of its own keeps some room
 * inside it, as a section's does, so its words do not touch the colour's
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
    section.phone === "stack" && section.background && "@max-3xl/profile:p-4",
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

/**
 * Where an element sits, as the variables the classes below read: its box
 * in percentages of the canvas (y and h over the aspect, since the canvas's
 * height is aspect times its width), its rotation, and its own aspect for
 * the stacked phone column.
 */
export function canvasElementStyle(
  element: Pick<CanvasElement, "box" | "rotation" | "opacity">,
  aspect: number,
): CSSProperties {
  const { x, y, w, h } = element.box;
  return {
    "--el-x": percent(x),
    "--el-y": percent(y / aspect),
    "--el-w": percent(w),
    "--el-h": percent(h / aspect),
    "--el-r": `${element.rotation}deg`,
    "--el-a": `${w} / ${h}`,
    ...(element.opacity < 1 && { opacity: element.opacity }),
  } as CSSProperties;
}

/**
 * An element's box: absolute at its variables, rotated around its centre,
 * hidden on the devices the owner turned it off for. In the stacked phone
 * column it is static and as wide as the page: an image keeps its box's
 * shape, a text and a block take their natural height, a shape is left out.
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
        : "@max-3xl/profile:static @max-3xl/profile:h-auto @max-3xl/profile:w-full @max-3xl/profile:rotate-none"),
    stacked && element.type === "image" && "@max-3xl/profile:aspect-(--el-a)",
    blockVisibilityClass(element.visibility),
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
  className,
  style,
  ref,
  ...props
}: Div & {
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
      style={{ ...canvasElementStyle(element, aspect), ...style }}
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
export const EMBEDDED_PLACEMENT = { fullWidth: false, pageBanner: false };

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
