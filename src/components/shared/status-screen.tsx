"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The language of a boundary screen. Not-found and error boundaries render
 * outside the `[lang]` params, so the locale is read back off the path.
 */
export function useBoundaryLang(): UiLang {
  const segment = usePathname().split("/")[1];
  return segment === "en" || segment === "es" ? segment : "pt-BR";
}

/**
 * The page a route shows when there is nothing to show: a missing address or
 * a render that failed. Plain on purpose, in the site's own type and colours,
 * with the way forward first: what happened, then where to go.
 */
export function StatusScreen({
  code,
  title,
  description,
  children,
}: {
  /** The large quiet mark at the top: "404", or a word for an error. */
  code: string;
  title: string;
  description: string;
  children?: React.ReactNode;
}) {
  return (
    <main className="status-screen">
      <div className="status-screen-body">
        <p className="status-screen-code" aria-hidden>
          {code}
        </p>
        <h1>{title}</h1>
        <p className="status-screen-copy">{description}</p>
        {children}
      </div>
    </main>
  );
}

/** Where somebody usually meant to go, as plain links under the actions. */
export function StatusScreenLinks({ lang }: { lang: UiLang }) {
  const links = [
    { href: `/${lang}`, label: tri(lang, "Início", "Home", "Inicio") },
    {
      href: `/${lang}/search`,
      label: tri(lang, "Catálogo", "Catalog", "Catálogo"),
    },
    {
      href: `/${lang}/library`,
      label: tri(lang, "Biblioteca", "Library", "Biblioteca"),
    },
    { href: `/${lang}/lists`, label: uiText(lang).lists },
    {
      href: `/${lang}/awards`,
      label: tri(lang, "Premiações", "Awards", "Premios"),
    },
  ];
  return (
    <nav
      className="status-screen-links"
      aria-label={tri(lang, "Atalhos", "Shortcuts", "Atajos")}
    >
      <span>{tri(lang, "Ou vá para", "Or go to", "O ve a")}</span>
      <ul>
        {links.map((link) => (
          <li key={link.href}>
            <Link className="text-link" href={link.href}>
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
