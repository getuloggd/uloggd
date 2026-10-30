import Link from "next/link";
import { emptyStateClass } from "@/components/shared/empty-state";
import { SafeImage } from "@/features/media/components/safe-image";
import type { TierShape } from "@/features/lists/lists-types";
import {
  isPyramid,
  PYRAMID_CAPACITIES,
  tierCapacities,
} from "@/features/tierlists/pyramid";
import {
  pyramidBoardClass,
  pyramidCoverClass,
  pyramidCoverImageClass,
  pyramidEmptyClass,
  pyramidLabelClass,
  pyramidLabelSpaceClass,
  pyramidPlaceClass,
  pyramidPlacesClass,
  pyramidRowClass,
  tierBoardClass,
  tierColorStyle,
  tierCountClass,
  tierCoverClass,
  tierCoverImageClass,
  tierGamesClass,
  tierLabelClass,
  tierNameClass,
  tierRowClass,
} from "@/features/tierlists/tier-board-classes";
import type {
  TierlistItem,
  TierlistTier,
} from "@/features/tierlists/tierlists";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { Tooltip } from "@/components/ui/tooltip";

/**
 * How many games a tier holds, in its label: "12 jogos". Under 375px the
 * label is too narrow for the word, which stays for screen readers.
 */
export function TierCount({ count, lang }: { count: number; lang: UiLang }) {
  const t = uiText(lang);
  return (
    <span className={tierCountClass}>
      {count.toLocaleString(lang)}
      <span className="max-[374px]:sr-only">
        {" "}
        {count === 1 ? t.gameLower : t.gamesLower}
      </span>
    </span>
  );
}

/**
 * A pyramid row's count against its places, "2/3", in the same pill; read
 * out whole ("2 de 3 jogos"), since a slash says nothing to a screen reader.
 */
export function PyramidCount({
  count,
  capacity,
  lang,
}: {
  count: number;
  capacity: number;
  lang: UiLang;
}) {
  return (
    <span className={tierCountClass}>
      <span aria-hidden>
        {count.toLocaleString(lang)}/{capacity.toLocaleString(lang)}
      </span>
      <span className="sr-only">
        {tri(
          lang,
          `${count} de ${capacity} ${capacity === 1 ? "jogo" : "jogos"}`,
          `${count} of ${capacity} ${capacity === 1 ? "game" : "games"}`,
          `${count} de ${capacity} ${capacity === 1 ? "juego" : "juegos"}`,
        )}
      </span>
    </span>
  );
}

/** A game on the read-only board, a link to its page where the page asks. */
function BoardCover({
  game,
  lang,
  linkGames,
  className,
  imageClassName,
}: {
  game: TierlistItem;
  lang: UiLang;
  linkGames: boolean;
  className: string;
  imageClassName: string;
}) {
  const cover = (
    <SafeImage
      src={game.coverUrl}
      fallbackSrc={game.fallbackUrl}
      alt={game.name}
      width={84}
      height={112}
      unoptimized
      className={imageClassName}
    />
  );
  return linkGames ? (
    <Tooltip label={game.name}>
      <Link
        prefetch={false}
        data-ui
        className={cn(
          className,
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid",
        )}
        href={`/${lang}/game/${game.slug}`}
      >
        {cover}
      </Link>
    </Tooltip>
  ) : (
    <Tooltip label={game.name}>
      <span className={className}>{cover}</span>
    </Tooltip>
  );
}

function itemsByTier(items: TierlistItem[]) {
  const byTier = new Map<string, TierlistItem[]>();
  for (const item of items) {
    const bucket = byTier.get(item.tierId);
    if (bucket) bucket.push(item);
    else byTier.set(item.tierId, [item]);
  }
  return byTier;
}

/**
 * The read-only tierlist: one row per tier, its label block on the left and
 * the games ranked into it on the right. This is the single renderer for a
 * finished board: the detail page shows it, and the editor draws its rows
 * from the same classes (`tier-board-classes.ts`), so what an author
 * arranges is what a reader sees. A pyramid (`shape`) is drawn as one
 * (`PyramidBoard`).
 *
 * `[data-tierlist-board]` and the name's `[data-tier-name]` are the specs'
 * hooks; no stylesheet names them.
 */
