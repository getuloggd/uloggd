"use client";

import { useSyncExternalStore } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { calendarDate, localDate } from "@/shared/utils/dates";

const subscribe = () => () => {};

/**
 * "Revisado pelo uloggd em 13 de outubro de 2026", under what the game may
 * ask for.
 *
 * A review is a moment, so its day is the reader's: approved at 21:10 in São
 * Paulo is the 13th there and already the 14th in UTC. Only the browser knows
 * the reader's zone, so the server's HTML carries the UTC day and the browser
 * writes its own in once it has hydrated.
 */
export function StoreReviewed({
  value,
  lang,
}: {
  value: string;
  lang: UiLang;
}) {
  const day = useSyncExternalStore(
    subscribe,
    () => localDate(value, lang, "long"),
    () => calendarDate(value, lang, "long"),
  );
  return (
    <p className="m-0 text-11 text-muted">
      {tri(
        lang,
        `Revisado pelo uloggd em ${day}.`,
        `Reviewed by uloggd on ${day}.`,
        `Revisado por uloggd el ${day}.`,
      )}
    </p>
  );
}
