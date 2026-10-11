"use client";

import { Tooltip } from "@/components/ui/tooltip";
import { useNow } from "@/shared/hooks/use-now";
import type { UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { formatRelativeTime } from "@/shared/utils/relative-time";
import { cn } from "@/shared/utils/utils";

/** "10 de outubro de 2026, 14:32", for matching a decision with an email. */
export function absoluteTime(value: string, lang: UiLang) {
  return `${localDate(value, lang, "long")}, ${localDate(value, lang, "time")}`;
}

/**
 * A moment in the console: relative where it is read at a glance, exact on
 * hover. Audits and appeals need the minute; "há 3 semanas" cannot be matched
 * against a notice or an email. The exact time is also in the element's
 * `dateTime` and read out with it, so it is not hover-only for a screen
 * reader.
 */
export function ModerationTime({
  value,
  lang,
  className,
}: {
  value: string;
  lang: UiLang;
  className?: string;
}) {
  // Ticks with the same thirty seconds RelativeTime uses, so "agora" moves on.
  const now = useNow();
  const exact = absoluteTime(value, lang);
  return (
    <Tooltip label={exact}>
      <time
        dateTime={value}
        className={cn("whitespace-nowrap tabular-nums", className)}
        suppressHydrationWarning
      >
        {formatRelativeTime(value, lang, now)}
        {/* The server formats in its own time zone and the browser in the
            reader's, so the two may differ by design. */}
        <span className="sr-only" suppressHydrationWarning>
          {` (${exact})`}
        </span>
      </time>
    </Tooltip>
  );
}
