import type { ReactNode } from "react";
import type { ProfileBlock } from "@/features/profile/layout/layout-blocks";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { BlockTitle, titleOr } from "./blocks/block-parts";
import { activityTitle, reviewsTitle } from "./blocks/feed-blocks";
import { GAMES_GRID, SHELF_FIT, gamesTitle } from "./blocks/games-block";
import { cn } from "@/shared/utils/utils";

/**
 * What a block that reads data shows while it does, in the shape it will
 * take: the recent games row, the activity cards and the list row are the
 * placeholders the profile always had. Blocks with nothing to read draw at
 * once and have none.
 */

function StreamSkeleton({ lang }: { lang: UiLang }) {
  return (
    <div
      className="skeleton-stream"
      // A bare div may not carry an accessible name, so the label was being
      // dropped by every screen reader while still failing the audit.
      // `status` is what this is: a live region saying the content is on
      // its way.
      role="status"
      aria-busy="true"
      aria-label={uiText(lang).loading}
    >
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

function Busy({ lang, children }: { lang: UiLang; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={uiText(lang).loading}>
      {children}
    </div>
  );
}

export function BlockSkeleton({
  block,
  lang,
}: {
  block: ProfileBlock;
  lang: UiLang;
}) {
  const t = uiText(lang);
  switch (block.type) {
    case "games":
      return block.config.variant === "shelf" ? (
        <section
          className="profile-shelf"
          aria-busy="true"
          aria-label={t.loading}
        >
          <BlockTitle title={gamesTitle(block.config, lang)} />
          <div className={cn("cover-shelf", SHELF_FIT)}>
            {Array.from({ length: block.config.count }, (_, index) => (
              <span
                className="skeleton-block shelf-cover-skeleton"
                key={index}
              />
            ))}
          </div>
        </section>
      ) : (
        <Busy lang={lang}>
          <BlockTitle title={gamesTitle(block.config, lang)} />
          <div
            className={cn(
              "grid gap-x-3 gap-y-5",
              GAMES_GRID[block.config.size],
            )}
          >
            {Array.from(
              { length: Math.min(block.config.count, 8) },
              (_, index) => (
                <span
                  className="skeleton-block aspect-3/4 rounded-10"
                  key={index}
                />
              ),
            )}
          </div>
        </Busy>
      );
    case "activity":
      return (
        <section>
          <BlockTitle title={activityTitle(block.config, lang)} />
          <StreamSkeleton lang={lang} />
        </section>
      );
    case "reviews":
      return (
        <section>
          <BlockTitle title={reviewsTitle(block.config, lang)} />
          <StreamSkeleton lang={lang} />
        </section>
      );
    case "lists":
      return (
        <section>
          <BlockTitle title={titleOr(block.config.title, t.lists)} />
          <div
            className="lists-row profile-lists-row"
            role="status"
            aria-busy="true"
            aria-label={t.loading}
          >
            {Array.from({ length: block.config.count }, (_, index) => (
              <span
                className="skeleton-block lists-loading-preview"
                key={index}
              />
            ))}
          </div>
        </section>
      );
    case "screenshots":
      return (
        <Busy lang={lang}>
          <BlockTitle title={titleOr(block.config.title, t.screenshots)} />
          <div className="grid grid-cols-2 gap-3 @xl/block:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]">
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
        <Busy lang={lang}>
          <span className="skeleton-block block aspect-video rounded-12" />
        </Busy>
      );
    default:
      return null;
  }
}
