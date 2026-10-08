import { notFound, redirect } from "next/navigation";
import { serverApi, settleServer } from "@/server/api/api-server";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;

/**
 * `/awards` is where the sidebar used to point, and links still do: your own
 * awards, the way `/lists` is your own lists. There is no community directory
 * here; published editions are found through the catalogue's search.
 * Signed out, it asks you to sign in first, like every other shelf.
 */
export default async function AwardsPage({
  params,
}: PageProps<"/[lang]/awards">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const { data: me } = await settleServer(
    serverApi.get<{ owner: { username: string | null } }>("/me"),
  );
  if (!me) redirect(`/${lang}/login?next=/${lang}/awards`);
  if (!me.owner.username) redirect(`/${lang}/onboarding/username`);
  redirect(`/${lang}/awards/${me.owner.username}`);
}
