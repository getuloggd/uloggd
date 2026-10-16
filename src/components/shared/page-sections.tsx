import type { ComponentType, ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { cn } from "@/shared/utils/utils";

/**
 * The pieces the long-form pages (about, verification, Qirvox) are built
 * from: an icon on a tinted square, a section heading, and the two buttons.
 * Lucide icons stand in for illustrations, for now.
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
        size === "lg" ? "size-14 rounded-14" : "size-10 rounded-10",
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

/** The page's title, at the size a page opens with. */
export const pageTitleClass =
  "text-[clamp(2.25rem,6.2vw,4rem)] leading-[1.02] font-[780] tracking-[-0.045em] text-balance text-fg";

/**
 * The column every long-form page sits in: the full width, with the
 * catalogue's gutters (12px on a phone, 24px from 621px, 32px from 1024px),
 * so these pages line up with the rest of the site.
 */
export const pageColumnClass =
  "flex w-full flex-col gap-20 px-3 pt-5 pb-12 sm:px-6 sm:pb-16 lg:px-8 lg:pb-18 md:gap-28";

/** Filled with the accent; the hover deepens the fill and keeps the label white. */
export const primaryActionClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 bg-brand px-4 text-13 font-semibold text-white no-underline transition-[background-color,transform] duration-(--motion-quick) hover:bg-brand-bright hover:text-white focus-visible:text-white focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98]";

export const secondaryActionClass =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-10 border border-line bg-panel px-4 text-13 font-semibold text-fg no-underline transition-[background-color,border-color,transform] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.98]";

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
