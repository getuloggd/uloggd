"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import type { SocialEntry } from "@/features/activity/types";

import { ShallowLink } from "@/components/shared/shallow-link";
import { LoadError } from "@/components/ui/load-error";
import { useSearchParams } from "next/navigation";
import { CalendarDays, Layers3, Map as MapIcon, Star } from "lucide-react";
import { useApi } from "@/shared/hooks/use-api";
import { useProfileSummary } from "./profile-summary-count";
import { ActivityStream } from "@/features/activity/components/activity-stream";
import { LoadMoreActivity } from "@/features/activity/components/load-more-activity";
import { ArchiveStreamSkeleton } from "@/components/shared/workspace-body-skeletons";
import { ProfileJourneys } from "@/features/journal/components/profile-journeys";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const PAGE = 40;

type ArchiveType = "all" | "review" | "diary" | "journey";

/**
 * Somebody's reviews and journeys, with the filter that switches between them.
 *
 * The page used to read the archive on the server and answer with it, which
 * meant two things: nothing was on screen until the read finished, and every tab
 * was a round trip to the server for a page that is otherwise identical. The
 * tabs still carry real links, because a filtered archive is worth sharing and
 * worth landing on, but the frame around them no longer waits on anything and
 * the switch is a read rather than a render.
 */
export function ProfileArchive({
  username,
  profileId,
  lang,
  viewerId,
  base,
}: {
  username: string;
  profileId: string;
  lang: UiLang;
  viewerId: string | null;
  /** Where the tabs point, which is this page. */
  base: string;
}) {
  const t = uiText(lang);
  const requested = useSearchParams().get("type");
  const type: ArchiveType =
    requested === "review" || requested === "diary" || requested === "journey"
      ? requested
      : "all";

  const summary = useProfileSummary(username);
  const reviews = summary.payload?.data.reviews ?? 0;
  const diary = summary.payload?.data.diary ?? 0;
  const journeys = summary.payload?.data.journeys ?? 0;

  // The runs are a different shape and a different read, so that tab asks for
  // nothing here: a list of playthroughs is not a stream of entries with a
  // filter on it.
  const archive = useApi<{ data: SocialEntry[] }>(
    type === "journey"
      ? null
      : `/profiles/${encodeURIComponent(username)}/reviews?limit=${PAGE}&kinds=${
          type === "all" ? "review,diary" : type
        }`,
    { keepPrevious: true },
  );
  const entries = archive.payload?.data ?? [];
  const empty = entries.length === 0 && !archive.error && !archive.loading;

  const count = (value: number) => (!summary.payload ? "..." : value);

  return (
    <>
      <nav
        className={tabBarClass({ className: "mb-3.5" })}
        aria-label={tri(
          lang,
          "Filtrar arquivo",
          "Filter archive",
          "Filtrar archivo",
        )}
      >
        {(
          [
            {
              value: "all",
              label: tri(lang, "Tudo", "All", "Todo"),
              icon: <Layers3 size={14} />,
              total: reviews + diary,
            },
            {
              value: "review",
              label: t.reviews,
              icon: <Star size={14} />,
              total: reviews,
            },
            {
              value: "diary",
              label: t.sessions,
              icon: <CalendarDays size={14} />,
              total: diary,
            },
            // The runs those sessions belong to, which were readable only
            // from the game they were of.
            {
              value: "journey",
              label: tri(lang, "Jornadas", "Runs", "Recorridos"),
              icon: <MapIcon size={14} />,
              total: journeys,
            },
          ] as const
        ).map((item) => (
          <ShallowLink
            key={item.value}
            href={item.value === "all" ? base : `${base}?type=${item.value}`}
            aria-current={type === item.value ? "page" : undefined}
            className={tabClass()}
            data-ui
          >
            {item.icon}
            {item.label}
            <b className={tabCountClass({ count: count(item.total) })}>
              {count(item.total)}
            </b>
          </ShallowLink>
        ))}
      </nav>
      {summary.error != null && (
        <LoadError
          lang={lang}
          onRetry={summary.reload}
          what={tri(lang, "os totais", "the totals", "los totales")}
        />
      )}
      {archive.error != null && archive.payload && (
        <LoadError
          lang={lang}
          onRetry={archive.reload}
          what={tri(lang, "este arquivo", "this archive", "este archivo")}
        />
      )}

      {type === "journey" ? (
        <ProfileJourneys username={username} lang={lang} />
      ) : archive.error && !archive.loading && !archive.payload ? (
        <LoadError
          lang={lang}
          onRetry={archive.reload}
          what={tri(lang, "este arquivo", "this archive", "este archivo")}
        />
      ) : archive.loading && !archive.payload ? (
        // The route's own stream placeholder, not a different one, and only on
        // the first load. Switching tabs keeps the last list on screen, dimmed,
        // until the new one arrives.
        <ArchiveStreamSkeleton />
      ) : (
        <div
          className={cn(
            "pending-region",
            // An archive with nothing in it keeps the room of the three
            // cards its placeholder drew (ArchiveStreamSkeleton: 222px each
            // on a phone, 230px from 621px, 14px apart), with the empty box
            // at the top of it. Shorter, it pulled the footer up into the
            // window the moment the archive answered, a layout shift of
            // 0.145 on a phone; an archive with entries, the common case,
            // fills that room anyway.
            empty && "min-h-173.5 content-start sm:min-h-179.5",
          )}
          data-stale={archive.stale || undefined}
        >
          {/* The pages that follow go on in the first page's columns, so
              the first page is drawn by the same stream. One per tab, and
              only once that tab's own first page is here. It keeps the
              entries it loaded and the cursor it reached, so an instance
              that outlived a tab switch appended the old tab's pages to the
              new one and paged on from the old tab's cursor. */}
          {(entries.length > 0 || (!archive.error && !archive.loading)) &&
            (archive.stale ? (
              <ActivityStream
                entries={entries}
                lang={lang}
                viewerId={viewerId}
              />
            ) : (
              <LoadMoreActivity
                key={type}
                initialEntries={entries}
                lang={lang}
                viewerId={viewerId}
                profileId={profileId}
                kind={type === "all" ? undefined : type}
                pageSize={PAGE}
                initialCursor={
                  entries.length ? entries[entries.length - 1].createdAt : null
                }
                hasMore={entries.length === PAGE}
              />
            ))}
        </div>
      )}
    </>
  );
}
