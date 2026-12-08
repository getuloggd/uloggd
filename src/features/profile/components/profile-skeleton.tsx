import { defaultLayout } from "@/features/profile/layout/default-layout";
import { resolveSectionGrid } from "@/features/profile/layout/profile-layout";
import type {
  ProfileBlock,
  ProfileLayout,
} from "@/features/profile/layout/layout-blocks";
import { BlockSkeleton } from "./layout/block-skeletons";
import { ProfileActionsSkeleton } from "./profile-actions-skeleton";
import { AchievementsPlaceholder } from "./layout/blocks/achievements-strip";
import {
  LayoutBlockFrame,
  LayoutColumn,
  LayoutSection,
  layoutPageClass,
  layoutPageStyle,
  layoutStackClass,
} from "./layout/layout-grid";

/**
 * A profile, waiting, drawn from the default layout with the page's own
 * frames: the header (banner, avatar, name, actions), the row of shortcuts,
 * then the placeholder each data block shows while it reads. When the profile
 * arrives, its header and shortcuts draw in place and its blocks show these
 * same placeholders, so for the common case nothing changes shape until the
 * content itself is there.
 *
 * It used to be its own drawing: a 320px banner where a phone shows about a
 * sixth of that, pills for the round shortcuts, a cover shelf with captions and
 * framed review cards. The page then swapped that for the blocks' own
 * placeholders before anything real appeared.
 *
 * The header and the shortcuts use the page's classes (profile.css), so their
 * sizes at each width are the page's; only the banner is drawn in utilities,
 * with the page's geometry, to keep the placeholder fill rather than the
 * empty banner's colour.
 *
 * The route's loading state knows no layout and draws the default. Given a
 * layout (a caller that already read it), it draws that one.
 */
export function ProfileSkeleton({ layout: given }: { layout?: ProfileLayout }) {
  const layout = given ?? defaultLayout();
  return (
    <main
      className="profile-page social-skeleton"
      aria-busy="true"
      style={layoutPageStyle(layout.page)}
    >
      <ProfileLayoutSkeleton layout={layout} />
    </main>
  );
}

/**
 * The layout part of that drawing, without the page around it: the Studio
 * draws it inside its own page box on the stage while the editor loads
 * (`studio-skeleton.tsx`), so the profile it waits with is this one.
 */
export function ProfileLayoutSkeleton({
  layout: given,
}: {
  layout?: ProfileLayout;
}) {
  const layout = given ?? defaultLayout();
  return (
    // LayoutPage's two boxes without its `data-profile-layout`, which names
    // the real layout's root for the Studio and the specs.
    <div className={layoutPageClass()}>
      <div className={layoutStackClass(layout.page)}>
        {layout.sections.map((section) => {
          const placements = resolveSectionGrid(section);
          return (
            <LayoutSection key={section.id} section={section}>
              {section.columns.map((column, index) => (
                <LayoutColumn
                  key={column.id}
                  section={section}
                  placement={placements[index]}
                >
                  {column.blocks.map((block) => (
                    <Placeholder key={block.id} block={block} />
                  ))}
                </LayoutColumn>
              ))}
            </LayoutSection>
          );
        })}
      </div>
    </div>
  );
}

// The blocks whose data the page reads behind a Suspense boundary
// (block-data.ts: the ones whose `requests` are not `none`).
const READS_DATA = new Set<ProfileBlock["type"]>([
  "games",
  "reviews",
  "activity",
  "lists",
  "screenshots",
  "image",
]);

function Placeholder({ block }: { block: ProfileBlock }) {
  if (block.type === "identity")
    return (
      <LayoutBlockFrame block={block} aria-hidden>
        <IdentitySkeleton />
      </LayoutBlockFrame>
    );
  if (block.type === "shortcuts")
    return (
      <LayoutBlockFrame block={block} aria-hidden>
        {/* Each shortcut as `.profile-stat-label` draws it: the 62px circle,
            7px, then the label's line (11px type on 1.5) with the bar in it.
            The count badge is absolute and adds nothing. The bar alone was
            5.5px short of the line, so the strip was 102px where the page's
            is 107.5 on a phone (114 and 119.5 from 621px) and the games
            under it landed that much lower. */}
        <nav className="profile-stats">
          {block.config.items.map((item) => (
            <span
              className="grid flex-[0_0_76px] justify-items-center gap-1.75"
              key={item}
            >
              <span className="skeleton-block size-15.5 rounded-full" />
              <span className="flex h-[1.5em] items-center text-11">
                <span className="skeleton-block h-2.75 w-14 rounded-4" />
              </span>
            </span>
          ))}
        </nav>
      </LayoutBlockFrame>
    );
  // A block with nothing to read draws at once or not at all: the showcase
  // only when there is one, and most profiles have none; the comment wall
  // loads its own conversation below the fold.
  if (!READS_DATA.has(block.type)) return null;
  // A block that reads shows its frame and this placeholder until it arrives.
  return (
    <LayoutBlockFrame block={block} aria-busy="true">
      <BlockSkeleton block={block} />
    </LayoutBlockFrame>
  );
}

/** The hero header with its banner on top of the page, as the default has it. */
function IdentitySkeleton() {
  return (
    <>
      <div className="skeleton-block relative mx-[calc(var(--profile-page-gutter)*-1)] aspect-8/3 w-[calc(100%+var(--profile-page-gutter)*2)] rounded-12 max-sm:rounded-none" />
      <header className="profile-header">
        <div className="profile-avatar-anchor">
          <div className="profile-avatar skeleton-block" />
        </div>
        <div className="profile-identity">
          <div className="profile-title-row">
            <div>
              {/* In em: the bar takes the name's size at each width, in a
                  box as tall as the name's line (1.5), as the heading's
                  is; the bar alone left the row 11px short. */}
              <div className="profile-verified-title">
                <span className="flex h-[1.5em] items-center">
                  <span className="skeleton-block h-[1.1em] w-[min(15rem,60vw)] rounded-8" />
                </span>
              </div>
              {/* The handle and the join date are 11px lines on 1.5; bars
                  of 12px left the row 4.5px short. */}
              <div className="profile-meta-row">
                <span className="mt-0.75 flex h-[1.5em] items-center text-11">
                  <span className="skeleton-block h-3 w-32 rounded-4" />
                </span>
                <span className="flex h-[1.5em] items-center text-11">
                  <span className="skeleton-block h-3 w-28 rounded-4" />
                </span>
              </div>
            </div>
          </div>
          {/* The achievements' row, where the header puts it
              (identity-block.tsx), holding the strip's room. */}
          <div className="col-span-full mt-2.5 max-w-full min-w-0 max-[620px]:mt-0 @max-[30rem]/block:mt-0">
            <AchievementsPlaceholder />
          </div>
          {/* The counts' line: 12px numbers on 1.5, which set the row's
              height (the labels beside them are 11px). Bars of 14px left it
              4px short, and on a phone, where it is a row of its own under
              the name, everything below rose by that much. */}
          <div className="profile-connections-summary">
            <span className="flex h-[1.5em] items-center text-12">
              <span className="skeleton-block h-3.5 w-20 rounded-4" />
            </span>
            <span className="flex h-[1.5em] items-center text-12">
              <span className="skeleton-block h-3.5 w-24 rounded-4" />
            </span>
          </div>
          {/* Three buttons or four, for a visitor or somebody signed in. */}
          <ProfileActionsSkeleton />
        </div>
      </header>
    </>
  );
}
