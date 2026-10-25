import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { FaGithub, FaXTwitter } from "react-icons/fa6";
import { Server } from "lucide-react";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import { CookieSettingsButton } from "@/features/cookies/components/cookie-settings-button";
import { tri } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { STATUS_PAGE_URL } from "@/integrations/better-stack/status-page";
import { Brand } from "./brand";
import { LocaleSwitcher } from "./locale-switcher";
import { SystemStatusBadge } from "./system-status-badge";
import { SystemStatusLink } from "./system-status-link";
import { Tooltip } from "@/components/ui/tooltip";
import { instanceInfo } from "@/server/runtime/instance";

const REPOSITORY_URL = "https://github.com/uesleibros/uloggd";

/** A column's links: the footer's grey, the accent on hover. */
const linkClass =
  "w-fit rounded-4 text-12 text-dim no-underline transition-colors duration-(--motion-quick) hover:text-brand-bright focus-visible:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright max-sm:inline-flex max-sm:min-h-8 max-sm:items-center";

const headingClass = "text-11 font-semibold text-muted";

/**
 * The cluster's badge, beside the status pill and drawn like it (24px, a
 * line, the inset fill), so the two read as one group about where the page
 * came from and how the site is doing (the owner, 2026-10-25).
 */
const clusterClass =
  "inline-flex min-h-6 items-center gap-1.5 rounded-7 border border-line bg-inset px-2 py-0.5 text-11 text-muted tabular-nums";

type FooterLink = {
  label: string;
  href: string;
  external?: boolean;
};

function FooterColumn({
  title,
  links,
  children,
}: {
  title: string;
  links: FooterLink[];
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <h2 className={headingClass}>{title}</h2>
      <ul className="flex flex-col gap-2.5 max-sm:gap-0">
        {links.map((link) => (
          <li key={link.href}>
            {link.external ? (
              <a
                className={linkClass}
                href={link.href}
                target="_blank"
                rel="noreferrer"
                data-ui
              >
                {link.label}
              </a>
            ) : (
              <Link className={linkClass} href={link.href} data-ui>
                {link.label}
              </Link>
            )}
          </li>
        ))}
        {children && <li>{children}</li>}
      </ul>
    </div>
  );
}

/**
 * The site's footer: who we are and where to change the language on the left,
 * the links in columns on the right, the name set large below them, and the
 * small print last.
 */
