import type { CSSProperties, ReactNode } from "react";
import type {
  CanvasSection,
  ProfileBlock,
} from "@/features/profile/layout/layout-blocks";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { BlockTitle, titleOr } from "./blocks/block-parts";
import { activityTitle, reviewsTitle } from "./blocks/feed-blocks";
import { GAMES_GRID, SHELF_FIT, gamesTitle } from "./blocks/games-block";
import { cn } from "@/shared/utils/utils";
import { CoverCardSkeleton } from "@/components/shared/cover-card-skeleton";
import { ListCardSkeleton } from "@/features/lists/components/list-cards-skeleton";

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

function StreamSkeleton() {
  return (
    <div className="skeleton-stream" aria-busy="true" aria-hidden>
      {Array.from({ length: 3 }, (_, index) => (
        <div className="skeleton-entry" key={index}>
          <span className="skeleton-block" />
          <div>
            <span className="skeleton-block" />
            <span className="skeleton-block" />
            <span className="skeleton-block" />
          </div>
        </div>
      ))}
    </div>
  );
}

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
    case "activity":
      return (
        <section>
          <Title lang={lang} title={(l) => activityTitle(block.config, l)} />
          <StreamSkeleton />
        </section>
      );
    case "reviews":
      return (
        <section>
          <Title lang={lang} title={(l) => reviewsTitle(block.config, l)} />
          <StreamSkeleton />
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
    case "screenshots":
      return (
        <Busy>
          <Title
            lang={lang}
            title={(l) => titleOr(block.config.title, uiText(l).screenshots)}
          />
          <div
            className="grid grid-cols-2 gap-3 @xl/block:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]"
            aria-hidden
          >
            {Array.from(
              { length: Math.min(block.config.count, 4) },
              (_, index) => (
                <span
                  className="skeleton-block aspect-video rounded-10"
                  key={index}
                />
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

/**
 * A canvas while the page that holds it is on its way: one box of its
 * aspect, so the hand-over keeps the room the artboard will take. The
 * variable is the one the canvas's own frame reads.
 */
export function CanvasSkeleton({
  section,
}: {
  section: Pick<CanvasSection, "aspect">;
}) {
  return (
    <span
      className="skeleton-block block w-full rounded-12 aspect-(--canvas-aspect)"
      style={{ "--canvas-aspect": `1 / ${section.aspect}` } as CSSProperties}
      aria-busy="true"
      aria-hidden
    />
  );
}

/** An image element while its source is read: its box, filled. */
export function ElementSkeleton() {
  return (
    <span className="skeleton-block block size-full rounded-12" aria-hidden />
  );
}
