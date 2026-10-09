import type { ReactNode } from "react";
import Image from "next/image";
import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { RootProvider } from "fumadocs-ui/provider/next";
import { DocsThemeBridge } from "@/features/docs/components/theme-bridge";
import { source } from "@/features/docs/source";
import { docsUiStrings } from "@/features/docs/ui-strings";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import "@/features/developers/styles/developers.css";

/**
 * The developer documentation, a site of its own: its header (the mark, the
 * tabs, the search, the way to the portal), the tab's pages on the left, the
 * page and its index. Outside the site's shell on purpose, the way a
 * platform's developer docs are their own place.
 *
 * The tabs are the folders marked `root` in content/docs: "(start)" (the
 * guides, a folder group, so not part of any address) and "resources".
 */
export default async function DeveloperDocsLayout({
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
      // The site's theme, mirrored by DocsThemeBridge; not a second switch.
      theme={{ enabled: false }}
      search={{ options: { api: "/api/docs/search" } }}
    >
      <DocsThemeBridge />
      {/* fumadocs' grey is drawn for its own white page; on the site's tinted
          ground it falls just short of readable contrast. The site's own
          secondary text colour, made for that ground, in both themes. */}
      <div className="[--color-fd-muted-foreground:var(--screen-dim)]">
        <DocsLayout
          tree={source.pageTree[lang]}
          tabMode="navbar"
          themeSwitch={{ enabled: false }}
          nav={{
            mode: "top",
            url: `/${lang}/developers`,
            title: (
              <span className="flex items-center gap-2.5">
                <Image
                  className="rounded-[22%]"
                  src="/icons/icon-192.png"
                  alt=""
                  width={28}
                  height={28}
                />
                <span className="text-15 font-[760] tracking-[-0.04em]">
                  uloggd
                </span>
                <span className="text-11 font-[650] tracking-[0.08em] text-fd-muted-foreground uppercase">
                  Developers
                </span>
              </span>
            ),
          }}
          links={[
            {
              text: tri(
                ui,
                "Portal do desenvolvedor",
                "Developer portal",
                "Portal de desarrolladores",
              ),
              url: `/${lang}/developers/applications`,
              active: "none",
            },
            {
              text: "uloggd",
              url: `/${lang}`,
              active: "none",
              secondary: true,
            },
          ]}
        >
          {children}
        </DocsLayout>
      </div>
    </RootProvider>
  );
}