export function TierlistBoard({
  tiers,
  items,
  lang,
  linkGames = false,
  shape,
}: {
  tiers: TierlistTier[];
  items: TierlistItem[];
  lang: UiLang;
  linkGames?: boolean;
  /** ROWS, or PYRAMID; an answer without one is rows. */
  shape?: TierShape;
}) {
  if (isPyramid(shape) && tiers.length)
    return (
      <PyramidBoard
        tiers={tiers}
        items={items}
        lang={lang}
        linkGames={linkGames}
      />
    );
  const byTier = itemsByTier(items);

  return (
    <div className={tierBoardClass} data-tierlist-board>
      {tiers.map((tier) => {
        const games = byTier.get(tier.id) ?? [];
        return (
          <div
            className={tierRowClass}
            style={tierColorStyle(tier.color)}
            key={tier.id}
          >
            <div className={tierLabelClass}>
              <Tooltip label={tier.label}>
                <span className={tierNameClass(tier.label)} data-tier-name>
                  {tier.label}
                </span>
              </Tooltip>
              <TierCount count={games.length} lang={lang} />
            </div>
            <div className={tierGamesClass}>
              {games.map((game) => (
                <BoardCover
                  key={game.igdbId}
                  game={game}
                  lang={lang}
                  linkGames={linkGames}
                  className={tierCoverClass}
                  imageClassName={tierCoverImageClass}
                />
              ))}
            </div>
          </div>
        );
      })}
      {!tiers.length && (
        <p className={emptyStateClass({ variant: "inline" })}>
          {tri(
            lang,
            "Nenhuma tier ainda.",
            "No tiers yet.",
            "Ninguna tier todavía.",
          )}
        </p>
      )}
    </div>
  );
}

/**
 * A pyramid, read-only: its five rows centred one under the other, each
 * its colour block (the name over "2/3") and exactly its places, the games
 * first and the places nobody filled as outlines in the tier's colour, so
 * the shape shows whole however few games it holds
 * (`tier-board-classes.ts`). `[data-pyramid]` and each row's
 * `[data-capacity]` are the specs' hooks.
 */
function PyramidBoard({
  tiers,
  items,
  lang,
  linkGames,
}: {
  tiers: TierlistTier[];
  items: TierlistItem[];
  lang: UiLang;
  linkGames: boolean;
}) {
  const byTier = itemsByTier(items);
  const capacities = tierCapacities(tiers, "PYRAMID");
  return (
    <div className={pyramidBoardClass} data-tierlist-board data-pyramid>
      {tiers.map((tier, index) => {
        const games = byTier.get(tier.id) ?? [];
        const capacity = capacities[index] ?? index + 1;
        return (
          <div
            className={pyramidRowClass}
            style={tierColorStyle(tier.color)}
            key={tier.id}
            data-capacity={capacity}
          >
            <div className={pyramidLabelClass}>
              <Tooltip label={tier.label}>
                <span className={tierNameClass(tier.label)} data-tier-name>
                  {tier.label}
                </span>
              </Tooltip>
              <PyramidCount
                count={games.length}
                capacity={capacity}
                lang={lang}
              />
            </div>
            <div className={pyramidPlacesClass}>
              {games.map((game) => (
                <BoardCover
                  key={game.igdbId}
                  game={game}
                  lang={lang}
                  linkGames={linkGames}
                  className={pyramidCoverClass}
                  imageClassName={pyramidCoverImageClass}
                />
              ))}
              {Array.from(
                { length: Math.max(0, capacity - games.length) },
                (_, place) => (
                  <span className={pyramidEmptyClass} key={place} />
                ),
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/**
 * Loading state for the board, in the board's own row, label and cover
 * classes, so the tierlist page never flashes the collection cover-grid
 * skeleton while the games load and nothing moves when they arrive. Rows
 * taper to read as a real board; a pyramid's (`shape`, which the page
 * knows from the list before the board is read) is its five rows of one to
 * five places, centred.
 */
export function TierlistSkeleton({ shape }: { shape?: TierShape }) {
  if (isPyramid(shape))
    return (
      <div
        className={pyramidBoardClass}
        aria-busy="true"
        aria-hidden
        data-tierlist-board
        data-pyramid
      >
        {PYRAMID_CAPACITIES.map((capacity) => (
          <div className={pyramidRowClass} key={capacity}>
            <span
              className={cn(
                pyramidLabelSpaceClass,
                "skeleton-block rounded-none",
              )}
            />
            <div className={pyramidPlacesClass}>
              {Array.from({ length: capacity }, (_, index) => (
                <span
                  className={cn(pyramidPlaceClass, "skeleton-block")}
                  key={index}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  return (
    <div
      className={tierBoardClass}
      aria-busy="true"
      aria-hidden
      data-tierlist-board
    >
      {[6, 5, 4, 3, 2].map((count, row) => (
        <div className={tierRowClass} key={row}>
          <span className="skeleton-block rounded-none" />
          <div className={tierGamesClass}>
            {Array.from({ length: count }, (_, index) => (
              // Not the cover's class: its raised fill is a utility and
              // would paint over the placeholder's.
              <span
                className={cn(
                  tierCoverImageClass,
                  "flex-none rounded-5 skeleton-block",
                )}
                key={index}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
