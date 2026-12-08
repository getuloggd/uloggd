"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Flame } from "lucide-react";
import { tabCountClass } from "@/components/ui/tabs";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { MissionsAnswer } from "@/features/missions/mission-types";

/**
 * The header's door to Missões, beside the release calendar, the wallet and
 * the bell. Its flame is the streak's, as on the Missões page, the profile
 * and the ranking: once today counts it wears the streak's length, so the
 * run is in sight from every page. Until today counts (nothing done yet), or
 * while a reward is ready to be received, a dot stands in its place instead,
 * the nudge that keeps the run going.
 *
 * It wears the wallet's class on purpose, as the release calendar's link
 * does: `.header-wallet-link` is the header's shared rule for an icon link
 * (`layout.css`, and the phone bar's override in `state-overrides.css`), so
 * the links cannot drift. The current page is drawn inside it.
 *
 * The dot for today's missions is a nudge, not a to-do: once the reader has
 * opened Missões that day (in São Paulo, `day`), it stays away until the
 * next one, done or not. Kept in this browser (`SEEN`); a person who
 * looked at their missions and chose not to do them had no way to make it
 * go but doing one. A reward ready to receive keeps its dot until it is
 * received, which the page does in one click.
 *
 * The missions are the reader's own, so they are asked for in the browser
 * after mount and never rendered on the server, as the bell's are: on
 * arrival, when the window takes focus again, after a navigation while
 * something is still to do (a mission may just have been done), and when
 * the day turns in São Paulo.
 */
const SEEN = "uloggd:missions-seen";

function seenDay() {
  try {
    return window.localStorage.getItem(SEEN);
  } catch {
    return null;
  }
}

export function MissionsHeaderLink({ lang }: { lang: UiLang }) {
  const href = `/${lang}/missions`;
  const pathname = usePathname() ?? "";
  const current = pathname.replace(/\/+$/, "") === href;
  const [pending, setPending] = useState(false);
  const [reward, setReward] = useState(false);
  const [streak, setStreak] = useState(0);
  const [counted, setCounted] = useState(false);
  const [resetsAt, setResetsAt] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [seen, setSeen] = useState(false);
  const pendingNow = useRef(false);
  const visited = useRef(pathname);

  const load = useCallback(async () => {
    try {
      const answer = await api.get<{ data: MissionsAnswer }>("/missions");
      const left = answer.data.daily.some((mission) => !mission.done);
      const rewards = answer.data.rewards;
      const ready = Boolean(rewards && rewards.ready > 0 && !rewards.waiting);
      pendingNow.current = left || ready;
      setPending(left);
      setReward(ready);
      setStreak(answer.data.streak.current);
      setCounted(answer.data.streak.today);
      setResetsAt(answer.data.resets_at);
      setDay(answer.data.day);
      setSeen(seenDay() === answer.data.day);
    } catch {
      pendingNow.current = false;
      setPending(false);
      setReward(false);
      setStreak(0);
      setCounted(false);
    }
  }, []);

  useEffect(() => {
    const initialLoad = window.setTimeout(() => void load(), 0);
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initialLoad);
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  useEffect(() => {
    if (visited.current === pathname) return;
    visited.current = pathname;
    if (!pendingNow.current) return;
    const again = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(again);
  }, [pathname, load]);

  useEffect(() => {
    if (!resetsAt) return;
    const wait = Math.max(1_000, Date.parse(resetsAt) - Date.now() + 1_000);
    const turn = window.setTimeout(() => void load(), wait);
    return () => window.clearTimeout(turn);
  }, [resetsAt, load]);

  // Opening Missões is seeing today's missions.
  useEffect(() => {
    if (!current || !day) return;
    try {
      window.localStorage.setItem(SEEN, day);
    } catch {
      // Storage refused: the dot goes for this visit only.
    }
    const shown = window.setTimeout(() => setSeen(true), 0);
    return () => window.clearTimeout(shown);
  }, [current, day]);

  const label = tri(lang, "Missões", "Missions", "Misiones");
  // The length shows once today counts; before that, the dot asks for today.
  const showStreak = streak > 0 && counted && !reward;
  const showDot = reward || (pending && !showStreak && !seen);
  const streakText = tri(
    lang,
    `sequência de ${streak} ${streak === 1 ? "dia" : "dias"}`,
    `${streak}-day streak`,
    `racha de ${streak} ${streak === 1 ? "día" : "días"}`,
  );
  return (
    <Link
      className="header-wallet-link"
      href={href}
      aria-label={
        reward
          ? tri(
              lang,
              "Missões, com prêmio para receber",
              "Missions, with a reward to claim",
              "Misiones, con un premio por recibir",
            )
          : showStreak
            ? `${label}, ${streakText}`
            : pending
              ? tri(
                  lang,
                  "Missões, com missões para hoje",
                  "Missions, with missions left today",
                  "Misiones, con misiones para hoy",
                )
              : label
      }
      aria-current={current ? "page" : undefined}
    >
      {current && (
        <span aria-hidden className="absolute inset-0 rounded-7 bg-hover" />
      )}
      <Flame
        size={17}
        aria-hidden
        className={cn(
          "relative",
          streak > 0 && "text-warning",
          current && "[stroke-width:2.5]",
          current && streak === 0 && "text-fg",
        )}
      />
      {showStreak && (
        <span
          aria-hidden
          data-missions-streak={streak}
          className={tabCountClass({
            className:
              "absolute -top-1 -right-1 h-4.5 min-w-4.5 bg-warning px-1 py-0 text-page",
          })}
        >
          {streak > 999 ? "999+" : streak}
        </span>
      )}
      {showDot && (
        <span
          aria-hidden
          data-missions-pending
          data-missions-reward={reward || undefined}
          className="absolute top-1.5 right-1.5 size-2 rounded-full bg-brand-bright ring-2 ring-panel"
        />
      )}
    </Link>
  );
}
