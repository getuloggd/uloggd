import { notFound, redirect } from "next/navigation";
import { ownUsername } from "@/server/auth/own-username";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

/**
 * The signed-in shortcut, mirroring `/reviews`, `/lists` and `/gallery`: the
 * sidebar points here and it forwards to the viewer's own wallet, so the URL
 * that ends up shared is always somebody's rather than "mine".
 */
type Props = { params: Promise<{ lang: string }> };

export default async function WalletShortcutPage({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  // `/me` answers for whoever the request belongs to, so no answer and being
  // signed out are the same thing here.
  const username = await ownUsername(lang, `/${lang}/wallet`);
  redirect(`/${lang}/wallet/${username}`);
}
