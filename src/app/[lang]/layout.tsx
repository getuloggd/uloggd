import type { Metadata, Viewport } from "next";
import { fontVariables } from "@/shared/constants/fonts";
import { notFound } from "next/navigation";
import { CookieConsent } from "@/features/cookies/components/cookie-consent";
import { CommentAnchor } from "@/features/comments/components/comment-anchor";
import { ClientErrorReporter } from "@/components/shared/client-error-reporter";
import { ScrollReset } from "@/components/layout/scroll-reset";
import { TopProgress } from "@/components/layout/top-progress";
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
import { chunkRecoveryBootstrapScript } from "@/shared/navigation/chunk-recovery";
import { themeBootstrapScript } from "@/features/settings/theme";
import {
  SplashScreen,
  splashBootstrapScript,
} from "@/components/layout/splash-screen";
import { SplashDismiss } from "@/components/layout/splash-dismiss";
import { interfacePreferencesBootstrapScript } from "@/features/settings/interface-preferences";
import { jsonLd, SITE_URL } from "@/server/seo/seo";
import { getAuthSession, getAuthUser } from "@/server/auth/session";
import { getDictionary, hasLocale, locales } from "@/shared/i18n/dictionaries";
import { VIEWER_META } from "@/shared/api/viewer-header";
import { AccountWatch } from "@/features/auth/components/account-watch";
import { GalleryUploadTray } from "@/features/screenshots/components/gallery-upload-tray";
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

export default async function LocaleLayout({
  children,
  params,
}: LayoutProps<"/[lang]">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // Verified from the token that already came with the request, so this costs
  // nothing: it only tells the staff controls whether there is anybody to ask
  // about at all.
  const viewer = await getAuthUser();
  // The browser's active account, also while it owes its second factor (and
  // `viewer` is nobody): the code step is that account's page, so the other
  // tabs follow the browser there once, rather than to "signed out" first
  // and to the account again after the code.
  const active = (await getAuthSession())?.user.id ?? "";

  return (
    <html lang={lang} className={fontVariables} suppressHydrationWarning>
      <head>
        <script
          id="uloggd-chunk-recovery"
          dangerouslySetInnerHTML={{ __html: chunkRecoveryBootstrapScript }}
        />
        {/* The account this page was rendered for, which the site's API
            client names on every write (`src/shared/api/viewer-header.ts`):
            a tab left on one account after the browser switched to another
            is refused instead of writing as the other. Empty when signed
            out, which checks nothing. */}
        <meta name={VIEWER_META} content={active} />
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
        {/* After "Mudar de conta" in one tab, the others follow it. */}
        <AccountWatch lang={lang} />
        <TooltipProvider>
          <StaffProvider
            signedIn={Boolean(viewer)}
            viewerId={viewer?.id ?? null}
          >
            <SiteContextMenu lang={lang}>
              {/* The site's own frame is (platform)/layout.tsx; the developer
                  docs and portal draw theirs, and Profile Studio's is
                  (editor)/layout.tsx. */}
              {children}
              <CookieConsent lang={lang} />
            </SiteContextMenu>
          </StaffProvider>
          {/* Here rather than in a group's layout: the gallery's uploads go
              on while the member walks from the site to Profile Studio or
              the developer pages, and their tray goes with them. */}
          <GalleryUploadTray lang={lang} />
        </TooltipProvider>
      </body>
    </html>
  );
}
