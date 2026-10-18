import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DevelopersLanding } from "@/features/developers/components/developers-landing";
import { socialMetadata } from "@/server/seo/seo";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/developers">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(lang, "Desenvolvedores", "Developers", "Desarrolladores");
  const description = tri(
    lang,
    "A API pública do uloggd e o Arcade: leia e escreva bibliotecas, avaliações, listas e o catálogo, ou publique um jogo de navegador que você hospeda.",
    "uloggd's public API and Arcade: read and write libraries, reviews, lists and the catalogue, or publish a browser game you host.",
    "La API pública de uloggd y Arcade: lee y escribe bibliotecas, reseñas, listas y el catálogo, o publica un juego de navegador que alojas tú.",
  );
  // No image: the locale's share card is socialMetadata's fallback, and this
  // route has no card of its own.
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/developers", title, description }),
  };
}

export default async function DevelopersRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <DevelopersLanding lang={lang} />;
}
