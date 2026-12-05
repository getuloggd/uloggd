"use client";
import type { SocialEntry } from "@/features/activity/types";

import {
  InfiniteListFooter,
  useInfiniteList,
} from "@/components/shared/infinite-list";
import { ActivityStream } from "./activity-stream";
import { StreamSkeleton } from "./stream-skeleton";
import type { UiLang } from "@/shared/i18n/ui-text";

const entryId = (entry: SocialEntry) => `${entry.kind}-${entry.id}`;

/**
 * A feed's first page and the pages after it, in one stream, so a page that
 * arrives continues the columns the first one drew (stream-columns.ts): each
 * post goes under the shorter column and none of the posts already there
 * moves. Drawn as a second stream under the first, the new posts started
 * under the taller column, below a gap.
 *
 * The next page comes as the reader nears the end (`useInfiniteList`), by the
 * time of the last post, so posts written meanwhile do not push the same
 * posts into the next page; a post that is on both pages anyway (the first
 * one was read again after a removal moved the boundary) is drawn once.
 */
export function LoadMoreActivity({
  initialEntries,
  lang,
  viewerId,
  profileId,
  gameId,
  feed,
  kind,
  section,
  rating,
  spoilers,
  order,
  query,
  pageSize = 30,
  initialCursor,
  hasMore,
}: {
  /** The first page, which the page read. */
  initialEntries: SocialEntry[];
  lang: UiLang;
  viewerId?: string | null;
  profileId?: string;
  gameId?: number;
  feed?: "following";
  kind?: "review" | "diary";
  section?: "reviews";
  rating?: "rated" | "great" | "positive" | "mixed" | "low" | "unrated";
  spoilers?: "all" | "hide" | "only";
  order?: "recent" | "oldest";
  query?: string;
  pageSize?: number;
  initialCursor: string | null;
  hasMore: boolean;
}) {
  const search = new URLSearchParams({ limit: String(pageSize) });
  if (profileId) search.set("profile", profileId);
  if (gameId) search.set("game", String(gameId));
  if (feed) search.set("feed", feed);
  if (kind) search.set("kind", kind);
  else if (section) search.set("section", section);
  if (rating) search.set("rating", rating);
  if (spoilers && spoilers !== "all") search.set("spoilers", spoilers);
  if (order && order !== "recent") search.set("order", order);
  if (query) search.set("q", query);
  const filters = search.toString();

  const list = useInfiniteList<SocialEntry, string>({
    key: `activity?${filters}`,
    first: {
      items: initialEntries,
      next: hasMore && initialCursor ? initialCursor : null,
    },
    idOf: entryId,
    load: async (before, signal) => {
      const asked = new URLSearchParams(filters);
      asked.set("before", before);
      const response = await fetch(`/api/activity?${asked}`, { signal });
      if (!response.ok) throw new Error(String(response.status));
      const { entries } = (await response.json()) as {
        entries: SocialEntry[];
      };
      return {
        items: entries,
        next:
          entries.length < pageSize
            ? null
            : entries[entries.length - 1].createdAt,
      };
    },
  });

  return (
    <>
      <ActivityStream entries={list.items} lang={lang} viewerId={viewerId} />
      <InfiniteListFooter
        list={list}
        lang={lang}
        skeleton={<StreamSkeleton count={2} posts="mixed" />}
      />
    </>
  );
}
