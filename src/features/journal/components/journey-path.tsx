import { ChevronDown, Map, Route } from "lucide-react";
import type { DiaryRecord } from "@/features/activity/content-types";
import type { SocialEntry } from "@/features/activity/types";
import { EmptyState } from "@/components/shared/empty-state";
import { PageLinks } from "@/components/shared/page-links";
import {
  sectionRowClass,
  sectionTitleClass,
} from "@/components/shared/page-sections";
import type { JournalImage } from "@/features/journal/journal-images";
import {
  journeyDateClass,
  journeyDayClass,
} from "@/features/journal/journey-page-classes";
import {
  calendarDay,
  foldQuietDays,
  journeyGapLabel,
  journeyMonthLabel,
  quietStretchLabel,
  sessionCountLabel,
  type JourneyDay,
  type JourneyGap,
  type JourneyIndexMonth,
  type JourneyIndexYear,
  type JourneyMoment,
  type JourneyMonth,
  type JourneyReaction,
} from "@/features/journal/journey-timeline";
import { playtime } from "@/features/play/playtime";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarFormatter } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { JourneyIndex, type JourneyMonthHref } from "./journey-index";
import { JourneySessionCard } from "./journey-session-card";

/**
 * A day of more sessions than this shows the first three and folds the
 * rest under one row, so sixteen sessions logged on one day do not make
 * the day a page long.
 */
const FOLD_OVER = 4;
const FOLD_SHOWN = 3;

/**
 * A pause long enough to say, drawn lightly between two days ("3 meses
 * depois"): between months across the timeline, inside a month from the
 * sessions' column, so the line of dates beside it runs on.
 */
function GapMarker({
  gap,
  lang,
  indent = false,
}: {
  gap: JourneyGap;
  lang: UiLang;
  indent?: boolean;
}) {
  return (
    <p
      className={cn(
        "m-0 flex min-w-0 items-center gap-2 text-11 font-medium text-muted",
        indent && "pl-[3.5rem] sm:pl-[4.25rem]",
      )}
      data-journey-gap
    >
      {!indent && (
        <span
          aria-hidden
          className="w-5 flex-none border-t border-dashed border-line-strong sm:w-7"
        />
      )}
      <span className="flex-none">{journeyGapLabel(gap, lang)}</span>
      <span
        aria-hidden
        className="min-w-0 flex-1 border-t border-dashed border-line-strong"
      />
    </p>
  );
}

type SessionParts = {
  images: Record<string, JournalImage[]>;
  moments: Record<string, JourneyMoment[]> | undefined;
  /** How many moments each session has in all, past the ones carried. */
  momentCounts: Record<string, number> | undefined;
  reactions: Record<string, JourneyReaction> | undefined;
  viewerId: string | null;
  ownerEntry: (session: DiaryRecord) => SocialEntry | null;
  /** The run's game, for the names of each session's like and reply. */
  gameName: string;
  lang: UiLang;
};

function SessionItem({
  session,
  ordinal,
  parts,
}: {
  session: DiaryRecord;
  ordinal: number | null;
  parts: SessionParts;
}) {
  return (
    <li className="min-w-0">
      <JourneySessionCard
        session={session}
        ordinal={ordinal}
        images={parts.images[session.id] ?? []}
        moments={parts.moments?.[session.id] ?? []}
        momentCount={parts.momentCounts?.[session.id]}
        reaction={
          parts.reactions
            ? (parts.reactions[session.id] ?? {
                like_count: 0,
                liked_by_viewer: false,
                comment_count: 0,
              })
            : null
        }
        viewerId={parts.viewerId}
        ownerEntry={parts.ownerEntry(session)}
        gameName={parts.gameName}
        lang={parts.lang}
      />
    </li>
  );
}

