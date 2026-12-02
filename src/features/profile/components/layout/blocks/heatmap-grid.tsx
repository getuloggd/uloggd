"use client";

import { useState, type CSSProperties } from "react";
import type { HeatmapBlockData } from "@/features/profile/layout/block-data";
import { dayTime } from "@/features/profile/layout/block-data";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { heatmapFrameClass, heatmapGridClass } from "./heatmap-classes";

/** Monday first, the way the site's three languages write a week. */
const WEEKDAYS: Record<"pt" | "en" | "es", readonly string[]> = {
  pt: ["S", "T", "Q", "Q", "S", "S", "D"],
  en: ["M", "T", "W", "T", "F", "S", "S"],
  es: ["L", "M", "X", "J", "V", "S", "D"],
};

/**
 * A day's shade, from nothing to the busiest day, in the theme's accent. Four
 * steps after empty, as the legend shows them.
 */
export const HEATMAP_SHADES = [
  "bg-inset",
  "bg-brand-bright/25",
  "bg-brand-bright/45",
  "bg-brand-bright/70",
  "bg-brand-bright",
] as const;

export function heatmapLevel(count: number, max: number) {
  if (count <= 0 || max <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / max) * 4)));
}

function activities(lang: UiLang, count: number) {
  const number = new Intl.NumberFormat(lang).format(count);
  return tri(
    lang,
    `${number} ${count === 1 ? "atividade" : "atividades"}`,
    `${number} ${count === 1 ? "activity" : "activities"}`,
    `${number} ${count === 1 ? "actividad" : "actividades"}`,
  );
}

/** The sentence under the map: the whole window, or the day under the pointer. */
export function heatmapCaption(
  lang: UiLang,
  data: HeatmapBlockData,
  day?: HeatmapBlockData["days"][number],
) {
  if (day) {
    const date = calendarDate(day.day, lang, "dayMonth");
    return day.count
      ? `${date}: ${activities(lang, day.count)}`
      : tri(
          lang,
          `${date}: nenhuma atividade`,
          `${date}: no activity`,
          `${date}: ninguna actividad`,
        );
  }
  const active = new Intl.NumberFormat(lang).format(data.active);
  return tri(
    lang,
    `${activities(lang, data.total)} em ${active} ${data.active === 1 ? "dia" : "dias"}`,
    `${activities(lang, data.total)} on ${active} ${data.active === 1 ? "day" : "days"}`,
    `${activities(lang, data.total)} en ${active} ${data.active === 1 ? "día" : "días"}`,
  );
}

/**
 * The map itself: a column per week, a row per weekday, labelled on the
 * left, and under it what was counted with the "Menos ... Mais" legend.
 * Pointing at a day says what it held in the line under the map, so the
 * squares need no tooltip each. The squares are one picture for assistive
 * technology, named by that line's sentence for the whole window.
 */
export function HeatmapGrid({
  data,
  lang,
}: {
  data: HeatmapBlockData;
  lang: UiLang;
}) {
  const [hovered, setHovered] = useState<number | null>(null);
  const lead = (new Date(dayTime(data.days[0].day)).getUTCDay() + 6) % 7;
  const cells: (HeatmapBlockData["days"][number] | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...data.days,
  ];
  while (cells.length % 7) cells.push(null);
  const weeks = cells.length / 7;
  const labels =
    WEEKDAYS[lang === "pt-BR" ? "pt" : lang === "es" ? "es" : "en"];
  const day = hovered === null ? undefined : (cells[hovered] ?? undefined);
  const summary = heatmapCaption(lang, data);

  return (
    <div
      style={{ "--weeks": weeks } as CSSProperties}
      className={heatmapFrameClass}
    >
      <div
        role="img"
        aria-label={summary}
        onPointerLeave={() => setHovered(null)}
        className={heatmapGridClass}
      >
        {labels.map((label, index) => (
          <span
            key={index}
            aria-hidden
            className="flex items-center pr-1.5 text-10 leading-none font-semibold text-muted"
          >
            {label}
          </span>
        ))}
        {cells.map((cell, index) => (
          <span
            key={index}
            aria-hidden
            onPointerEnter={cell ? () => setHovered(index) : undefined}
            className={cn(
              "aspect-square min-w-0 rounded-[3px]",
              cell
                ? HEATMAP_SHADES[heatmapLevel(cell.count, data.max)]
                : "invisible",
              cell && hovered === index && "outline-1 outline-fg",
            )}
          />
        ))}
      </div>
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p aria-hidden className="min-w-0 text-11 text-muted tabular-nums">
          {heatmapCaption(lang, data, day)}
        </p>
        <span
          aria-hidden
          className="flex flex-none items-center gap-1 text-10 text-muted"
        >
          {tri(lang, "Menos", "Less", "Menos")}
          {HEATMAP_SHADES.map((shade) => (
            <span key={shade} className={cn("size-2.5 rounded-[3px]", shade)} />
          ))}
          {tri(lang, "Mais", "More", "Más")}
        </span>
      </div>
    </div>
  );
}
