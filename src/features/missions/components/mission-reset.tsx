"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { playtime } from "@/features/play/playtime";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** "4h 12min" to a moment, or "1 min" in the last minute. */
export function untilText(ms: number) {
  return playtime(Math.max(1, Math.ceil(ms / 60_000)));
}

/**
 * How long until the day's missions renew, read in the browser after
 * hydration (the server's clock and the reader's need not agree on the
 * minute), and the page read again once they have.
 */
export function MissionReset({
  lang,
  resetsAt,
}: {
  lang: UiLang;
  resetsAt: string;
}) {
  const router = useRouter();
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    const target = Date.parse(resetsAt);
    let refreshed = false;
    const tick = () => {
      const ms = target - Date.now();
      setLeft(ms);
      if (ms <= 0 && !refreshed) {
        refreshed = true;
        router.refresh();
      }
    };
    const first = window.setTimeout(tick, 0);
    const timer = window.setInterval(tick, 30_000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [resetsAt, router]);

  return (
    <span className="min-h-5 text-12 whitespace-nowrap text-muted">
      {left !== null &&
        left > 0 &&
        tri(
          lang,
          `Renova em ${untilText(left)}`,
          `Renews in ${untilText(left)}`,
          `Se renueva en ${untilText(left)}`,
        )}
    </span>
  );
}
