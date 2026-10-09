import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/shared/constants/fonts";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { PlatformNavigation } from "@/components/layout/platform-navigation";
import { DesktopGameSearch } from "@/features/games/components/game-search";
import { PlatformFooter } from "@/components/layout/platform-footer";
import { CookieConsent } from "@/features/cookies/components/cookie-consent";
import { CommentAnchor } from "@/features/comments/components/comment-anchor";
import { ClientErrorReporter } from "@/components/shared/client-error-reporter";
import { ScrollReset } from "@/components/layout/scroll-reset";
import { TopProgress } from "@/components/layout/top-progress";
import { SmartHeader } from "@/components/layout/smart-header";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SiteContextMenu } from "@/features/context-menu/components/site-context-menu";
import { StaffProvider } from "@/features/moderation/components/staff-context";
import { ThemeManager } from "@/features/settings/components/theme-manager";
import { ServiceWorkerManager } from "@/features/install/components/service-worker-manager";
import { InstallPrompt } from "@/features/install/components/install-prompt";
import { InterfacePreferencesManager } from "@/features/settings/components/interface-preferences-manager";
import { TwemojiManager } from "@/components/shared/twemoji-manager";
import { SkeletonPulseSync } from "@/components/shared/skeleton-pulse-sync";
import { InputModality } from "@/components/shared/input-modality";
import { TextareaAutosizeManager } from "@/components/shared/textarea-autosize-manager";
import { NotificationCenter } from "@/features/notifications/components/notification-center";
import { PlaySessionBar } from "@/features/play/components/play-session-bar";
import { chunkRecoveryBootstrapScript } from "@/shared/navigation/chunk-recovery";
import { themeBootstrapScript } from "@/features/settings/theme";
import {
  SplashScreen,
  splashBootstrapScript,
} from "@/components/layout/splash-screen";
import { SplashDismiss } from "@/components/layout/splash-dismiss";
import { QuickCreateAction } from "@/components/layout/quick-create-action";
import { HeaderSignIn } from "@/components/layout/header-sign-in";
import { interfacePreferencesBootstrapScript } from "@/features/settings/interface-preferences";
import { jsonLd, SITE_URL } from "@/server/seo/seo";
import { WalletHeaderLink } from "@/features/wallet/components/wallet-header-link";
import { getAuthUser, getNavigationAccount } from "@/server/auth/session";
import {
  getDictionary,
  hasLocale,
  locales,
  type Dictionary,
  type Locale,
} from "@/shared/i18n/dictionaries";
import "@/styles/globals.css";
import "@/features/profile/styles/profile.css";

