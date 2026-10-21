"use client";
import type { SocialEntry } from "@/features/activity/types";

import Link from "next/link";
import { ArrowRight, Star } from "lucide-react";
import { useApi } from "@/shared/hooks/use-api";
import {
  HOME_UPDATES,
  homeSectionLinkClass,
  homeSectionRowClass,
} from "./home-ui";
import { LoadError } from "@/components/ui/load-error";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import { StreamSkeleton } from "@/features/activity/components/stream-skeleton";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { HOME_RECENT_REVIEWS } from "@/features/home/featured-reviews";

/**
 * What the community has been doing, in the two shapes the home page shows it.
 *
 * One read serving both sections: the reviews section takes the four newest
 * reviews and the timeline takes the six newest of everything else, which is why
 * it was one `getActivity` on the server. It is one read here too, from the
 * browser.
 *
 * This was the last thing holding the document open. The individual reviews,
 * logs, shots and clips each have their own page and those are what search
 * engines index; a rolling feed of the newest few is not something anybody
 * arrives at from a search result, so nothing is lost by filling it in once the
 * page is already on screen.
 */
export function CommunityFeed({
  lang,
  viewerId,
}: {
  lang: UiLang;
  viewerId: string | null;
}) {
  const feed = useApi<{ data: SocialEntry[] }>("/activity?limit=18", {
    keepPrevious: true,
  });
  const entries = feed.payload?.data ?? [];
  // The four newest: the highlights' featured reviews are chosen from the
  // ones before these, so no review is on the home twice.
  const reviews = entries
    .filter((entry) => entry.kind === "review")
    .slice(0, HOME_RECENT_REVIEWS);
  const updates = entries
    .filter((entry) => entry.kind !== "review")
    .slice(0, HOME_UPDATES);

  return (
    <>
      <section
        className="home-reviews-section"
        aria-labelledby="community-reviews-title"
      >
        <div className={homeSectionRowClass}>
          <h2 id="community-reviews-title" className={sectionTitleClass}>
            {tri(
              lang,
              "Avaliações recentes",
              "Recent reviews",
              "Reseñas recientes",
            )}
          </h2>
          {/* The way out of the four slots. Three hundred and seventy-six
              reviews exist and this section shows four of them, so without this
              the rest are only reachable by somebody who thinks to open advanced
              search and notice a new tab. */}
          <Link
            href={`/${lang}/search?scope=reviews`}
            className={homeSectionLinkClass}
            data-ui
          >
            {tri(lang, "Ver todas", "See all", "Ver todas")}
            <ArrowRight size={15} aria-hidden />
          </Link>
        </div>
        {feed.loading && !feed.payload ? (
          <StreamSkeleton posts="reviews" count={HOME_RECENT_REVIEWS} />
        ) : feed.error && !feed.payload ? (
          // Not "the next reviews will appear here": that is a claim about the
          // community, and the page only knows its request failed.
          <LoadError lang={lang} onRetry={feed.reload} />
        ) : reviews.length > 0 ? (
          <ActivityStream
            entries={reviews}
            lang={lang}
            viewerId={viewerId}
            onEntryRemoved={() => void feed.reload()}
          />
        ) : (
          <div className="home-community-empty">
            <Star size={18} />
            <p>
              {tri(
                lang,
                "As próximas avaliações públicas da comunidade aparecem aqui.",
                "The community's next public reviews will appear here.",
                "Las próximas reseñas públicas de la comunidad aparecerán aquí.",
              )}
            </p>
          </div>
        )}
      </section>

      {/* Only while it has something in it. This section carries what is not
          a review (sessions, shots and clips, journals), and with none of those
          the page ended on a heading over a box reading "nothing logged yet,
          public reviews and sessions will appear here", directly underneath
          four reviews. */}
      {(feed.loading || updates.length > 0) && (
        <section
          className="home-activity-section"
          aria-labelledby="community-updates-title"
        >
          <div className={homeSectionRowClass}>
            <h2 id="community-updates-title" className={sectionTitleClass}>
              {tri(
                lang,
                "Últimos registros da comunidade",
                "Latest community logs",
                "Últimos registros de la comunidad",
              )}
            </h2>
          </div>
          {feed.loading && !feed.payload ? (
            <StreamSkeleton posts="updates" count={HOME_UPDATES} tight />
          ) : feed.error && !feed.payload ? null : (
            <ActivityStream
              entries={updates}
              lang={lang}
              viewerId={viewerId}
              tight
              onEntryRemoved={() => void feed.reload()}
            />
          )}
        </section>
      )}
    </>
  );
}
