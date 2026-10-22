import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContactPage } from "@/features/contact/components/contact-page";
import { getAuthUser } from "@/server/auth/session";
import { socialMetadata } from "@/server/seo/seo";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";

type Props = PageProps<"/[lang]/contact">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = tri(lang, "Contato", "Contact", "Contacto");
  const description = tri(
    lang,
    "Fale com a equipe do uloggd: suporte, um problema, uma sugestão, sua conta ou imprensa e parcerias.",
    "Talk to the uloggd team: support, a problem, a suggestion, your account, or press and partnerships.",
    "Habla con el equipo de uloggd: soporte, un problema, una sugerencia, tu cuenta, o prensa y alianzas.",
  );
  return {
    title,
    description,
    ...socialMetadata({ lang, path: "/contact", title, description }),
  };
}

/**
 * Contato, open to everybody: a reader who is signed in finds the address
 * of the account already in the form (the layout has read the session for
 * this request, so asking again costs nothing).
 */
export default async function ContactRoute({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  return (
    <ContactPage
      lang={lang}
      contactEmail={getSiteConfig().contactEmail}
      defaultEmail={user?.email ?? ""}
    />
  );
}
