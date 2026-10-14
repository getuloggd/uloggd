import { notFound, redirect } from "next/navigation";
import { ownUsername } from "@/server/auth/own-username";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

export default async function ListsPage({
  params,
  searchParams,
}: PageProps<"/[lang]/lists">) {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  const username = await ownUsername(lang, `/${lang}/lists`);
  const next = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") next.set(key, value);
    else if (Array.isArray(value))
      value.forEach((item) => next.append(key, item));
  }
  redirect(`/${lang}/lists/${username}${next.size ? `?${next}` : ""}`);
}
