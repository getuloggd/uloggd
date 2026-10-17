import type { ComponentType, ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { cn } from "@/shared/utils/utils";

/**
 * The pieces pages are built from. The long-form pages (about,
 * verification, Qirvox) take the icon on a tinted square, their section
 * heading, the display title and the two buttons; every in-app page without
 * a banner opens with `PageHeader`, and its sections are titled with
 * `sectionTitleClass` in a `sectionRowClass` row. Lucide icons stand in for
 * illustrations, for now.
 */

/**
 * What an icon tile can hold: a Lucide icon, or a service's mark from
 * `provider-icons` (Settings' Twitch and Steam cards), which takes the same
 * `size` and has no stroke for the width to change.
 */
export type TileIcon = ComponentType<{ size?: number; strokeWidth?: number }>;

export function IconTile({
  icon: Icon,
  size = "md",
  className,
}: {
  icon: TileIcon;
  size?: "md" | "lg";
  className?: string;
}) {
  return (
    <span
      className={cn(
        "grid flex-none place-items-center border border-brand/25 bg-brand-wash text-brand-bright",
        size === "lg" ? "size-14 rounded-16" : "size-10 rounded-10",
        className,
      )}
      aria-hidden
    >
      <Icon size={size === "lg" ? 26 : 19} strokeWidth={1.9} />
    </span>
  );
}

export function SectionHeading({
  id,
  eyebrow,
  title,
  lead,
}: {
  id: string;
  eyebrow: string;
  title: string;
  lead?: string;
}) {
  return (
    <header className="flex max-w-[640px] flex-col gap-3">
      <span className="text-12 font-semibold text-brand-bright">{eyebrow}</span>
      <h2
        id={id}
        className="text-[clamp(1.625rem,3.4vw,2.375rem)] leading-[1.1] font-[740] tracking-[-0.035em] text-balance text-fg"
      >
        {title}
      </h2>
      {lead && <p className="text-15 leading-relaxed text-dim">{lead}</p>}
    </header>
  );
}

/**
 * The display title of a long-form page (Sobre, Segurança, Marca,
 * Desenvolvedores, Verificação, Qirvox), where the type is the illustration.
 * In-app pages open with `pageHeadingClass` instead.
 */
export const pageTitleClass =
  "text-[clamp(2.25rem,6.2vw,4rem)] leading-[1.02] font-[780] tracking-[-0.045em] text-balance text-fg";

/**
 * The column every long-form page sits in: the full width, with the
 * catalogue's gutters (12px on a phone, 24px from 621px, 32px from 1024px),
 * so these pages line up with the rest of the site.
 */
export const pageColumnClass =
  "flex w-full flex-col gap-20 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18 md:gap-28";

/**
 * A page's call to action and its partner: the site's large buttons
 * (`buttonClass`, 44px), filled with the accent and neutral.
 */
export const primaryActionClass = buttonClass({ tone: "primary", size: "lg" });

export const secondaryActionClass = buttonClass({
  tone: "neutral",
  size: "lg",
});

/**
 * The title an in-app page opens with when it has no banner: Settings,
 * Moderação, Rascunhos, Conexões, the search page, the developer portal,
 * Arcade. 28px on a phone, 30px from 621px, at the weight of the workspace
 * heroes (decided 2026-10-16); the pages had used about ten sizes and six
 * weights between them. The workspaces themselves open on a banner
 * (`WorkspaceHero`) and keep its larger clamp, `heroTitleClass`. The line
 * height is a measure rather than a ratio (32px, then 36px) so a skeleton
 * can draw the line exactly (`PageHeaderSkeleton`), and a long name breaks
 * instead of pushing the page sideways.
 */
export const pageHeadingClass =
  "m-0 min-w-0 text-28 leading-8 font-[660] tracking-[-0.045em] text-balance wrap-break-word text-fg sm:text-30 sm:leading-9";

/** The sentence under a page's title that says what the page is for. */
export const pageLeadClass =
  "m-0 max-w-[640px] text-15 leading-6 text-pretty text-dim";

/** The row a page's title sits in: its words, and its actions at the end. */
const pageHeaderClass =
  "flex min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between";

/**
 * The head of an in-app page: its title, an optional lead, and optional
 * actions (a button, the settings search), which sit under the words on a
 * phone and at the end of the row from 621px. A divider, a margin or a
 * different alignment is the caller's `className`.
 */
export function PageHeader({
  id,
  title,
  lead,
  actions,
  className,
}: {
  /** The title's id, for a region the page labels with it. */
  id?: string;
  title: ReactNode;
  lead?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn(pageHeaderClass, className)}>
      <div className="flex min-w-0 flex-col gap-2">
        <h1 id={id} className={pageHeadingClass}>
          {title}
        </h1>
        {lead && <p className={pageLeadClass}>{lead}</p>}
      </div>
      {actions && (
        <div className="flex min-w-0 flex-none flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}

/**
 * `PageHeader` while its page loads, line for line: the title's line at its
 * own height, the lead's lines when the page has one, and the caller's
 * placeholders for the actions, so nothing under the header moves when the
 * page arrives.
 */
export function PageHeaderSkeleton({
  lead = 0,
  actions,
  className,
}: {
  /** How many lines the lead takes, 0 when the page has none. */
  lead?: number;
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(pageHeaderClass, className)} aria-hidden>
      <div className="flex min-w-0 flex-col gap-2">
        <span className="skeleton-block h-8 w-[min(14rem,70%)] sm:h-9" />
        {Array.from({ length: lead }, (_, line) => (
          <span
            key={line}
            className={cn(
              "skeleton-block h-6 max-w-[640px]",
              line === lead - 1 ? "w-[62%]" : "w-full",
            )}
          />
        ))}
      </div>
      {actions && (
        <div className="flex min-w-0 flex-none flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </div>
  );
}

/**
 * A section's title inside a page: Home's shelves, the game and publisher
 * pages' sections. 17px on a phone and 18px from 621px, the weight of
 * Settings' cards. An icon before the words is muted and does not shrink.
 */
export const sectionTitleClass =
  "m-0 flex min-w-0 items-center gap-2 text-17 font-[630] tracking-[-0.03em] text-pretty text-fg sm:text-18 [&>svg]:flex-none [&>svg]:text-muted";

/**
 * The row over a section: its title on the left, "Ver tudo" (or another
 * way into the whole) on the right, which never wraps under the title.
 */
export const sectionRowClass =
  "flex min-w-0 items-center justify-between gap-4";

/** The "Ver tudo" link at the end of a section's row. */
export const sectionLinkClass =
  "inline-flex min-h-8 flex-none items-center gap-1.5 rounded-6 text-11 font-semibold whitespace-nowrap text-muted no-underline transition-colors duration-(--motion-quick) hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10";

export function ExternalAction({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  return (
    <a
      className={className}
      href={href}
      target="_blank"
      rel="noreferrer"
      data-ui
    >
      {children}
      <ArrowUpRight size={15} aria-hidden />
    </a>
  );
}
