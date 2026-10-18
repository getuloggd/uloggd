import type { Metadata } from "next";
import { playtime } from "@/features/play/playtime";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { NotebookPen } from "lucide-react";
import { EmptyState } from "@/components/shared/empty-state";
import { PageHeader, pageColumnClass } from "@/components/shared/page-sections";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import { LoadMoreActivity } from "@/features/activity/components/load-more-activity";
import { getGameBySlug } from "@/integrations/igdb/igdb";
import { serverApi } from "@/server/api/api-server";
import type { SocialEntry } from "@/features/activity/types";
import { getAuthUser } from "@/server/auth/session";
import { hasLocale } from "@/shared/i18n/dictionaries";
import { tri } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

type Props = PageProps<"/[lang]/game/[slug]/logs">;
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) return {};
  const game = await getGameBySlug(slug);
  return game
    ? {
        title: tri(
          lang,
          `Registros de ${game.name}`,
          `${game.name} logs`,
          `Registros de ${game.name}`,
        ),
        robots: { index: false, follow: false },
      }
    : {};
}
export default async function GameLogsPage({ params }: Props) {
  const { lang, slug } = await params;
  if (!hasLocale(lang)) notFound();
  const game = await getGameBySlug(slug);
  if (!game) notFound();
  const user = await getAuthUser();
  if (!user) redirect(`/${lang}/login?next=/${lang}/game/${slug}/logs`);
  const result = await serverApi.get<{
    data: SocialEntry[];
    sessions: number;
    minutes: number;
    days: number;
  }>(
    `/games/${encodeURIComponent(slug)}/activity?profile=${user.id}&kinds=diary&limit=30`,
  );
  const entries = result.data,
    stream = entries,
    totalMinutes = result.minutes,
    totalDays = result.days;
  const sessions = result.sessions;
  return (
    // The column every page with a `PageHeader` opens in (Settings,
    // Rascunhos, Arcade), so the title is where theirs is: `.social-page`
    // put it 21px lower, under its own 32px and the 9px of a list's title.
    <main className={cn(pageColumnClass, "min-w-0 flex-1 gap-0 md:gap-0")}>
      {/* The game's name is the way to its page; no "back" link. The totals
          are the lead only when there is something to count: with none,
          "0 registros" sat right over "Nenhuma sessão registrada", the zero
          said twice. */}
      <PageHeader
        className="mb-7 sm:mb-9"
        title={<Link href={`/${lang}/game/${slug}`}>{game.name}</Link>}
        lead={
          sessions > 0 && (
            <>
              {sessions}{" "}
              {tri(
                lang,
                sessions === 1 ? "registro" : "registros",
                sessions === 1 ? "log" : "logs",
                sessions === 1 ? "registro" : "registros",
              )}
              {totalDays > 0
                ? ` · ${totalDays} ${tri(lang, totalDays === 1 ? "dia" : "dias", totalDays === 1 ? "day" : "days", totalDays === 1 ? "día" : "días")}`
                : ""}
              {totalMinutes > 0 ? ` · ${playtime(totalMinutes)}` : ""}
            </>
          )
        }
      />
      {/* What the page lists: the reader's own sessions of this game (the
          read asks for diary entries of their profile alone), never anybody
          else's or a review, which the stream's own empty state promised. */}
      {stream.length ? (
        <ActivityStream entries={stream} lang={lang} viewerId={user.id} />
      ) : (
        <EmptyState
          icon={NotebookPen}
          title={tri(
            lang,
            "Nenhuma sessão registrada",
            "No sessions logged",
            "Ninguna sesión registrada",
          )}
          lead={tri(
            lang,
            "As sessões que você registrar deste jogo aparecem aqui.",
            "The sessions you log for this game show up here.",
            "Las sesiones que registres de este juego aparecen aquí.",
          )}
        />
      )}
      <LoadMoreActivity
        lang={lang}
        viewerId={user.id}
        profileId={user.id}
        gameId={game.id}
        kind="diary"
        initialCursor={
          entries.length ? entries[entries.length - 1].createdAt : null
        }
        hasMore={entries.length === 30}
      />
    </main>
  );
}
