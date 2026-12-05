import {
  progressShare,
  progressText,
  type BadgeEntry,
} from "@/features/badges/badge-view";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** How far along a badge not yet earned is: a bar and "7/10" beside it. */
export function BadgeProgressBar({
  entry,
  lang,
  className,
}: {
  entry: BadgeEntry;
  lang: UiLang;
  className?: string;
}) {
  if (!entry.progress) return null;
  const share = progressShare(entry.progress);
  const text = progressText(entry, lang);
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", className)}>
      <div
        className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-hover"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={entry.progress.target}
        aria-valuenow={Math.min(entry.progress.current, entry.progress.target)}
        aria-valuetext={text}
      >
        <div
          className="h-full rounded-full bg-brand-bright"
          style={{ width: `${(share * 100).toFixed(1)}%` }}
        />
      </div>
      <span className="flex-none text-11 font-semibold text-muted tabular-nums">
        {text}
      </span>
    </div>
  );
}