export async function generateMetadata({
  params,
}: LayoutProps<"/[lang]">): Promise<Metadata> {
  const { lang } = await params;
  const locale = hasLocale(lang) ? lang : "pt-BR";
  const dictionary = await getDictionary(locale);
  return {
    metadataBase: new URL(SITE_URL),
    title: { default: "uloggd", template: "%s · uloggd" },
    description: dictionary.home.subtitle,
    applicationName: "uloggd",
    authors: [{ name: "uloggd", url: SITE_URL }],
    creator: "uloggd",
    publisher: "uloggd",
    keywords: [
      "uloggd",
      "game journal",
      "gaming community",
      "game reviews",
      "game library",
    ],
    category: "games",
    referrer: "origin-when-cross-origin",
    formatDetection: { address: false, email: false, telephone: false },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        "max-image-preview": "large",
        "max-snippet": -1,
        "max-video-preview": -1,
      },
    },
    openGraph: {
      type: "website",
      siteName: "uloggd",
      title: "uloggd",
      description: dictionary.home.subtitle,
      url: `/${locale}`,
      locale:
        locale === "pt-BR" ? "pt_BR" : locale === "en" ? "en_US" : "es_ES",
    },
    twitter: {
      // `summary_large_image` because there is a generated card now: the
      // square summary was sized for the logo file this used to point at.
      card: "summary_large_image",
      title: "uloggd",
      description: dictionary.home.subtitle,
    },
    // iOS ignores the web manifest for standalone display and home screen
    // icons, so the same intent has to be stated again here or an install on
    // iPhone opens in a Safari tab with browser chrome.
    appleWebApp: {
      capable: true,
      title: "uloggd",
      statusBarStyle: "black-translucent",
    },
    icons: {
      icon: [
        { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
        { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
    },
  };
}

export function generateStaticParams() {
  return locales.map((lang) => ({ lang }));
}

/**
 * `viewport-fit: cover` is what lets a bottom sheet reach the physical bottom
 * of a phone screen instead of stopping above the gesture bar. Without it the
 * viewport ends at the system inset and every `env(safe-area-inset-*)` in the
 * stylesheet resolves to zero, the sheets, drawers and sticky footers here
 * were all written expecting those insets, so they were compensating for
 * something that never reported a value.
 */
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // Paints the system bars to match the app instead of leaving a white strip
  // above an installed window. Both schemes are listed because the site has a
  // light theme and a single value would be wrong in one of them.
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#0b0a0d" },
    { media: "(prefers-color-scheme: light)", color: "#e3e5e9" },
  ],
};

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

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const dictionary = await getDictionary(lang);
  // Verified from the token that already came with the request, so this costs
  // nothing: it only tells the staff controls whether there is anybody to ask
  // about at all.
  const viewer = await getAuthUser();

  return (
    <html lang={lang} className={fontVariables} suppressHydrationWarning>
      <head>
        <script
          id="uloggd-chunk-recovery"
          dangerouslySetInnerHTML={{ __html: chunkRecoveryBootstrapScript }}
        />
        {/*
          The manifest is a static file with a hand-written link, rather than
          `app/manifest.ts` and the link Next generates from it.

          Two things needed changing and neither is expressible through the
          Metadata API. A manifest is fetched without credentials by default, so
          behind a protection layer that expects a clearance cookie the request
          is challenged even though the visitor already passed the challenge;
          Next hardcodes `use-credentials` for Vercel preview deployments, which
          have exactly this problem, and offers no way to ask for it elsewhere.
          And a file in `public/` reaches the edge as a plain asset rather than
          as a route, which is what caches and protection rules treat most
          predictably.

          The symptom either way is the same and gives nothing away: the browser
          reports an empty manifest and silently declines to offer installing.
        */}
        <link
          rel="manifest"
          href="/manifest.json"
          crossOrigin="use-credentials"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={jsonLd({
            "@context": "https://schema.org",
            "@graph": [
              {
                "@type": "Organization",
                "@id": `${SITE_URL}/#organization`,
                name: "uloggd",
                url: SITE_URL,
                logo: {
                  "@type": "ImageObject",
                  url: `${SITE_URL}/logo.jpg`,
                  width: 1280,
                  height: 1280,
                },
              },
              {
                "@type": "WebSite",
                "@id": `${SITE_URL}/#website`,
                url: SITE_URL,
                name: "uloggd",
                alternateName: "Uloggd",
                inLanguage: lang,
                publisher: { "@id": `${SITE_URL}/#organization` },
                potentialAction: {
                  "@type": "SearchAction",
                  target: {
                    "@type": "EntryPoint",
                    urlTemplate: `${SITE_URL}/${lang}/search?q={search_term_string}`,
                  },
                  "query-input": "required name=search_term_string",
                },
              },
            ],
          })}
        />
        <script
          id="uloggd-theme-bootstrap"
          dangerouslySetInnerHTML={{ __html: themeBootstrapScript }}
        />
        {/* After the theme's, so the splash is drawn in the right colour. */}
        <script
          id="uloggd-splash-bootstrap"
          dangerouslySetInnerHTML={{ __html: splashBootstrapScript }}
        />
        <script
          id="uloggd-interface-preferences-bootstrap"
          dangerouslySetInnerHTML={{
            __html: interfacePreferencesBootstrapScript,
          }}
        />
      </head>
      <body>
        <SplashScreen />
        <SplashDismiss />
        <TopProgress />
        <ClientErrorReporter />
        <ScrollReset />
        <CommentAnchor />
        <ThemeManager />
        <InterfacePreferencesManager />
        <TwemojiManager />
        <ServiceWorkerManager />
        <InstallPrompt lang={lang} />
        <TextareaAutosizeManager />
        <SkeletonPulseSync />
        <InputModality />
        <TooltipProvider>
          <StaffProvider
            signedIn={Boolean(viewer)}
            viewerId={viewer?.id ?? null}
          >
            <SiteContextMenu lang={lang}>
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
                {/* In the shell rather than on a page: a session that is open
                  stays open while somebody walks around the site, and the
                  clock counting it should not restart because they looked at
                  a profile. */}
                <PlaySessionBar lang={lang} signedIn={Boolean(viewer)} />
                <CookieConsent lang={lang} />
              </div>
            </SiteContextMenu>
          </StaffProvider>
        </TooltipProvider>
      </body>
    </html>
  );
}