/** One day: its date in its own column, its sessions beside it. */
function DayRow({
  day,
  showGap,
  parts,
}: {
  day: JourneyDay<DiaryRecord>;
  showGap: boolean;
  parts: SessionParts;
}) {
  const { lang } = parts;
  const date = calendarDay(day.day);
  const several = day.sessions.length > 1;
  const folded = day.sessions.length > FOLD_OVER;
  const shown = folded ? day.sessions.slice(0, FOLD_SHOWN) : day.sessions;
  const rest = folded ? day.sessions.slice(FOLD_SHOWN) : [];
  const item = (session: DiaryRecord, position: number) => (
    <SessionItem
      key={session.id}
      session={session}
      ordinal={several ? position + 1 : null}
      parts={parts}
    />
  );
  return (
    <li className="grid min-w-0 gap-3" data-journey-day={day.day}>
      {showGap && day.gap && <GapMarker gap={day.gap} lang={lang} indent />}
      <div className={journeyDayClass}>
        <time
          dateTime={day.day}
          className={cn(journeyDateClass, "relative z-1")}
        >
          <span
            aria-hidden
            className="text-17 leading-5 font-[680] tracking-[-0.02em] text-fg tabular-nums sm:text-19 sm:leading-6"
          >
            {day.day.slice(8, 10)}
          </span>
          <span
            aria-hidden
            className="mt-0.5 text-9 font-[650] tracking-[0.06em] text-muted uppercase sm:text-10"
          >
            {calendarFormatter(lang, "weekdayShort").format(date)}
          </span>
          <span className="sr-only">
            {calendarFormatter(lang, "withWeekday").format(date)}
          </span>
        </time>
        <div className="grid min-w-0 gap-2">
          <ol className="m-0 grid min-w-0 list-none gap-2 p-0">
            {shown.map(item)}
          </ol>
          {folded && (
            <details className="group/fold min-w-0">
              <summary className="inline-flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-8 border border-dashed border-line-strong px-3 text-11 font-semibold text-dim transition-colors duration-(--motion-quick) hover:bg-quiet-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10 [&::-webkit-details-marker]:hidden">
                <ChevronDown
                  size={14}
                  aria-hidden
                  className="transition-transform duration-(--motion-quick) group-open/fold:rotate-180 motion-reduce:transition-none"
                />
                <span className="group-open/fold:hidden">
                  {tri(
                    lang,
                    `Mais ${rest.length} sessões neste dia`,
                    `${rest.length} more sessions on this day`,
                    `${rest.length} sesiones más este día`,
                  )}
                </span>
                <span className="hidden group-open/fold:inline">
                  {tri(
                    lang,
                    `Ocultar ${rest.length} sessões`,
                    `Hide ${rest.length} sessions`,
                    `Ocultar ${rest.length} sesiones`,
                  )}
                </span>
              </summary>
              <ol className="m-0 mt-2 grid min-w-0 list-none gap-2 p-0">
                {rest.map((session, position) =>
                  item(session, FOLD_SHOWN + position),
                )}
              </ol>
            </details>
          )}
        </div>
      </div>
    </li>
  );
}

/**
 * Whether a session has nothing to read but its date: no words, pictures,
 * moments, length, hour, marks or range, nobody's like or reply, and seen
 * by everybody (who sees it is a fact worth showing).
 */
function quietSession(session: DiaryRecord, parts: SessionParts) {
  const reaction = parts.reactions?.[session.id];
  return (
    !session.note?.trim() &&
    !parts.images[session.id]?.length &&
    !parts.moments?.[session.id]?.length &&
    !session.minutes &&
    !session.started_at &&
    !session.marks_start &&
    !session.marks_finish &&
    !(session.ended_on && session.ended_on > session.played_on) &&
    session.visibility === "PUBLIC" &&
    !reaction?.like_count &&
    !reaction?.comment_count
  );
}

/**
 * Three or more quiet days side by side, as one row that opens onto them:
 * the first and last date on the line of dates, how many days, and the
 * span. Opened, the days are drawn as any day is, with their own actions.
 */
