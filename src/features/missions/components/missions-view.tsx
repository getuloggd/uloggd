import { calendarDate } from "@/shared/utils/dates";
import Link from "next/link";
import {
  Camera,
  CircleCheck,
  Flame,
  LibraryBig,
  ListPlus,
  NotebookPen,
  PenLine,
  ShoppingBag,
  Snowflake,
  Star,
  type LucideIcon,
} from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { statusPillClass } from "@/components/ui/status-pill";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  findMission,
  missionHref,
  type MissionFamily,
  type Tri,
} from "@/features/missions/mission-catalogue";
import { addDays, PROTECTION_EVERY } from "@/features/missions/mission-streak";
import type {
  MissionFollowingAnswer,
  MissionHistoryAnswer,
  MissionsAnswer,
} from "@/features/missions/mission-types";
import { MissionChallenges } from "./mission-challenges";
import { MissionFollowing } from "./mission-following";
import { MissionReset } from "./mission-reset";
import { MissionRepairOffer, MissionReroll } from "./mission-shop";
import { missionsCardClass, missionsGridClass } from "./missions-header";

const FAMILY_ICONS: Record<MissionFamily, LucideIcon> = {
  log_session: NotebookPen,
  add_game: LibraryBig,
  rate_game: Star,
  add_to_list: ListPlus,
  write_review: PenLine,
  share_shot: Camera,
};

const say = (lang: UiLang, text: Tri) => tri(lang, text[0], text[1], text[2]);

function daysText(lang: UiLang, n: number) {
  return n === 1
    ? tri(lang, "1 dia", "1 day", "1 día")
    : tri(lang, `${n} dias`, `${n} days`, `${n} días`);
}

/**
 * The Missões page's body: today's missions and under them the week's and
 * the month's challenges, and beside them from 1024px the streak, the
 * month's calendar and the ranking among the people the reader follows. Draws only what the build knows: a
 * mission a newer release added is left out until this build learns it.
 */
