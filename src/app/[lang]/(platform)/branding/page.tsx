import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BrandingPage } from "@/features/about/components/branding-page";
import { socialMetadata } from "@/server/seo/seo";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/branding">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(lang, "Marca", "Branding", "Marca");
  const description = tri(
    lang,
    "O logo, as cores, a tipografia e as regras para usar a marca do uloggd.",
    "uloggd's logo, colours, typography and the rules for using the brand.",
    "El logo, los colores, la tipografía y las reglas para usar la marca de uloggd.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/branding", title, description }),
  };
}

export default async function BrandingRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return (
    <BrandingPage lang={lang} contactEmail={getSiteConfig().contactEmail} />
  );
}
