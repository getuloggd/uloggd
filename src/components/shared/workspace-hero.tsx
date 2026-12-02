import { getMediaUrl } from "@/features/media/media-url";
import Image from "next/image";
import type { ReactNode } from "react";
import { Avatar } from "@/components/shared/avatar";
import { pageHeadingClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

export type WorkspaceProfile = {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
  banner_url: string | null;
};

/**
 * A title that names somebody, written with `{name}` where the name goes
 * ("Avaliações de {name}", "{name}'s reviews"), so each language keeps its
 * own order.
 */
export type NamedTitle = { template: string; name: string };

export type WorkspaceStat = {
  icon: ReactNode;
  label: string;
  value: ReactNode;
};

/**
 * The frame of a page of somebody's own things (the library, lists,
 * reviews, screenshots, wallet and awards): the full width, pulled up behind
 * the header so the banner shows through its glass, and tall enough to keep
 * the footer at the bottom of the window. The pages had it twice, as
 * `.library-page` and `.social-page.workspace-layout-page`, with the same
 * numbers.
 */
export const workspacePageClass =
  "block w-full min-w-0 flex-1 overflow-x-clip -mt-19 pb-18 max-sm:-mt-16 max-sm:pb-12";

/**
 * What sits under the hero, at the gutters of every other page
 * (`pageColumnClass`: 12px on a phone, 24px from 621px, 32px from 1024px), so
 * the left edge stays put going from the search to the lists to Settings.
 */
export const workspaceBodyClass = "min-w-0 px-3 pt-4 sm:px-6 sm:pt-6 lg:px-8";

/** The banner's frame: the owner's picture, dimmed, under a scrim. */
export const heroFrameClass =
  "relative overflow-hidden border-b border-line bg-panel";

/**
 * What the hero holds, at the body's gutters, and as tall as that at every
 * width, banner or not. It opens where a `PageHeader` page opens, 20px under
 * the header (`pageColumnClass`'s top): the frame is pulled up behind the
 * header (64px on a phone, 76px from 621px, `workspacePageClass`), so the
 * top padding is that and the 20px. From 621px it was at least 344px with
 * what it holds at the bottom, which without a banner left a 150px empty
 * band over the title (owner's decision of 2026-10-18); a banner now fills
 * the hero it has, and the page's loading state, which cannot know whether
 * there is one, lands at the same height either way. From 1024px the
 * counters sit to the right of the words, both from the top.
 */
export const heroContentClass =
  "relative z-1 grid min-w-0 items-start gap-4 px-3 pt-21 pb-5 sm:px-6 sm:pt-24 sm:pb-8.5 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-x-6 lg:px-8";

/**
 * The avatar beside the words, and the owner's action under the words
 * (across the whole row on a phone). The avatar sat at the bottom of
 * everything on its side, which put it beside the lists' "Nova lista"
 * button rather than beside the title. On a phone it is centred on the
 * words; from 621px it starts at the title's top, so it is at the same
 * height on every workspace whatever the lines under the title (centred,
 * the library's two-line sentence put it 10px lower than the lists' at
 * 1440px).
 */
export const heroIdentityClass =
  "grid min-w-0 grid-cols-[3rem_minmax(0,1fr)] items-center gap-x-3 sm:grid-cols-[4rem_minmax(0,1fr)] sm:items-start sm:gap-x-4";

/** The round avatar (`Avatar` at 64px), 48px on a phone. */
export const heroAvatarClass =
  "border border-control bg-raised text-20 text-fg max-sm:size-12 max-sm:text-17";

/**
 * The title: every in-app page's (`pageHeadingClass`), 28px on a phone and
 * 30px from 621px at weight 660, on lines of 32px and then 36px, which the
 * loading state draws exactly. The workspaces kept a clamp of their own up
 * to 42px until 2026-10-18, beside 30px titles on Settings and Moderação.
 */
export const heroTitleClass = pageHeadingClass;

/** The sentence under the title: 10px below it, 12px type on 1.65 lines. */
export const heroLeadClass =
  "m-0 mt-2.5 max-w-[570px] text-12 leading-[1.65] text-pretty text-dim";

/**
 * The owner's action under the words, 20px below them on every page (the
 * pages had 12, 14 and 20px): the whole row on a phone.
 */
export const heroActionRowClass =
  "col-span-full mt-5 flex min-w-0 flex-wrap items-center gap-2 sm:col-start-2";

/**
 * The library's "who can see it" and the counters: on the right from
 * 1024px, the control over the counters, and from 1280px side by side and
 * both from the top, so the column is no taller than the words beside it
 * (stacked, it left a 110px blank under them at 1440px). Side by side at
 * 1024px they took about 570 of the row's 880px and squeezed the words to
 * 200px. Below 1024px, a row under the words with the control over the
 * counters, the whole width on a phone. It takes no room when there is
 * nothing in it (a visitor's library whose numbers could not be read).
 */
export const heroAsideClass =
  "grid min-w-0 gap-2.5 justify-items-stretch empty:hidden sm:justify-items-start lg:justify-items-end xl:grid-flow-col xl:items-start";

/**
 * The counters, in one frosted block. On a phone they share the row in equal
 * columns; elsewhere each is as wide as its label.
 */
export const heroStatsClass =
  "m-0 grid grid-flow-col auto-cols-[minmax(5.5rem,auto)] overflow-hidden rounded-12 border border-control bg-panel/82 backdrop-blur-md max-sm:auto-cols-fr";
export const heroStatClass =
  "min-w-0 border-l border-line p-3.25 first:border-l-0 max-sm:p-2.5";
/** A counter's label, 10px on the page's 1.5 line. */
export const heroStatLabelClass =
  "flex items-center gap-1.25 text-10 whitespace-nowrap text-muted [&>svg]:flex-none [&>svg]:text-brand-bright";
/** A counter's number, 19px on the page's 1.5 line, 7px under its label. */
export const heroStatValueClass =
  "m-0 mt-1.75 text-19 font-[650] text-fg tabular-nums";

/**
 * One line of a named title on a phone. A single line cut with an ellipsis
 * can take room above and below inside its box (accents and the tails of g,
 * p and q reach past a line only 4px taller than the type) with no next line
 * for that room to uncover, which a clamp to two lines could not: its
 * padding showed the top of the third. The margins take the room back, so
 * each line is still 32px.
 */
const NAMED_LINE = "-my-[0.15em] truncate py-[0.15em]";

/**
 * A hero's counters, for a page that draws them itself (the library counts
 * in the browser as its collection arrives). `className` carries a page's
 * hooks for its specs.
 */
export function WorkspaceHeroStats({
  stats,
  className,
  live,
}: {
  stats: WorkspaceStat[];
  className?: string;
  /** Counts that change while the page is open, announced when they do. */
  live?: boolean;
}) {
  return (
    <dl
      className={cn(heroStatsClass, className)}
      aria-live={live ? "polite" : undefined}
    >
      {stats.map((stat) => (
        <div key={stat.label} className={heroStatClass}>
          <dt className={heroStatLabelClass}>
            {stat.icon} {stat.label}
          </dt>
          <dd className={heroStatValueClass}>{stat.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * The hero of every page of somebody's own things: the owner's banner as a
 * dimmed backdrop, the scrim, the round avatar beside the title and the
 * sentence under it, the owner's action, and the frosted counters.
 */
export function WorkspaceHero({
  profile,
  title,
  description,
  stats,
  side,
  children,
}: {
  profile: WorkspaceProfile;
  /**
   * The title, or one that names somebody, which the page's loading state
   * draws on two lines on a phone (`WorkspaceHeroSkeleton named`). There it
   * is always those two lines: the title's own words on one, the name on the
   * other, cut with an ellipsis when it is long (a display name can be 80
   * characters, three or four lines at 28px) and on its own line when it is
   * short, so the archive under the hero lands where it waited either way.
   * The h1 still holds the whole title, which is what a screen reader reads,
   * and the whole name is on the profile. From 621px it is the whole title
   * on one line, cut the same way when the row is too short for it: the
   * hero is as tall as what it holds, so a title that broke onto a second
   * line there would push the archive down from where it waited.
   *
   * The owner's own page says so in one line ("Sua biblioteca", "Suas
   * listas"); anybody else's names its owner.
   */
  title: string | NamedTitle;
  description: string;
  /** The counters, or the page's own drawing of them (`WorkspaceHeroStats`). */
  stats: WorkspaceStat[] | ReactNode;
  /** Above the counters: the library's "who can see it", for its owner. */
  side?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <header className={heroFrameClass} data-workspace-hero>
      {profile.banner_url && (
        <Image
          src={getMediaUrl(profile.banner_url)}
          alt=""
          fill
          preload
          sizes="1200px"
          unoptimized
          className="object-cover object-[center_34%] opacity-34 saturate-62"
        />
      )}
      {/* The scrim: from the left, where the words are, and from the bottom
          into the page's canvas. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-linear-to-t from-canvas to-transparent to-72%"
      />
      <span
        aria-hidden
        className="absolute inset-0 bg-linear-to-r from-canvas/96 via-canvas/62 via-55% to-canvas/24"
      />
      <div className={heroContentClass}>
        <div className={heroIdentityClass}>
          <Avatar
            person={profile}
            size="xl"
            eager
            className={heroAvatarClass}
          />
          <div className="min-w-0">
            {typeof title === "string" ? (
              <h1 className={heroTitleClass}>{title}</h1>
            ) : (
              <NamedHeading title={title} />
            )}
            <p className={heroLeadClass}>{description}</p>
          </div>
          {children && <div className={heroActionRowClass}>{children}</div>}
        </div>
        <div className={heroAsideClass}>
          {side}
          {Array.isArray(stats) ? <WorkspaceHeroStats stats={stats} /> : stats}
        </div>
      </div>
    </header>
  );
}

/**
 * A named title: the whole title as one line of text from 621px, cut with an
 * ellipsis when it is longer than the row; on a phone, a grid of its two
 * lines in the order its language puts them. Grid items
 * keep their own margins (two blocks would merge the lines' negative ones).
 * The lines are hidden from screen readers, which read the whole title from
 * the text beside them as one sentence, whatever boxes the lines are drawn
 * in (the name and its "'s" are two).
 */
function NamedHeading({ title }: { title: NamedTitle }) {
  const [before, after = ""] = title.template.split("{name}");
  // What touches the name with no space ("'s") stays on its line, after it.
  const glued = /^\S*/.exec(after)?.[0] ?? "";
  const wordsFirst = before.trim() !== "";
  const words = (
    <span className={NAMED_LINE}>
      {wordsFirst ? before.trim() : after.slice(glued.length).trim()}
    </span>
  );
  const name = (
    <span className="flex">
      <span className={cn(NAMED_LINE, "min-w-0")}>{title.name}</span>
      {glued}
    </span>
  );
  return (
    <h1 className={heroTitleClass}>
      <span className={cn(NAMED_LINE, "block max-sm:sr-only")}>
        {`${before}${title.name}${after}`}
      </span>
      <span className="hidden grid-cols-1 max-sm:grid" aria-hidden="true">
        {wordsFirst ? words : name}
        {wordsFirst ? name : words}
      </span>
    </h1>
  );
}
