import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/shared/utils/utils";

/**
 * A short state beside a name: "Ativa", "esta sessão", "este aparelho",
 * "usado por último". Settings drew four of these four ways (a pill with a
 * border, bare accent text, a filled chip, an italic word) for the same kind
 * of meaning. A class rather than a component, like `tabCountClass`, because
 * callers render it as a span, a small or an em.
 *
 * The colour says what kind of state it is, the words say which: `success`
 * for protection that is on, `warning` for something worth doing, `brand` for
 * "this one is you", `neutral` for plain facts.
 */
const statusPillVariants = cva(
  [
    "inline-flex h-5 flex-none items-center gap-1 rounded-full border px-2",
    "text-10 leading-none font-[650] whitespace-nowrap not-italic",
  ],
  {
    variants: {
      tone: {
        neutral: "border-line-strong bg-transparent text-muted",
        brand: "border-brand/30 bg-brand-wash text-brand-bright",
        success: "border-success/30 bg-success/10 text-success",
        warning: "border-warning/30 bg-warning/10 text-warning",
        danger: "border-danger/30 bg-danger/10 text-danger",
      },
    },
    defaultVariants: { tone: "neutral" },
  },
);

export type StatusPillTone = VariantProps<typeof statusPillVariants>["tone"];

export function statusPillClass({
  tone,
  className,
}: { tone?: StatusPillTone; className?: string } = {}) {
  return cn(statusPillVariants({ tone }), className);
}
