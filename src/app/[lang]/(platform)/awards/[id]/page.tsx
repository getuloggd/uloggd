import { cache } from "react";
import { notFound } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { ApiError } from "@/shared/api/api-client";
import { contentKey } from "@/shared/utils/public-id";
import { cn } from "@/shared/utils/utils";
import { listDetailPageClass } from "@/features/lists/list-detail-classes";
import { getAuthUser } from "@/server/auth/session";
import { socialMetadata, privatePageMetadata } from "@/server/seo/seo";
import { tri } from "@/shared/i18n/ui-text";
import { awardsLabel, type AwardAnswer } from "@/features/awards/awards";
import { AwardDetail } from "@/features/awards/components/award-detail";
import { AwardsShelf } from "@/features/awards/components/awards-shelf";
import { ReloadError } from "@/components/ui/reload-error";
import { getPublicProfile } from "@/features/profile/server/profiles";

type Props = { params: Promise<{ lang: string; id: string }> };
const read = cache((id: string) =>
  settleServer(serverApi.get<AwardAnswer>(`/awards/${id}`)),
);

/**
 * One segment, two kinds of page, the way `/lists/:id` works: a public id is
 * an edition, anything else is somebody's shelf. A username that happens to
 * look like a public id falls through to the shelf when no edition answers.
 */
export async function generateMetadata({ params }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  if (!contentKey(id)) {
    const profile = (await getPublicProfile(id))?.data;
    if (!profile?.username) return privatePageMetadata;
    const title = `${awardsLabel(lang)} · @${profile.username}`;
    return {
      title,
      ...socialMetadata({
        lang,
        path: `/awards/${profile.username}`,
        image: null,
        largeImage: true,
        title,
        description: tri(
          lang,
          `As premiações de @${profile.username} no uloggd.`,
          `Awards by @${profile.username} on uloggd.`,
          `Los premios de @${profile.username} en uloggd.`,
        ),
      }),
    };
  }
  const { data } = await read(id);
  if (
    !data ||
    data.data.status !== "PUBLISHED" ||
    data.data.visibility !== "PUBLIC"
  )
    return privatePageMetadata;
  const title = data.data.name;
  const description = tri(
    lang,
    `${data.data.year}: premiação de @${data.author.username}.`,
    `${data.data.year}: awards by @${data.author.username}.`,
    `${data.data.year}: premios de @${data.author.username}.`,
  );
  return {
    title,
    description,
    ...socialMetadata({
      lang,
      path: `/awards/${data.data.public_id}`,
      title,
      description,
      // The edition's own card, from opengraph-image.tsx beside this page.
      image: null,
      largeImage: true,
    }),
  };
}

export default async function AwardPage({ params }: Props) {
  const { lang, id } = await params;
  if (!hasLocale(lang)) notFound();
  if (!contentKey(id)) return <AwardsShelf lang={lang} username={id} />;
  const [{ data, error }, user] = await Promise.all([read(id), getAuthUser()]);
  if (
    error instanceof ApiError &&
    (error.status === 404 || error.status === 403)
  )
    return <AwardsShelf lang={lang} username={id} />;
  if (!data)
    return (
      <main className={cn(listDetailPageClass, "awards-page")}>
        <ReloadError lang={lang} />
      </main>
    );
  return (
    <AwardDetail
      key={`${data.data.id}:${data.data.version}`}
      initial={data}
      viewerId={user?.id ?? null}
      lang={lang}
    />
  );
}
