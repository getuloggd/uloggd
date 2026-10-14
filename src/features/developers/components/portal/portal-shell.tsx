"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { PortalDataProvider, usePortalData } from "./portal-data";
import { PortalAccountMenu } from "./portal-account-menu";
import { PortalSidebar } from "./portal-sidebar";

/** An account still without a username finishes signing up first. */
function NeedsUsername({ lang }: { lang: UiLang }) {
  const { me } = usePortalData();
  const router = useRouter();
  useEffect(() => {
    if (me && !me.username) router.replace(`/${lang}/onboarding/username`);
  }, [me, lang, router]);
  return null;
}

/** An app's Arcade section, whichever of its four pages is open. */
const ARCADE_SECTION =
  /^(\/[^/]+\/developers\/applications\/[^/]+\/arcade)(?:\/(?:listing|releases|players))?\/?$/;

/**
 * What the page area is keyed on: the address, except that the four Arcade
 * pages of an app are one key. The section's layout holds the one read of
 * the app's Arcade state its pages share, and a new key would mount it again
 * and read it again on every move between them; those pages rise on their
 * own instead (`ArcadeScreen`).
 */
export function portalFrameKey(pathname: string) {
  return ARCADE_SECTION.exec(pathname)?.[1] ?? pathname;
}

/**
 * The developer portal's frame, drawn in the browser: the session is checked
 * on the server, everything else is read here and shared across its pages,
 * so moving between them is a client navigation with nothing to wait for.
 * Each page comes in with a short rise, keyed on the address.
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
      {/* The site keeps a gutter for the scrollbar; this frame's header and
          sidebar run to the window's edges, so it goes without one. */}
      <div className="flex min-h-dvh flex-col bg-page [html:has(&)]:[scrollbar-gutter:auto]">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-line bg-(--header-glass-base) px-4 backdrop-blur-[16px] sm:px-6 lg:px-8">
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
              Developer Portal
            </span>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              className="inline-flex h-10 items-center gap-1.5 rounded-8 px-3 text-13 font-semibold text-dim no-underline transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg"
              href={`/${lang}/developers/docs`}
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
          <aside className="border-b border-line px-3 py-4 sm:px-6 md:sticky md:top-16 md:h-[calc(100dvh-4rem)] md:w-72 md:flex-none md:overflow-y-auto md:border-r md:border-b-0 md:px-4 md:py-6">
            <PortalSidebar lang={lang} />
          </aside>
          <main
            key={portalFrameKey(pathname)}
            className={cn(
              "min-w-0 flex-1 px-3 py-5 sm:px-6 lg:px-12 lg:py-10",
              !arcade &&
                "animate-[portal-in_240ms_cubic-bezier(0.2,0.8,0.2,1)_both] motion-reduce:animate-none",
            )}
          >
            <div className="mx-auto w-full max-w-[1120px]">{children}</div>
          </main>
        </div>
      </div>
    </PortalDataProvider>
  );
}
