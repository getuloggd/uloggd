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
  const title = "Developers";
  const description = tri(
    lang,
    "A API pública do uloggd: crie um aplicativo, escolha as permissões e leia ou escreva bibliotecas, reviews, listas e o catálogo.",
    "uloggd's public API: create an app, choose its permissions and read or write libraries, reviews, lists and the catalogue.",
    "La API pública de uloggd: crea una aplicación, elige sus permisos y lee o escribe bibliotecas, reseñas, listas y el catálogo.",
  );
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
