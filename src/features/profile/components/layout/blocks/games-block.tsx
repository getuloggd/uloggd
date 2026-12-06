import { QuickGameCard } from "@/features/library/components/quick-game-card";
import type { GAME_SOURCES } from "@/features/profile/layout/layout-blocks";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { ALIGNED_ROW, UNALIGNED } from "../layout-grid";
import { BlockTitle, titleOr } from "./block-parts";

const SOURCE_TITLES: Record<
  (typeof GAME_SOURCES)[number],
  readonly [string, string, string]
> = {
  recent: ["Jogos recentes", "Recent games", "Juegos recientes"],
  rated: ["Mais bem avaliados", "Top rated", "Mejor valorados"],
  playing: ["Jogando agora", "Playing now", "Jugando ahora"],
  completed: ["Zerados", "Completed", "Completados"],
  backlog: ["Backlog", "Backlog", "Backlog"],
  wishlist: ["Lista de desejos", "Wishlist", "Lista de deseos"],
  liked: ["Favoritos", "Favorites", "Favoritos"],
  selected: ["Jogos em destaque", "Featured games", "Juegos destacados"],
};

export function gamesTitle(
  config: { title: string; source: (typeof GAME_SOURCES)[number] },
  lang: UiLang,
) {
  return titleOr(config.title, tri(lang, ...SOURCE_TITLES[config.source]));
}

/**
 * The grid's columns, by the block's own width. Each size has a cover width
 * it aims for (md is the profile's own 132px cover) and a number of covers a
 * row never drops below, so a phone shows a row of three rather than two
 * covers the size of the screen: below that many, the covers shrink with the
 * column instead of the row losing one. Past it, a wider column holds more
 * covers of the same size. The 1.6rem leaves a hair more than the gaps (0.75rem
 * each) so rounding never turns three columns into two. A centred or
 * end-aligned block keeps only the tracks its covers fill, at that width,
 * and moves them as a group (`ALIGN` in layout-grid.tsx).
 */
export const GAMES_GRID: Record<"sm" | "md" | "lg", string> = {
  sm: "grid-cols-[repeat(var(--block-fill,auto-fill),minmax(min(6.5rem,calc((100%_-_2.35rem)/4)),var(--block-track,1fr)))]",
  md: "grid-cols-[repeat(var(--block-fill,auto-fill),minmax(min(8.25rem,calc((100%_-_1.6rem)/3)),var(--block-track,1fr)))]",
  lg: "grid-cols-[repeat(var(--block-fill,auto-fill),minmax(min(10.5rem,calc((100%_-_0.85rem)/2)),var(--block-track,1fr)))]",
};

/**
 * The shelf is one row. profile.css hides what does not fit from 621px up,
 * for a shelf at least as wide as four covers (707px); below that the same
 * rule goes on for three, a cover being 132px plus a 12px gap, so the row
 * never wraps into a second one. From 30rem down the block is a phone's
 * width and the shelf slides sideways instead, with every cover in it (also
 * profile.css, by the block's width), so this stops there. A phone's window
 * gets the slider from its own media query, which is why this starts at sm.
 */
export const SHELF_FIT =
  "sm:@min-[30.0625rem]/block:@max-[35.1875rem]/block:[&>:nth-child(n+4)]:hidden";

/**
 * A set of games from the library or picked by hand.
 *
 * The shelf is the profile's recent games row as it always was (profile.css):
 * one row, as many covers as the width holds, sliding sideways on a phone.
 * Its covers are the profile's size, so `size` shapes the grid only, which
 * shows every game it was given in as many rows as they need.
 */
export function GamesBlock({ block, data, lang }: BlockViewProps<"games">) {
  const config = block.config;
  const cards = data.games.map(({ game, state }) => (
    <QuickGameCard
      key={game.id}
      game={game}
      initial={state}
      lang={lang}
      enabled={data.editable}
    />
  ));
  if (config.variant === "shelf")
    return (
      <section className="profile-shelf">
        <BlockTitle title={gamesTitle(config, lang)} />
        <div className={cn("cover-shelf", SHELF_FIT, UNALIGNED)}>{cards}</div>
      </section>
    );
  return (
    <section className="min-w-0">
      <BlockTitle title={gamesTitle(config, lang)} />
      <div
        className={cn(
          "grid gap-x-3 gap-y-5",
          GAMES_GRID[config.size],
          ALIGNED_ROW,
          UNALIGNED,
        )}
      >
        {cards}
      </div>
    </section>
  );
}
