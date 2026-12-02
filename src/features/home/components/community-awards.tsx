"use client";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { LoadError } from "@/components/ui/load-error";
import { sectionTitleClass } from "@/components/shared/page-sections";
import type { AwardPreview } from "@/features/awards/awards";
import { AwardPreviewCard } from "@/features/awards/components/award-preview-card";
import { ListCardSkeleton } from "@/features/lists/components/list-cards-skeleton";
import { useApi } from "@/shared/hooks/use-api";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { homeSectionLinkClass, homeSectionRowClass } from "./home-ui";

/** How many editions the row shows, and how many it asks for to find them. */
const SHOWN = 3;
const ASKED = 8;

/**
 * The community's awards: the published editions people liked most, in the
 * row and the cards the popular lists use (`home-highlight-list-grid`, three
 * across, a row that slides under a finger on a phone).
 *
 * The read is the awards page's own (`/awards` with no owner is the
 * published editions of everybody). A reader also gets their own private
 * editions back from it, so the row keeps the public ones: a home section
 * called the community's is not where somebody's private edition shows.
 *
 * Nothing while there is nothing to show: no heading over an empty row.
 */
export function CommunityAwards({ lang }: { lang: UiLang }) {
  const awards = useApi<{ data: AwardPreview[] }>(
    `/awards?sort=likes&limit=${ASKED}`,
  );
  const shown = (awards.payload?.data ?? [])
    .filter((award) => award.visibility === "PUBLIC")
    .slice(0, SHOWN);
  if (!awards.loading && !awards.error && !shown.length) return null;

  return (
    <section
      className="border-b border-line px-(--home-gutter) pt-6.5 pb-7.5 sm:pt-7.5 sm:pb-8.5"
      aria-labelledby="home-awards-title"
    >
      <div className={homeSectionRowClass}>
        <h2 id="home-awards-title" className={sectionTitleClass}>
          {tri(
            lang,
            "Premiações da comunidade",
            "Community awards",
            "Premios de la comunidad",
          )}
        </h2>
        <Link
          href={`/${lang}/search?scope=awards`}
          className={homeSectionLinkClass}
          data-ui
        >
          {tri(lang, "Ver todas", "See all", "Ver todas")}
          <ArrowRight size={14} aria-hidden />
        </Link>
      </div>
      {awards.error && !awards.payload ? (
        <LoadError lang={lang} onRetry={awards.reload} />
      ) : (
        <div className="@container">
          <div className="home-highlight-list-grid *:self-start">
            {awards.loading && !awards.payload
              ? Array.from({ length: SHOWN }, (_, index) => (
                  <ListCardSkeleton key={index} />
                ))
              : shown.map((award) => (
                  <AwardPreviewCard key={award.id} award={award} lang={lang} />
                ))}
          </div>
        </div>
      )}
    </section>
  );
}
