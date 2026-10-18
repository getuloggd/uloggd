import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalHome } from "@/features/developers/components/portal/portal-home";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return {
    title: tri(
      lang,
      "Portal do desenvolvedor",
      "Developer portal",
      "Portal de desarrolladores",
    ),
  };
}

export default async function PortalHomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <PortalHome lang={lang} />;
}
