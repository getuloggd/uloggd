import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { ModerationConsole } from "@/features/moderation/components/moderation-console";
import { parseQueueState } from "@/features/moderation/queue-filters";
import { readModerationConsole } from "@/features/moderation/server/console-read";
import { getAuthUser, getNavigationAccount } from "@/server/auth/session";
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
  // The zone the console writes for itself, so "today" in the overview is
  // the moderator's day; the reader checks it before PostgreSQL sees it.
  const zone = (await cookies()).get("moderation-tz")?.value ?? null;
  const data = await readModerationConsole(user, state, zone);
  if (!data) notFound();
  // The reader as the header already read them (cached for the request), to
  // draw what they decide before the server says it back.
  const account = await getNavigationAccount();
  const me = {
    id: user.id,
    username: account?.username ?? null,
    display_name: account?.displayName ?? null,
    avatar_url: account?.avatarUrl ?? null,
    role: data.actorRole,
    suspended: false,
  };
  return <ModerationConsole lang={lang} state={state} data={data} me={me} />;
}
