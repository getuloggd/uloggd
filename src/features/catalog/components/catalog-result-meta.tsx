import {
  GameMetaLine,
  PlatformFact,
  metaFactCutClass,
  metaLineClass,
} from "@/features/games/components/game-meta-line";
import { shortPlatform } from "@/features/games/game-company";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The small print under a catalogue result's name: two lines, each held to
 * one line of its own (`metaLineClass`), so the card is the same height
 * whatever they say. First the year and the studio, each a link
 * (`GameMetaLine`); then the platform.
 *
 * It was one sentence wrapped over two lines and clipped after the second,
 * so a long studio ("Bandai Namco Entertainment") or platform
 * ("PlayStation 5") ran out of room mid-line. Now each fact keeps its line:
 * the year is never cut, and the studio and the platform give way with an
 * ellipsis inside their own words.
 *
 * The community's score, a number and a gold star, led the second line
 * until the owner took it off the cards (2026-10-23): the game's page keeps
 * its own score panel, and the platform has the line to itself.
 *
 * The platform leads to the search for its games when the filter knows it
 * by that name (`platformId`, from the filter's own list); otherwise it is
 * only a word (`PlatformFact`, named the short way people say it).
 */
export function CatalogResultMeta({
  game,
  platformId,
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
  lang: UiLang;
}) {
  const platform = game.platforms[0];
  return (
    <>
      <GameMetaLine game={game} lang={lang} oneLine />
      {platform && shortPlatform(platform) && (
        <span data-meta-line className={metaLineClass}>
          <PlatformFact
            name={platform}
            id={platformId}
            lang={lang}
            className={metaFactCutClass}
          />
        </span>
      )}
    </>
  );
}
