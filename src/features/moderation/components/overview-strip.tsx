"use client";

import {
  isOverdue,
  shortAge,
  shortDuration,
} from "@/features/moderation/cases";
import type { ModerationOverview } from "@/features/moderation/types";
import { useNow } from "@/shared/hooks/use-now";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Tile = {
  key: string;
  label: string;
  value: string;
  /** What the number counts or covers, on the line under it. */
  unit?: string;
  tone?: "danger" | "warning";
  /** Below which width the tile steps aside: the strip is one row everywhere. */
  from?: "sm" | "lg";
};

/**
 * The numbers above the queue: what is waiting, what is urgent, how long the
 * oldest has waited, what is the reader's, and how the day is going. One row
 * at every width, with the less pressing numbers stepping aside on a phone
 * and a tablet rather than wrapping into a block above the work.
 *
 * Only an urgent number takes a colour: critical cases in the danger colour
 * when there are any, the oldest wait in the warning colour once it is past
 * a day.
 */
export function OverviewStrip({
  overview,
  lang,
}: {
  overview: ModerationOverview;
  lang: UiLang;
}) {
  const now = useNow(60_000);
  const n = (value: number) => value.toLocaleString(lang);
  const oldest = overview.oldest_open_at;
  const tiles: Tile[] = [
    {
      key: "open",
      label: tri(lang, "Casos abertos", "Open cases", "Casos abiertos"),
      value: n(overview.open_cases),
      unit:
        overview.open_reports !== overview.open_cases
          ? tri(
              lang,
              `${n(overview.open_reports)} denúncias`,
              `${n(overview.open_reports)} reports`,
              `${n(overview.open_reports)} denuncias`,
            )
          : undefined,
    },
    {
      key: "critical",
      label: tri(lang, "Críticos", "Critical", "Críticos"),
      value: n(overview.critical_open),
      tone: overview.critical_open > 0 ? "danger" : undefined,
    },
    {
      key: "oldest",
      label: tri(lang, "Maior espera", "Longest wait", "Mayor espera"),
      value: oldest ? shortAge(oldest, now, lang) : "0",
      tone: oldest && isOverdue(oldest, now) ? "warning" : undefined,
    },
    {
      key: "mine",
      label: tri(lang, "Com você", "With you", "Contigo"),
      value: n(overview.mine_reviewing),
      from: "sm",
    },
    {
      key: "resolved",
      label: tri(lang, "Resolvidos hoje", "Resolved today", "Resueltos hoy"),
      value: n(overview.resolved_today),
      from: "lg",
    },
    {
      key: "dismissed",
      label: tri(
        lang,
        "Descartados hoje",
        "Dismissed today",
        "Descartados hoy",
      ),
      value: n(overview.dismissed_today),
      from: "lg",
    },
    {
      key: "median",
      label: tri(
        lang,
        "Tempo até decidir",
        "Time to decide",
        "Tiempo a decidir",
      ),
      value:
        overview.median_decision_seconds_7d === null
          ? tri(lang, "sem dados", "no data", "sin datos")
          : shortDuration(overview.median_decision_seconds_7d, lang),
      // The median over the last week.
      unit:
        overview.median_decision_seconds_7d === null
          ? undefined
          : tri(lang, "mediana, 7 dias", "median, 7 days", "mediana, 7 días"),
      from: "lg",
    },
  ];
  return (
    <dl
      className="m-0 grid min-w-0 grid-cols-3 overflow-hidden rounded-12 border border-edge bg-panel sm:grid-cols-4 lg:grid-cols-7"
      aria-label={tri(lang, "Visão geral", "Overview", "Resumen")}
      data-overview
    >
      {tiles.map((tile) => (
        <div
          key={tile.key}
          className={cn(
            "grid min-w-0 content-start gap-0.5 border-l border-line px-3 py-2.5 first:border-l-0 sm:px-3.5",
            tile.from === "sm" && "max-sm:hidden",
            tile.from === "lg" && "max-lg:hidden",
          )}
          data-metric={tile.key}
        >
          {/* Three lines in every tile, as the skeleton draws them: the
              label, the number, and under it what the number counts or
              covers ("20 denúncias", "mediana, 7 dias"). Beside the number
              that line was cut at 1024 to 1440 in all three languages, and
              a value of two words ("3 h") wrapped. */}
          <dt className="truncate text-11 text-muted">{tile.label}</dt>
          <dd className="m-0 grid min-w-0 gap-0.5">
            <span
              className={cn(
                "truncate text-18 leading-tight font-semibold text-fg tabular-nums",
                tile.tone === "danger" && "text-danger",
                tile.tone === "warning" && "text-warning",
              )}
              // The server and the browser read the clock a moment apart.
              suppressHydrationWarning
            >
              {tile.value}
            </span>
            <span
              className="block h-4 truncate text-11 leading-4 text-muted tabular-nums"
              aria-hidden={tile.unit ? undefined : true}
            >
              {tile.unit}
            </span>
          </dd>
        </div>
      ))}
    </dl>
  );
}
