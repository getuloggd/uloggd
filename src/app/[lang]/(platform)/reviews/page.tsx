import { notFound, redirect } from "next/navigation";
import { ownUsername } from "@/server/auth/own-username";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default async function ReviewsPage({
  params,
  searchParams,
}: PageProps<"/[lang]/reviews">) {
  const [{ lang }, requested] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  // `/me` answers for whoever the request belongs to, so no answer and
  // being signed out are the same thing here.
  const username = await ownUsername(lang, `/${lang}/reviews`);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(requested)) {
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value))
      value.forEach((item) => query.append(key, item));
  }
  redirect(`/${lang}/reviews/${username}${query.size ? `?${query}` : ""}`);
}
