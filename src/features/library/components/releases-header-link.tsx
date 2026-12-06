"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarDays } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The header's door to the wishlist release calendar, beside the wallet and
 * the bell. It was an item in the account menu, two clicks away for a page
 * someone checks on arrival, and the menu keeps only the account's own pages.
 *
 * It wears the wallet's class on purpose: `.header-wallet-link` is the
 * header's shared rule for an icon link (`layout.css`, and the phone bar's
 * override in `state-overrides.css`), so the two links cannot drift. The
 * current page is drawn inside it, as the wallet does.
 */
export function ReleasesHeaderLink({ lang }: { lang: UiLang }) {
  const href = `/${lang}/releases`;
  const current = (usePathname() ?? "").replace(/\/+$/, "") === href;
  return (
    <Link
      className="header-wallet-link"
      href={href}
      aria-label={tri(lang, "Lançamentos", "Releases", "Lanzamientos")}
      aria-current={current ? "page" : undefined}
    >
      {current && (
        <span aria-hidden className="absolute inset-0 rounded-7 bg-hover" />
      )}
      <CalendarDays
        size={17}
        aria-hidden
        className={cn("relative", current && "text-fg [stroke-width:2.5]")}
      />
    </Link>
  );
}
