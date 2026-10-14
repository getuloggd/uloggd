import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { ArcadePortalProvider } from "@/features/arcade/components/portal/arcade-portal-data";
import { hasLocale } from "@/shared/i18n/dictionaries";

/**
 * The Arcade section of an app: its four pages share one read of the app's
 * Arcade state, held here so moving between them reads nothing again.
 */
export default async function ArcadeLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <ArcadePortalProvider appId={id} lang={lang}>
      {children}
    </ArcadePortalProvider>
  );
}
