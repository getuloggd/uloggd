import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppsGrid } from "@/features/developers/components/portal/apps-grid";
import type { DeveloperApp } from "@/features/developers/app-types";
import { serverApi } from "@/server/api/api-server";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ lang: string }>;
}): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  return { title: tri(lang, "Aplicativos", "Applications", "Aplicaciones") };
}

export default async function ApplicationsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { data: apps } = await serverApi.get<{ data: DeveloperApp[] }>(
    "/account/apps",
  );
  return <AppsGrid lang={lang} apps={apps} />;
}
