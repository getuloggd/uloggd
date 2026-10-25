import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VerificationExplainer } from "@/features/profile/components/verification-explainer";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/verification">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("verification", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/verification",
      title,
      description,
      image: null,
    }),
  };
}

export default async function VerificationPage({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <VerificationExplainer lang={lang} />;
}
