import { CalendarClock, CalendarDays } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { releasesGridClass } from "@/features/library/components/releases-header";
import {
  releaseCalendar,
  type CalendarGame,
} from "@/features/library/release-calendar";
import type { WishlistReleaseState } from "@/features/library/server/api/wishlist-releases";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate, calendarDateFromSeconds } from "@/shared/utils/dates";

export type ReleaseCalendarGame = CalendarGame & {
  state: WishlistReleaseState;
};

const DAY = 86_400;

/** "Hoje", "Amanhã", "em 5 dias", up to a month; nothing further out. */
export function releaseCountdown(
  timestamp: number,
  nowMs: number,
  lang: UiLang,
) {
  const days = Math.round(
    (timestamp - Math.floor(nowMs / 1000 / DAY) * DAY) / DAY,
  );
  if (days <= 0) return tri(lang, "Hoje", "Today", "Hoy");
  if (days === 1) return tri(lang, "Amanhã", "Tomorrow", "Mañana");
  if (days > 31) return null;
  return tri(lang, `em ${days} dias`, `in ${days} days`, `en ${days} días`);
}

/** "Março de 2027": a month's heading, capitalised in every language. */
export function releaseMonthTitle(key: string, lang: UiLang) {
  const text = calendarDate(`${key}-01`, lang, "monthYear");
  return text.charAt(0).toLocaleUpperCase(lang) + text.slice(1);
}

/** "sáb., 5 de dez.": the release day, with its weekday. */
export function releaseDayLabel(timestamp: number, lang: UiLang) {
  return `${calendarDateFromSeconds(timestamp, lang, "weekdayShort")} ${calendarDateFromSeconds(timestamp, lang, "dayMonth")}`;
}

function Card({
  game,
  lang,
  meta,
}: {
  game: ReleaseCalendarGame;
  lang: UiLang;
  meta: string | null;
}) {
  return (
    <li className="min-w-0" data-release-game={game.id}>
      <QuickGameCard
        game={{
          id: game.id,
          slug: game.slug,
          name: game.name,
          coverUrl: game.coverUrl,
          releaseYear: null,
          genres: [],
        }}
        initial={game.state}
        lang={lang}
        meta={meta ?? undefined}
      />
    </li>
  );
}

const HEADING =
  "m-0 flex items-center gap-2 text-16 font-[650] text-fg [&>svg]:text-muted";

/**
 * The calendar: a section per month still to come, each game with its day
 * and how soon, then the games with no day yet. The cards are the site's
 * game cards, so a game can be taken off the wishlist from here.
 */
export function ReleaseCalendarView({
  games,
  lang,
  nowMs,
}: {
  games: ReleaseCalendarGame[];
  lang: UiLang;
  nowMs: number;
}) {
  const { months, undated } = releaseCalendar(games, nowMs);
  if (!months.length && !undated.length)
    return (
      <EmptyState
        icon={CalendarDays}
        title={tri(
          lang,
          "Nada para sair na sua lista de desejos",
          "Nothing coming on your wishlist",
          "Nada por salir en tu lista de deseos",
        )}
        lead={tri(
          lang,
          "Adicione à lista de desejos jogos que ainda vão sair e eles aparecem aqui, mês a mês.",
          "Add games that are still to come to your wishlist and they show up here, month by month.",
          "Añade a tu lista de deseos juegos que todavía van a salir y aparecen aquí, mes a mes.",
        )}
      />
    );
  return (
    <div className="grid gap-10">
      {months.map((month) => (
        <section key={month.key} aria-labelledby={`releases-${month.key}`}>
          <h2 id={`releases-${month.key}`} className={`${HEADING} mb-4`}>
            <CalendarDays size={17} aria-hidden />
            {releaseMonthTitle(month.key, lang)}
          </h2>
          <ul className={releasesGridClass}>
            {month.games.map((game) => {
              const day = releaseDayLabel(game.releaseTimestamp ?? 0, lang);
              const soon = releaseCountdown(
                game.releaseTimestamp ?? 0,
                nowMs,
                lang,
              );
              return (
                <Card
                  key={game.id}
                  game={game}
                  lang={lang}
                  meta={soon ? `${day} · ${soon}` : day}
                />
              );
            })}
          </ul>
        </section>
      ))}
      {undated.length > 0 && (
        <section aria-labelledby="releases-undated">
          <h2 id="releases-undated" className={`${HEADING} mb-1`}>
            <CalendarClock size={17} aria-hidden />
            {tri(lang, "Sem data", "No date yet", "Sin fecha")}
          </h2>
          <p className="m-0 mb-4 text-12 text-muted">
            {tri(
              lang,
              "Ainda sem dia marcado. Avisamos quando sair.",
              "No day set yet. We will tell you when it comes out.",
              "Todavía sin día. Te avisamos cuando salga.",
            )}
          </p>
          <ul className={releasesGridClass}>
            {undated.map((game) => (
              <Card
                key={game.id}
                game={game}
                lang={lang}
                meta={
                  game.releaseTimestamp
                    ? String(
                        new Date(game.releaseTimestamp * 1000).getUTCFullYear(),
                      )
                    : tri(lang, "A definir", "To be announced", "Por anunciar")
                }
              />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
