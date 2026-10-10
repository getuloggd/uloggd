import type { CSSProperties, ComponentPropsWithoutRef } from "react";
import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";
import type {
  BlockStyle,
  BlockVisibility,
  ColumnPlacement,
  LayoutPage,
  SectionSettings,
} from "@/features/profile/layout/profile-layout";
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
 */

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
 * A phone always stacks, so its grid is one track; twelve tracks only from a
 * tablet up. Twelve tracks on a phone would still carry eleven gaps between
 * them, 440px of them at the large gap, wider than the phone itself.
 */
export function layoutSectionClass(
  section: Pick<SectionSettings, "gap" | "valign" | "surface">,
) {
  return cn(
    "grid min-w-0 grid-cols-1 @3xl/profile:grid-cols-12",
    GAP[section.gap],
    VALIGN[section.valign],
    section.surface === "panel" &&
      "rounded-12 border border-line bg-panel p-4 @3xl/profile:p-6",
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

/**
 * The frame around one block: its surface, padding, alignment, minimum height
 * and per-device visibility. It is also a query container of its own
 * (`block`), so a view adapts to the column it was put in: a games shelf in a
 * third of the page lays out for a third of the page.
 */
export function blockFrameClass(
  style: BlockStyle,
  visibility: BlockVisibility,
) {
  return cn(
    "@container/block min-w-0",
    SURFACE[style.surface],
    PADDING[style.padding],
    ALIGN[style.align],
    HEIGHT[style.height],
    blockVisibilityClass(visibility),
  );
}

type Div = ComponentPropsWithoutRef<"div">;

/**
 * The query container, and inside it the element that holds the sections.
 * That inner element is the layout's root for everybody else: it carries
 * `data-profile-layout` and whatever the caller passes, so a press in the
 * space between two sections lands on the element with the attribute.
 */
export function LayoutPage({
  page,
  className,
  ...props
}: Div & { page: LayoutPage }) {
  return (
    <div className={layoutPageClass()}>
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
  className,
  ...props
}: ComponentPropsWithoutRef<"section"> & {
  section: Pick<SectionSettings, "gap" | "valign" | "surface">;
}) {
  return (
    <section
      data-layout-section=""
      {...props}
      className={cn(layoutSectionClass(section), className)}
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
  className,
  ...props
}: Div & {
  block: {
    id: string;
    type: string;
    style: BlockStyle;
    visibility: BlockVisibility;
  };
}) {
  return (
    <div
      data-layout-block={block.type}
      {...props}
      className={cn(blockFrameClass(block.style, block.visibility), className)}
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
export function blockPlacement(
  layout: {
    sections: {
      surface?: SectionSettings["surface"];
      columns: { span: number; blocks: { id: string; type: string }[] }[];
    }[];
  },
  blockId: string,
): { fullWidth: boolean; pageBanner: boolean } {
  for (const [s, section] of layout.sections.entries())
    for (const column of section.columns) {
      const index = column.blocks.findIndex((block) => block.id === blockId);
      if (index < 0) continue;
      const fullWidth = section.columns.length === 1;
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
  drawn: Parameters<typeof blockPlacement>[0],
  whole: Parameters<typeof blockPlacement>[0],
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
  const block = layout.sections[0]?.columns[0]?.blocks[0];
  return (
    block?.type === "identity" &&
    block.config.variant === "hero" &&
    block.config.banner &&
    blockPlacement(layout, block.id).pageBanner
  );
}
