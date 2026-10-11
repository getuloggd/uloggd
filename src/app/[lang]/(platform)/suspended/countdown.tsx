"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The label over each of the screen's facts. */
const eyebrow = "text-9 font-[650] tracking-[0.07em] text-muted uppercase";

/**
 * How much of the suspension is left, counting down.
 *
 * The screen used to say "in 6 days" and nothing else, which is the one
 * sentence somebody reads it for and the one it made them work out for
 * themselves from a date. This is the same fact, moving: the two largest
 * units that still matter, and a bar for how much of the sentence has been
 * served.
 *
 * It starts from the moment the server rendered and only ticks once the page
 * is running. Both sides computing "now" on their own meant the text the
 * server sent and the text the browser drew disagreed, and in the last hour,
 * when seconds show, they always did.
 */
export function SuspensionCountdown({
  from,
  until,
  renderedAt,
  lang,
}: {
  from: string;
  until: string;
  /** The server's clock when it drew the page, so both sides agree first. */
  renderedAt: number;
  lang: UiLang;
}) {
  const ends = new Date(until).getTime();
  const started = new Date(from).getTime();
  const [now, setNow] = useState(renderedAt);
  // Every second, because the last minute of a suspension is the one somebody
  // is actually watching, and this is the only thing on the screen that moves.
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, ends - now);

  if (left === 0)
    return (
      <div className="grid w-full gap-1 rounded-12 border border-success/40 bg-inset px-4 py-3.5">
        <strong className="text-16 font-[640] text-success">
          {tri(
            lang,
            "A suspensão terminou",
            "The suspension is over",
            "La suspensión terminó",
          )}
        </strong>
        <Link
          href={`/${lang}`}
          prefetch={false}
          className="mt-1.5 justify-self-start text-12 font-[620] text-brand-bright no-underline hover:underline"
          data-ui
        >
          {tri(
            lang,
            "Continuar no uloggd",
            "Continue to uloggd",
            "Continuar en uloggd",
          )}
        </Link>
      </div>
    );

  const total = Math.max(1, ends - started);
  const served = Math.min(100, Math.max(0, ((total - left) / total) * 100));
  const seconds = Math.floor(left / 1000);
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;

  const unit = (
    value: number,
    pt: [string, string],
    en: [string, string],
    es: [string, string],
  ) =>
    `${value} ${tri(lang, value === 1 ? pt[0] : pt[1], value === 1 ? en[0] : en[1], value === 1 ? es[0] : es[1])}`;
  const parts = days
    ? [
        unit(days, ["dia", "dias"], ["day", "days"], ["día", "días"]),
        unit(hours, ["hora", "horas"], ["hour", "hours"], ["hora", "horas"]),
      ]
    : hours
      ? [
          unit(hours, ["hora", "horas"], ["hour", "hours"], ["hora", "horas"]),
          unit(
            minutes,
            ["minuto", "minutos"],
            ["minute", "minutes"],
            ["minuto", "minutos"],
          ),
        ]
      : [
          unit(
            minutes,
            ["minuto", "minutos"],
            ["minute", "minutes"],
            ["minuto", "minutos"],
          ),
          unit(
            rest,
            ["segundo", "segundos"],
            ["second", "seconds"],
            ["segundo", "segundos"],
          ),
        ];

  return (
    <div className="grid w-full gap-1 rounded-12 border border-control bg-inset px-4 py-3.5">
      <small className={eyebrow}>
        {tri(lang, "Tempo restante", "Time left", "Tiempo restante")}
      </small>
      <strong className="text-19 font-[640] tracking-[-0.02em] text-fg tabular-nums sm:text-[1.375rem]">
        {parts.join(tri(lang, " e ", " and ", " y "))}
      </strong>
      <span
        className="relative mt-2 h-1 overflow-hidden rounded-full bg-line-strong"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(served)}
        aria-label={tri(
          lang,
          "Parte da suspensão já cumprida",
          "Part of the suspension already served",
          "Parte de la suspensión ya cumplida",
        )}
      >
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full bg-danger")}
          style={{ width: `${served}%` }}
        />
      </span>
    </div>
  );
}
