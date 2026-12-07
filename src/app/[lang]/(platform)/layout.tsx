import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlatformNavigation } from "@/components/layout/platform-navigation";
import { DesktopGameSearch } from "@/features/games/components/game-search";
import { PlatformFooter } from "@/components/layout/platform-footer";
import { SmartHeader } from "@/components/layout/smart-header";
import { NotificationCenter } from "@/features/notifications/components/notification-center";
import { PlaySessionBar } from "@/features/play/components/play-session-bar";
import { QuickCreateAction } from "@/components/layout/quick-create-action";
import { HeaderSignIn } from "@/components/layout/header-sign-in";
import { WalletHeaderLink } from "@/features/wallet/components/wallet-header-link";
import { ReleasesHeaderLink } from "@/features/library/components/releases-header-link";
import { MissionsHeaderLink } from "@/features/missions/components/missions-header-link";
import { DiscoveryListener } from "@/features/badges/components/discovery-listener";
import { WelcomeDialog } from "@/features/auth/components/welcome-dialog";
import { WelcomeArt } from "@/features/auth/components/access-art-slots";
import { E2E_ENABLED } from "@/server/testing/e2e";
import { getAuthUser, getNavigationAccount } from "@/server/auth/session";
import {
  getDictionary,
  hasLocale,
  type Dictionary,
  type Locale,
} from "@/shared/i18n/dictionaries";

/**
 * The site's shell: the sidebar, the header, the footer and the play-session
 * bar, around every page of the site. The developer docs and the developer
 * portal sit outside this group and draw their own frame, the way a
 * platform's developer site is a site of its own, and so does Profile
 * Studio ((editor)), which takes the whole window while somebody edits, and
 * so do the sign-in pages ((access)), which are only their card.
 */

// Auth reads cookies, so it stays behind Suspense to keep the static shell
// and route loading skeletons streaming immediately on hard loads.
async function AuthedNavigation({
  lang,
  dictionary,
}: {
  lang: Locale;
  dictionary: Dictionary;
}) {
  const [user, account] = await Promise.all([
    getAuthUser(),
    getNavigationAccount(),
  ]);
  return (
    <PlatformNavigation
      lang={lang}
      dictionary={dictionary}
      searchCacheScope={user?.id ?? "anonymous"}
      account={account}
      viewerId={user?.id ?? null}
    />
  );
}

async function AuthedHeaderTools({
  lang,
  dictionary,
}: {
  lang: Locale;
  dictionary: Dictionary;
}) {
  const [user, account] = await Promise.all([
    getAuthUser(),
    getNavigationAccount(),
  ]);
  return (
    <>
      <DesktopGameSearch
        dictionary={dictionary}
        lang={lang}
        cacheScope={user?.id ?? "anonymous"}
        signedIn={Boolean(user)}
      />
      <div className="content-header-actions">
        {user ? (
          <>
            {/* The page's main action, moved here from the sidebar rather
                than repeated. */}
            <QuickCreateAction
              lang={lang}
              enabled
              placement="header"
              requiresSignIn={dictionary.actions.requiresSignIn}
              listsHref={
                account?.username
                  ? `/${lang}/lists/${account.username}`
                  : `/${lang}/lists`
              }
            />
            <ReleasesHeaderLink lang={lang} />
            <MissionsHeaderLink lang={lang} />
            {/* Beside the bell on desktop too: what happened, and what you
                have. The href needs the username, which the wallet routes are
                keyed by. */}
            <WalletHeaderLink lang={lang} userId={user.id} />
            <NotificationCenter lang={lang} labels={dictionary.notifications} />
          </>
        ) : (
          <HeaderSignIn lang={lang} signInLabel={dictionary.actions.signIn} />
        )}
      </div>
    </>
  );
}

/* Outside the header: the header's backdrop makes it the box a fixed card
   is placed in, so the card meant for the foot of the screen sat over it. */
async function Discoveries({ lang }: { lang: Locale }) {
  const [user, account] = await Promise.all([
    getAuthUser(),
    getNavigationAccount(),
  ]);
  if (!user) return null;
  return (
    <DiscoveryListener
      lang={lang}
      userId={user.id}
      username={account?.username ?? null}
    />
  );
}

export default async function PlatformLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dictionary = await getDictionary(lang);
  const viewer = await getAuthUser();

  return (
    <div className="platform-shell">
      <Suspense
        fallback={
          <PlatformNavigation
            lang={lang}
            dictionary={dictionary}
            searchCacheScope="anonymous"
            account={null}
            viewerId={null}
            pending
          />
        }
      >
        <AuthedNavigation lang={lang} dictionary={dictionary} />
      </Suspense>
      <div className="platform-content">
        <SmartHeader className="content-header">
          <Suspense
            fallback={
              <>
                <DesktopGameSearch
                  dictionary={dictionary}
                  lang={lang}
                  cacheScope="anonymous"
                  signedIn={false}
                />
                <div className="content-header-actions" />
              </>
            }
          >
            <AuthedHeaderTools lang={lang} dictionary={dictionary} />
          </Suspense>
        </SmartHeader>
        {children}
        <PlatformFooter lang={lang} dictionary={dictionary} />
      </div>
      {/* In the shell rather than on a page: a session that is open stays
          open while somebody walks around the site, and the clock counting it
          should not restart because they looked at a profile. */}
      <PlaySessionBar lang={lang} signedIn={Boolean(viewer)} />
      {viewer && (
        <Suspense fallback={null}>
          <Discoveries lang={lang} />
        </Suspense>
      )}
      {/* A first visit's welcome, for somebody signed out, once per
          browser. Here rather than in the root layout so the sign-in pages,
          outside this shell, never draw it. Its picture streams in on its
          own; the dialog opens after hydration either way. */}
      {!viewer && (
        <WelcomeDialog
          lang={lang}
          e2e={E2E_ENABLED}
          art={
            <Suspense fallback={null}>
              <WelcomeArt />
            </Suspense>
          }
        />
      )}
    </div>
  );
}
