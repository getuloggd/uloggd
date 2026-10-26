"use client";

import type { ReactNode } from "react";
import { TabBarSkeleton } from "@/components/ui/tabs";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { useSignedInSkeleton } from "@/components/shared/skeleton-viewer";
import {
  gameGutterClass,
  gamePanelRowClass,
} from "@/features/games/components/game-ui";
import { cn } from "@/shared/utils/utils";

/**
 * A panel heading in the page's own row and title (`gamePanelRowClass`,
 * `sectionTitleClass`), so its line height and margins are the real ones; the
 * words are a bar, because a route's loading state is not given the locale.
 * The title is a flex row, so the bar sits in a span of its own: a flex item
 * with a line in it is the line's height, and the bar alone would be 0.9em.
 */
function PanelHeading({
  width,
  children,
}: {
  width: string;
  children?: ReactNode;
}) {
  return (
    <header className={gamePanelRowClass}>
      <h2 className={sectionTitleClass}>
        <span className="min-w-0">
          <span
            className={cn(
              "skeleton-block inline-block h-[0.9em] max-w-full rounded-6 align-[-0.1em]",
              width,
            )}
          />
        </span>
      </h2>
      {children}
    </header>
  );
}

export default function Loading() {
  // The stage has two shapes. Signed in: the five log actions under the
  // title, the status panel and the copies in the rail. Signed out: no
  // actions, one line asking to sign in where the panel goes, and no copies.
  // One drawing for everybody was wrong for one of them: a visitor's page is
  // shorter by the rail on a desktop and by the actions on a phone.
  const signedIn = useSignedInSkeleton();
  return <GameRouteSkeleton signedIn={signedIn} />;
}

/**
 * The game page, waiting, for a signed-in reader or a visitor.
 *
 * Measured against the page (game-stage.css, motion.css): the status panel
 * is 206px (the rating, the status button and two rows of toggles), the
 * copies card with nothing in it 82px (from 960px down, beside the panel,
 * as tall as the panel leaves over the share button), the share button
 * 116px wide and 38px tall (40px on a phone), at the rail's right edge at
 * every width, and the community card 141px (101px from 960px down, where
 * it is a row across the rail) with the row of uloggd's own player count,
 * which the page draws for every game ("-" in place of the count when it
 * has none), so the card is one height. It was 145px and 100px while its
 * caption was 10px capitals and a "uloggd" tag opened the player row: the
 * 11px caption is a pixel taller, and without the tag the row is its text's
 * line on a desktop; from 960px down the count is drawn at the score's size
 * (motion.css), so that row kept its height. The rail's breakpoint is the
 * sheet's `max-width: 960px`, so its variant is `max-[961px]` (under 961).
 * "Ver registros" joins the actions only for somebody with a run of the game,
 * which the route cannot know, so the five every reader gets are drawn. The
 * cover column is the cover alone: "Alterar capa" sits under it only from
 * 961px, where it cannot make the stage taller, and over its corner below
 * that (CoverSelector), so the number of covers a game has moves nothing.
 */
