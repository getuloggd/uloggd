"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { tabBarClass, tabClass } from "@/components/ui/tabs";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** An app's three pages: its identity, what it may do, and its keys. */
export function AppTabs({ lang, appId }: { lang: UiLang; appId: string }) {
  const pathname = usePathname();
  const base = `/${lang}/developers/applications/${appId}`;
  const tabs = [
    {
      href: base,
      label: tri(
        lang,
        "Informações gerais",
        "General information",
        "Información general",
      ),
    },
    {
      href: `${base}/permissions`,
      label: tri(lang, "Permissões", "Permissions", "Permisos"),
    },
    { href: `${base}/keys`, label: tri(lang, "Chaves", "Keys", "Llaves") },
  ];
  return (
    <nav
      className={tabBarClass()}
      aria-label={tri(lang, "Aplicativo", "Application", "Aplicación")}
    >
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          className={tabClass()}
          aria-current={pathname === tab.href ? "page" : undefined}
          data-ui
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
