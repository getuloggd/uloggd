import Link from "next/link";
import { BadgeGrid } from "@/features/badges/components/badge-grid";
import { say } from "@/features/badges/badge-view";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { BlockViewProps } from "../block-types";
import { ALIGNED_ROW } from "../layout-grid";
import { BlockTitle, titleOr } from "./block-parts";

/** The heading of a badge block, for the block and its placeholder. */
export function badgesTitle(config: { title: string }, lang: UiLang) {
  return titleOr(config.title, tri(lang, "Insígnias", "Badges", "Insignias"));
}

/**
 * The badges the profile earned, newest first, as a grid of their art with
 * "Ver todas" to the badges page. The mission streak is in the header's
 * strip, which every profile has, so it is not repeated here.
 */
export function BadgesBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"badges">) {
  return (
    <section className="min-w-0">
      <BlockTitle
        title={badgesTitle(block.config, lang)}
        action={
          <Link
            className="profile-lists-all"
            href={`/${lang}/u/${bundle.profile.username}/badges`}
          >
            {say("viewAll", lang)}
          </Link>
        }
      />
      <BadgeGrid badges={data.badges} lang={lang} className={ALIGNED_ROW} />
    </section>
  );
}
