import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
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
      // Scrolls inside itself on a phone; nudged 2px out so the first tab's
      // underline lines up with the page edge.
      className={tabBarClass({
        className: "mt-3.5 max-md:-mx-0.5 max-md:px-0.5",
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
              <span className={tabCountClass()}>
                {tabCount(counts.counts[tab.id]!, counts.cap, lang)}
              </span>
            )}
          </Anchor>
        );
      })}
    </nav>
  );
}
