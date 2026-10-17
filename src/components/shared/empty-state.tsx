import type { ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { IconTile, type TileIcon } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

/**
 * What a page or a section says when it has nothing to show yet.
 *
 * About thirty stylesheet families drew this, with radii from 9 to 16px,
 * paddings from 22 to 64px and dashed and solid edges mixed, and the
 * developer portal and Arcade repeated one block four times. Two shapes now:
 *
 * - `page`, when the empty thing is the page's whole content ("Nenhum
 *   aplicativo ainda"): a dashed frame at the standalone radius, 16px, an
 *   icon tile, a title, a sentence and at most one action;
 * - `inline`, inside a card or a panel ("Nenhuma denúncia aberta"): a dashed
 *   box at the card radius, 12px, holding a line or two of muted text.
 *
 * A plain module, so a Server Component can draw it, and `emptyStateClass`
 * for a caller that keeps its own element (the console's bare paragraphs).
 */
const emptyStateVariants = cva("border border-dashed border-line-strong", {
  variants: {
    variant: {
      page: "flex min-w-0 flex-col items-center gap-4 rounded-16 px-6 py-16 text-center",
      inline:
        "m-0 grid min-h-24 place-items-center gap-2 rounded-12 p-5 text-center text-12 leading-normal text-pretty text-muted",
    },
  },
  defaultVariants: { variant: "page" },
});

export type EmptyStateVariant = NonNullable<
  VariantProps<typeof emptyStateVariants>["variant"]
>;

export function emptyStateClass({
  variant,
  className,
}: { variant?: EmptyStateVariant; className?: string } = {}) {
  return cn(emptyStateVariants({ variant }), className);
}

export function EmptyState({
  variant = "page",
  icon,
  title,
  lead,
  action,
  titleAs,
  role,
  className,
}: {
  variant?: EmptyStateVariant;
  /** The page variant's tile; an inline state draws the icon small and muted. */
  icon?: TileIcon;
  title: ReactNode;
  lead?: ReactNode;
  /** One way forward ("Criar o primeiro"), under the words. */
  action?: ReactNode;
  /**
   * The title's element: a heading where it names the page's content (an h2
   * by default on a page), a paragraph inside a card (the inline default).
   */
  titleAs?: "h2" | "h3" | "p";
  /** `status` when the state replaces a list that was loading or searched. */
  role?: "status";
  className?: string;
}) {
  const Title = titleAs ?? (variant === "inline" ? "p" : "h2");
  if (variant === "inline") {
    const Icon = icon;
    return (
      <div className={emptyStateClass({ variant, className })} role={role}>
        {Icon && (
          <span className="text-muted" aria-hidden>
            <Icon size={18} />
          </span>
        )}
        <div className="flex min-w-0 flex-col gap-1">
          <Title className="m-0 text-12 font-semibold text-dim">{title}</Title>
          {lead && <p className="m-0">{lead}</p>}
        </div>
        {action}
      </div>
    );
  }
  return (
    <div className={emptyStateClass({ variant, className })} role={role}>
      {icon && <IconTile icon={icon} size="lg" />}
      <div className="flex min-w-0 flex-col gap-1.5">
        <Title className="m-0 text-17 font-semibold text-balance text-fg">
          {title}
        </Title>
        {lead && (
          <p className="m-0 max-w-[420px] text-14 leading-relaxed text-pretty text-dim">
            {lead}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}