export function GameRouteSkeleton({ signedIn }: { signedIn: boolean }) {
  return (
    <main className="game-page game-route-skeleton" aria-busy="true">
      {/* The stage in the page's own classes (game-stage.css, motion.css), so
          its columns at each width are the page's: the cover, the title with
          the log actions under it, and the rail with the status panel, the
          copies, the share button and the community score. Without the rail,
          the tabs and panels dropped by its height on tablets and phones,
          where it is a row of its own under the title. */}
      <section className="game-stage game-route-skeleton-stage">
        <div className="game-route-skeleton-hero skeleton-block" />
        <div className={cn("game-stage-inner", gameGutterClass)}>
          <div className="game-cover-picker">
            <div className="game-route-skeleton-cover skeleton-block" />
          </div>
          <div className="game-page-content">
            <span className="skeleton-block h-2.5 w-30 rounded-4" />
            <span className="skeleton-block mt-2 mb-2.5 h-[clamp(1.875rem,3.6vw,2.625rem)] w-[min(460px,85%)] rounded-8 max-sm:mt-1.5 max-sm:mb-2.25 max-sm:h-8" />
            {signedIn && (
              <div className="game-log-actions gap-2" aria-hidden>
                {Array.from({ length: 5 }, (_, index) => (
                  <span className="skeleton-block h-10 rounded-8" key={index} />
                ))}
              </div>
            )}
          </div>
          <aside className="game-stage-rail" aria-hidden>
            {signedIn ? (
              <>
                <span className="skeleton-block h-51.5 rounded-12 max-[961px]:row-span-2 max-sm:row-auto" />
                <span className="skeleton-block h-20.5 rounded-12 max-[961px]:h-auto max-sm:h-20.5" />
              </>
            ) : (
              // "Entre para acompanhar este jogo.": one line and the 24px
              // the paragraph keeps under itself.
              <span className="mb-6 flex h-4 items-center">
                <span className="skeleton-block h-3 w-44 rounded-4" />
              </span>
            )}
            <span className="skeleton-block h-9.5 w-29 justify-self-end rounded-8 max-[961px]:col-start-2 max-sm:col-start-1 max-sm:h-10" />
            <span className="skeleton-block h-35.25 rounded-12 max-[961px]:col-span-full max-[961px]:h-25.25" />
          </aside>
        </div>
      </section>
      {/* Below the hero: enough of the page's shape that the footer starts
          where it will stay. A skeleton one screen tall left the footer in
          view, and the page it stood in for pushed it thousands of pixels down
          once it arrived, which was the largest jump on a phone.
          Built as GamePageTabs is: a plain block whose tab row's 14px margin
          passes through it, then the panel's 16px above the overview. As a
          grid it kept that margin inside, so the section started 14px above
          the page's and everything in it was measured against a different
          top. */}
      <section className={cn("game-tabs", gameGutterClass)} aria-hidden="true">
        <TabBarSkeleton count={5} className="mt-3.5" />
        <div className="game-route-skeleton-panels pt-4">
          {/* The overview's column, panel by panel in the page's own frames
              (game-surface, and game-summary for its phone padding): about
              the game, the media, the details. Most games people open have
              trailers or screenshots, so the media panel is drawn as it lands
              (GameMediaPreview): a 16:9 tile with a 2x2 grid of tiles beside
              it from 621px, under it on a phone. */}
          <div className="grid min-w-0 content-start gap-4">
            <div className="game-summary game-surface">
              <PanelHeading width="w-28" />
              <div className="grid max-w-190 gap-2.5">
                {["w-full", "w-full", "w-11/12", "w-2/3"].map(
                  (width, index) => (
                    <span
                      className={cn("skeleton-block h-3 rounded-4", width)}
                      key={index}
                    />
                  ),
                )}
              </div>
            </div>
            <div className="game-surface">
              <PanelHeading width="w-16">
                <span className="skeleton-block h-3.5 w-16 rounded-6" />
              </PanelHeading>
              <div className="grid gap-2 sm:grid-cols-2">
                <span className="skeleton-block aspect-video w-full rounded-8" />
                <div className="grid grid-cols-2 gap-2 sm:grid-rows-2">
                  {Array.from({ length: 4 }, (_, index) => (
                    <span
                      className="skeleton-block aspect-video rounded-7 sm:aspect-auto"
                      key={index}
                    />
                  ))}
                </div>
              </div>
            </div>
            <div className="game-surface">
              <PanelHeading width="w-20" />
              <div className="grid gap-x-6 sm:grid-cols-2">
                {Array.from({ length: 6 }, (_, index) => (
                  <div className="py-2.75" key={index}>
                    <span className="skeleton-block my-0.5 h-3 w-16 rounded-4" />
                    <span className="skeleton-block mt-1.5 mb-0.5 h-3 w-3/5 rounded-4" />
                  </div>
                ))}
              </div>
            </div>
          </div>
          <span className="skeleton-block" />
        </div>
      </section>
    </main>
  );
}