function StretchRow({
  stretch,
  showGap,
  parts,
}: {
  stretch: { days: JourneyDay<DiaryRecord>[]; consecutive: boolean };
  showGap: boolean;
  parts: SessionParts;
}) {
  const { lang } = parts;
  const first = stretch.days[0];
  const last = stretch.days.at(-1)!;
  const dayMonth = calendarFormatter(lang, "dayMonth");
  return (
    <li className="grid min-w-0 gap-3" data-journey-stretch>
      {showGap && first.gap && <GapMarker gap={first.gap} lang={lang} indent />}
      <details className="group/stretch min-w-0">
        <summary
          className={cn(
            journeyDayClass,
            "cursor-pointer list-none rounded-12 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright [&::-webkit-details-marker]:hidden",
          )}
        >
          <span
            aria-hidden
            className={cn(journeyDateClass, "relative z-1 gap-0.5")}
          >
            <span className="text-15 leading-5 font-[680] tracking-[-0.02em] text-fg tabular-nums sm:text-17">
              {first.day.slice(8, 10)}
            </span>
            <span className="h-2 w-px bg-line-strong" />
            <span className="text-15 leading-5 font-[680] tracking-[-0.02em] text-fg tabular-nums sm:text-17">
              {last.day.slice(8, 10)}
            </span>
          </span>
          <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-12 border border-dashed border-line-strong px-3 py-2.5 transition-colors duration-(--motion-quick) group-hover/stretch:bg-quiet-hover sm:px-3.5 sm:py-3">
            <span className="min-w-0 text-12 font-semibold text-dim">
              {quietStretchLabel(
                stretch.days.length,
                stretch.consecutive,
                lang,
              )}
            </span>
            <span className="text-11 text-muted">
              {`${dayMonth.format(calendarDay(first.day))} – ${dayMonth.format(calendarDay(last.day))}`}
            </span>
            <span className="ml-auto inline-flex min-h-8 flex-none items-center gap-1 text-11 font-semibold text-muted transition-colors duration-(--motion-quick) group-hover/stretch:text-fg">
              <ChevronDown
                size={14}
                aria-hidden
                className="transition-transform duration-(--motion-quick) group-open/stretch:rotate-180 motion-reduce:transition-none"
              />
              <span className="group-open/stretch:hidden">
                {tri(
                  lang,
                  "Mostrar os dias",
                  "Show the days",
                  "Mostrar los días",
                )}
              </span>
              <span className="hidden group-open/stretch:inline">
                {tri(
                  lang,
                  "Ocultar os dias",
                  "Hide the days",
                  "Ocultar los días",
                )}
              </span>
            </span>
          </span>
        </summary>
        <ol className="m-0 mt-3 grid min-w-0 list-none gap-3 p-0">
          {stretch.days.map((day, position) => (
            <DayRow
              key={day.day}
              day={day}
              showGap={position > 0}
              parts={parts}
            />
          ))}
        </ol>
      </details>
    </li>
  );
}

/**
 * The journey's path: its sessions by month, then by day, from the first
 * day played. A month is said once, with how many sessions it holds and
 * how long they ran over the whole journey; a day is its date once, with
 * every session of it beside it; a long pause between two days is said
 * lightly where it falls.
 */
