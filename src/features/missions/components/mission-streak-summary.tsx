import { Flame } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** "1 dia", "12 dias", in the reader's language. */
export function missionDaysText(lang: UiLang, n: number) {
  return n === 1
    ? tri(lang, "1 dia", "1 day", "1 día")
    : tri(lang, `${n} dias`, `${n} days`, `${n} días`);
}

/**
 * Somebody's mission streak and their best, on one line that wraps: the
 * compact form the public profile shows under its badges.
 */
export function MissionStreakSummary({
  lang,
  streak,
  className,
}: {
  lang: UiLang;
  streak: { current: number; best: number };
  className?: string;
}) {
  return (
    <dl
      data-mission-streak={streak.current}
      className={cn(
        "m-0 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-13",
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-1.5">
        <Flame
          size={16}
          aria-hidden
          className={streak.current > 0 ? "text-warning" : "text-muted"}
        />
        <dt className="text-dim">
          {tri(
            lang,
            "Sequência de missões",
            "Mission streak",
            "Racha de misiones",
          )}
        </dt>
        <dd className="m-0 font-semibold text-fg tabular-nums">
          {missionDaysText(lang, streak.current)}
        </dd>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <dt className="text-dim">{tri(lang, "Melhor", "Best", "Mejor")}</dt>
        <dd className="m-0 font-semibold text-fg tabular-nums">
          {missionDaysText(lang, streak.best)}
        </dd>
      </div>
    </dl>
  );
}
