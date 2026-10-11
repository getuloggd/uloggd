import { getMediaUrl } from "@/features/media/media-url";
import Image from "next/image";
import { avatarInitial } from "@/features/profile/avatar";
import type { ReactNode } from "react";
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

/**
 * One line of a named title on a phone. A single line cut with an ellipsis
 * can take room above and below inside its box (the title's lines are as
 * tall as its type, so accents and the tails of g, p and q reach past them)
 * with no next line for that room to uncover, which a clamp to two lines
 * could not: its padding showed the top of the third. The margins take the
 * room back, so each line is still 30px.
 */
const NAMED_LINE = "-my-[0.15em] truncate py-[0.15em]";

/**
 * Personal-workspace hero shared by /lists and /reviews, following the
 * library pattern: the owner's banner as a dimmed backdrop, scrim, avatar,
 * eyebrow + title + description, and a frosted stats block anchored to the
 * bottom edge.
 */
export function WorkspaceHero({
  profile,
  title,
  description,
  stats,
  children,
}: {
  profile: WorkspaceProfile;
  /**
   * The title, or one that names somebody, which the page's loading state
   * draws on two lines on a phone (`WorkspaceHeroSkeleton named`). There it
   * is always those two lines: the title's own words on one, the name on the
   * other, cut with an ellipsis when it is long (a display name can be 80
   * characters, three or four lines at 30px) and on its own line when it is
   * short, so the archive under the hero lands where it waited either way.
   * The h1 still holds the whole title, which is what a screen reader reads,
   * and the whole name is on the profile. From 621px it is one title again
   * and nothing is cut: there the hero's minimum height (304px and up on a
   * computer) holds the extra lines.
   */
  title: string | NamedTitle;
  description: string;
  stats: Array<{ icon: ReactNode; label: string; value: ReactNode }>;
  children?: ReactNode;
}) {
  return (
    <header className="workspace-hero">
      {profile.banner_url && (
        <Image
          src={getMediaUrl(profile.banner_url)}
          alt=""
          fill
          priority
          sizes="1200px"
          unoptimized
        />
      )}
      <div className="workspace-hero-scrim" />
      <div className="workspace-hero-content">
        <div className="workspace-hero-avatar">
          {profile.avatar_url ? (
            <Image
              src={getMediaUrl(profile.avatar_url)}
              alt=""
              fill
              sizes="64px"
              unoptimized
            />
          ) : (
            avatarInitial(profile)
          )}
        </div>
        <div className="workspace-hero-copy">
          {typeof title === "string" ? (
            <h1>{title}</h1>
          ) : (
            <NamedHeading title={title} />
          )}
          <p>{description}</p>
          {children}
        </div>
        <dl className="workspace-hero-stats">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dt>
                {stat.icon} {stat.label}
              </dt>
              <dd>{stat.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </header>
  );
}

/**
 * A named title: the whole title as one line of text from 621px; on a phone,
 * a grid of its two lines in the order its language puts them. Grid items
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
    <h1>
      <span className="max-sm:sr-only">{`${before}${title.name}${after}`}</span>
      <span className="hidden grid-cols-1 max-sm:grid" aria-hidden="true">
        {wordsFirst ? words : name}
        {wordsFirst ? name : words}
      </span>
    </h1>
  );
}
