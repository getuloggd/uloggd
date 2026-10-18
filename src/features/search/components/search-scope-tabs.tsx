"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
import { useLayoutEffect } from "react";
import { ShallowLink } from "@/components/shared/shallow-link";
import {
  Building2,
  Gamepad2,
  Layers3,
  ListOrdered,
  Trophy,
  Users,
  PenLine,
} from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { awardsLabel } from "@/features/awards/awards";
import { useScrollFade } from "@/shared/hooks/use-scroll-fade";
import { cn } from "@/shared/utils/utils";

export type SearchScope =
  | "games"
  | "reviews"
  | "lists"
  | "tierlists"
  | "awards"
  | "people"
  | "companies";

/** A tab's count, compact past ten thousand, "1000+" at the cap. */
function tabCount(count: number, cap: number, lang: UiLang) {
  const format = new Intl.NumberFormat(lang, {
    notation: count >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  });
  return count >= cap ? `${format.format(cap)}+` : format.format(count);
}

export function SearchScopeTabs({
  lang,
  active,
  query,
  serverScope,
  counts,
}: {
  lang: UiLang;
  active: SearchScope;
  query?: string;
  /**
   * Which scope the server drew this page for. Everything else can be swapped
   * in the browser, so those tabs only move the address; games carries filter
   * lists the server reads from IGDB, so it is a real navigation unless the
   * page already arrived with them.
   */
  serverScope?: SearchScope;
  /** How many results each tab holds for the query, when known. */
  counts?: {
    counts: Partial<Record<SearchScope, number | null>>;
    cap: number;
  } | null;
}) {
  const t = uiText(lang);
  // On a phone the row is wider than the column. It fades the edge with more
  // tabs beyond it, and opens with the current tab in view: "Pessoas" was off
  // the edge when the search arrived on it.
  const { ref: row, fade } = useScrollFade<HTMLElement>(counts);
  useLayoutEffect(() => {
    const node = row.current;
    const current = node?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!node || !current) return;
    const left = current.offsetLeft - 28;
    const right = current.offsetLeft + current.offsetWidth + 28;
    const target =
      left < node.scrollLeft
        ? Math.max(0, left)
        : right > node.scrollLeft + node.clientWidth
          ? right - node.clientWidth
          : null;
    if (target !== null) node.scrollTo({ left: target, behavior: "instant" });
  }, [active, row]);
  const tabs = [
    {
      id: "games" as const,
      icon: Gamepad2,
      label: t.games,
    },
    {
      // Second, ahead of lists. There are three hundred and seventy-six
      // reviews here and thirty-nine lists, and until now the reviews had
      // nowhere to be read.
      id: "reviews" as const,
      icon: PenLine,
      label: t.reviews,
    },
    {
      id: "lists" as const,
      icon: Layers3,
      label: t.lists,
    },
    { id: "tierlists" as const, icon: ListOrdered, label: "Tierlists" },
    { id: "awards" as const, icon: Trophy, label: awardsLabel(lang) },
    {
      id: "people" as const,
      icon: Users,
      label: t.people,
    },
    {
      id: "companies" as const,
      icon: Building2,
      label: tri(lang, "Empresas", "Companies", "Empresas"),
    },
  ];
  return (
    <nav
      ref={row}
      // Scrolls inside itself on a phone; nudged 2px out so the first tab's
      // underline lines up with the page edge.
      className={tabBarClass({
        className: cn("mt-3.5 max-md:-mx-0.5 max-md:px-0.5", fade),
      })}
      aria-label={tri(lang, "Tipo de busca", "Search type", "Tipo de búsqueda")}
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        const params = new URLSearchParams();
        if (tab.id !== "games") params.set("scope", tab.id);
        if (query) params.set("q", query);
        const href = `/${lang}/search${params.size ? `?${params}` : ""}`;
        const shallow =
          serverScope !== undefined &&
          (tab.id !== "games" || serverScope === "games");
        const Anchor = shallow ? ShallowLink : Link;
        return (
          <Anchor
            key={tab.id}
            href={href}
            // Never in advance. A tab that is a real navigation is one the
            // reader may never take, and prefetching it had every other tab
            // quietly asking the server to render the catalogue.
            prefetch={false}
            aria-current={active === tab.id ? "page" : undefined}
            className={tabClass()}
            data-ui
          >
            <Icon size={15} />
            {tab.label}
            {typeof counts?.counts[tab.id] === "number" && (
              <span
                className={tabCountClass({ count: counts.counts[tab.id]! })}
              >
                {tabCount(counts.counts[tab.id]!, counts.cap, lang)}
              </span>
            )}
          </Anchor>
        );
      })}
    </nav>
  );
}
