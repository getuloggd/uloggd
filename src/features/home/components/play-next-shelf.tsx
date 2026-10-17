import Link from "next/link";
import { CalendarPlus } from "lucide-react";
import { QuickGameCard } from "@/features/library/components/quick-game-card";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { ShelfCarousel } from "@/components/shared/shelf-carousel";
// The rule from the module that holds it, and the type from the module that
// describes it. This used to take both from lib/play-next, which is
// `server-only`: fine while a server component rendered this shelf, and a build
// error the moment the browser started asking for the shelf itself.
import { weeksSince } from "@/features/home/play-next-idle";
import type { PlayNextEntry } from "@/features/home/server/play-next";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { homeSectionRowClass } from "./home-ui";

/**
 * One shelf of a person's own library, on the page they land on.
 *
 * The card is `QuickGameCard`, the same one every other shelf here uses, so
 * the status menu, the cover fallback and the hover all come along without
 * being written again.
 *
 * The only thing this adds is the note under a game nobody has touched in a
 * while. That is the whole point of the shelf: a library of thirty-six games
 * knows what was abandoned and has never said so.
 */
export function PlayNextShelf({
  id,
  title,
  entries,
  lang,
  showIdleFor,
}: {
  id: string;
  title: string;
  entries: PlayNextEntry[];
  lang: UiLang;
  /** Only the in-progress shelf says how long something has been sitting. */
  showIdleFor?: boolean;
}) {
  if (!entries.length) return null;
  return (
    <section className="home-playing-section" aria-labelledby={`${id}-title`}>
      <div className={homeSectionRowClass}>
        <h2 id={`${id}-title`} className={sectionTitleClass}>
          {title}
        </h2>
      </div>
      <ShelfCarousel
        label={title}
        lang={lang}
        className="home-playing-carousel"
      >
        {entries.map((entry) => {
          const idle = showIdleFor ? weeksSince(entry.updatedAt) : null;
          return (
            <article key={entry.game.id}>
              <QuickGameCard
                game={entry.game}
                initial={entry.state}
                lang={lang}
                enabled
              />
              {idle !== null && (
                <p className="play-next-idle">
                  {tri(
                    lang,
                    `parado há ${idle} semana${idle === 1 ? "" : "s"}`,
                    `untouched for ${idle} week${idle === 1 ? "" : "s"}`,
                    `sin tocar hace ${idle} semana${idle === 1 ? "" : "s"}`,
                  )}
                </p>
              )}
              {/* Only on the shelf of games in progress. A journey is a record
                  of playing something, so the moment it makes sense is the one
                  this shelf is about, and it was previously only offered on the
                  game's own page, a place you have to think to go. */}
              {showIdleFor && (
                <Link
                  prefetch={false}
                  className="play-next-session"
                  href={`/${lang}/game/${entry.game.slug}?session=1`}
                >
                  <CalendarPlus size={13} aria-hidden />
                  {tri(
                    lang,
                    "Registrar sessão",
                    "Log a session",
                    "Registrar sesión",
                  )}
                </Link>
              )}
            </article>
          );
        })}
      </ShelfCarousel>
    </section>
  );
}
