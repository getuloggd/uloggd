import Link from "next/link";
import type { ReactNode } from "react";
import {
  BookOpen,
  ChartNoAxesColumn,
  CircleCheck,
  CirclePlay,
  Clock3,
  Gamepad2,
  Gift,
  Images,
  List,
  Sparkles,
  Star,
  Wallet,
} from "lucide-react";
import { tabCountClass } from "@/components/ui/tabs";
import type { SHORTCUTS } from "@/features/profile/layout/layout-blocks";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { ProfileBundle } from "@/features/profile/layout/block-data";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { ALIGNED_ROW } from "../layout-grid";
import { libraryShelf } from "./profile-blocks";
import { ShortcutsRow } from "./shortcuts-row";

/**
 * The shelves' marks: Backlog and Wishlist as the game page's own controls
 * draw them, and two circles for the states with no control of their own.
 */
const SHELF_ICONS = {
  played: CircleCheck,
  playing: CirclePlay,
  backlog: Clock3,
  wishlist: Gift,
} as const;

// The count on each profile shortcut: the site's one count badge, lilac and
// bold, ringed in the page colour so it sits clear of the circle.
const profileStatCount = tabCountClass({
  className:
    "absolute top-0 right-0.5 h-5.5 min-w-5.5 rounded-full border-2 border-canvas px-1.25 py-0",
});

type Shortcut = {
  href: string;
  icon: ReactNode;
  label: string;
  count: number;
};

/** Where each shortcut goes and the number it wears. */
function shortcut(
  item: (typeof SHORTCUTS)[number],
  bundle: ProfileBundle,
  lang: UiLang,
): Shortcut {
  const t = uiText(lang);
  const user = bundle.profile.username;
  const counts = bundle.summary;
  const year = new Date().getUTCFullYear();
  switch (item) {
    case "games":
      return {
        href: `/${lang}/library/${user}`,
        icon: <Gamepad2 size={24} />,
        label: t.games,
        count: counts.library ?? 0,
      };
    case "reviews":
      return {
        href: `/${lang}/reviews/${user}?type=review`,
        icon: <Star size={24} />,
        label: t.reviews,
        count: counts.reviews ?? 0,
      };
    case "sessions":
      return {
        href: `/${lang}/reviews/${user}?type=diary`,
        icon: <BookOpen size={24} />,
        label: t.sessions,
        count: counts.diary ?? 0,
      };
    case "lists":
      return {
        href: `/${lang}/lists/${user}`,
        icon: <List size={24} />,
        label: t.lists,
        count: counts.lists ?? 0,
      };
    case "shots":
      return {
        href: `/${lang}/gallery/${user}`,
        icon: <Images size={24} />,
        label: t.gallery,
        count: counts.screenshots ?? 0,
      };
    // Beside the other workspaces rather than hidden in the level dialog: a
    // wallet is a place, and this row is where places live.
    case "wallet":
      return {
        href: `/${lang}/wallet/${user}`,
        icon: <Wallet size={24} />,
        label: t.wallet,
        count: bundle.mineralCount,
      };
    case "wrapped":
      return {
        href: `/${lang}/u/${user}/year/${year}`,
        icon: <Sparkles size={24} />,
        label: tri(lang, "Retrospectiva", "Wrapped", "Retrospectiva"),
        count: year,
      };
    // The retrospective is one year; this is all of them.
    case "numbers":
      return {
        href: `/${lang}/u/${user}/stats`,
        icon: <ChartNoAxesColumn size={24} />,
        label: tri(lang, "Números", "Numbers", "Números"),
        count: counts.diary ?? 0,
      };
    case "played":
    case "playing":
    case "backlog":
    case "wishlist": {
      const shelf = libraryShelf(item, bundle, lang);
      const Icon = SHELF_ICONS[item];
      return {
        href: shelf.href,
        icon: <Icon size={24} />,
        label: shelf.label,
        count: shelf.value,
      };
    }
  }
}

/**
 * The profile's workspaces with their counts: the row of circles under the
 * header (profile.css), or a grid of tiles for a column.
 */
export function ShortcutsBlock({
  block,
  bundle,
  lang,
}: BlockViewProps<"shortcuts">) {
  const items = block.config.items.map((item) => ({
    item,
    ...shortcut(item, bundle, lang),
  }));
  const label = tri(
    lang,
    "Explorar perfil",
    "Explore profile",
    "Explorar perfil",
  );
  if (block.config.variant === "row")
    return (
      <ShortcutsRow label={label}>
        {items.map((entry) => (
          <Link key={entry.item} href={entry.href}>
            <span className="profile-stat-label">
              <span className="profile-stat-icon">{entry.icon}</span>{" "}
              {entry.label}
            </span>
            <strong className={profileStatCount}>{entry.count}</strong>
          </Link>
        ))}
      </ShortcutsRow>
    );
  return (
    <nav
      className={cn(
        "grid grid-cols-[repeat(var(--block-fill,auto-fill),minmax(6.5rem,var(--block-track,1fr)))] gap-2.5",
        ALIGNED_ROW,
      )}
      aria-label={label}
    >
      {items.map((entry) => (
        <Link
          key={entry.item}
          href={entry.href}
          data-ui
          className="group flex min-w-0 flex-col items-center gap-2 rounded-12 border border-line bg-panel px-2 py-3 text-11 font-semibold text-muted no-underline transition-[border-color,background-color,color,transform] duration-(--motion-quick) hover:border-control-hover hover:bg-hover hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:scale-[0.97]"
        >
          <span className="grid size-10 place-items-center rounded-full bg-raised text-brand-bright [&>svg]:size-5">
            {entry.icon}
          </span>
          <span className="max-w-full truncate">{entry.label}</span>
          <span className={tabCountClass({ className: "px-1.5" })}>
            {entry.count}
          </span>
        </Link>
      ))}
    </nav>
  );
}
