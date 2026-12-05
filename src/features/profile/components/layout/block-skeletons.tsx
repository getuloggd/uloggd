import type { CSSProperties, ReactNode } from "react";
import type { ProfileBlock } from "@/features/profile/layout/layout-blocks";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { BlockTitle, titleOr } from "./blocks/block-parts";
import { activityTitle, reviewsTitle } from "./blocks/feed-blocks";
import {
  ChartNote,
  genresTitle,
  heatmapPeriod,
  heatmapTitle,
} from "./blocks/chart-blocks";
import { heatmapFrameClass, heatmapGridClass } from "./blocks/heatmap-classes";
import { badgesTitle } from "./blocks/badges-block";
import { GAMES_GRID, SHELF_FIT, gamesTitle } from "./blocks/games-block";
import { cn } from "@/shared/utils/utils";
import { CoverCardSkeleton } from "@/components/shared/cover-card-skeleton";
import {
  CardCaptionSkeleton,
  cardPictureSpaceClass,
} from "@/components/shared/card-caption";
import {
  galleryBlockListClass,
  galleryBlockTileClass,
} from "./blocks/media-blocks";
import { ListCardSkeleton } from "@/features/lists/components/list-cards-skeleton";
import { StreamSkeleton } from "@/features/activity/components/stream-skeleton";

/** The most posts a feed block's placeholder draws, whatever its count. */
const FEED_PLACEHOLDER_POSTS = 6;

/**
 * What a block that reads data shows while it does, in the shape it will
 * take: the recent games row, the activity cards and the list row are the
 * placeholders the profile always had. Blocks with nothing to read draw at
 * once and have none.
 *
 * The drawings are hidden from assistive technology and none of them is a
 * live region: a default profile mounted three or four `role="status"`
 * placeholders at once, each announcing "Carregando". The block's frame says
 * it is busy (`aria-busy`), and the title above each placeholder stays
 * readable, so what is coming is still said once, by its name.
 *
 * Without `lang` (the route's own loading state, which is not given the
 * locale) a title is a bar at the title's height instead of its words.
 */

function Title({
  title,
  lang,
}: {
  title: (lang: UiLang) => string;
  lang?: UiLang;
}) {
  if (lang) return <BlockTitle title={title(lang)} />;
  // The heading's own box, so the line height is the real one.
  return (
    <div className="social-section-title" aria-hidden>
      <div className="min-w-0">
        <h2>
          <span className="skeleton-block inline-block h-[0.9em] w-40 max-w-full rounded-6 align-[-0.1em]" />
        </h2>
      </div>
    </div>
  );
}

function Busy({ children }: { children: ReactNode }) {
  return <div aria-busy="true">{children}</div>;
}

