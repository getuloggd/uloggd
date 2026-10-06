import type { ReactNode } from "react";
import { DocsLayout } from "fumadocs-ui/layouts/docs";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsMobilePagesBar } from "@/features/docs/components/mobile-pages-bar";
import { DocsThemeBridge } from "@/features/docs/components/theme-bridge";
import { docsUiStrings } from "@/features/docs/ui-strings";
import { legalPageTree } from "@/features/legal/legal-documents";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import "fumadocs-ui/style.css";
import "@/features/developers/styles/developers.css";
import "@/features/legal/styles/legal.css";

/**
 * The legal documents in the API reference's frame: the documents listed on
 * the left, the text, and its index on the right. Same layout, same theme
 * bridge, same phone page list; only the tree differs. No "back home" link:
 * the site's own navigation is right beside it.
 */
export default async function LegalLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  const ui = lang as UiLang;

  return (
    <RootProvider
      i18n={{ locale: lang, translations: docsUiStrings(ui) }}
      theme={{ enabled: false }}
      search={{ enabled: false }}
    >
      <DocsThemeBridge />
      <div className="docs-shell">
        <DocsLayout
          tree={await legalPageTree(ui)}
          nav={{ enabled: false }}
          themeSwitch={{ enabled: false }}
          sidebar={{ collapsible: false }}
        >
          <DocsMobilePagesBar
            lang={ui}
            label={tri(
              ui,
              "Documentos legais",
              "Legal documents",
              "Documentos legales",
            )}
          />
          {children}
        </DocsLayout>
      </div>
    </RootProvider>
  );
}
