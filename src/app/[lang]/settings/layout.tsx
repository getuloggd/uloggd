import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { hasLocale } from "@/shared/i18n/dictionaries";
import "@/features/settings/styles/settings.css";
import "@/features/profile/styles/profile.css";
import { tri } from "@/shared/i18n/ui-text";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <main className="settings-page">
      <header className="settings-page-header">
        <h1>{tri(lang, "Configurações", "Settings", "Ajustes")}</h1>
      </header>
      <div className="settings-main">{children}</div>
    </main>
  );
}