export function BlockSkeleton({
  block,
  lang,
}: {
  block: ProfileBlock;
  lang?: UiLang;
}) {
  switch (block.type) {
    // Whole cards, cover and caption, in the column the page's cards take:
    // the shelf's 1fr columns from 621px (they were fixed 144px covers in
    // 150px columns, with no caption, so the row was 60px short), the
    // phone's 104px slider, and the grid's columns.
    case "games":
      return block.config.variant === "shelf" ? (
        <section className="profile-shelf" aria-busy="true">
          <Title lang={lang} title={(l) => gamesTitle(block.config, l)} />
          <div className={cn("cover-shelf", SHELF_FIT)} aria-hidden>
            {Array.from({ length: block.config.count }, (_, index) => (
              <CoverCardSkeleton
                className="max-sm:w-26 max-sm:flex-[0_0_104px] @max-[30rem]/block:w-26 @max-[30rem]/block:flex-[0_0_104px]"
                key={index}
              />
            ))}
          </div>
        </section>
      ) : (
        <Busy>
          <Title lang={lang} title={(l) => gamesTitle(block.config, l)} />
          <div
            className={cn(
              "grid gap-x-3 gap-y-5",
              GAMES_GRID[block.config.size],
            )}
            aria-hidden
          >
            {Array.from(
              { length: Math.min(block.config.count, 8) },
              (_, index) => (
                <CoverCardSkeleton key={index} />
              ),
            )}
          </div>
        </Busy>
      );
    // The feed's own placeholder, in its columns, a card for each post the
    // block asks for up to six: every kind in the activity, the words of
    // reviews and sessions in the reviews block. Six fill a screen; a block
    // of twenty would wait in some 3000px of cards a quiet profile then
    // gives back. It was three rows of a list the stream stopped being, one
    // column at every width.
    case "activity":
      return (
        <section>
          <Title lang={lang} title={(l) => activityTitle(block.config, l)} />
          <StreamSkeleton
            posts="mixed"
            count={Math.min(block.config.count, FEED_PLACEHOLDER_POSTS)}
          />
        </section>
      );
    case "reviews":
      return (
        <section>
          <Title lang={lang} title={(l) => reviewsTitle(block.config, l)} />
          <StreamSkeleton
            posts={block.config.kinds === "both" ? "mixed" : "reviews"}
            count={Math.min(block.config.count, FEED_PLACEHOLDER_POSTS)}
          />
        </section>
      );
    case "lists":
      return (
        <section>
          <Title
            lang={lang}
            title={(l) => titleOr(block.config.title, uiText(l).lists)}
          />
          <div
            className="lists-row profile-lists-row"
            aria-busy="true"
            aria-hidden
          >
            {/* The card the block draws, its frame and its lines, as the
                lists page waits (`ListCardSkeleton`); it was one 168px
                block, whatever the card's width. */}
            {Array.from({ length: block.config.count }, (_, index) => (
              <ListCardSkeleton key={index} />
            ))}
          </div>
        </section>
      );
    // Tiles in the block's grid or strip, each the picture and the
    // caption's lines (the game, the facts, a line of the words), as the
    // block draws them; they were the pictures alone.
    case "screenshots": {
      const strip = block.config.variant === "strip";
      return (
        <Busy>
          <Title
            lang={lang}
            title={(l) => titleOr(block.config.title, uiText(l).gallery)}
          />
          <div
            className={cn(
              "min-w-0",
              galleryBlockListClass(strip),
              strip && "overflow-hidden",
            )}
            aria-hidden
          >
            {Array.from(
              { length: Math.min(block.config.count, 4) },
              (_, index) => (
                <div className={galleryBlockTileClass(strip)} key={index}>
                  <span
                    className={cn(
                      "skeleton-block aspect-video rounded-10",
                      cardPictureSpaceClass,
                    )}
                  />
                  <CardCaptionSkeleton
                    title="w-3/4"
                    facts={["w-14"]}
                    reactions
                    note={["w-[86%]"]}
                  />
                </div>
              ),
            )}
          </div>
        </Busy>
      );
    }
    // The map's grid, a square per day of the weeks the window spans, and
    // the line of its caption and legend under it.
    case "heatmap": {
      const weeks = Math.ceil((block.config.days + 3) / 7);
      return (
        <Busy>
          {lang ? (
            <BlockTitle
              title={heatmapTitle(block.config, lang)}
              action={
                <ChartNote>{heatmapPeriod(block.config.days, lang)}</ChartNote>
              }
            />
          ) : (
            <Title title={(l) => heatmapTitle(block.config, l)} />
          )}
          <div
            style={{ "--weeks": weeks } as CSSProperties}
            className={heatmapFrameClass}
            aria-hidden
          >
            <div className={heatmapGridClass}>
              {Array.from({ length: 7 }, (_, index) => (
                <span key={`day${index}`} className="w-2.5 pr-1.5" />
              ))}
              {Array.from({ length: weeks * 7 }, (_, index) => (
                <span
                  key={index}
                  className="skeleton-block aspect-square min-w-0 rounded-[3px]"
                />
              ))}
            </div>
            <span className="flex h-4 items-center justify-between gap-4">
              <span className="skeleton-block h-2.5 w-32 rounded-4" />
              <span className="skeleton-block h-2.5 w-24 rounded-4" />
            </span>
          </div>
        </Busy>
      );
    }
    // The radar's drawing and the list of names beside it.
    case "genres":
      return (
        <Busy>
          <Title lang={lang} title={(l) => genresTitle(block.config, l)} />
          <div
            className="grid min-w-0 items-center gap-4 @lg/block:grid-cols-[minmax(0,1fr)_minmax(0,13rem)]"
            aria-hidden
          >
            <span className="skeleton-block mx-auto block aspect-[320/236] w-full max-w-88 rounded-12" />
            <span className="flex min-w-0 flex-col gap-1.5">
              {Array.from({ length: block.config.count }, (_, index) => (
                <span key={index} className="flex flex-col gap-1">
                  <span className="skeleton-block h-3 w-2/3 rounded-4" />
                  <span className="skeleton-block h-1 w-full rounded-full" />
                </span>
              ))}
            </span>
          </div>
        </Busy>
      );
    // The row of art, as many as the block shows, eight at most.
    case "badges":
      return (
        <Busy>
          <Title lang={lang} title={(l) => badgesTitle(block.config, l)} />
          <div className="flex flex-wrap gap-3" aria-hidden>
            {Array.from(
              { length: Math.min(block.config.count, 8) },
              (_, index) => (
                <span key={index} className="grid place-items-center p-1">
                  <span className="skeleton-block size-15 rounded-full" />
                </span>
              ),
            )}
          </div>
        </Busy>
      );
    case "image":
      return (
        <span
          className="skeleton-block block aspect-video rounded-12"
          aria-busy="true"
          aria-hidden
        />
      );
    default:
      return null;
  }
}
