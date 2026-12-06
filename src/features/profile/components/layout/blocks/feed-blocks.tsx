import Link from "next/link";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import { ListPreviewCard } from "@/features/lists/components/list-preview-card";
import { tri, uiText } from "@/shared/i18n/ui-text";
import type { BlockViewProps } from "../block-types";
import { UNALIGNED } from "../layout-grid";
import { BlockTitle, titleOr } from "./block-parts";

/** The link at the end of a block's heading, the one the lists always had. */
function ViewAll({
  href,
  lang,
}: {
  href: string;
  lang: BlockViewProps<"lists">["lang"];
}) {
  return (
    <Link className="profile-lists-all" href={href}>
      {tri(lang, "Ver todas", "View all", "Ver todas")}
    </Link>
  );
}

/** The heading of an activity block, for the block and its placeholder. */
export function activityTitle(
  config: { title: string },
  lang: BlockViewProps<"activity">["lang"],
) {
  return titleOr(config.title, tri(lang, "Atividade", "Activity", "Actividad"));
}

/** Everything the profile did lately, as the activity has always read. */
export function ActivityBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"activity">) {
  return (
    <section className="min-w-0">
      <BlockTitle title={activityTitle(block.config, lang)} />
      <div className={UNALIGNED}>
        <ActivityStream
          entries={data}
          lang={lang}
          viewerId={bundle.viewerId ?? undefined}
        />
      </div>
    </section>
  );
}

const REVIEW_TITLES: Record<
  BlockViewProps<"reviews">["block"]["config"]["kinds"],
  readonly [string, string, string]
> = {
  reviews: ["Avaliações", "Reviews", "Reseñas"],
  journal: ["Diário", "Journal", "Diario"],
  both: ["Avaliações e diário", "Reviews and journal", "Reseñas y diario"],
};

/**
 * The heading of a reviews block, for the block and its placeholder alike:
 * the owner's title, or what the block holds.
 */
export function reviewsTitle(
  config: { title: string; kinds: keyof typeof REVIEW_TITLES },
  lang: BlockViewProps<"reviews">["lang"],
) {
  return titleOr(config.title, tri(lang, ...REVIEW_TITLES[config.kinds]));
}

const REVIEW_TYPES = {
  reviews: "review",
  journal: "diary",
  both: "all",
} as const;

/** The latest reviews and journal entries, with a way into the archive. */
export function ReviewsBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"reviews">) {
  const { kinds } = block.config;
  return (
    <section className="min-w-0">
      <BlockTitle
        title={reviewsTitle(block.config, lang)}
        action={
          <ViewAll
            lang={lang}
            href={`/${lang}/reviews/${bundle.profile.username}?type=${REVIEW_TYPES[kinds]}`}
          />
        }
      />
      <div className={UNALIGNED}>
        <ActivityStream
          entries={data}
          lang={lang}
          viewerId={bundle.viewerId ?? undefined}
        />
      </div>
    </section>
  );
}

/**
 * Public lists, lists and tierlists together, as a row of the cards the
 * lists page draws. Under the activity in the default layout rather than in
 * a rail beside it: a 300px rail held cards drawn for a grid.
 */
export function ListsBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"lists">) {
  const t = uiText(lang);
  const { folder } = block.config;
  return (
    <section className="min-w-0">
      <BlockTitle
        title={titleOr(block.config.title, t.lists)}
        action={
          <ViewAll
            lang={lang}
            href={`/${lang}/lists/${bundle.profile.username}${folder ? `?folder=${folder}` : ""}`}
          />
        }
      />
      <div className="lists-row profile-lists-row">
        {data.map((list) => (
          <ListPreviewCard
            key={list.id}
            list={{
              id: list.id,
              ownerId: bundle.profile.id,
              ownerUsername: bundle.profile.username,
              publicId: list.publicId,
              name: list.name,
              description: list.description,
              visibility: list.visibility,
              ranked: list.ranked,
              kind: list.kind,
              tierShape: list.tierShape,
              bingoCells: list.bingoCells,
              count: list.count,
            }}
            covers={list.covers}
            tierRows={list.tierRows}
            lang={lang}
            likes={list.likes}
            likedByViewer={list.likedByViewer}
            comments={list.comments}
            canLike={Boolean(bundle.viewerId)}
          />
        ))}
      </div>
    </section>
  );
}
