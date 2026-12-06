import Link from "next/link";
import { Flame } from "lucide-react";
import { Avatar } from "@/components/shared/avatar";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { statusPillClass } from "@/components/ui/status-pill";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { MissionFollowingAnswer } from "@/features/missions/mission-types";
import { missionsCardClass } from "./missions-header";

function weekText(lang: UiLang, n: number) {
  return n === 1
    ? tri(
        lang,
        "1 missão nesta semana",
        "1 mission this week",
        "1 misión esta semana",
      )
    : tri(
        lang,
        `${n} missões nesta semana`,
        `${n} missions this week`,
        `${n} misiones esta semana`,
      );
}

/**
 * The reader among the people they follow, by mission streak and then by
 * the missions done this week. Never a ranking of everybody: the database
 * answers only people the reader follows and may see, and leaves out
 * whoever has nothing to rank.
 */
export function MissionFollowing({
  lang,
  following,
}: {
  lang: UiLang;
  following: MissionFollowingAnswer;
}) {
  const { people } = following;
  const others = people.some((person) => !person.you);
  return (
    <section
      aria-labelledby="missions-following"
      className={missionsCardClass}
      data-mission-following
    >
      <h2 id="missions-following" className={eyebrowClass}>
        {tri(
          lang,
          "Entre quem você segue",
          "Among people you follow",
          "Entre quienes sigues",
        )}
      </h2>
      <p className="m-0 mt-1.5 text-12 leading-5 text-muted">
        {tri(
          lang,
          "Pela sequência, depois pelas missões desta semana, de segunda a domingo.",
          "By streak, then by missions done this week, Monday to Sunday.",
          "Por racha, luego por misiones de esta semana, de lunes a domingo.",
        )}
      </p>
      <ol className="m-0 mt-3 grid list-none gap-1 p-0">
        {people.map((person, index) => {
          const gap = index > 0 && person.place > people[index - 1].place + 1;
          const name = person.display_name || `@${person.username}`;
          return (
            <li
              key={person.username}
              data-you={person.you || undefined}
              className={cn(
                "flex min-w-0 items-center gap-2.5 rounded-10 px-2 py-1.5",
                person.you && "bg-brand-wash",
                gap && "mt-2 border-t border-line pt-3",
              )}
            >
              <span className="w-6 flex-none text-right text-12 font-semibold text-muted tabular-nums">
                {person.place}
              </span>
              <Avatar person={person} size="sm" />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="flex min-w-0 items-center gap-1.5">
                  <Link
                    href={`/${lang}/u/${person.username}`}
                    className="truncate text-13 font-semibold text-fg no-underline hover:underline"
                  >
                    {name}
                  </Link>
                  {person.you && (
                    <span className={statusPillClass({ tone: "brand" })}>
                      {tri(lang, "você", "you", "tú")}
                    </span>
                  )}
                </span>
                <span className="truncate text-11 text-muted">
                  {weekText(lang, person.week_done)}
                </span>
              </div>
              <span className="flex flex-none items-center gap-1 text-14 font-semibold text-fg tabular-nums">
                <Flame
                  size={15}
                  aria-hidden
                  className={person.streak > 0 ? "text-warning" : "text-muted"}
                />
                <span className="sr-only">
                  {tri(lang, "Sequência:", "Streak:", "Racha:")}
                </span>
                {person.streak}
              </span>
            </li>
          );
        })}
      </ol>
      {!others && (
        <p className="m-0 mt-3 text-12 leading-5 text-muted">
          {tri(
            lang,
            "Quem você segue aparece aqui quando tiver uma sequência ou missões nesta semana.",
            "People you follow show up here once they have a streak or missions this week.",
            "Quienes sigues aparecen aquí cuando tengan una racha o misiones esta semana.",
          )}
        </p>
      )}
    </section>
  );
}
