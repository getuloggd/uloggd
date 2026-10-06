"use client";

import { useEffect, useState } from "react";
import type { SearchScope } from "@/features/search/components/search-scope-tabs";

export type SearchCounts = {
  counts: Partial<Record<SearchScope, number | null>>;
  cap: number;
};

// Kept for the whole visit, not per mounted tab. Each search tab is its own
// page, so switching tabs mounts the workspace afresh: held in component state
// the counts vanished and were asked for again on every switch, for the same
// words. The endpoint caches for a minute; so does this.
const FRESH_MS = 60_000;
const answers = new Map<string, SearchCounts>();

// Each answer removes itself when it is a minute old, so render only asks
// whether one is here, never what time it is.
function cached(term: string) {
  return answers.get(term) ?? null;
}

function remember(term: string, value: SearchCounts) {
  answers.set(term, value);
  window.setTimeout(() => {
    if (answers.get(term) === value) answers.delete(term);
  }, FRESH_MS);
}

/**
 * How many results each search tab holds for what is typed, for the counts
 * beside the tabs. One request for all of them, after typing settles, with the
 * previous one cancelled; the last answer stays on screen while the next loads
 * so the numbers do not blink out on every keystroke, and words already asked
 * about are answered at once, without a request, on any tab.
 */
export function useSearchCounts(query: string): SearchCounts | null {
  const term = query.trim().toLocaleLowerCase();
  const key = term.length >= 2 ? term : "";
  const [answer, setAnswer] = useState<SearchCounts | null>(() => cached(key));
  const hit = cached(key);
  useEffect(() => {
    if (cached(key)) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      fetch(
        `/api/v1/search/counts${key ? `?${new URLSearchParams({ q: key })}` : ""}`,
        { signal: controller.signal },
      )
        .then((response) => (response.ok ? response.json() : null))
        .then((body) => {
          if (!body?.data) return;
          const value = { counts: body.data, cap: Number(body.cap) || 1000 };
          remember(key, value);
          setAnswer(value);
        })
        .catch(() => {});
    }, 300);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [key]);
  return hit ?? answer;
}
