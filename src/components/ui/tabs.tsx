import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/utils/utils";

/**
 * The site's row of tabs: flat, an underline under the current one, and a
 * scroller of its own, so a row wider than the window scrolls inside itself
 * instead of pushing the page sideways (the moderation tabs did, at 320px).
 *
 * Classes rather than components, because the tabs are links in one place,
 * buttons with role="tab" in another and toggle buttons in a third; each
 * caller keeps its own element and semantics and takes the look from here.
 *
 *   <nav className={tabBarClass({ className: "mt-3.5" })}>
 *     <Link className={tabClass()} aria-current="page" data-ui>...</Link>
 *
 * The current tab is whichever carries aria-selected, aria-current or
 * aria-pressed, so the look follows the state the element already announces.
 */
const tabBarVariants = cva(
  "flex overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
  {
    variants: {
      // Wrap onto more rows instead of scrolling: for a short set where a tab
      // hidden off the edge would go unnoticed (moderation's statuses).
      wrap: { true: "flex-wrap overflow-visible" },
    },
  },
);

const CURRENT =
  "aria-selected:border-brand-bright aria-selected:text-fg aria-[current=page]:border-brand-bright aria-[current=page]:text-fg aria-[current=true]:border-brand-bright aria-[current=true]:text-fg aria-pressed:border-brand-bright aria-pressed:text-fg";

const tabVariants = cva(
  [
    "group/tab relative inline-flex flex-none cursor-pointer items-center justify-center gap-2",
    "min-h-10.5 border-b-2 border-transparent bg-transparent px-3.5 py-2",
    "text-12 font-semibold whitespace-nowrap text-muted no-underline",
    "transition-colors duration-(--motion-quick) ease-out",
    "hover:text-brand-bright [&>svg]:flex-none",
    // The ring inside the tab: the bar scrolls sideways and clips what
    // leaves it above and below, which took the site's ring, 3px outside,
    // with it (Settings' tabs showed no focus at all).
    "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
    CURRENT,
  ],
  {
    variants: {
      // Tabs that share the row equally (sign in / create account).
      fill: { true: "min-w-0 flex-1 basis-0 px-2" },
    },
  },
);

/**
 * The count beside a tab's label. A class, like the others, because callers
 * render it as a span, a strong or a small.
 */
// Every count badge on the site, in a tab or not, selected or not: lilac and
// bold, so a number reads the same wherever it sits. A count of nothing stays,
// since a tab that says 0 tells the reader not to open it, but quiet: the
// muted text on the hover grey. In the accent's fill, the search's empty
// scopes and the library's empty shelves were as loud as the full ones.
const tabCountVariants = cva(
  [
    "inline-grid h-5 min-w-5 flex-none place-items-center rounded-6 px-1.5 py-0.5",
    "font-interface text-10 leading-[normal] font-[650] tabular-nums",
  ],
  {
    variants: {
      zero: {
        false: "bg-brand text-white",
        true: "bg-hover text-muted",
      },
    },
    defaultVariants: { zero: false },
  },
);

type Extra = { className?: string };

// Through tailwind-merge, so a caller's min-h-9.5 replaces the default
// min-h-10.5 instead of both landing in the class list.
export function tabBarClass({
  className,
  ...props
}: VariantProps<typeof tabBarVariants> & Extra = {}) {
  return cn(tabBarVariants(props), className);
}

export function tabClass({
  className,
  ...props
}: VariantProps<typeof tabVariants> & Extra = {}) {
  return cn(tabVariants(props), className);
}

/**
 * `count` is what the badge shows, as a number or as it is written ("1.204",
 * the select menus' counts); 0 draws the quiet badge.
 */
export function tabCountClass({
  count,
  className,
}: Extra & { count?: number | string } = {}) {
  return cn(
    tabCountVariants({ zero: count === 0 || count === "0" }),
    className,
  );
}

/**
 * A row of tabs while they load, and the only drawing of one: every loading
 * state with a tab row uses this, passing the real row's count and the same
 * margin classes it passes to `tabBarClass`, so the placeholder follows the
 * control when either changes. Each slot is a tab's own box (42px tall, its
 * padding) holding a bar for the label, so the row lands at the real height,
 * divider included, with the first label where the first tab's will be.
 * `wrap` mirrors the bar's own variant for the rows that wrap, and `fill`
 * the tabs' own for a row they share equally, each label in its middle.
 */
export function TabBarSkeleton({
  count,
  wrap,
  fill,
  className,
}: {
  count: number;
  wrap?: boolean;
  fill?: boolean;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={tabBarClass({
        wrap,
        className: cn("overflow-hidden", className),
      })}
    >
      {Array.from({ length: count }, (_, index) => (
        <span
          className={cn(
            "flex min-h-10.5 flex-none items-center px-3.5",
            fill && "min-w-0 flex-1 basis-0 justify-center px-2",
          )}
          key={index}
        >
          <span className="skeleton-block h-3.5 w-16" />
        </span>
      ))}
    </div>
  );
}
