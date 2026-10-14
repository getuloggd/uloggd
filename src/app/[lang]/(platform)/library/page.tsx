import { notFound, redirect } from "next/navigation";
import { ownUsername } from "@/server/auth/own-username";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default async function LibraryPage({
  params,
}: PageProps<"/[lang]/library">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // `/me` answers for whoever the request belongs to, so no answer and being
  // signed out are the same thing here.
  const username = await ownUsername(lang, `/${lang}/library`);
  redirect(`/${lang}/library/${username}`);
}
