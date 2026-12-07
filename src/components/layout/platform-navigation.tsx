import { cn } from "@/shared/utils/utils";
import { accountButtonClass } from "./sidebar-classes";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import { AccountMenu, type NavigationAccount } from "./account-menu";
import { Brand } from "./brand";
import { MobileSidebar } from "./mobile-sidebar";
import { MobileGameSearch } from "@/features/games/components/game-search";
import { SidebarCollapseButton } from "./sidebar-collapse-button";
import { SidebarResizeHandle } from "./sidebar-resize-handle";
import { SmartHeader } from "./smart-header";
import { NotificationCenter } from "@/features/notifications/components/notification-center";
import { QuickCreateAction } from "./quick-create-action";
import { RememberSignInMethod } from "@/features/auth/components/remember-sign-in-method";
import { WalletHeaderLink } from "@/features/wallet/components/wallet-header-link";
import { ReleasesHeaderLink } from "@/features/library/components/releases-header-link";
import { MissionsHeaderLink } from "@/features/missions/components/missions-header-link";
import { MineralNotices } from "@/features/wallet/components/mineral-notices";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { awardsLabel } from "@/features/awards/awards";
import {
  AdaptiveSidebarNavigation,
  type SidebarNavigationItem,
} from "./adaptive-sidebar-navigation";

const SIDEBAR_READY =
  "sidebar-ready:[transition:width_var(--motion-normal)_var(--ease-out),margin_var(--motion-normal)_var(--ease-out),padding_var(--motion-normal)_var(--ease-out),gap_var(--motion-enter)_var(--ease-out)]";
const SIDEBAR_FRAME = cn(
  "flex size-full min-h-0 min-w-0 flex-col overflow-hidden px-3 rail:px-2",
  SIDEBAR_READY,
);
const SIDEBAR_BRAND = cn(
  "flex min-h-16 flex-none items-center justify-between px-3 rail:justify-center rail:px-0",
  SIDEBAR_READY,
);
const SIDEBAR_SCROLL = cn(
  "mt-4 min-h-0 w-full flex-1 overflow-x-hidden overflow-y-auto overscroll-contain pb-3",
  "[scrollbar-color:var(--shell-line-strong)_transparent] [scrollbar-width:thin]",
  SIDEBAR_READY,
);

