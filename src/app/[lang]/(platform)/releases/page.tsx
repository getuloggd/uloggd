import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import { ReleaseCalendarView } from "@/features/library/components/release-calendar-view";
import {
  ReleasesHeader,
  releasesPageClass,
} from "@/features/library/components/releases-header";
import type { WishlistRelease } from "@/features/library/server/api/wishlist-releases";

export const metadata = privatePageMetadata;

/** The calendar and the moment it was read, which decides what is "today". */
async function loadReleases() {
  const { data } = await settleServer(
    serverApi.get<{ data: WishlistRelease[] }>("/library/releases"),
  );
  return { data, nowMs: Date.now() };
}

/**
 * `/releases`: the wishlist's games still to come, month by month.
 *
 * Yours alone, so a visitor is sent to sign in, as on `/drafts`.
 */
export default async function ReleasesPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/releases`);
  const { data, nowMs } = await loadReleases();
  return (
    <main className={releasesPageClass}>
      <ReleasesHeader lang={lang} />
      {data ? (
        <ReleaseCalendarView
          lang={lang}
          nowMs={nowMs}
          games={data.data.map((game) => ({
            id: game.igdb_id,
            name: game.name,
            slug: game.slug,
            coverUrl: game.cover_url,
            releaseTimestamp: game.release_date,
            state: game.state,
          }))}
        />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
