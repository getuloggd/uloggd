"use client";

import { ChevronDown } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { LoadError } from "@/components/ui/load-error";
import type { ArcadeRereviewCoverage } from "@/features/arcade/contracts";
import { ArcadeIcon } from "@/features/arcade/components/common/arcade-icon";
import {
  consoleButtonClass,
  consoleEyebrowClass,
} from "@/features/moderation/components/console-classes";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { useNow } from "@/shared/hooks/use-now";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import {
  arcadeFailure,
  readArcadeCoverage,
  type ArcadeFailure,
} from "./arcade-request";
import { ArcadeCoverageSkeleton } from "./arcade-skeletons";

/**
 * How much of the published catalogue a person reviewed this quarter, at
 * the top of the Re-revisões queue: the games reviewed within 90 days, those
 * coming due (the weekly run schedules them at 77), those overdue, and the
 * re-reviews waiting; then what the last weekly draw did, and the games
 * coming due or overdue, each opening its re-review or its page in
 * Publicados. It reads on its own, so a failure here never holds up the
 * queue below it.
 */
export function ArcadeCoverage({
  lang,
  refreshKey,
  onOpen,
}: {
  lang: UiLang;
  /** A new value reads again: the queue's refresh, or a decision. */
  refreshKey: number;
  /** Opens a game: its waiting re-review, or its page in Publicados. */
  onOpen: (appId: string, waiting: boolean) => void;
}) {
  const now = useNow();
  const [data, setData] = useState<ArcadeRereviewCoverage | null>(null);
  const [failure, setFailure] = useState<ArcadeFailure | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const listId = useId();

  useEffect(() => {
    const controller = new AbortController();
    void readArcadeCoverage(controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (controller.signal.aborted) return;
        if (answer?.ok) {
          setData(answer.data);
          setFailure(null);
        } else
          setFailure(
            answer ?? { error: "network", reason: null, retryAfter: null },
          );
      });
    return () => controller.abort();
  }, [refreshKey, attempt]);

  return (
    <section
      className="grid min-w-0 gap-3 border-b border-line px-3.5 py-3 sm:px-4"
      aria-labelledby={titleId}
      data-arcade-coverage
    >
      <h3 id={titleId} className={cn(consoleEyebrowClass, "m-0")}>
        {tri(
          lang,
          "Cobertura do trimestre",
          "Quarter coverage",
          "Cobertura del trimestre",
        )}
      </h3>
      {failure && !data ? (
        <LoadError
          lang={lang}
          message={arcadeFailure(failure, lang)}
          onRetry={() => setAttempt((count) => count + 1)}
        />
      ) : !data ? (
        <ArcadeCoverageSkeleton />
      ) : data.eligible === 0 ? (
        <p className="m-0 text-12 leading-normal text-muted">
          {tri(
            lang,
            "Nenhum jogo publicado para cobrir.",
            "No published game to cover.",
            "Ningún juego publicado que cubrir.",
          )}
        </p>
      ) : (
        <>
          <dl className="m-0 grid min-w-0 grid-cols-2 gap-x-3 gap-y-3 sm:grid-cols-4">
            <Figure
              label={tri(
                lang,
                `Revisados em ${data.quarter_days} dias`,
                `Reviewed within ${data.quarter_days} days`,
                `Revisados en ${data.quarter_days} días`,
              )}
              figure="covered"
            >
              {tri(
                lang,
                `${data.covered} de ${data.eligible}`,
                `${data.covered} of ${data.eligible}`,
                `${data.covered} de ${data.eligible}`,
              )}
            </Figure>
            <Figure
              label={tri(lang, "Vencendo", "Coming due", "Por vencer")}
              figure="coming_due"
            >
              {data.coming_due}
            </Figure>
            <Figure
              label={tri(lang, "Atrasados", "Overdue", "Atrasados")}
              figure="overdue"
              warning={data.overdue > 0}
            >
              {data.overdue}
            </Figure>
            <Figure
              label={tri(
                lang,
                "Re-revisões na fila",
                "Re-reviews waiting",
                "Nuevas revisiones en cola",
              )}
              figure="waiting"
            >
              {data.waiting}
            </Figure>
          </dl>
          <p
            className="m-0 text-12 leading-normal text-muted"
            data-coverage-draw
          >
            {drawLine(data, lang, now)}
          </p>
          {data.apps.length > 0 && (
            <>
              <button
                type="button"
                className={consoleButtonClass({
                  size: "sm",
                  className: "justify-self-start",
                })}
                aria-expanded={open}
                aria-controls={listId}
                data-ui
                onClick={() => setOpen((value) => !value)}
              >
                <ChevronDown
                  size={13}
                  className={cn(
                    "transition-transform duration-(--motion-quick) motion-reduce:transition-none",
                    open && "rotate-180",
                  )}
                  aria-hidden
                />
                {tri(
                  lang,
                  `Ver atrasados e vencendo (${data.apps.length})`,
                  `Show overdue and coming due (${data.apps.length})`,
                  `Ver atrasados y por vencer (${data.apps.length})`,
                )}
              </button>
              <ul
                id={listId}
                className="m-0 grid min-w-0 list-none gap-0.5 p-0"
                hidden={!open}
              >
                {data.apps.map((app) => (
                  <li key={app.app_id} className="min-w-0">
                    <button
                      type="button"
                      className={cn(
                        "grid w-full min-w-0 cursor-pointer grid-cols-[32px_minmax(0,1fr)] items-center gap-x-3 rounded-8 px-2 py-2 text-left transition-colors duration-(--motion-quick) hover:bg-quiet-hover",
                        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
                      )}
                      data-ui
                      data-coverage-app={app.app_id}
                      onClick={() =>
                        onOpen(app.app_id, app.waiting_since !== null)
                      }
                    >
                      <ArcadeIcon src={app.icon_url} size={32} />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="truncate text-13 font-semibold text-fg">
                          {app.name}
                        </span>
                        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-11 text-muted">
                          <span>
                            {reviewedAgo(app.days_since_review, lang)}
                          </span>
                          {app.waiting_since && (
                            <>
                              <span aria-hidden>·</span>
                              <span className="inline-flex flex-wrap gap-x-1">
                                {tri(
                                  lang,
                                  "entrou na fila",
                                  "joined the queue",
                                  "entró en la cola",
                                )}{" "}
                                <ModerationTime
                                  value={app.waiting_since}
                                  lang={lang}
                                />
                              </span>
                            </>
                          )}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </section>
  );
}

function Figure({
  label,
  figure,
  warning = false,
  children,
}: {
  label: string;
  figure: string;
  warning?: boolean;
  children: ReactNode;
}) {
  // The figure reads above its name, and after it for a screen reader.
  return (
    <div
      className="flex min-w-0 flex-col-reverse gap-0.5"
      data-coverage-figure={figure}
    >
      <dt className="text-11 leading-snug text-muted">{label}</dt>
      <dd
        className={cn(
          "m-0 text-17 leading-snug font-semibold tabular-nums",
          warning ? "text-warning" : "text-fg",
        )}
      >
        {children}
      </dd>
    </div>
  );
}

/** "revisado há 80 dias", or that no review was ever recorded. */
export function reviewedAgo(days: number | null, lang: UiLang) {
  if (days === null)
    return tri(
      lang,
      "sem revisão registrada",
      "no review recorded",
      "sin revisión registrada",
    );
  return days === 1
    ? tri(
        lang,
        "revisado há 1 dia",
        "reviewed 1 day ago",
        "revisado hace 1 día",
      )
    : tri(
        lang,
        `revisado há ${days} dias`,
        `reviewed ${days} days ago`,
        `revisado hace ${days} días`,
      );
}

/** What the weekly draw did last, or that it is off, or that it never ran. */
function drawLine(data: ArcadeRereviewCoverage, lang: UiLang, now: number) {
  if (data.sample_size === 0)
    return tri(
      lang,
      "Sorteio desligado: só a cobertura do trimestre agenda re-revisões.",
      "The draw is off: only the quarter's coverage schedules re-reviews.",
      "El sorteo está apagado: solo la cobertura del trimestre programa nuevas revisiones.",
    );
  const week = data.weeks[0];
  if (!week)
    return tri(
      lang,
      "Ainda não houve sorteio.",
      "No draw yet.",
      "Todavía no hubo sorteo.",
    );
  // The week's Monday is a calendar day, the same everywhere; the year is
  // said only when it is not this one.
  const thisYear =
    new Date(`${week.week}T00:00:00Z`).getUTCFullYear() ===
    new Date(now).getUTCFullYear();
  const date = calendarDate(week.week, lang, thisYear ? "dayMonth" : "short");
  const one = week.sampled === 1;
  return tri(
    lang,
    `Último sorteio: semana de ${date}, ${week.quarterly} pela cobertura e ${week.sampled} ${one ? "sorteada" : "sorteadas"}.`,
    `Last draw: week of ${date}, ${week.quarterly} by coverage and ${week.sampled} sampled.`,
    `Último sorteo: semana del ${date}, ${week.quarterly} por cobertura y ${week.sampled} ${one ? "sorteada" : "sorteadas"}.`,
  );
}
