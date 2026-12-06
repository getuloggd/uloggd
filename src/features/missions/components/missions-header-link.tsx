"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Target } from "lucide-react";
import { api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { MissionsAnswer } from "@/features/missions/mission-types";

/**
 * The header's door to Missões, beside the release calendar, the wallet and
 * the bell, with a dot while one of today's missions is still to do or a
 * reward is ready to be received.
 *
 * It wears the wallet's class on purpose, as the release calendar's link
 * does: `.header-wallet-link` is the header's shared rule for an icon link
 * (`layout.css`, and the phone bar's override in `state-overrides.css`), so
 * the links cannot drift. The current page is drawn inside it.
 *
 * The missions are the reader's own, so they are asked for in the browser
 * after mount and never rendered on the server, as the bell's are: on
 * arrival, when the window takes focus again, after a navigation while
 * something is still to do (a mission may just have been done), and when
 * the day turns in São Paulo.
 */
export function MissionsHeaderLink({ lang }: { lang: UiLang }) {
  const href = `/${lang}/missions`;
  const pathname = usePathname() ?? "";
  const current = pathname.replace(/\/+$/, "") === href;
  const [pending, setPending] = useState(false);
  const [reward, setReward] = useState(false);
  const [resetsAt, setResetsAt] = useState<string | null>(null);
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
      setResetsAt(answer.data.resets_at);
    } catch {
      pendingNow.current = false;
      setPending(false);
      setReward(false);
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

  const label = tri(lang, "Missões", "Missions", "Misiones");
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
      <Target
        size={17}
        aria-hidden
        className={cn("relative", current && "text-fg [stroke-width:2.5]")}
      />
      {(pending || reward) && (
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
