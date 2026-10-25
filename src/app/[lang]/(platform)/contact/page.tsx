import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ContactPage } from "@/features/contact/components/contact-page";
import { getAuthUser } from "@/server/auth/session";
import { socialMetadata } from "@/server/seo/seo";
import { sitePageWords } from "@/server/seo/site-pages";
import { getSiteConfig } from "@/shared/constants/site-config";
import { hasLocale } from "@/shared/i18n/dictionaries";

type Props = PageProps<"/[lang]/contact">;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  // Said once for the page and its card (site-pages.ts).
  const { title, description } = sitePageWords("contact", lang);
  return {
    title,
    description,
    // The card beside this page (opengraph-image.tsx) answers.
    ...socialMetadata({
      lang,
      path: "/contact",
      title,
      description,
      image: null,
    }),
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
