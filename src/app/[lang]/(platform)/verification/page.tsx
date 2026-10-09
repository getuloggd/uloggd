import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { VerificationExplainer } from "@/features/profile/components/verification-explainer";
import { socialMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/verification">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(
    lang,
    "Sobre o selo de verificado",
    "About the verification badge",
    "Sobre la insignia de verificación",
  );
  const description = tri(
    lang,
    "Entenda o que o selo de verificado do uloggd confirma, como funciona a análise e como solicitar a verificação de uma conta.",
    "Learn what the uloggd verification badge confirms, how review works, and how to request account verification.",
    "Entiende qué confirma la insignia de uloggd, cómo funciona la revisión y cómo solicitar la verificación de una cuenta.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/verification", title, description }),
  };
}

export default async function VerificationPage({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <VerificationExplainer lang={lang} />;
}
