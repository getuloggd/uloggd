import Link from "next/link";
import { Suspense } from "react";
import { FaXTwitter } from "react-icons/fa6";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import packageInfo from "../../../package.json";
import { CookieSettingsButton } from "@/features/cookies/components/cookie-settings-button";
import { tri } from "@/shared/i18n/ui-text";
import { getSiteConfig } from "@/shared/constants/site-config";
import { SystemStatusBadge } from "./system-status-badge";
import { SystemStatusLink } from "./system-status-link";
import { Tooltip } from "@/components/ui/tooltip";
import { instanceInfo } from "@/server/runtime/instance";

export function PlatformFooter({
  lang,
  dictionary: d,
}: {
  lang: Locale;
  dictionary: Dictionary;
}) {
  const { contactEmail } = getSiteConfig();
  const year = new Date().getUTCFullYear();
  // Which Square Cloud cluster served this page (written per application by
  // the deploy). Read per request: every route renders dynamically, and one
  // artifact serves every replica, so a build-time value would be the same
  // everywhere.
  const { cluster } = instanceInfo();
  return (
    <footer className="platform-footer">
      <div>
        <strong>© {year} uloggd</strong>
        <span className="platform-version">v{packageInfo.version}</span>
        {cluster && (
          <Tooltip
            label={tri(
              lang,
              "Cluster da Square Cloud que serviu esta página",
              "The Square Cloud cluster that served this page",
              "Clúster de Square Cloud que sirvió esta página",
            )}
          >
            <span className="platform-version">{cluster}</span>
          </Tooltip>
        )}
        <span>
          {d.platform.gameData}{" "}
          <a
            className="platform-data-link"
            href="https://www.igdb.com/"
            target="_blank"
            rel="noreferrer"
          >
            IGDB
          </a>
        </span>
        <a
          className="platform-social-link"
          href="https://x.com/uloggd"
          target="_blank"
          rel="me noreferrer"
          aria-label="uloggd no X · @uloggd"
        >
          <FaXTwitter size={13} aria-hidden />
          @uloggd
        </a>
        {/* The fallback is the neutral link, the same size and place, so
            nothing moves if the status page is slow and nothing claims the
            site is healthy before it is known. */}
        <Suspense fallback={<SystemStatusLink state="unknown" lang={lang} />}>
          <SystemStatusBadge lang={lang} />
        </Suspense>
      </div>
      <nav
        aria-label={tri(
          lang,
          "Links do rodapé",
          "Footer links",
          "Enlaces del pie de página",
        )}
      >
        <a href={`mailto:${contactEmail}`}>
          {tri(lang, "Entrar em contato", "Contact us", "Contactar")}
        </a>
        <Link href={`/${lang}/verification`}>
          {tri(lang, "Verificação", "Verification", "Verificación")}
        </Link>
        <Link href={`/${lang}/developers`}>
          {tri(lang, "API", "API", "API")}
        </Link>
        <Link href={`/${lang}/legal/terms`}>{d.legal.terms}</Link>
        <Link href={`/${lang}/legal/privacy`}>{d.legal.privacy}</Link>
        <Link href={`/${lang}/legal/cookies`}>
          {tri(lang, "Cookies", "Cookies", "Cookies")}
        </Link>
        <CookieSettingsButton lang={lang} />
        <Link href={`/${lang}/legal/child-safety`}>{d.legal.safety}</Link>
      </nav>
    </footer>
  );
}
