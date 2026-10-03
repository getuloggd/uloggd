import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { AwardsCommunity } from "@/features/awards/components/awards-shelf";
import { awardsLabel } from "@/features/awards/awards";
import { socialMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";

type Props = {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props) {
  const { lang } = await params;
  if (!hasLocale(lang)) return {};
  const title = awardsLabel(lang);
  const description = tri(
    lang,
    "Crie premiações com suas categorias, indicados e vencedores.",
    "Create awards with your own categories, nominees and winners.",
    "Crea premios con tus categorías, nominados y ganadores.",
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: "/awards",
      title,
      description,
      image: `/${lang}/opengraph-image`,
      largeImage: true,
    }),
  };
}

/**
 * `/awards` is where the sidebar points.
 *
 * Signed in, it is your own shelf, the same way `/lists` is your own lists.
 * Signed out, or asked for `?view=community`, it is everybody's published
 * editions, since there is no shelf of yours to show.
 */
export default async function AwardsPage({ params, searchParams }: Props) {
  const [{ lang }, query] = await Promise.all([params, searchParams]);
  if (!hasLocale(lang)) notFound();
  const { data: me } = await settleServer(
    serverApi.get<{ owner: { username: string | null } }>("/me"),
  );
  const username = me?.owner.username ?? null;
  if (query.view !== "community" && username)
    redirect(`/${lang}/awards/${username}`);
  return <AwardsCommunity lang={lang} signedInAs={username} />;
}
