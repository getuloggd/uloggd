import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { AboutPage } from "@/features/about/components/about-page";
import { socialMetadata } from "@/server/seo/seo";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/about">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(lang, "Sobre nós", "About us", "Sobre nosotros");
  const description = tri(
    lang,
    "A história do uloggd: de um Backloggd com tierlist feito entre amigos a um lugar pra registrar sua vida com jogos.",
    "The story of uloggd: from a Backloggd with tier lists built among friends to a place to log your life with games.",
    "La historia de uloggd: de un Backloggd con tier lists hecho entre amigos a un lugar para registrar tu vida con los juegos.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/about", title, description }),
  };
}

export default async function AboutRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <AboutPage lang={lang} contactEmail={getSiteConfig().contactEmail} />;
}
