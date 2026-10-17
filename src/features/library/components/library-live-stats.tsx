"use client";

import { useEffect, useMemo, useState } from "react";
import { Gamepad2, Play, Star } from "lucide-react";
import type { LibraryRecord } from "./library-collection";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { WorkspaceHeroStats } from "@/components/shared/workspace-hero";

export function LibraryLiveStats({
  records,
  lang,
}: {
  records: LibraryRecord[];
  lang: UiLang;
}) {
  const [liveRecords, setLiveRecords] = useState(records);
  // Replaced when a longer list arrives from above: the library loads a page at
  // a time, and counts seeded once would stop at the first page.
  const [seenRecords, setSeenRecords] = useState(records);
  if (seenRecords !== records) {
    setSeenRecords(records);
    setLiveRecords(records);
  }
  const t = uiText(lang);

  useEffect(() => {
    function sync(event: Event) {
      const detail = (
        event as CustomEvent<{
          gameId: number;
          state: Partial<LibraryRecord> | null;
          removed?: boolean;
        }>
      ).detail;
      setLiveRecords((current) =>
        detail.removed
          ? current.filter((record) => record.igdb_id !== detail.gameId)
          : current.map((record) =>
              record.igdb_id === detail.gameId && detail.state
                ? { ...record, ...detail.state }
                : record,
            ),
      );
    }
    window.addEventListener("uloggd:game-state", sync);
    return () => window.removeEventListener("uloggd:game-state", sync);
  }, []);

  const stats = useMemo(
    () => ({
      games: liveRecords.length,
      playing: liveRecords.filter((record) => record.playing).length,
      rated: liveRecords.filter((record) => record.quick_rating !== null)
        .length,
    }),
    [liveRecords],
  );

  // The hero's counters; `library-hero-stats` is the specs' hook.
  return (
    <WorkspaceHeroStats
      className="library-hero-stats"
      live
      stats={[
        { icon: <Gamepad2 size={14} />, label: t.games, value: stats.games },
        { icon: <Play size={14} />, label: t.playing, value: stats.playing },
        { icon: <Star size={14} />, label: t.rated, value: stats.rated },
      ]}
    />
  );
}
