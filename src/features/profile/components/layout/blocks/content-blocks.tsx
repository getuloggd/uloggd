import { MarkdownContent } from "@/components/shared/markdown/markdown-content";
import { ProfileComments } from "@/features/comments/components/profile-comments";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { BlockTitle } from "./block-parts";
import { showcaseTitle } from "./profile-blocks";

/** The Markdown showcase from the profile settings, as it always looked. */
export function ShowcaseBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"showcase">) {
  return (
    <section className="profile-drawer">
      <BlockTitle title={showcaseTitle(block.config.title, lang)} />
      <div className="profile-drawer-body">
        <MarkdownContent
          content={data}
          lang={lang}
          coverOwnerId={bundle.profile.id}
        />
      </div>
    </section>
  );
}

/**
 * The owner's own Markdown, through the showcase's renderer and sanitizer:
 * the same games, embeds and formatting, and nothing a showcase could not
 * already hold.
 */
export function TextBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"text">) {
  return (
    <section className="min-w-0">
      {block.config.title.trim() && <BlockTitle title={block.config.title} />}
      <MarkdownContent
        content={data}
        lang={lang}
        coverOwnerId={bundle.profile.id}
      />
    </section>
  );
}

const HEADING = {
  md: "text-17",
  lg: "text-24",
  xl: "text-30",
} as const;

export function HeadingBlock({ block, data }: BlockViewProps<"heading">) {
  return (
    <h2
      className={cn(
        "font-semibold tracking-tight [overflow-wrap:anywhere] text-balance text-fg",
        HEADING[block.config.size],
      )}
    >
      {data}
    </h2>
  );
}

export function DividerBlock({ block }: BlockViewProps<"divider">) {
  const variant = block.config.variant;
  if (variant === "dots")
    return (
      <div role="separator" className="flex justify-center gap-2 py-2">
        {[0, 1, 2].map((dot) => (
          <span key={dot} className="size-1.5 rounded-full bg-line-strong" />
        ))}
      </div>
    );
  return (
    <hr
      className={cn(
        "h-px border-0",
        variant === "line"
          ? "bg-line"
          : "bg-linear-to-r from-transparent via-line-strong to-transparent",
      )}
    />
  );
}

const SPACE = { sm: "h-4", md: "h-8", lg: "h-16", xl: "h-24" } as const;

export function SpacerBlock({ block }: BlockViewProps<"spacer">) {
  return <div aria-hidden className={SPACE[block.config.size]} />;
}

/**
 * The comment wall. Separated from what is above it by its own rule and more
 * room than the blocks between them, as it always was: the wall keeps its
 * 56px top margin (profile.css, shared with the comments under posts), and
 * this pulls it back by the 40px the column already puts between blocks, so
 * the default profile keeps exactly the space it had.
 */
export function CommentsBlock({ bundle, lang }: BlockViewProps<"comments">) {
  const { profile, viewerId } = bundle;
  const scope = profile.profile_comment_scope;
  return (
    <div className="-mt-10">
      <ProfileComments
        profileId={profile.id}
        username={profile.username}
        viewerId={viewerId}
        comments={bundle.social.comments}
        commentsClosed={scope === "NOBODY"}
        canComment={Boolean(
          viewerId &&
          scope !== "NOBODY" &&
          (bundle.isOwner ||
            scope === "EVERYONE" ||
            bundle.summary.viewer_follows),
        )}
        lang={lang}
      />
    </div>
  );
}
