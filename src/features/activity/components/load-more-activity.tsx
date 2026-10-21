"use client";
import type { SocialEntry } from "@/features/activity/types";

import { LoaderCircle, Plus } from "lucide-react";
import { useState } from "react";
import { ActivityStream } from "./activity-stream";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A feed's first page and the pages "Carregar mais" brings after it, in one
 * stream, so a page that arrives continues the columns the first one drew
 * (stream-columns.ts): each post goes under the shorter column and none of
 * the posts already there moves. Drawn as a second stream under the first,
 * the new posts started under the taller column, below a gap.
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
  const t = uiText(lang);
  const [extra, setExtra] = useState<SocialEntry[]>([]);
  const [cursor, setCursor] = useState(initialCursor);
  const [done, setDone] = useState(!hasMore || !initialCursor);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function loadMore() {
    if (pending || done || !cursor) return;
    setPending(true);
    setError(false);
    const search = new URLSearchParams({
      before: cursor,
      limit: String(pageSize),
    });
    if (profileId) search.set("profile", profileId);
    if (gameId) search.set("game", String(gameId));
    if (feed) search.set("feed", feed);
    if (kind) search.set("kind", kind);
    else if (section) search.set("section", section);
    if (rating) search.set("rating", rating);
    if (spoilers && spoilers !== "all") search.set("spoilers", spoilers);
    if (order && order !== "recent") search.set("order", order);
    if (query) search.set("q", query);
    try {
      const response = await fetch(`/api/activity?${search}`);
      if (!response.ok) throw new Error(String(response.status));
      const { entries } = (await response.json()) as {
        entries: SocialEntry[];
      };
      if (entries.length < pageSize) setDone(true);
      if (entries.length) {
        setCursor(entries[entries.length - 1].createdAt);
        setExtra((current) => [...current, ...entries]);
      }
    } catch {
      setError(true);
    }
    setPending(false);
  }

  // A post can be on both pages when the first one was read again after a
  // removal moved the boundary; it is drawn once.
  const shown = new Set(
    initialEntries.map((entry) => `${entry.kind}-${entry.id}`),
  );
  const entries = [
    ...initialEntries,
    ...extra.filter((entry) => !shown.has(`${entry.kind}-${entry.id}`)),
  ];
  return (
    <>
      <ActivityStream entries={entries} lang={lang} viewerId={viewerId} />
      {!done && (
        <div className="load-more-row">
          <button type="button" onClick={loadMore} disabled={pending}>
            {pending ? (
              <LoaderCircle className="spin" size={15} aria-hidden />
            ) : (
              <Plus size={15} aria-hidden />
            )}
            {pending ? t.loading : t.loadMore}
          </button>
          {error && <span role="alert">{t.couldNotLoad}</span>}
        </div>
      )}
    </>
  );
}
