"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { AppWindow, House } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The portal's own navigation: a column on a wide screen, a row of tabs on
 * a phone. An app's pages count as Aplicativos.
 */
export function PortalNav({ lang }: { lang: UiLang }) {
  const pathname = usePathname();
  const items = [
    {
      href: `/${lang}/developers/home`,
      label: tri(lang, "Início", "Home", "Inicio"),
      icon: House,
    },
    {
      href: `/${lang}/developers/applications`,
      label: tri(lang, "Aplicativos", "Applications", "Aplicaciones"),
      icon: AppWindow,
    },
  ];
  return (
    <nav
      className="flex gap-1 overflow-x-auto md:flex-col"
      aria-label={tri(lang, "Portal", "Portal", "Portal")}
    >
      {items.map(({ href, label, icon: Icon }) => {
        const active = pathname === href || pathname.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex min-h-11 flex-none items-center gap-3 rounded-10 px-3.5 text-14 font-semibold no-underline transition-colors duration-(--motion-quick) focus-visible:outline-2 focus-visible:outline-brand-bright",
              active
                ? "bg-hover text-fg hover:text-fg"
                : "text-dim hover:bg-quiet-hover hover:text-fg",
            )}
            data-ui
          >
            <Icon size={18} aria-hidden />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
