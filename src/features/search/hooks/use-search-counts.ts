"use client";

import { useEffect, useState } from "react";
import type { SearchScope } from "@/features/search/components/search-scope-tabs";

export type SearchCounts = {
  counts: Partial<Record<SearchScope, number | null>>;
  cap: number;
};

/**
 * How many results each search tab holds for what is typed, for the counts
 * beside the tabs. One request for all of them, after typing settles, with the
 * previous one cancelled; the last answer stays on screen while the next loads
 * so the numbers do not blink out on every keystroke.
 */
export function useSearchCounts(query: string): SearchCounts | null {
  const [answer, setAnswer] = useState<SearchCounts | null>(null);
  const term = query.trim();
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(
        `/api/v1/search/counts${term.length >= 2 ? `?${new URLSearchParams({ q: term })}` : ""}`,
        { signal: controller.signal },
      )
        .then((response) => (response.ok ? response.json() : null))
        .then((body) => {
          if (body?.data)
            setAnswer({ counts: body.data, cap: Number(body.cap) || 1000 });
        })
        .catch(() => {});
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [term]);
  return answer;
}
