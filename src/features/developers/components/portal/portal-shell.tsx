"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { pageColumnClass } from "@/components/shared/page-sections";
import { docsHref } from "@/features/docs/docs-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { PortalDataProvider, usePortalData } from "./portal-data";
import { PortalAccountMenu } from "./portal-account-menu";
import { PortalSidebar } from "./portal-sidebar";
import { PORTAL_APPS_CHANGED } from "./portal-ui";

/** An account still without a username finishes signing up first. */
function NeedsUsername({ lang }: { lang: UiLang }) {
  const { me } = usePortalData();
  const router = useRouter();
  useEffect(() => {
    if (me && !me.username) router.replace(`/${lang}/onboarding/username`);
  }, [me, lang, router]);
  return null;
}

/**
 * Reads the apps list again when an Arcade page wrote something the list
 * summarises (`announceAppsChanged`), so the home and the grid never show a
 * game where it stood before the write.
 */
function AppsFollowArcade() {
  const { reloadApps } = usePortalData();
  useEffect(() => {
    const reload = () => void reloadApps();
    window.addEventListener(PORTAL_APPS_CHANGED, reload);
    return () => window.removeEventListener(PORTAL_APPS_CHANGED, reload);
  }, [reloadApps]);
  return null;
}

/** An app's Arcade section, whichever of its five pages is open. */
const ARCADE_SECTION =
  /^\/[^/]+\/developers\/applications\/[^/]+\/arcade(?:\/(?:listing|releases|players|override))?\/?$/;

/**
 * The developer portal's frame, drawn in the browser: the session is checked
 * on the server, everything else is read here and shared across its pages,
 * so moving between them is a client navigation with nothing to wait for.
 * A page simply appears in it, with no entrance of its own. The page area is
 * not keyed on the address either, so a move between pages mounts again only
 * what Next changes; the Arcade section's layout, which holds the one read of
 * the app's Arcade state its five pages share, stays mounted across them.
 *
 * One calm surface: the page on `bg-panel`, framed by the header and the
 * sidebar on `bg-canvas`, each ruled off by a hairline. The sidebar's column
 * runs the page's whole height, so its ground and its rule never stop short
 * of a long page; what it holds stays in view beside the page from `md`.
 */
export function PortalShell({
  lang,
  email,
  children,
}: {
  lang: UiLang;
  email: string;
  children: ReactNode;
}) {
  const pathname = usePathname();
  const arcade = ARCADE_SECTION.test(pathname);
  return (
    <PortalDataProvider>
      <NeedsUsername lang={lang} />
      <AppsFollowArcade />
      {/* The site keeps a gutter for the scrollbar; this frame's header and
          sidebar run to the window's edges, so it goes without one. */}
      <div className="flex min-h-dvh flex-col bg-panel [html:has(&)]:[scrollbar-gutter:auto]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-canvas px-4 sm:px-6 lg:px-8">
          <Link
            className="flex min-w-0 items-center gap-2.5 text-fg no-underline hover:text-fg"
            href={`/${lang}/developers`}
            data-ui
          >
            <Image
              className="flex-none rounded-[22%]"
              src="/icons/icon-192.png"
              alt=""
              width={30}
              height={30}
            />
            <span className="text-16 font-[760] tracking-[-0.04em]">
              uloggd
            </span>
            <span className="truncate text-11 font-[650] tracking-[0.08em] text-muted uppercase max-sm:hidden">
              {tri(
                lang,
                "Portal do desenvolvedor",
                "Developer portal",
                "Portal de desarrolladores",
              )}
            </span>
          </Link>
          <div className="flex items-center gap-2">
            {/* Inside an app's Arcade section, the documentation it needs
                is the Arcade guide. */}
            <Link
              className="inline-flex h-10 items-center gap-1.5 rounded-8 px-3 text-13 font-semibold text-dim no-underline transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg"
              href={arcade ? docsHref(lang, "arcade") : docsHref(lang, "")}
              data-ui
            >
              {tri(lang, "Documentação", "Docs", "Documentación")}
              <ArrowUpRight size={14} aria-hidden />
            </Link>
            <span className="mx-1 h-6 w-px bg-line" aria-hidden />
            <PortalAccountMenu lang={lang} email={email} />
          </div>
        </header>
        {/* The sidebar is a column of its own, edge to edge in height and
            ruled off from the page; on a phone it sits above, ruled below. */}
        <div className="flex flex-1 flex-col md:flex-row">
          <aside className="flex-none border-b border-line bg-canvas md:w-72 md:border-r md:border-b-0">
            <div className="px-3 py-4 sm:px-6 md:sticky md:top-16 md:max-h-[calc(100dvh-4rem)] md:overflow-y-auto md:px-4 md:py-6">
              <PortalSidebar lang={lang} />
            </div>
          </aside>
          {/* The page column every in-app page opens in (`pageColumnClass`):
              its gutters and its top, so a portal page's title starts where
              Settings' and Arcade's do. */}
          <main
            className={cn(pageColumnClass, "min-w-0 flex-1 gap-0 md:gap-0")}
          >
            <div className="mx-auto w-full max-w-[1120px]">{children}</div>
          </main>
        </div>
      </div>
    </PortalDataProvider>
  );
}
