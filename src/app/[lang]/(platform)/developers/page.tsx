import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DevelopersLanding } from "@/features/developers/components/developers-landing";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/developers">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("developers", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/developers",
      title,
      description,
      image: null,
    }),
  };
}

export default async function DevelopersRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <DevelopersLanding lang={lang} />;
}
