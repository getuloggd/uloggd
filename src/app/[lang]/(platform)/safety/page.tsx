import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { SafetyPage } from "@/features/about/components/safety-page";
import { socialMetadata } from "@/server/seo/seo";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/safety">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(lang, "Segurança", "Safety", "Seguridad");
  const description = tri(
    lang,
    "Como o uloggd protege sua conta, o que você controla sobre quem vê o quê, e como denunciar um problema.",
    "How uloggd protects your account, what you control about who sees what, and how to report a problem.",
    "Cómo uloggd protege tu cuenta, qué controlas sobre quién ve qué, y cómo denunciar un problema.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/safety", title, description }),
  };
}

export default async function SafetyRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  return <SafetyPage lang={lang} contactEmail={getSiteConfig().contactEmail} />;
}
