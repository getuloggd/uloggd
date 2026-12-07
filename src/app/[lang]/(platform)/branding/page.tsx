import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandingPage } from "@/features/about/components/branding-page";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/branding">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("branding", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/branding",
      title,
      description,
      image: null,
    }),
  };
}

export default async function BrandingRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <>
      {/* Read by the secret badge for the branding page (DiscoveryListener). */}
      <span hidden data-discovery="branding" />
      <BrandingPage lang={lang} contactEmail={getSiteConfig().contactEmail} />
    </>
  );
}
