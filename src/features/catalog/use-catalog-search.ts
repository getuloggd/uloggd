"use client";

import { useEffect, useState } from "react";
import {
  catalogSearchDetails,
  catalogSearchResults,
} from "./catalog-search-result";
import type { GameResultDetails } from "./game-result-details";
import type { TierlistGame } from "@/features/tierlists/tierlists";

const NO_DETAILS = new Map<number, GameResultDetails>();

/** Answers belong to their query and attempt, including during the debounce. */
export function useCatalogSearch(query: string, enabled = true) {
  const term = query.trim().replace(/\s+/g, " ").slice(0, 80);
  const active = enabled && term.length >= 2;
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{
    term: string;
    attempt: number;
    results: TierlistGame[];
    details: Map<number, GameResultDetails>;
    error: boolean;
  } | null>(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    let listening = true;
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/igdb/search?q=${encodeURIComponent(term)}&scope=games`,
          { signal: controller.signal },
        );
        if (!response.ok) throw new Error("Catalogue search unavailable");
        const payload: unknown = await response.json();
        const results = catalogSearchResults(payload);
        const details = catalogSearchDetails(payload);
        if (listening)
          setAnswer({ term, attempt, results, details, error: false });
      } catch {
        if (listening)
          setAnswer({
            term,
            attempt,
            results: [],
            details: new Map(),
            error: true,
          });
      }
    }, 300);
    return () => {
      listening = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, term, attempt]);

  const current =
    active && answer?.term === term && answer.attempt === attempt
      ? answer
      : null;
  return {
    results: current?.results ?? [],
    /** What tells each result apart, by igdb id (`GameResult`'s `details`). */
    details: current?.details ?? NO_DETAILS,
    loading: active && current === null,
    error: current?.error ?? false,
    reload: () => setAttempt((value) => value + 1),
  };
}
