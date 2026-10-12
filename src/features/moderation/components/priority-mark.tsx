"use client";

import { OctagonAlert } from "lucide-react";
import { priorityPhrase } from "@/features/moderation/cases";
import type { CasePriority } from "@/features/moderation/types";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const BARS: Record<Exclude<CasePriority, "critical">, number> = {
  high: 3,
  normal: 2,
  low: 1,
};

/**
 * How urgent a case is, as a mark a column can hold: three bars filled to the
 * level, and for critical a red stop sign, the only red in the list. Every
 * card used to be edged in red, so the critical one barely stood out.
 *
 * The level is said in words too, for a screen reader and on hover by the
 * row it sits in.
 */
export function PriorityMark({
  level,
  lang,
  className,
}: {
  level: CasePriority;
  lang: UiLang;
  className?: string;
}) {
  const label = priorityPhrase(level, lang);
  if (level === "critical")
    return (
      <span
        className={cn(
          "grid size-4 flex-none place-items-center text-danger",
          className,
        )}
        data-priority={level}
      >
        <OctagonAlert size={15} strokeWidth={2.2} aria-hidden />
        <span className="sr-only">{label}</span>
      </span>
    );
  const filled = BARS[level];
  return (
    <span
      className={cn(
        "inline-flex h-4 w-4 flex-none items-end justify-center gap-0.5 pb-0.5",
        className,
      )}
      data-priority={level}
    >
      {[1, 2, 3].map((bar) => (
        <span
          key={bar}
          aria-hidden
          className={cn(
            "w-0.75 rounded-2",
            bar === 1 ? "h-1.5" : bar === 2 ? "h-2.25" : "h-3",
            bar <= filled ? "bg-dim" : "bg-line-strong",
          )}
        />
      ))}
      <span className="sr-only">{label}</span>
    </span>
  );
}
