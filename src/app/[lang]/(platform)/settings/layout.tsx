import { notFound } from "next/navigation";
import type { Metadata } from "next";
import type { ReactNode } from "react";
import { hasLocale } from "@/shared/i18n/dictionaries";
import "@/features/profile/styles/profile.css";
import { privatePageMetadata } from "@/server/seo/seo";
import { settingsTitle } from "@/features/settings/settings-tabs";
import { SettingsSearch } from "@/features/settings/components/settings-search";
import { PageHeader, pageColumnClass } from "@/components/shared/page-sections";
import { cn } from "@/shared/utils/utils";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  // The page names the section ("Segurança · Configurações"); this is what a
  // route under settings without its own title falls back to.
  return hasLocale(lang)
    ? { ...privatePageMetadata, title: settingsTitle(lang) }
    : privatePageMetadata;
}

export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // The page column every in-app page opens in (`pageColumnClass`): its
  // gutters and its top, so the title sits where Moderação's and Rascunhos' do,
  // without the room the long-form pages leave between their sections.
  // Inside it, centred and held to the form measure, like the other
  // workspaces: against the left edge, a 1920 screen left a third of the
  // window empty on one side.
  return (
    <main className={cn(pageColumnClass, "min-w-0 flex-1 gap-0 md:gap-0")}>
      <div className="mx-auto w-full max-w-(--form-max) min-w-0">
        {/* The title from the row's top, as on a page whose title has a
            lead under it: aligned to the foot of the 40px search box, its
            36px line opened 4px under the other pages' titles. */}
        <PageHeader
          title={settingsTitle(lang)}
          actions={<SettingsSearch lang={lang} />}
          className="border-b border-line pb-5 sm:items-start sm:pb-6"
        />
        <div className="mt-5 min-w-0 sm:mt-7">{children}</div>
      </div>
    </main>
  );
}
