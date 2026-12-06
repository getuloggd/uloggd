import { Flame } from "lucide-react";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** "1 dia", "12 dias", in the reader's language. */
export function missionDaysText(lang: UiLang, n: number) {
  return n === 1
    ? tri(lang, "1 dia", "1 day", "1 día")
    : tri(lang, `${n} dias`, `${n} days`, `${n} días`);
}

/**
 * Somebody's mission streak as the profile's header shows it: a flame and
 * the days, with the best beside it in small type while the streak is
 * below it, and both named in the hint and for assistive technology.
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
  const name = tri(
    lang,
    "Sequência de missões",
    "Mission streak",
    "Racha de misiones",
  );
  const best = `${tri(lang, "Melhor", "Best", "Mejor")}: ${missionDaysText(lang, streak.best)}`;
  return (
    <Tooltip label={`${name} · ${best}`}>
      <p
        data-mission-streak={streak.current}
        className={cn(
          "m-0 inline-flex min-w-0 items-center gap-1 text-12 whitespace-nowrap",
          className,
        )}
      >
        <Flame
          size={14}
          aria-hidden
          className={cn(
            "flex-none",
            streak.current > 0 ? "text-warning" : "text-muted",
          )}
        />
        <span className="sr-only">{name}:</span>
        <span className="font-semibold text-fg tabular-nums">
          {missionDaysText(lang, streak.current)}
        </span>
        {streak.best > streak.current ? (
          <span className="text-11 text-muted tabular-nums">
            {tri(
              lang,
              `melhor ${streak.best}`,
              `best ${streak.best}`,
              `mejor ${streak.best}`,
            )}
          </span>
        ) : (
          <span className="sr-only">, {best}</span>
        )}
      </p>
    </Tooltip>
  );
}
