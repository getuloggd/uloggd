"use client";

import { RelativeTime } from "@/components/shared/relative-time";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { timelineLabel, timelineSuffix } from "./arcade-labels";

/** A line of an app's timeline, as the owner view and the staff readers send it. */
export type TimelineEvent = {
  kind: string;
  at: string;
  release_id: string | null;
  /** Staff only: who did it, by handle. Owners never see a reviewer. */
  actor?: string | null;
  /**
   * Staff only: what the line recorded, such as why a re-review was
   * scheduled (`source`). Read for the few words it adds, never shown raw.
   */
  metadata?: Record<string, unknown> | null;
};

/**
 * What happened to a game, newest first: enabled, submitted, live, hidden,
 * suspended. The developer reads it without names (a reviewer stays
 * anonymous to them, `arcade.md` 10.2); staff read who did what.
 */
export function ArcadeTimeline({
  events,
  lang,
  releaseNumbers,
  staff = false,
  limit = 30,
}: {
  events: readonly TimelineEvent[];
  lang: UiLang;
  /** Release numbers by id, to say which release a line was about. */
  releaseNumbers?: ReadonlyMap<string, number>;
  staff?: boolean;
  limit?: number;
}) {
  if (!events.length)
    return (
      <p className="m-0 text-12 text-muted">
        {tri(lang, "Nada ainda.", "Nothing yet.", "Nada aún.")}
      </p>
    );
  const shown = [...events]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit);
  return (
    <ol className="m-0 grid min-w-0 list-none gap-0 p-0">
      {shown.map((event, index) => {
        const number = event.release_id
          ? releaseNumbers?.get(event.release_id)
          : undefined;
        // A re-review the weekly run scheduled has no actor; what it says
        // instead is whether it was drawn or due for the quarter.
        const suffix = staff
          ? timelineSuffix(event.kind, event.metadata, lang)
          : null;
        return (
          <li
            key={`${event.kind}-${event.at}-${index}`}
            className="relative grid min-w-0 grid-cols-[14px_minmax(0,1fr)] gap-x-2.5 pb-3 last:pb-0"
          >
            <span className="relative flex justify-center" aria-hidden>
              <span className="mt-1.5 size-2 rounded-full bg-line-strong" />
              {index < shown.length - 1 && (
                <span className="absolute top-4 bottom-[-0.25rem] w-px bg-line" />
              )}
            </span>
            <span className="grid min-w-0 gap-0.5">
              <span className="text-13 text-fg">
                {timelineLabel(event.kind, lang)}
                {suffix && <span className="text-muted"> · {suffix}</span>}
                {typeof number === "number" && (
                  <span className="text-muted">
                    {tri(
                      lang,
                      ` · lançamento ${number}`,
                      ` · release ${number}`,
                      ` · lanzamiento ${number}`,
                    )}
                  </span>
                )}
              </span>
              <span className="flex min-w-0 flex-wrap gap-x-1.5 text-11 text-muted">
                <RelativeTime value={event.at} lang={lang} />
                {staff && event.actor && <span>· @{event.actor}</span>}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
