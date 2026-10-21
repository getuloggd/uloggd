import Link from "next/link";
import { emptyStateClass } from "@/components/shared/empty-state";
import { SafeImage } from "@/features/media/components/safe-image";
import {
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
 * The read-only tierlist: one row per tier, its label block on the left and
 * the games ranked into it on the right. This is the single renderer for a
 * finished board: the detail page shows it, and the editor draws its rows
 * from the same classes (`tier-board-classes.ts`), so what an author
 * arranges is what a reader sees.
 *
 * `[data-tierlist-board]` and the name's `[data-tier-name]` are the specs'
 * hooks; no stylesheet names them.
 */
export function TierlistBoard({
  tiers,
  items,
  lang,
  linkGames = false,
}: {
  tiers: TierlistTier[];
  items: TierlistItem[];
  lang: UiLang;
  linkGames?: boolean;
}) {
  const byTier = new Map<string, TierlistItem[]>();
  for (const item of items) {
    const bucket = byTier.get(item.tierId);
    if (bucket) bucket.push(item);
    else byTier.set(item.tierId, [item]);
  }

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
              {games.map((game) => {
                const cover = (
                  <SafeImage
                    src={game.coverUrl}
                    fallbackSrc={game.fallbackUrl}
                    alt={game.name}
                    width={84}
                    height={112}
                    unoptimized
                    className={tierCoverImageClass}
                  />
                );
                return linkGames ? (
                  <Tooltip key={game.igdbId} label={game.name}>
                    <Link
                      prefetch={false}
                      data-ui
                      className={cn(
                        tierCoverClass,
                        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright focus-visible:outline-solid",
                      )}
                      href={`/${lang}/game/${game.slug}`}
                    >
                      {cover}
                    </Link>
                  </Tooltip>
                ) : (
                  <Tooltip key={game.igdbId} label={game.name}>
                    <span className={tierCoverClass}>{cover}</span>
                  </Tooltip>
                );
              })}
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
 * Loading state for the board, in the board's own row, label and cover
 * classes, so the tierlist page never flashes the collection cover-grid
 * skeleton while the games load and nothing moves when they arrive. Rows
 * taper to read as a real board.
 */
export function TierlistSkeleton() {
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
