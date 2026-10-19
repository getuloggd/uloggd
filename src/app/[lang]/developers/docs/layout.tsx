import type { ReactNode } from "react";
import Image from "next/image";
import { DocsLayout } from "fumadocs-ui/layouts/notebook";
import { RootProvider } from "fumadocs-ui/provider/next";
import { AppWindow, House } from "lucide-react";
import { ThemeSwitch } from "@/features/settings/components/theme-switch";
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
 * guides, a folder group, so not part of any address), "resources" and
 * "arcade".
 */
function IconLabel({
  icon,
  children,
}: {
  icon?: ReactNode;
  children: ReactNode;
}) {
  // On one line: in the header at 1024px the portal's link had the room for
  // "Portal do" alone and broke the rest onto a second line of the 56px bar.
  // Kept whole, the bar's other parts make the room.
  return (
    <span className="inline-flex items-center gap-2 whitespace-nowrap [&>svg]:size-4 [&>svg]:flex-none">
      {icon}
      {children}
    </span>
  );
}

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
      {/* The header and sidebar run to the window's edges: no reserved
          scrollbar gutter on these pages. */}
      <div className="[--color-fd-muted-foreground:var(--screen-dim)] [html:has(&)]:[scrollbar-gutter:auto]">
        <DocsLayout
          tree={source.pageTree[lang]}
          tabMode="navbar"
          // Edge to edge, like platform docs: the grid's outer columns, which
          // centre it in a 1600px box, collapse, so the header and the
          // sidebar meet the window; the page column keeps its own measure.
          containerProps={{ className: "[--fd-layout-width:100vw]" }}
          // A tab is a root folder; its meta.json names an icon, drawn
          // beside the title the way the sidebar draws a page's. The header's
          // tabs draw only the title, so the icon goes in it; the tab picker
          // the sidebar shows below 1024px draws a tab's icon as well, so the
          // tab keeps none of its own, or the picker drew it twice.
          tabs={{
            transform: ({ icon, ...tab }) => ({
              ...tab,
              title: <IconLabel icon={icon}>{tab.title}</IconLabel>,
            }),
          }}
          themeSwitch={{ enabled: false }}
          sidebar={{
            // The site's own switch: the same preference as Configurações.
            footer: (
              <div className="flex justify-end pt-2">
                <ThemeSwitch lang={ui} />
              </div>
            ),
          }}
          nav={{
            mode: "top",
            url: `/${lang}/developers`,
            title: (
              <span className="flex items-center gap-2.5">
                {/* No `max-width: 100%` (the base style's for an image): with
                    it the mark counts for nothing in the title's narrowest
                    width, so the header gave the title 28px less than it
                    draws and, at 768px, the search box covered the end of
                    "Desenvolvedores". At its own size the title keeps its
                    room, and the bar's other parts give way. */}
                <Image
                  className="max-w-none flex-none rounded-[22%]"
                  src="/icons/icon-192.png"
                  alt=""
                  width={28}
                  height={28}
                />
                <span className="text-15 font-[760] tracking-[-0.04em]">
                  uloggd
                </span>
                {/* Off on a phone, as the portal's header has it: in
                    Portuguese and Spanish the word pushed the search and
                    menu buttons past a 320px screen. */}
                <span className="text-11 font-[650] tracking-[0.08em] text-fd-muted-foreground uppercase max-sm:hidden">
                  {tri(ui, "Desenvolvedores", "Developers", "Desarrolladores")}
                </span>
              </span>
            ),
          }}
          links={[
            {
              // The navbar draws a link's text alone, so the icon goes in it.
              text: (
                <IconLabel icon={<AppWindow />}>
                  {tri(
                    ui,
                    "Portal do desenvolvedor",
                    "Developer portal",
                    "Portal de desarrolladores",
                  )}
                </IconLabel>
              ),
              url: `/${lang}/developers/applications`,
              active: "none",
            },
            {
              text: <IconLabel icon={<House />}>uloggd</IconLabel>,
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
