import { notFound } from "next/navigation";
import { ModerationConsole } from "@/features/moderation/components/moderation-console";
import { isModerationStatus } from "@/features/moderation/moderation";
import { readModerationConsole } from "@/features/moderation/server/console-read";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import "@/features/moderation/styles/moderation.css";
import { privatePageMetadata } from "@/server/seo/seo";

export const metadata = privatePageMetadata;
export default async function ModerationPage({
  params,
  searchParams,
}: {
  params: Promise<{ lang: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) notFound();
  const query = await searchParams;
  const requested =
    typeof query.status === "string" ? query.status.toUpperCase() : "OPEN";
  const status = isModerationStatus(requested) ? requested : "OPEN";
  const search = typeof query.q === "string" ? query.q.trim().slice(0, 32) : "";
  const data = await readModerationConsole(
    user,
    status,
    search,
    query.page,
    query.audit,
  );
  if (!data) notFound();
  return <ModerationConsole lang={lang} {...data} />;
}
