import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SafetyPage } from "@/features/about/components/safety-page";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/safety">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("safety", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/safety",
      title,
      description,
      image: null,
    }),
  };
}

export default async function SafetyRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <SafetyPage lang={lang} contactEmail={getSiteConfig().contactEmail} />;
}
