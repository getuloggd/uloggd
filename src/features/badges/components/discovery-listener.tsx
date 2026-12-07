"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { iconButtonClass } from "@/components/ui/button";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { findBadge } from "@/features/badges/badge-catalogue";
import {
  DISCOVERY_BADGES,
  DISCOVERY_KINDS,
  type DiscoveryAnswer,
  type DiscoveryKind,
} from "@/features/badges/badge-types";
import { BadgeArt } from "./badge-art";

const KONAMI = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
];

function isKind(value: string | undefined): value is DiscoveryKind {
  return (DISCOVERY_KINDS as readonly string[]).includes(value ?? "");
}

/** Where typing is writing, the keys are words, not a code. */
function typing(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT")
  );
}

/**
 * The secret badges found in the browser, for a signed-in reader: a page
 * that does not exist and the branding page say so with a hidden
 * `data-discovery` mark, read after each navigation; the Konami code is
 * typed anywhere. Each is claimed once per browser and account
 * (`POST /profile/discoveries`), and the first time it is found the
 * badge is announced in a card at the foot of the screen.
 */
export function DiscoveryListener({
  lang,
  userId,
  username,
}: {
  lang: UiLang;
  userId: string;
  username: string | null;
}) {
  const pathname = usePathname();
  const [found, setFound] = useState<DiscoveryKind | null>(null);
  const claiming = useRef(new Set<DiscoveryKind>());

  useEffect(() => {
    function claim(kind: DiscoveryKind) {
      const key = `uloggd:discovery:${userId}:${kind}`;
      if (claiming.current.has(kind)) return;
      try {
        if (window.localStorage.getItem(key)) return;
      } catch {
        // Storage refused: claiming again is harmless, the database keeps one.
      }
      claiming.current.add(kind);
      api
        .post<{ data: DiscoveryAnswer }>("/profile/discoveries", { kind })
        .then(({ data }) => {
          try {
            window.localStorage.setItem(key, "1");
          } catch {}
          if (data.new) setFound(kind);
        })
        .catch(() => {
          claiming.current.delete(kind);
        });
    }
    function look() {
      for (const mark of document.querySelectorAll<HTMLElement>(
        "[data-discovery]",
      ))
        if (isKind(mark.dataset.discovery)) claim(mark.dataset.discovery);
    }
    // The page streams in after the header, so look now and once more.
    const first = window.setTimeout(look, 300);
    const again = window.setTimeout(look, 1800);
    let typed: string[] = [];
    function onKey(event: KeyboardEvent) {
      if (typing(event.target)) return;
      const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
      typed = [...typed, key].slice(-KONAMI.length);
      if (typed.join(",") === KONAMI.join(",")) {
        typed = [];
        claim("konami");
      }
    }
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(again);
      window.removeEventListener("keydown", onKey);
    };
  }, [pathname, userId]);

  useEffect(() => {
    if (!found) return;
    const timer = window.setTimeout(() => setFound(null), 9000);
    return () => window.clearTimeout(timer);
  }, [found]);

  const badge = found ? findBadge(DISCOVERY_BADGES[found]) : undefined;
  if (!badge) return null;
  return (
    <div
      role="status"
      className="fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-(--layer-dialog) mx-auto flex max-w-sm items-center gap-3 rounded-16 border border-line-strong bg-panel p-3 pr-2 shadow-[0_18px_48px_var(--shadow-modal)] transition-[opacity,translate] duration-(--motion-normal) ease-(--ease-out) motion-safe:starting:translate-y-3 starting:opacity-0"
      data-discovery-found={found ?? undefined}
    >
      <BadgeArt badge={badge} size={56} className="flex-none" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="text-11 font-semibold text-brand-bright">
          {tri(
            lang,
            "Conquista secreta desbloqueada",
            "Secret achievement unlocked",
            "Logro secreto desbloqueado",
          )}
        </span>
        <span className="truncate text-15 font-semibold text-fg">
          {tri(lang, ...badge.name)}
        </span>
        {username && (
          <Link
            href={`/${lang}/u/${username}/badges`}
            className="w-fit text-12 text-dim underline-offset-2 hover:text-fg hover:underline"
            onClick={() => setFound(null)}
          >
            {tri(lang, "Ver insígnias", "See badges", "Ver insignias")}
          </Link>
        )}
      </div>
      <button
        type="button"
        onClick={() => setFound(null)}
        className={iconButtonClass({ size: "sm", className: "self-start" })}
        aria-label={uiText(lang).close}
        data-ui
      >
        <X size={16} aria-hidden />
      </button>
    </div>
  );
}
