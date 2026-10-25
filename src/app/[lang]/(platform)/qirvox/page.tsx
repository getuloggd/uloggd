import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QirvoxExplainer } from "@/features/search/components/qirvox-explainer";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/qirvox">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("qirvox", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/qirvox",
      title,
      description,
      image: null,
    }),
  };
}

export default async function QirvoxRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <QirvoxExplainer lang={lang} />;
}
