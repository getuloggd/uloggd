import Link from "next/link";
import { LayoutGrid, Pyramid } from "lucide-react";
import { EmptyState, emptyStateClass } from "@/components/shared/empty-state";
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
  pyramidLabelRoomClass,
  pyramidLabelSpaceClass,
  pyramidPlaceClass,
  pyramidPlacesClass,
  pyramidRowClass,
  tierBoardClass,
  tierColorStyle,
  tierCountClass,
  tierCoverClass,
  tierCoverImageClass,
  tierEditorBarClass,
  tierEditLabelClass,
  tierEditRowClass,
  tierEditToolsClass,
  tierGamesClass,
  tierLabelClass,
  tierLabelToolSizeClass,
  tierNameClass,
  tierPoolClass,
  tierPoolGamesClass,
  tierRowClass,
  tierSaveStateClass,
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
 * What a board without games says, in place of the board: a pyramid names
 * itself, as the page's chip does, rather than calling itself a tier list.
 * The page draws it as the board's placeholder too when its count says
 * there are no games, so nothing moves when the board arrives.
 */
export function TierlistEmpty({
  shape,
  lang,
}: {
  shape?: TierShape;
  lang: UiLang;
}) {
  return isPyramid(shape) ? (
    <EmptyState
      icon={Pyramid}
      title={tri(lang, "Pirâmide vazia", "Empty pyramid", "Pirámide vacía")}
      lead={tri(
        lang,
        "Nenhum jogo na pirâmide ainda.",
        "No games in the pyramid yet.",
        "Ningún juego en la pirámide todavía.",
      )}
    />
  ) : (
    <EmptyState
      icon={LayoutGrid}
      title={tri(lang, "Tierlist vazia", "Empty tierlist", "Tierlist vacía")}
      lead={tri(
        lang,
        "Nenhum jogo classificado ainda.",
        "No games ranked yet.",
        "Ningún juego clasificado todavía.",
      )}
    />
  );
}

/**
 * A cover waiting, 84 by 112. Not the cover's class: its raised fill is a
 * utility and would paint over the placeholder's.
 */
const coverSkeletonClass = cn(
  tierCoverImageClass,
  "flex-none rounded-5 skeleton-block",
);

/** A line of the editor's hint, 12px text on its 18px line. */
function HintLineSkeleton({
  width,
  className,
}: {
  width: string;
  className?: string;
}) {
  return (
    <span className={cn("flex h-[1.5em] items-center", className)}>
      <span className={cn("skeleton-block h-3 rounded-4", width)} />
    </span>
  );
}

/**
 * Loading state for the board, in the board's own row, label and cover
 * classes, so the tierlist page never flashes the collection cover-grid
 * skeleton while the games load and nothing moves when they arrive. Rows
 * taper to read as a real board, or wait without covers when the page knows
 * there are none (`empty`); a pyramid's (`shape`, which the page knows from
 * the list before the board is read) is its five rows of one to five
 * places, centred.
 *
 * Opened to be edited (a new board always is, from the create form), it is
 * the editor's frame instead, in the editor's classes, as `BingoSkeleton`
 * is: the bar over the board, the rows as the editor draws them (a tier's
 * tools and "Nova tier"; a pyramid's colour block as tall as its pencil,
 * name and count) and the pool under them with one line of covers. The
 * pool's real height is the owner's library's, which nothing before the
 * read knows: one line is the guess, and a longer pool still pushes what is
 * under it down when it arrives.
 */
