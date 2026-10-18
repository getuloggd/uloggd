"use client";

import { tabBarClass, tabClass } from "@/components/ui/tabs";
import type { KeyboardEvent, ReactNode } from "react";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BookOpen,
  Images,
  Layers3,
  MessageSquare,
  Newspaper,
  Gamepad2,
} from "lucide-react";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { shallowNavigate } from "@/components/shared/shallow-link";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { gameGutterClass } from "./game-ui";

const TAB_IDS = [
  "overview",
  "media",
  "updates",
  "related",
  "spawnd",
  "community",
] as const;
type TabId = (typeof TAB_IDS)[number];

/** The tab an address asks for, or the overview when it asks for none. */
export function gameTabFromQuery(value: string | null | undefined): TabId {
  return TAB_IDS.find((tab) => tab === value) ?? "overview";
}

/**
 * The address for a tab: the current one with `?tab=` set, every other
 * parameter (a draft, a journey) left as it was, and none for the overview.
 */
export function gameTabHref(
  location: { pathname: string; search: string; hash: string },
  tab: TabId,
) {
  const params = new URLSearchParams(location.search);
  if (tab === "overview") params.delete("tab");
  else params.set("tab", tab);
  const query = params.toString();
  return `${location.pathname}${query ? `?${query}` : ""}${location.hash}`;
}

export function GamePageTabs({
  lang,
  overview,
  media,
  updates,
  related,
  spawnd,
  community,
}: {
  lang: UiLang;
  overview: ReactNode;
  media?: ReactNode;
  updates?: ReactNode;
  related?: ReactNode;
  spawnd: ReactNode;
  community: ReactNode;
}) {
  const t = uiText(lang);
  // The tab lives in the address, so a tab can be linked and coming back to
  // the page (Back, or a reload) lands on the one that was open. The state
  // answers the press at once; the address follows it, and a different
  // address (Back restoring an older one) moves the state.
  const requested = gameTabFromQuery(useSearchParams().get("tab"));
  const [active, setActive] = useState<TabId>(requested);
  const [seenRequest, setSeenRequest] = useState(requested);
  if (requested !== seenRequest) {
    setSeenRequest(requested);
    setActive(requested);
  }
  const tabsRef = useRef<HTMLElement>(null);
  const tabs = [
    {
      id: "overview" as const,
      label: tri(lang, "Visão geral", "Overview", "Visión general"),
      icon: BookOpen,
      content: overview,
    },
    media
      ? {
          id: "media" as const,
          label: tri(lang, "Mídia", "Media", "Multimedia"),
          icon: Images,
          content: media,
        }
      : null,
    updates
      ? {
          id: "updates" as const,
          label: tri(lang, "Atualizações", "Updates", "Actualizaciones"),
          icon: Newspaper,
          content: updates,
        }
      : null,
    related
      ? {
          id: "related" as const,
          label: tri(lang, "Relacionados", "Related", "Relacionados"),
          icon: Layers3,
          content: related,
        }
      : null,
    {
      id: "spawnd" as const,
      label: "Spawnd.gg",
      icon: Gamepad2,
      content: spawnd,
    },
    {
      id: "community" as const,
      label: t.community,
      icon: MessageSquare,
      content: community,
    },
  ].filter((tab): tab is NonNullable<typeof tab> => Boolean(tab));
  // A tab the game does not have (a link to the media of a game with none)
  // falls back to the first, and is the one marked selected.
  const selected = tabs.find((tab) => tab.id === active) ?? tabs[0];

  function select(tab: TabId) {
    setActive(tab);
    shallowNavigate(gameTabHref(window.location, tab), { replace: true });
  }

  useEffect(() => {
    function openTab(event: Event) {
      const tab = (event as CustomEvent<TabId>).detail;
      if (!tabs.some((item) => item.id === tab)) return;
      setActive(tab);
      shallowNavigate(gameTabHref(window.location, tab), { replace: true });
      window.requestAnimationFrame(() => {
        tabsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
        tabsRef.current
          ?.querySelector<HTMLButtonElement>(`#game-tab-${tab}`)
          ?.focus({ preventScroll: true });
      });
    }
    window.addEventListener("uloggd:open-game-tab", openTab);
    return () => window.removeEventListener("uloggd:open-game-tab", openTab);
  }, [tabs]);

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next = index;
    if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      next = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else return;
    event.preventDefault();
    select(tabs[next].id);
    const buttons =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
        "[role='tab']",
      );
    buttons?.[next]?.focus();
  }

  return (
    <section className={cn("game-tabs", gameGutterClass)} ref={tabsRef}>
      <div
        className={tabBarClass({ className: "mt-3.5 max-sm:-mx-0.5" })}
        role="tablist"
        aria-label={tri(
          lang,
          "Conteúdo do jogo",
          "Game content",
          "Contenido del juego",
        )}
      >
        {tabs.map((tab, index) => {
          const Icon = tab.icon;
          const isSelected = selected.id === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`game-tab-${tab.id}`}
              aria-selected={isSelected}
              aria-controls={`game-panel-${tab.id}`}
              tabIndex={isSelected ? 0 : -1}
              onClick={() => select(tab.id)}
              onKeyDown={(event) => navigate(event, index)}
              className={tabClass()}
              data-ui
            >
              {tab.id === "spawnd" ? (
                <SpawndLogo compact className="h-3.75 w-2.75" />
              ) : (
                <Icon size={15} />
              )}
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        key={selected.id}
        className="game-tab-panel"
        role="tabpanel"
        id={`game-panel-${selected.id}`}
        aria-labelledby={`game-tab-${selected.id}`}
        tabIndex={0}
      >
        {selected.content}
      </div>
    </section>
  );
}
