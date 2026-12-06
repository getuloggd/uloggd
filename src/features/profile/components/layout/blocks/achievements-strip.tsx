import Link from "next/link";
import { sectionLinkClass } from "@/components/shared/page-sections";
import { say } from "@/features/badges/badge-view";
import { BadgeGrid } from "@/features/badges/components/badge-grid";
import { MissionStreakSummary } from "@/features/missions/components/mission-streak-summary";
import type { IdentityAchievements } from "@/features/profile/layout/block-data";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The header's achievements: the latest badges as small art, each opening
 * the dialog the badge block opens, the mission streak, and "Ver todas" to
 * the badges page. One row that wraps under the name. Five badges from a
 * header 22rem wide, three in a narrower one (a phone, a sidebar card), so
 * the row stays one line where it can.
 */
export function AchievementsStrip({
  data,
  username,
  lang,
}: {
  data: IdentityAchievements;
  username: string;
  lang: UiLang;
}) {
  const badges = data.badges.length > 0;
  return (
    <div
      role="group"
      aria-label={tri(lang, "Conquistas", "Achievements", "Logros")}
      data-profile-achievements
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 [[data-centered]_&]:justify-center"
    >
      {badges && (
        <BadgeGrid
          badges={data.badges}
          lang={lang}
          size={32}
          className="gap-0.5 @max-[22rem]/block:[&>:nth-child(n+4)]:hidden"
        />
      )}
      {data.streak && <MissionStreakSummary lang={lang} streak={data.streak} />}
      {badges && (
        <Link
          className={sectionLinkClass}
          href={`/${lang}/u/${encodeURIComponent(username)}/badges`}
        >
          {say("viewAll", lang)}
        </Link>
      )}
    </div>
  );
}
