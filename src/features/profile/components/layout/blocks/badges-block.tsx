import Link from "next/link";
import { BadgeGrid } from "@/features/badges/components/badge-grid";
import { say } from "@/features/badges/badge-view";
import { MissionStreakSummary } from "@/features/missions/components/mission-streak-summary";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { BlockViewProps } from "../block-types";
import { BlockTitle, titleOr } from "./block-parts";

/** The heading of a badge block, for the block and its placeholder. */
export function badgesTitle(config: { title: string }, lang: UiLang) {
  return titleOr(config.title, tri(lang, "Insígnias", "Badges", "Insignias"));
}

/**
 * The badges the profile earned, newest first, as a grid of their art with
 * "Ver todas" to the badges page, and under them the mission streak with
 * its best. A profile with neither draws nothing.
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
          data.badges.length > 0 && (
            <Link
              className="profile-lists-all"
              href={`/${lang}/u/${bundle.profile.username}/badges`}
            >
              {say("viewAll", lang)}
            </Link>
          )
        }
      />
      {data.badges.length > 0 && <BadgeGrid badges={data.badges} lang={lang} />}
      {data.streak && (
        <MissionStreakSummary
          lang={lang}
          streak={data.streak}
          className={data.badges.length > 0 ? "mt-3" : undefined}
        />
      )}
    </section>
  );
}