export function MissionsView({
  lang,
  missions,
  history,
  following = null,
}: {
  lang: UiLang;
  missions: MissionsAnswer;
  history: MissionHistoryAnswer | null;
  /** Null when it could not be read, or a replica on the build before. */
  following?: MissionFollowingAnswer | null;
}) {
  const daily = missions.daily.flatMap((mission) => {
    const known = findMission(mission.slug);
    return known ? [{ ...mission, known }] : [];
  });
  // The swap shows only while it can be bought now: one a day, by an
  // account the mineral rules trust, with the copper for it.
  const reroll =
    missions.shop && !missions.shop.reroll.used && !missions.shop.reroll.reason
      ? missions.shop.reroll
      : null;
  return (
    <div className={missionsGridClass}>
      <section aria-labelledby="missions-today" className="grid min-w-0 gap-3">
        {missions.shop && (
          <MissionRepairOffer
            lang={lang}
            today={missions.day}
            offer={missions.shop.repair}
          />
        )}
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="missions-today" className={sectionTitleClass}>
            {tri(
              lang,
              "Missões de hoje",
              "Today's missions",
              "Misiones de hoy",
            )}
          </h2>
          <MissionReset lang={lang} resetsAt={missions.resets_at} />
        </div>
        <p className="m-0 text-13 text-dim">
          {tri(
            lang,
            `${missions.done} de ${missions.daily.length} feitas`,
            `${missions.done} of ${missions.daily.length} done`,
            `${missions.done} de ${missions.daily.length} hechas`,
          )}
        </p>
        <ol className="m-0 grid list-none gap-3 p-0">
          {daily.map((mission) => {
            const Icon = FAMILY_ICONS[mission.known.family];
            return (
              <li
                key={mission.slug}
                data-mission={mission.slug}
                data-done={mission.done || undefined}
                className={cn(
                  missionsCardClass,
                  "flex items-center gap-3 sm:gap-4",
                  mission.done && "border-success/30",
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    "grid size-10 flex-none place-items-center rounded-10 border",
                    mission.done
                      ? "border-success/30 bg-success/10 text-success"
                      : "border-brand/25 bg-brand-wash text-brand-bright",
                  )}
                >
                  {mission.done ? (
                    <CircleCheck size={19} strokeWidth={1.9} />
                  ) : (
                    <Icon size={19} strokeWidth={1.9} />
                  )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <h3 className="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-15 font-semibold text-pretty text-fg">
                    {say(lang, mission.known.name)}
                    {mission.rerolled && (
                      <span className={statusPillClass({})}>
                        {tri(
                          lang,
                          "Trocada hoje",
                          "Swapped today",
                          "Cambiada hoy",
                        )}
                      </span>
                    )}
                  </h3>
                  <p className="m-0 text-13 leading-5 text-pretty text-dim">
                    {say(lang, mission.known.rule)}
                  </p>
                </div>
                {mission.done ? (
                  <span className={statusPillClass({ tone: "success" })}>
                    {tri(lang, "Feita", "Done", "Hecha")}
                  </span>
                ) : (
                  <div className="flex flex-none flex-col items-stretch gap-1.5 sm:flex-row sm:items-center">
                    <Link
                      href={missionHref(lang, mission.known.place)}
                      className={buttonClass({ tone: "neutral", size: "sm" })}
                      data-ui
                    >
                      {tri(lang, "Fazer", "Do it", "Hacer")}
                    </Link>
                    {reroll && (
                      <MissionReroll
                        lang={lang}
                        position={mission.position}
                        name={say(lang, mission.known.name)}
                        offer={reroll}
                      />
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ol>
        {missions.challenges && (
          <div className="mt-6 sm:mt-8">
            <MissionChallenges
              lang={lang}
              challenges={missions.challenges}
              rewards={missions.rewards ?? null}
            />
          </div>
        )}
      </section>
      <div className="grid min-w-0 gap-4">
        <StreakCard lang={lang} streak={missions.streak} />
        {history && <MissionCalendar lang={lang} history={history} />}
        {following && <MissionFollowing lang={lang} following={following} />}
      </div>
    </div>
  );
}

function StreakCard({
  lang,
  streak,
}: {
  lang: UiLang;
  streak: MissionsAnswer["streak"];
}) {
  return (
    <section aria-labelledby="missions-streak" className={missionsCardClass}>
      <h2 id="missions-streak" className={eyebrowClass}>
        {tri(
          lang,
          "Sequência de missões",
          "Mission streak",
          "Racha de misiones",
        )}
      </h2>
      <p className="m-0 mt-2 flex items-center gap-2 text-28 leading-8 font-[660] tracking-[-0.04em] text-fg">
        <Flame
          size={26}
          aria-hidden
          className={streak.current > 0 ? "text-warning" : "text-muted"}
        />
        {daysText(lang, streak.current)}
      </p>
      <p className="m-0 mt-2 text-13 text-dim">
        {streak.today
          ? tri(
              lang,
              "Hoje já conta. Volte amanhã para continuar.",
              "Today already counts. Come back tomorrow to keep it going.",
              "Hoy ya cuenta. Vuelve mañana para seguir.",
            )
          : streak.current > 0
            ? tri(
                lang,
                "Cumpra uma missão hoje para não perder a sequência.",
                "Do a mission today so the streak does not break.",
                "Cumple una misión hoy para no perder la racha.",
              )
            : tri(
                lang,
                "Cumpra uma missão para começar uma sequência.",
                "Do a mission to start a streak.",
                "Cumple una misión para empezar una racha.",
              )}
      </p>
      <dl className="m-0 mt-4 grid grid-cols-2 gap-3 border-t border-line pt-4">
        <div className="flex min-w-0 flex-col gap-1">
          <dt className={eyebrowClass}>
            {tri(lang, "Melhor", "Best", "Mejor")}
          </dt>
          <dd className="m-0 text-15 font-semibold text-fg">
            {daysText(lang, streak.best)}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className={eyebrowClass}>
            {tri(lang, "Proteções", "Protections", "Protecciones")}
          </dt>
          <dd className="m-0 flex items-center gap-1.5 text-15 font-semibold text-fg">
            <Snowflake size={15} aria-hidden className="text-brand-bright" />
            {tri(
              lang,
              `${streak.protections} de ${streak.protections_max}`,
              `${streak.protections} of ${streak.protections_max}`,
              `${streak.protections} de ${streak.protections_max}`,
            )}
          </dd>
          {streak.bought && (
            <dd
              className="m-0 flex items-center gap-1.5 text-12 text-dim"
              data-bought-protections={streak.bought.held}
            >
              <ShoppingBag
                size={13}
                aria-hidden
                className="text-brand-bright"
              />
              {tri(
                lang,
                `+${streak.bought.held} de ${streak.bought.max} comprada`,
                `+${streak.bought.held} of ${streak.bought.max} bought`,
                `+${streak.bought.held} de ${streak.bought.max} comprada`,
              )}
            </dd>
          )}
        </div>
      </dl>
      <p className="m-0 mt-3 text-12 leading-5 text-muted">
        {tri(
          lang,
          `A cada ${PROTECTION_EVERY} dias seguidos você ganha uma proteção, até ${streak.protections_max}. Ela cobre sozinha um dia sem missão.`,
          `Every ${PROTECTION_EVERY} days in a row earn a protection, up to ${streak.protections_max}. It covers a day without a mission on its own.`,
          `Cada ${PROTECTION_EVERY} días seguidos ganas una protección, hasta ${streak.protections_max}. Cubre sola un día sin misión.`,
        )}
      </p>
      {streak.bought && (
        <p className="m-0 mt-2 text-12 leading-5 text-muted">
          {streak.bought.held > 0 && !streak.bought.ready
            ? tri(
                lang,
                "A comprada fica para a próxima semana: uma cobertura comprada por semana. ",
                "The bought one waits for next week: one bought cover a week. ",
                "La comprada queda para la próxima semana: una cobertura comprada por semana. ",
              )
            : null}
          <Link
            href={`/${lang}/shop`}
            className="font-semibold text-brand-bright underline-offset-2 hover:underline"
          >
            {streak.bought.held > 0
              ? tri(lang, "Ver na Loja", "See in the shop", "Ver en la Tienda")
              : tri(
                  lang,
                  "Comprar uma proteção extra na Loja",
                  "Buy an extra protection in the shop",
                  "Comprar una protección extra en la Tienda",
                )}
          </Link>
        </p>
      )}
    </section>
  );
}

/** Monday first, as the site's weeks are. */
function monthCells(month: string) {
  const first = `${month}-01`;
  const [year, monthNumber] = month.split("-").map(Number);
  const length = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  const lead =
    (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7;
  return [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length }, (_, index) => addDays(first, index)),
  ];
}

function MissionCalendar({
  lang,
  history,
}: {
  lang: UiLang;
  history: MissionHistoryAnswer;
}) {
  const byDay = new Map(history.days.map((day) => [day.day, day]));
  const [year, monthNumber] = history.month.split("-").map(Number);
  const title = calendarDate(
    Date.UTC(year, monthNumber - 1, 1),
    lang,
    "monthYear",
  );
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    calendarDate(Date.UTC(2024, 0, 1 + index), lang, "weekdayNarrow"),
  );
  return (
    <section aria-labelledby="missions-calendar" className={missionsCardClass}>
      <h2
        id="missions-calendar"
        className="m-0 text-15 font-semibold text-fg first-letter:uppercase"
      >
        {title}
      </h2>
      <div
        className="mt-3 grid grid-cols-7 gap-1 text-center"
        role="presentation"
      >
        {weekdays.map((weekday, index) => (
          <span
            key={index}
            aria-hidden
            className="text-11 font-semibold text-muted"
          >
            {weekday}
          </span>
        ))}
      </div>
      <ol className="m-0 mt-1 grid list-none grid-cols-7 gap-1 p-0">
        {monthCells(history.month).map((day, index) => {
          if (!day) return <li key={`lead-${index}`} aria-hidden />;
          const entry = byDay.get(day);
          const [, , date] = day.split("-").map(Number);
          const name = calendarDate(day, lang, "long");
          const state = entry?.covered
            ? tri(
                lang,
                "coberto por uma proteção",
                "covered by a protection",
                "cubierto por una protección",
              )
            : entry?.complete
              ? tri(
                  lang,
                  "todas as missões",
                  "every mission",
                  "todas las misiones",
                )
              : entry
                ? tri(
                    lang,
                    `${entry.done} missão feita`,
                    `${entry.done} mission done`,
                    `${entry.done} misión hecha`,
                  )
                : null;
          return (
            <li key={day} className="grid">
              <span
                aria-label={state ? `${name}: ${state}` : name}
                aria-current={day === history.today ? "date" : undefined}
                data-day-state={
                  entry?.covered
                    ? "covered"
                    : entry?.complete
                      ? "complete"
                      : entry
                        ? "done"
                        : undefined
                }
                className={cn(
                  "grid aspect-square min-h-8 place-items-center rounded-8 text-12 tabular-nums",
                  day > history.today ? "text-muted/60" : "text-dim",
                  entry &&
                    !entry.covered &&
                    "bg-brand-wash font-semibold text-brand-bright",
                  entry?.complete && "bg-brand text-white",
                  entry?.covered &&
                    "border border-dashed border-brand/50 text-brand-bright",
                  day === history.today &&
                    "outline-solid outline-2 -outline-offset-2 outline-brand-bright",
                )}
              >
                {entry?.covered ? <Snowflake size={13} aria-hidden /> : date}
              </span>
            </li>
          );
        })}
      </ol>
      <ul className="m-0 mt-3 flex list-none flex-wrap gap-x-4 gap-y-1.5 p-0 text-11 text-muted">
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-4 bg-brand-wash" />
          {tri(lang, "Ao menos uma", "At least one", "Al menos una")}
        </li>
        <li className="flex items-center gap-1.5">
          <span aria-hidden className="size-3 rounded-4 bg-brand" />
          {tri(lang, "Todas", "All three", "Todas")}
        </li>
        <li className="flex items-center gap-1.5">
          <Snowflake size={12} aria-hidden className="text-brand-bright" />
          {tri(lang, "Protegido", "Protected", "Protegido")}
        </li>
      </ul>
    </section>
  );
}
