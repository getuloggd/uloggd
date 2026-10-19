import { notFound, redirect } from "next/navigation";
import { ownUsername } from "@/server/auth/own-username";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

/**
 * The signed-in shortcut, mirroring `/reviews` and `/lists`: this is what the
 * sidebar points at, and it forwards to the viewer's own Galeria so the URL
 * that gets shared is always someone's, never "mine". The query rides along,
 * so `/gallery?kind=clips` lands on the owner's Clips tab.
 */
type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function GalleryPage({ params, searchParams }: Props) {
  const [{ lang }, requested] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  // `/me` answers for whoever the request belongs to, so no answer and
  // being signed out are the same thing here.
  const username = await ownUsername(lang, `/${lang}/gallery`);
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(requested)) {
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value))
      value.forEach((item) => query.append(key, item));
  }
  redirect(`/${lang}/gallery/${username}${query.size ? `?${query}` : ""}`);
}
