import { notFound } from "next/navigation";
import { AppGeneralPage } from "@/features/developers/components/portal/app-pages";
import { hasLocale } from "@/shared/i18n/dictionaries";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  return <AppGeneralPage lang={lang} appId={id} />;
}
