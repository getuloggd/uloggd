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
 * The count beside a tab's label; it takes the accent with its tab. A class,
 * like the others, because callers render it as a span, a strong or a small.
 */
const tabCountVariants = cva([
  "inline-grid h-5 min-w-5 flex-none place-items-center rounded-6 bg-inset px-1.5 py-0.5",
  "font-interface text-10 leading-[normal] font-[650] text-muted tabular-nums",
  "group-aria-selected/tab:bg-brand group-aria-selected/tab:text-white",
  "group-aria-[current=page]/tab:bg-brand group-aria-[current=page]/tab:text-white",
  "group-aria-[current=true]/tab:bg-brand group-aria-[current=true]/tab:text-white",
  "group-aria-pressed/tab:bg-brand group-aria-pressed/tab:text-white",
]);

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

export function tabCountClass({ className }: Extra = {}) {
  return cn(tabCountVariants(), className);
}

/** A row of tabs while they load: the same frame, with bars for the labels. */
export function TabBarSkeleton({
  count,
  className,
}: {
  count: number;
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={tabBarClass({
        className: cn(
          "min-h-10 items-center gap-3.5 overflow-hidden",
          className,
        ),
      })}
    >
      {Array.from({ length: count }, (_, index) => (
        <span className="skeleton-block h-3.5 flex-[0_0_76px]" key={index} />
      ))}
    </div>
  );
}