export function PlatformNavigation({
  lang,
  dictionary: d,
  account,
  searchCacheScope,
  viewerId,
  pending = false,
}: {
  lang: Locale;
  dictionary: Dictionary;
  account: NavigationAccount | null;
  searchCacheScope: string;
  viewerId: string | null;
  pending?: boolean;
}) {
  const t = uiText(lang);
  const isAuthenticated = Boolean(account);

  // An account without a username has none of these pages yet, so each one
  // leads to choosing it instead. None of them is that page, though:
  // `opensOnboarding` keeps all six from lighting up on it at once.
  const awaitsUsername = !account?.username;
  const ownPage = (path: string) =>
    account?.username
      ? `/${lang}/${path}/${account.username}`
      : `/${lang}/onboarding/username`;
  const profileHref = ownPage("u");
  const libraryHref = ownPage("library");
  const reviewsHref = ownPage("reviews");
  const listsHref = ownPage("lists");
  const galleryHref = ownPage("gallery");
  const nav: SidebarNavigationItem[] = [
    {
      key: "home",
      icon: "home",
      label: d.nav.home,
      href: `/${lang}`,
      requiresAuth: false,
    },
    {
      key: "search",
      icon: "search",
      label: d.platform.search,
      href: `/${lang}/search`,
      requiresAuth: false,
    },
    {
      key: "library",
      icon: "library",
      label: d.nav.library,
      href: libraryHref,
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
    },
    // The wallet is a header button and only a header button. It was in the
    // sidebar and in the account menu as well, and three doors to one room
    // read as three rooms.
    {
      key: "star",
      icon: "star",
      label: d.nav.reviews,
      href: reviewsHref,
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
    },
    {
      key: "list",
      icon: "list",
      label: d.nav.lists,
      href: listsHref,
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
    },
    // The Galeria, shots and clips. Its key and icon keep the name they
    // had, which tests and the overflow menu know it by.
    {
      key: "shots",
      icon: "shots",
      label: t.gallery,
      href: galleryHref,
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
    },
    {
      key: "awards",
      icon: "awards",
      label: awardsLabel(lang),
      // Like reviews, lists and the gallery: your own shelf, locked until
      // you sign in. Published editions are found through the catalogue.
      href: ownPage("awards"),
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
    },
    // The shop is a place to go, not a header action: the header already
    // holds create, releases, missions, the wallet and the bell. Visitors
    // see it too, with a prompt to sign in before buying.
    {
      key: "shop",
      icon: "shop",
      label: tri(lang, "Loja", "Shop", "Tienda"),
      href: `/${lang}/shop`,
      requiresAuth: false,
    },
    {
      key: "user",
      icon: "profile",
      label: d.nav.profile,
      href: profileHref,
      requiresAuth: true,
      opensOnboarding: awaitsUsername,
      // Profile closes the primary navigation on every viewport and remains
      // visible when a short desktop sidebar moves other rows into "More".
      pinned: true,
    },
  ];

  return (
    <>
      {/* A new mineral, after something that scores was written: a notice
          in the corner, drawn in the body. */}
      <MineralNotices
        viewerId={viewerId}
        lang={lang}
        walletHref={
          account?.username
            ? `/${lang}/wallet/${account.username}`
            : `/${lang}/wallet`
        }
      />
      {/* Renders nothing. It notes which provider this browser signed in with,
          so the login page can badge the right button next time; here because
          this is the first thing that renders once a sign-in has actually
          landed, and the login page is long gone by then. */}
      {isAuthenticated && <RememberSignInMethod />}
      {/* `sidebar` is kept for the theme switch's transition (base.css). */}
      <aside className="sidebar sticky top-0 left-0 z-10 col-start-1 row-start-1 flex h-dvh w-full flex-col overflow-visible border-r border-line-strong bg-panel rail:items-center max-sm:hidden">
        <SidebarResizeHandle lang={lang} />
        <div className={SIDEBAR_FRAME}>
          <div className={SIDEBAR_BRAND}>
            <Brand lang={lang} compact logoClassName="collapsed:size-8" />
          </div>

          <div className={SIDEBAR_SCROLL}>
            <AdaptiveSidebarNavigation
              items={nav}
              moreLabel={d.nav.more}
              navigationLabel={d.platform.navigation}
              isAuthenticated={isAuthenticated}
              pending={pending}
              requiresSignIn={d.actions.requiresSignIn}
            />
          </div>

          {pending ? (
            <div
              className={cn(accountButtonClass("sidebar"), "cursor-default")}
              aria-hidden
            >
              <span className="skeleton-block size-9 rounded-full" />

              <div className="grid gap-1.75 collapsed:hidden">
                <span className="skeleton-block h-3 w-[70%]" />
                <span className="skeleton-block h-2.5 w-[45%]" />
              </div>
            </div>
          ) : account ? (
            <AccountMenu account={account} lang={lang} />
          ) : null}
        </div>
      </aside>

      <SidebarCollapseButton lang={lang} />

      <SmartHeader className="mobile-header">
        <MobileSidebar
          lang={lang}
          isAuthenticated={isAuthenticated}
          account={account}
          labels={{
            menu: d.actions.menu,
            close: d.actions.close,
            home: d.nav.home,
            library: d.nav.library,
            reviews: d.nav.reviews,
            lists: d.nav.lists,
            gallery: t.gallery,
            profile: d.nav.profile,
            signIn: d.actions.signIn,
            syncJourney: d.actions.syncJourney,
            requiresSignIn: d.actions.requiresSignIn,
          }}
        />

        <div className="mobile-header-actions">
          {/* First, as in the desktop header: the page's main action, then
              the release calendar, the missions, the wallet and the bell. */}
          <QuickCreateAction
            lang={lang}
            enabled={isAuthenticated && !pending}
            placement="bar"
            requiresSignIn={d.actions.requiresSignIn}
            listsHref={listsHref}
          />
          {viewerId && (
            <>
              <ReleasesHeaderLink lang={lang} />
              <MissionsHeaderLink lang={lang} />
              {/* Beside the bell: the two things someone checks on arrival are
                  what happened and what they have. */}
              <WalletHeaderLink lang={lang} userId={viewerId} />
              <NotificationCenter lang={lang} labels={d.notifications} />
            </>
          )}

          <MobileGameSearch
            dictionary={d}
            lang={lang}
            cacheScope={searchCacheScope}
            signedIn={viewerId !== null}
          />
        </div>
      </SmartHeader>
    </>
  );
}
