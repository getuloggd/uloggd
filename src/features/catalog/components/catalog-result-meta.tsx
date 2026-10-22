import Link from "next/link";
import { Star } from "lucide-react";
import {
  GameMetaLine,
  MetaSeparator,
  metaFactCutClass,
  metaLineClass,
} from "@/features/games/components/game-meta-line";
import { shortPlatform } from "@/features/games/game-company";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The community's score as the company page's rail writes it, the number
 * and a gold star, at the line's size. Read as "Comunidade 88/100": the
 * number alone, out of a hundred, said nothing about whose score it was.
 */
function CommunityScore({ rating, lang }: { rating: number; lang: UiLang }) {
  return (
    <span className="flex flex-none items-center gap-0.5 font-[650] text-gold tabular-nums">
      <span aria-hidden>{rating}</span>
      <Star size={10} aria-hidden fill="currentColor" className="flex-none" />
      <span className="sr-only">{`${uiText(lang).community} ${rating}/100`}</span>
    </span>
  );
}

/**
 * The small print under a catalogue result's name: two lines, each held to
 * one line of its own (`metaLineClass`), so the card is the same height
 * whatever they say. First the year and the studio, each a link
 * (`GameMetaLine`); then the community's score and the platform.
 *
 * It was one sentence wrapped over two lines and clipped after the second,
 * so a long studio ("Bandai Namco Entertainment") or platform
 * ("PlayStation 5") cut the score off mid-line. Now each fact keeps its
 * line: the year and the score are never cut, and the studio and the
 * platform give way with an ellipsis inside their own words. The score
 * leads its line for that reason; with none, the platform has the line to
 * itself.
 *
 * The platform leads to the search for its games when the filter knows it
 * by that name (`platformId`, from the filter's own list); otherwise it is
 * only a word. IGDB's platform names carry a parenthetical nobody says out
 * loud, "PC (Microsoft Windows)", so the line says the short one
 * (`shortPlatform`). The sentence about there being no score was the
 * longest fact of the line and the least worth saying.
 */
export function CatalogResultMeta({
  game,
  platformId,
  rating,
  lang,
}: {
  game: {
    releaseYear: number | null;
    platforms: readonly string[];
    developers?: readonly string[] | null;
    publishers?: readonly string[] | null;
    primaryCompany?: { name: string; slug: string } | null;
  };
  platformId: number | undefined;
  rating: number | null;
  lang: UiLang;
}) {
  const platform = shortPlatform(game.platforms[0]);
  return (
    <>
      <GameMetaLine game={game} lang={lang} oneLine />
      {(rating !== null || platform) && (
        <span data-meta-line className={metaLineClass}>
          {rating !== null && <CommunityScore rating={rating} lang={lang} />}
          {rating !== null && platform && <MetaSeparator />}
          {platform &&
            (platformId ? (
              <Link
                className={cn("game-meta-link", metaFactCutClass)}
                href={`/${lang}/search?platforms=${platformId}`}
                prefetch={false}
                aria-label={tri(
                  lang,
                  `Jogos para ${platform}`,
                  `Games on ${platform}`,
                  `Juegos para ${platform}`,
                )}
              >
                {platform}
              </Link>
            ) : (
              <span className={metaFactCutClass}>{platform}</span>
            ))}
        </span>
      )}
    </>
  );
}
