import { notFound, redirect } from "next/navigation";
import { FilePen } from "lucide-react";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { serverApi, settleServer } from "@/server/api/api-server";
import { getAuthUser } from "@/integrations/supabase/auth/session";
import { privatePageMetadata } from "@/server/seo/seo";
import { ReloadError } from "@/components/ui/reload-error";
import { DraftsWorkspace } from "@/features/drafts/components/drafts-workspace";
import type { DraftKind, DraftSummary } from "@/features/drafts/drafts";
import { tri } from "@/shared/i18n/ui-text";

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
    <main className="social-page drafts-page">
      <header className="social-page-header">
        <span>
          <FilePen size={14} />
          {tri(lang, "Rascunhos", "Drafts", "Borradores")}
        </span>
        <h1>{tri(lang, "Seus rascunhos", "Your drafts", "Tus borradores")}</h1>
        <p>
          {tri(
            lang,
            "O que você começou e ainda não publicou. Só você vê esta página.",
            "What you started and have not published yet. Only you can see this page.",
            "Lo que empezaste y todavía no publicaste. Solo tú ves esta página.",
          )}
        </p>
      </header>
      {data ? (
        <DraftsWorkspace lang={lang} initial={data} />
      ) : (
        <ReloadError lang={lang} />
      )}
    </main>
  );
}
