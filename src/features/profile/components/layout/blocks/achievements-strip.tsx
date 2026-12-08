import Link from "next/link";
import { sectionLinkClass } from "@/components/shared/page-sections";
import { say } from "@/features/badges/badge-view";
import { BadgeGrid } from "@/features/badges/components/badge-grid";
import { MissionStreakSummary } from "@/features/missions/components/mission-streak-summary";
import type { IdentityAchievements } from "@/features/profile/layout/block-data";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The strip's room while it is read: three badges' worth (32px art in a 4px
 * pad, as `BadgeGrid` draws each) and the link's bar, one 40px row. The
 * header streams the strip in after the name (`HeaderAchievements`) and
 * the page's skeleton draws the header before either, so both hold this
 * room: nearly every profile has a badge (every account made before 2027
 * has early-member), and without it the stats and everything under them
 * dropped by the strip's height when it arrived.
 */
export function AchievementsPlaceholder() {
  return (
    <div
      aria-hidden
      className="flex min-w-0 items-center gap-x-3 [[data-centered]_&]:justify-center"
    >
      <span className="flex gap-0.5">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="skeleton-block m-1 size-8 rounded-full"
          />
        ))}
      </span>
      <span className="skeleton-block h-3 w-16 rounded-4" />
    </div>
  );
}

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