export function PlatformFooter({
  lang,
  dictionary: d,
}: {
  lang: Locale;
  dictionary: Dictionary;
}) {
  const year = new Date().getUTCFullYear();
  // Which Square Cloud cluster served this page (written per application by
  // the deploy). Read per request: every route renders dynamically, and one
  // artifact serves every replica, so a build-time value would be the same
  // everywhere.
  const { cluster } = instanceInfo();

  const columns: { title: string; links: FooterLink[]; cookies?: true }[] = [
    {
      title: tri(lang, "Produto", "Product", "Producto"),
      links: [
        {
          label: tri(lang, "Catálogo", "Catalogue", "Catálogo"),
          href: `/${lang}/search`,
        },
        { label: d.nav.arcade, href: `/${lang}/arcade` },
        {
          label: "Qirvox",
          href: `/${lang}/qirvox`,
        },
        {
          label: tri(lang, "Verificação", "Verification", "Verificación"),
          href: `/${lang}/verification`,
        },
      ],
    },
    {
      title: tri(lang, "Empresa", "Company", "Empresa"),
      links: [
        {
          label: tri(lang, "Sobre nós", "About us", "Sobre nosotros"),
          href: `/${lang}/about`,
        },
        {
          label: tri(lang, "Marca", "Branding", "Marca"),
          href: `/${lang}/branding`,
        },
        {
          label: tri(lang, "Contato", "Contact", "Contacto"),
          href: `/${lang}/contact`,
        },
        {
          label: tri(lang, "Código-fonte", "Source code", "Código fuente"),
          href: REPOSITORY_URL,
          external: true,
        },
      ],
    },
    {
      title: tri(lang, "Recursos", "Resources", "Recursos"),
      links: [
        {
          label: tri(lang, "Desenvolvedores", "Developers", "Desarrolladores"),
          href: `/${lang}/developers`,
        },
        {
          label: tri(
            lang,
            "Documentação da API",
            "API documentation",
            "Documentación de la API",
          ),
          href: `/${lang}/developers/docs`,
        },
        {
          label: tri(
            lang,
            "Documentação do Arcade",
            "Arcade documentation",
            "Documentación de Arcade",
          ),
          href: `/${lang}/developers/docs/arcade`,
        },
        {
          label: tri(
            lang,
            "Portal do desenvolvedor",
            "Developer portal",
            "Portal de desarrolladores",
          ),
          href: `/${lang}/developers/home`,
        },
        {
          label: tri(
            lang,
            "Central de segurança",
            "Safety centre",
            "Centro de seguridad",
          ),
          href: `/${lang}/safety`,
        },
        {
          label: tri(lang, "Status", "Status", "Estado"),
          href: STATUS_PAGE_URL,
          external: true,
        },
      ],
    },
    {
      title: tri(lang, "Políticas", "Policies", "Políticas"),
      links: [
        { label: d.legal.terms, href: `/${lang}/legal/terms` },
        { label: d.legal.privacy, href: `/${lang}/legal/privacy` },
        {
          label: tri(lang, "Cookies", "Cookies", "Cookies"),
          href: `/${lang}/legal/cookies`,
        },
        { label: d.legal.safety, href: `/${lang}/legal/child-safety` },
        // Linked while still a draft, as the legal sidebar does; it stays out
        // of the sitemap until counsel approves it.
        {
          label: d.legal.arcadeDeveloperTerms,
          href: `/${lang}/legal/arcade-developer-terms`,
        },
      ],
      cookies: true,
    },
  ];

  const socials = [
    {
      label: tri(lang, "uloggd no X", "uloggd on X", "uloggd en X"),
      href: "https://x.com/uloggd",
      rel: "me noreferrer",
      Icon: FaXTwitter,
    },
    {
      label: tri(
        lang,
        "uloggd no GitHub",
        "uloggd on GitHub",
        "uloggd en GitHub",
      ),
      href: REPOSITORY_URL,
      rel: "noreferrer",
      Icon: FaGithub,
    },
  ];

  return (
    // On a phone the footer ends above the system inset (the home indicator),
    // so its last row is never under it. It used to keep 86px for a create
    // button floating over the corner; that button now lives in the top bar.
    // While a play session is open its bar floats over the bottom edge at
    // every width (54px tall, 18px up, sessions.css), so the footer keeps
    // that much room and a 12px gap, and the copyright row and the status
    // link can still be scrolled clear of it. Only then: without the bar
    // the room would be an empty strip. Its sides are the page column's
    // (12px, 24px from 621px, 32px from 1024px), so the footer starts where
    // the page above it does. The gallery's upload tray floats over the
    // bottom edge too while it is up (up to 88px tall with its offset on a
    // phone, 100px from 621px, where it sits 24px up as the mineral notice does;
    // gallery-upload-tray.tsx), over the play bar where that bar runs edge
    // to edge, so the footer keeps room for one, or both stacked.
    <footer
      className={cn(
        "platform-footer @container mt-auto overflow-hidden border-t border-line px-3 pt-10 pb-[calc(24px+env(safe-area-inset-bottom))] text-11 leading-normal text-muted sm:px-6 sm:pb-6 md:pt-12 lg:px-8 [body:has(.play-bar)_&]:pb-[calc(84px+env(safe-area-inset-bottom))]",
        "[body:has([data-upload-tray])_&]:pb-[calc(100px+env(safe-area-inset-bottom))]",
        "sm:[body:has([data-upload-tray])_&]:pb-[calc(112px+env(safe-area-inset-bottom))]",
        // Both up: side by side from 901px (the tray's room, not a tie with
        // the bar's), stacked at 900px and under.
        "min-[901px]:[body:has(.play-bar):has([data-upload-tray])_&]:pb-[calc(112px+env(safe-area-inset-bottom))]",
        "max-[900px]:[body:has(.play-bar):has([data-upload-tray])_&]:pb-[calc(184px+env(safe-area-inset-bottom))]",
      )}
    >
      <div className="grid gap-10 lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] lg:gap-16">
        <div className="flex max-w-[340px] flex-col gap-7">
          <div className="flex flex-col gap-3 text-fg">
            <Brand lang={lang} />
            <p className="text-12 leading-relaxed font-normal text-dim">
              {tri(
                lang,
                "Um lugar pra registrar sua vida com jogos.",
                "A place to log your life with games.",
                "Un lugar para registrar tu vida con los juegos.",
              )}
            </p>
          </div>
          <div className="flex flex-col gap-2.5">
            <span id="footer-language" className={headingClass}>
              {tri(lang, "Idioma", "Language", "Idioma")}
            </span>
            <LocaleSwitcher locale={lang} labelId="footer-language" />
          </div>
          <div className="flex flex-col gap-2.5">
            <span className={headingClass}>
              {tri(lang, "Redes", "Social", "Redes")}
            </span>
            <ul className="flex items-center gap-1">
              {socials.map(({ label, href, rel, Icon }) => (
                <li key={href}>
                  <Tooltip label={label}>
                    <a
                      className="grid size-9 place-items-center rounded-8 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright"
                      href={href}
                      target="_blank"
                      rel={rel}
                      aria-label={label}
                      data-ui
                    >
                      <Icon size={18} aria-hidden />
                    </a>
                  </Tooltip>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* From lg the nav is pushed to the right edge and sized to fit its
            content, which is never wider than its cell: the four equal
            columns take the longest label's width when there is room, and the
            whole cell, wrapping that label, when there is not. On a phone the
            columns pair up, two rows of two. */}
        <nav
          className="grid grid-cols-2 gap-x-6 gap-y-9 md:grid-cols-4 lg:justify-self-end lg:gap-x-12"
          aria-label={tri(
            lang,
            "Links do rodapé",
            "Footer links",
            "Enlaces del pie de página",
          )}
        >
          {columns.map((column) => (
            <FooterColumn
              key={column.title}
              title={column.title}
              links={column.links}
            >
              {column.cookies && (
                <CookieSettingsButton
                  lang={lang}
                  className={`${linkClass} cursor-pointer border-0 bg-transparent p-0 text-left`}
                />
              )}
            </FooterColumn>
          ))}
        </nav>
      </div>

      {/* The name, set the width of the footer and fading into it. Decoration:
          the brand above already names the site to a screen reader. */}
      <p
        className="pointer-events-none mt-10 bg-linear-to-b from-brand/45 via-brand/15 to-transparent bg-clip-text text-center text-[27cqw] pb-[0.14em] leading-[0.9] font-[760] tracking-[-0.06em] text-transparent select-none md:mt-14"
        aria-hidden
      >
        uloggd
      </p>

      <div className="mt-6 flex flex-col items-start gap-4 border-t border-line pt-5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2">
          <strong className="font-semibold text-dim">© {year} uloggd</strong>
          <span>
            {d.platform.gameData}{" "}
            <a
              className="text-dim underline decoration-(--underline-quiet) underline-offset-3 transition-colors duration-(--motion-quick) hover:text-brand-bright hover:decoration-current"
              href="https://www.igdb.com/"
              target="_blank"
              rel="noreferrer"
              data-ui
            >
              IGDB
            </a>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {cluster && (
            <Tooltip
              label={tri(
                lang,
                "Cluster da Square Cloud que serviu esta página",
                "The Square Cloud cluster that served this page",
                "Clúster de Square Cloud que sirvió esta página",
              )}
            >
              <span className={clusterClass}>
                <Server size={12} aria-hidden />
                {cluster}
              </span>
            </Tooltip>
          )}
          {/* The fallback is the neutral link, the same size and place, so
              nothing moves if the status page is slow and nothing claims the
              site is healthy before it is known. */}
          <Suspense fallback={<SystemStatusLink state="unknown" lang={lang} />}>
            <SystemStatusBadge lang={lang} />
          </Suspense>
        </div>
      </div>
    </footer>
  );
}