export function TierlistSkeleton({
  shape,
  editing = false,
  empty = false,
}: {
  shape?: TierShape;
  /** Drawn for the editor (`?edit=1` and the reader may edit). */
  editing?: boolean;
  /** The board holds no games, so its rows wait without covers. */
  empty?: boolean;
}) {
  const pyramid = isPyramid(shape);
  const rows = pyramid
    ? PYRAMID_CAPACITIES.map((capacity) => (
        <div className={pyramidRowClass} key={capacity}>
          {editing ? (
            // The block as tall as the editor's: the pencil, then the name
            // and the count of a new pyramid's row ("S"), kept unseen.
            <span
              className={cn(
                pyramidLabelRoomClass,
                "skeleton-block rounded-none",
              )}
            >
              <span className={tierLabelToolSizeClass} />
              <span className={cn(tierNameClass("S"), "invisible")}>S</span>
              <span className={cn(tierCountClass, "invisible")}>0/1</span>
            </span>
          ) : (
            <span
              className={cn(
                pyramidLabelSpaceClass,
                "skeleton-block rounded-none",
              )}
            />
          )}
          <div className={pyramidPlacesClass}>
            {Array.from({ length: capacity }, (_, index) => (
              <span
                className={cn(pyramidPlaceClass, "skeleton-block")}
                key={index}
              />
            ))}
          </div>
        </div>
      ))
    : [6, 5, 4, 3, 2].map((count, row) => (
        <div className={editing ? tierEditRowClass : tierRowClass} key={row}>
          <span
            className={cn(
              "skeleton-block rounded-none",
              editing && tierEditLabelClass,
            )}
          />
          <div className={tierGamesClass}>
            {Array.from({ length: empty ? 0 : count }, (_, index) => (
              <span className={coverSkeletonClass} key={index} />
            ))}
          </div>
          {editing && (
            <div className={tierEditToolsClass}>
              {/* Sort, edit and delete: the small icon button's sizes. */}
              {[0, 1, 2].map((tool) => (
                <span
                  className="skeleton-block size-8 rounded-8 pointer-coarse:size-10"
                  key={tool}
                />
              ))}
            </div>
          )}
        </div>
      ));
  if (!editing)
    return (
      <div
        className={pyramid ? pyramidBoardClass : tierBoardClass}
        aria-busy="true"
        aria-hidden
        data-tierlist-board
        data-pyramid={pyramid || undefined}
      >
        {rows}
      </div>
    );
  return (
    // The editor's 16px between its parts. Not its root's class, which the
    // specs wait for as the editor's arrival.
    <div
      className="grid min-w-0 gap-4"
      aria-busy="true"
      aria-hidden
      data-tierlist-board
      data-pyramid={pyramid || undefined}
    >
      {/* The hint, at the bar's 12px (its rule names a paragraph): a board
          of rows' is one line at any width; a pyramid's takes two while
          the bar's content box (what the query measures: the bar less its
          14px padding and 1px border each side) is under 30.6rem, one from
          there. That is the Portuguese hint, 477.3px of text and the 12px
          gap before the save state (489.3px; 30.5rem left it two widths
          where the editor wrapped and this did not); the English (453px) and Spanish
          (442px) fit one line from 465px and 454px, so between those and
          490px this draws a line the editor does not, an 18px shift. The
          save state's room keeps the bar 28px tall inside while it says
          nothing. */}
      <div className={cn(tierEditorBarClass, "@container")}>
        <p className="flex min-w-0 flex-1 flex-col">
          <HintLineSkeleton
            width={pyramid ? "w-full max-w-120" : "w-44 max-w-full"}
          />
          {pyramid && (
            <HintLineSkeleton width="w-1/2" className="@min-[30.6rem]:hidden" />
          )}
        </p>
        <span className={tierSaveStateClass} />
      </div>
      <div className={pyramid ? pyramidBoardClass : tierBoardClass}>
        {rows}
        {/* "Nova tier", 40px. */}
        {!pyramid && <span className="skeleton-block h-10 rounded-10" />}
      </div>
      <div className={tierPoolClass}>
        {/* The pool's header (its rules name a header and its div): the
            icon, "Jogos", the count and "Adicionar jogo", 26px, then the
            search, 40px, on a line of its own on a phone. */}
        <header>
          <div>
            <span className="skeleton-block size-3.5 rounded-4" />
            <span className="skeleton-block h-3.5 w-11 rounded-4" />
            <span className="skeleton-block h-4 w-6 rounded-full" />
            <span className="skeleton-block ml-1.5 h-6.5 w-29 rounded-7" />
          </div>
          <span className="skeleton-block h-10 w-full rounded-9 sm:w-60" />
        </header>
        <div className={tierPoolGamesClass}>
          {/* One line of covers at any width: those past it are cut. */}
          <span className="flex h-28 min-w-0 flex-wrap gap-1.25 overflow-hidden">
            {Array.from({ length: 20 }, (_, index) => (
              <span className={coverSkeletonClass} key={index} />
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}
