import { notFound, redirect } from "next/navigation";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/server/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import { DraftsWorkspace } from "@/features/drafts/components/drafts-workspace";
import {
  DraftsHeader,
  draftsPageClass,
} from "@/features/drafts/components/drafts-skeleton";
import type { DraftKind, DraftSummary } from "@/features/drafts/drafts";

export const metadata = privatePageMetadata;

type Page = {
  data: DraftSummary[];
  counts: Partial<Record<DraftKind, number>>;
  matching: number;
  has_more: boolean;
};

/**
 * `/drafts`: what you have started and not published.
 *
 * Yours alone, so a visitor is sent to sign in rather than shown an empty
 * page that suggests there is nothing here for anybody.
 */
export default async function DraftsPage({
  params,
}: {
  params: Promise<{ lang: string }>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/drafts`);
  const { data } = await settleServer(serverApi.get<Page>("/drafts"));
  return (
    <main className={draftsPageClass}>
      <DraftsHeader lang={lang} />
      {data ? (
        <DraftsWorkspace lang={lang} initial={data} />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
