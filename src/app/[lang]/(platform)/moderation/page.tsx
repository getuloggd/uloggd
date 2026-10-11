import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ModerationConsole } from "@/features/moderation/components/moderation-console";
import { parseQueueState } from "@/features/moderation/queue-filters";
import { readModerationConsole } from "@/features/moderation/server/console-read";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { privatePageMetadata } from "@/server/seo/seo";

/**
 * Named, so a moderator with the queue open among other uloggd tabs can pick
 * it out. The console prefixes the open count once it is running.
 */
export async function generateMetadata({
  params,
}: PageProps<"/[lang]/moderation">): Promise<Metadata> {
  const { lang } = await params;
  if (!hasLocale(lang)) return privatePageMetadata;
  return {
    ...privatePageMetadata,
    title: tri(lang, "Moderação", "Moderation", "Moderación"),
  };
}

export default async function ModerationPage({
  params,
  searchParams,
}: PageProps<"/[lang]/moderation">) {
  const { lang } = await params;
  if (!hasLocale(lang)) notFound();
  const user = await getAuthUser();
  if (!user) notFound();
  const state = parseQueueState(await searchParams);
  const data = await readModerationConsole(user, state);
  if (!data) notFound();
  return <ModerationConsole lang={lang} state={state} {...data} />;
}