export function JourneyPath({
  months,
  index,
  showIndex,
  monthHref,
  total,
  page,
  pageCount,
  pageHref,
  isOwner,
  parts,
}: {
  months: JourneyMonth<DiaryRecord>[];
  index: JourneyIndexYear[];
  /** Whether the journey covers more than one month, so an index helps. */
  showIndex: boolean;
  monthHref: JourneyMonthHref;
  total: number;
  page: number;
  pageCount: number;
  pageHref: (page: number) => string;
  isOwner: boolean;
  parts: SessionParts;
}) {
  const { lang } = parts;
  const monthFacts: Record<string, JourneyIndexMonth> = {};
  for (const year of index)
    for (const month of year.months) monthFacts[month.key] = month;
  return (
    <section
      className="min-w-0"
      aria-labelledby="journey-path-title"
      data-pagination-scope
      data-journey-path
    >
      <header className={cn(sectionRowClass, "mb-4")} data-pagination-start>
        <h2 id="journey-path-title" className={sectionTitleClass}>
          <Route size={18} aria-hidden />
          {tri(
            lang,
            "O caminho desta jornada",
            "This journey's path",
            "El camino de este recorrido",
          )}
        </h2>
        {total > 0 && (
          <span className="flex-none text-11 text-muted tabular-nums">
            {sessionCountLabel(total, lang)}
          </span>
        )}
      </header>
      {showIndex && (
        <div className="mb-5 lg:hidden">
          <JourneyIndex
            years={index}
            hrefFor={monthHref}
            lang={lang}
            variant="strip"
          />
        </div>
      )}
      {months.length ? (
        <>
          <ol className="m-0 grid min-w-0 list-none gap-7 p-0">
            {months.map((month) => {
              const facts = monthFacts[month.key];
              const opening = month.days[0]?.gap;
              return (
                <li
                  key={month.key}
                  id={`month-${month.key}`}
                  className="grid min-w-0 scroll-mt-24 gap-3"
                  data-journey-month={month.key}
                >
                  {opening && <GapMarker gap={opening} lang={lang} />}
                  <h3 className="m-0 flex min-w-0 items-baseline justify-between gap-3 border-b border-line pb-2">
                    <span className="block min-w-0 truncate text-14 font-[650] text-fg first-letter:uppercase">
                      {journeyMonthLabel(month, lang)}
                    </span>
                    {facts && (
                      <span className="flex-none text-11 font-normal text-muted tabular-nums">
                        {sessionCountLabel(facts.count, lang)}
                        {facts.minutes ? ` · ${playtime(facts.minutes)}` : ""}
                      </span>
                    )}
                  </h3>
                  {/* The line of dates: a hairline behind the day column,
                      under each date's own step. */}
                  <ol
                    className={cn(
                      "relative m-0 grid min-w-0 list-none gap-3 p-0",
                      month.days.length > 1 &&
                        "before:absolute before:top-3 before:bottom-3 before:left-[calc(1.375rem-0.5px)] before:w-px before:bg-line sm:before:left-[calc(1.625rem-0.5px)]",
                    )}
                  >
                    {foldQuietDays(month.days, (session) =>
                      quietSession(session, parts),
                    ).map((item, position) =>
                      item.kind === "day" ? (
                        <DayRow
                          key={item.day.day}
                          day={item.day}
                          showGap={position > 0}
                          parts={parts}
                        />
                      ) : (
                        <StretchRow
                          key={item.days[0].day}
                          stretch={item}
                          showGap={position > 0}
                          parts={parts}
                        />
                      ),
                    )}
                  </ol>
                </li>
              );
            })}
          </ol>
          <PageLinks
            page={page}
            pageCount={pageCount}
            hrefFor={pageHref}
            lang={lang}
            label={tri(
              lang,
              "Páginas da jornada",
              "Journey pages",
              "Páginas del recorrido",
            )}
            className="mt-6"
          />
        </>
      ) : (
        <EmptyState
          variant="inline"
          icon={Map}
          title={
            isOwner
              ? tri(
                  lang,
                  "Nenhuma sessão ainda",
                  "No sessions yet",
                  "Aún no hay sesiones",
                )
              : tri(
                  lang,
                  "Nenhuma sessão visível",
                  "No visible sessions",
                  "No hay sesiones visibles",
                )
          }
          lead={
            isOwner
              ? tri(
                  lang,
                  "As sessões que você registrar nesta jornada aparecem aqui, dia a dia.",
                  "The sessions you log in this journey show up here, day by day.",
                  "Las sesiones que registres en este recorrido aparecen aquí, día a día.",
                )
              : tri(
                  lang,
                  "As sessões públicas desta jornada aparecerão aqui.",
                  "Public sessions from this journey will appear here.",
                  "Las sesiones públicas de este recorrido aparecerán aquí.",
                )
          }
        />
      )}
    </section>
  );
}
