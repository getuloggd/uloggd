import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsMobilePagesBar } from "@/features/docs/components/mobile-pages-bar";
import { DocsThemeBridge } from "@/features/docs/components/theme-bridge";
import { source } from "@/features/docs/source";
import { docsUiStrings } from "@/features/docs/ui-strings";
import type { UiLang } from "@/shared/i18n/ui-text";
import "fumadocs-ui/style.css";
import "@/features/developers/styles/developers.css";

export default async function DevelopersLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;

  return (
    <RootProvider
      i18n={{ locale: lang, translations: docsUiStrings(lang as UiLang) }}
      // No theme control of its own: the site already has one, and two would
      // be two answers to the same question. No search either, which never
      // worked here: the dialog posts to /api/search and nothing answers it.
      theme={{ enabled: false }}
      search={{ enabled: false }}
    >
      <DocsThemeBridge />
      <div className="docs-shell">
        <DocsLayout
          tree={source.pageTree[lang]}
          nav={{ enabled: false }}
          themeSwitch={{ enabled: false }}
          sidebar={{ collapsible: false }}
        >
          <DocsMobilePagesBar lang={lang as UiLang} />
          {children}
        </DocsLayout>
      </div>
    </RootProvider>
  );
}
