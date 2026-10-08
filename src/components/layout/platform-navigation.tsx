import { cn } from "@/shared/utils/utils";
import {
  accountButtonClass,
  RAIL_LABEL,
  SIGNED_OUT_ICON,
} from "./sidebar-classes";
import Link from "next/link";
import { ArrowUpRight, LogIn } from "lucide-react";
import type { Dictionary, Locale } from "@/shared/i18n/dictionaries";
import { AccountMenu, type NavigationAccount } from "./account-menu";
import { Brand } from "./brand";
import { LocaleSwitcher } from "./locale-switcher";
import { MobileSidebar } from "./mobile-sidebar";
import { MobileGameSearch } from "@/features/games/components/game-search";
import { SidebarCollapseButton } from "./sidebar-collapse-button";
import { SidebarResizeHandle } from "./sidebar-resize-handle";
import { SmartHeader } from "./smart-header";
import { NotificationCenter } from "@/features/notifications/components/notification-center";
import { QuickCreateAction } from "./quick-create-action";
import { RememberSignInMethod } from "@/features/auth/components/remember-sign-in-method";
import { WalletHeaderLink } from "@/features/wallet/components/wallet-header-link";
import { XpFeedbackProvider } from "@/features/profile/components/xp-feedback-provider";
import { uiText } from "@/shared/i18n/ui-text";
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

  const profileHref = account?.username
    ? `/${lang}/u/${account.username}`
    : `/${lang}/onboarding/username`;
  const libraryHref = account?.username
    ? `/${lang}/library/${account.username}`
    : `/${lang}/onboarding/username`;
  const reviewsHref = account?.username
    ? `/${lang}/reviews/${account.username}`
    : `/${lang}/onboarding/username`;
  const listsHref = account?.username
    ? `/${lang}/lists/${account.username}`
    : `/${lang}/onboarding/username`;
  const shotsHref = account?.username
    ? `/${lang}/shots/${account.username}`
    : `/${lang}/onboarding/username`;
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
    },
    {
      key: "list",
      icon: "list",
      label: d.nav.lists,
      href: listsHref,
      requiresAuth: true,
    },
    {
      key: "shots",
      icon: "shots",
      label: t.screenshots,
      href: shotsHref,
      requiresAuth: true,
    },
    {
      key: "awards",
      icon: "awards",
      label: awardsLabel(lang),
      // Like reviews, lists and screenshots: your own shelf, locked until
      // you sign in. Published editions are found through the catalogue.
      href: account?.username
        ? `/${lang}/awards/${account.username}`
        : `/${lang}/onboarding/username`,
      requiresAuth: true,
    },
    {
      key: "user",
      icon: "profile",
      label: d.nav.profile,
      href: profileHref,
      requiresAuth: true,
      // Profile closes the primary navigation on every viewport and remains
      // visible when a short desktop sidebar moves other rows into "More".
      pinned: true,
    },
  ];

  return (
    <XpFeedbackProvider viewerId={viewerId} lang={lang}>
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

            <QuickCreateAction
              lang={lang}
              enabled={isAuthenticated && !pending}
              requiresSignIn={d.actions.requiresSignIn}
              listsHref={listsHref}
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
          ) : (
            <Link
              className={accountButtonClass("sidebar")}
              href={`/${lang}/login`}
              data-ui
              data-account
            >
              <span className={SIGNED_OUT_ICON} aria-hidden>
                <LogIn size={18} />
              </span>

              <div className={cn("min-w-0", RAIL_LABEL)}>
                <strong className="block text-12 text-fg">
                  {d.actions.signIn}
                </strong>
                <small className="mt-0.75 block text-11 text-muted">
                  {d.actions.syncJourney}
                </small>
              </div>

              <ArrowUpRight
                size={18}
                aria-hidden
                className={cn("text-muted", RAIL_LABEL)}
              />
            </Link>
          )}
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
            screenshots: t.screenshots,
            profile: d.nav.profile,
            signIn: d.actions.signIn,
            syncJourney: d.actions.syncJourney,
            requiresSignIn: d.actions.requiresSignIn,
          }}
        />

        <div className="mobile-header-actions">
          {viewerId && (
            <>
              {/* Beside the bell: the two things someone checks on arrival are
                  what happened and what they have. */}
              <WalletHeaderLink lang={lang} userId={viewerId} />
              <NotificationCenter lang={lang} labels={d.notifications} />
            </>
          )}

          <LocaleSwitcher locale={lang} />

          <MobileGameSearch
            dictionary={d}
            lang={lang}
            cacheScope={searchCacheScope}
            signedIn={viewerId !== null}
          />
        </div>
      </SmartHeader>

      <QuickCreateAction
        lang={lang}
        enabled={isAuthenticated && !pending}
        mobile
        requiresSignIn={d.actions.requiresSignIn}
        listsHref={listsHref}
      />
    </XpFeedbackProvider>
  );
}
