import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AppGeneralForm } from "@/features/developers/components/portal/app-general-form";
import { readPortalApp } from "@/features/developers/server/read-app";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = { params: Promise<{ lang: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  return { title: (await readPortalApp(id)).name };
}

export default async function PortalAppPage({ params }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  return <AppGeneralForm lang={lang} app={await readPortalApp(id)} />;
}
