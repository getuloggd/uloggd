import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PortalHome } from "@/features/developers/components/portal/portal-home";
import { hasLocale } from "@/shared/i18n/dictionaries";

export const metadata: Metadata = { title: "Developer Portal" };

export default async function PortalHomePage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <PortalHome lang={lang} />;
}
