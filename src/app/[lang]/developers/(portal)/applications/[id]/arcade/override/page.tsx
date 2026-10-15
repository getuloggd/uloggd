import { notFound } from "next/navigation";
import { ArcadeOverridePage } from "@/features/arcade/components/portal/arcade-pages";
import { hasLocale } from "@/shared/i18n/dictionaries";

export default async function Page({
  params,
}: {
  params: Promise<{ lang: string; id: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <ArcadeOverridePage lang={lang} />;
}
