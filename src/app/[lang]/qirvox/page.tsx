import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { QirvoxExplainer } from "@/features/search/components/qirvox-explainer";
import { socialMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/qirvox">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = "Qirvox";
  const description = tri(
    lang,
    "A engine de busca do uloggd, feita do zero em Rust: entende erros de digitação, siglas, números romanos e títulos pela metade.",
    "uloggd's search engine, built from scratch in Rust: it understands typos, acronyms, roman numerals and half-typed titles.",
    "El buscador de uloggd, hecho desde cero en Rust: entiende errores de escritura, siglas, números romanos y títulos a medias.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/qirvox", title, description }),
  };
}

export default async function QirvoxRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <QirvoxExplainer lang={lang} />;
}
