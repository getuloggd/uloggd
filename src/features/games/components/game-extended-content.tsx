import { getMediaUrl } from "@/features/media/media-url";
import Image from "next/image";
import { calendarDateFromSeconds } from "@/shared/utils/dates";
import { CalendarDays, ExternalLink, Play } from "lucide-react";
import type { GameDetail } from "@/integrations/igdb/igdb";
import { RelatedGamesTabs, type SavedState } from "./related-games-tabs";
import { gameSectionCountClass, gameSectionRowClass } from "./game-ui";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export function GameExtendedContent({
  game,
  groups,
  saved,
  lang,
  enabled,
  sections = ["updates", "links"],
  showRelated = true,
}: {
  game: GameDetail;
  groups: GameDetail["related"];
  saved: Record<number, SavedState>;
  lang: UiLang;
  enabled: boolean;
  /** Trailers are not here: they play in the media viewer, with the gallery. */
  sections?: ("updates" | "links")[];
  showRelated?: boolean;
}) {
  const eventDate = (timestamp: number | null) =>
    timestamp ? calendarDateFromSeconds(timestamp, lang) : null;

  return (
    <div className="game-primary-sections">
      {sections.includes("updates") && game.events.length > 0 && (
        <section className="game-section">
          <header className={gameSectionRowClass}>
            <h2 className={sectionTitleClass}>
              {tri(
                lang,
                "Notícias e eventos",
                "News and events",
                "Noticias y eventos",
              )}
            </h2>
            <small className={gameSectionCountClass}>
              {game.events.length}
            </small>
          </header>
          <div className="game-event-list">
            {game.events.map((event) => {
              const href =
                event.liveStreamUrl ||
                `https://www.igdb.com/events/${event.slug}`;
              return (
                <a key={event.id} href={href} target="_blank" rel="noreferrer">
                  <div className="game-event-image">
                    {event.imageUrl ? (
                      <Image
                        src={getMediaUrl(event.imageUrl)}
                        alt=""
                        fill
                        sizes="90px"
                      />
                    ) : (
                      <CalendarDays size={18} />
                    )}
                  </div>
                  <div>
                    <span>{eventDate(event.startTimestamp)}</span>
                    <h3>{event.name}</h3>
                    {event.description && <p>{event.description}</p>}
                  </div>
                  {event.liveStreamUrl ? (
                    <Play size={15} />
                  ) : (
                    <ExternalLink size={14} />
                  )}
                </a>
              );
            })}
          </div>
        </section>
      )}
      {sections.includes("links") && game.websites.length > 0 && (
        <section className="game-section game-links-section">
          <header className={gameSectionRowClass}>
            <h2 className={sectionTitleClass}>Links</h2>
          </header>
          <div>
            {game.websites.map((website) => {
              const host = new URL(website).hostname.replace(/^www\./, "");
              return (
                <a
                  key={website}
                  href={website}
                  target="_blank"
                  rel="noreferrer"
                >
                  {host}
                  <ExternalLink size={12} />
                </a>
              );
            })}
          </div>
        </section>
      )}
      {showRelated && (
        <RelatedGamesTabs
          groups={groups}
          saved={saved}
          lang={lang}
          enabled={enabled}
        />
      )}
    </div>
  );
}
