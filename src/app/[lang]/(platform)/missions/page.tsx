import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import {
  MissionsHeader,
  missionsPageClass,
} from "@/features/missions/components/missions-header";
import { MissionsView } from "@/features/missions/components/missions-view";
import type {
  MissionHistoryAnswer,
  MissionsAnswer,
} from "@/features/missions/mission-types";

export const metadata = privatePageMetadata;

/**
 * `/missions`: today's three missions, the mission streak and the month.
 *
 * Yours alone, so a visitor is sent to sign in, as on `/releases`. Read per
 * request through the API, never cached: it is somebody's own day.
 */
export default async function MissionsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/missions`);
  const [missions, history] = await Promise.all([
    settleServer(serverApi.get<{ data: MissionsAnswer }>("/missions")),
    settleServer(
      serverApi.get<{ data: MissionHistoryAnswer }>("/missions/history"),
    ),
  ]);
  return (
    <main className={missionsPageClass}>
      <MissionsHeader lang={lang} />
      {missions.data ? (
        <MissionsView
          lang={lang}
          missions={missions.data.data}
          history={history.data?.data ?? null}
        />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
