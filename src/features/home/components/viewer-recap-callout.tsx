"use client";

import Link from "next/link";
import { ArrowRight, Sparkles, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { playtimeHours } from "@/features/play/playtime";
import type { ProfileYear } from "@/features/profile/profile-types";
import { yearFigures } from "@/features/profile/recap-figures";
import { recapSeason } from "@/features/profile/recap-season";
import type { LibrarySnapshot } from "@/features/library/server/library-state";
import { useApi } from "@/shared/hooks/use-api";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** The same summary read the library's note asks for, shared in flight. */
const SUMMARY = "/library/cards";

/** Another tab dismissing the card dismisses it here too. */
function subscribe(changed: () => void) {
  window.addEventListener("storage", changed);
  return () => window.removeEventListener("storage", changed);
}

function storedDismissal(key: string) {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    // Storage refused: the card shows, and dismissing lasts the visit.
    return false;
  }
}

function plural(count: number, one: string, many: string, lang: UiLang) {
  return `${count.toLocaleString(lang)} ${count === 1 ? one : many}`;
}

/**
 * The invitation to the viewer's own year in games, at the top of the home
 * page through December and January (`recapSeason`): the recap page has
 * been there all along, and nothing on the site led to it.
 *
 * Only for a year with something in it, counted as the recap counts it
 * (`yearFigures`), so the numbers here are the page's. Nothing while
 * either read is in flight, as the empty-library note: a card that turns up
 * and vanishes reads as a bug. Dismissed for that year in this browser,
 * which is where it was dismissed.
 */
export function ViewerRecapCallout({
  lang,
  viewerId,
}: {
  lang: UiLang;
  viewerId: string | null;
}) {
  const [{ season, ongoing }] = useState(() => {
    const now = recapSeason();
    return { season: now?.year ?? null, ongoing: now?.ongoing ?? false };
  });
  const key =
    viewerId && season ? `uloggd:recap-dismissed:${viewerId}:${season}` : null;
  // Unknown on the server (null), so its render and the first one here
  // agree on drawing nothing.
  const stored = useSyncExternalStore(
    subscribe,
    () => (key ? storedDismissal(key) : null),
    () => null,
  );
  const [closed, setClosed] = useState(false);
  const dismissed = stored === null ? null : stored || closed;

  const summary = useApi<LibrarySnapshot>(key ? SUMMARY : null);
  const username = summary.payload?.summary.username ?? null;
  const year = useApi<ProfileYear>(
    username && season && dismissed === false
      ? `/profiles/${encodeURIComponent(username)}/year/${season}`
      : null,
  );
  if (!season || !username || dismissed !== false || !year.payload) return null;

  const data = year.payload.data;
  const { playedIds, finishedIds, totalMinutes } = yearFigures(data, season);
  if (playedIds.length === 0 && data.reviews.length === 0) return null;

  const parts = [
    tri(
      lang,
      plural(playedIds.length, "jogo", "jogos", lang),
      plural(playedIds.length, "game", "games", lang),
      plural(playedIds.length, "juego", "juegos", lang),
    ),
    finishedIds.size > 0
      ? tri(
          lang,
          plural(finishedIds.size, "finalizado", "finalizados", lang),
          `${finishedIds.size.toLocaleString(lang)} finished`,
          plural(finishedIds.size, "terminado", "terminados", lang),
        )
      : null,
    totalMinutes > 0 ? playtimeHours(totalMinutes, lang) : null,
  ].filter((part): part is string => part !== null);
  const and = tri(lang, " e ", " and ", " y ");
  const figures =
    parts.length > 1
      ? `${parts.slice(0, -1).join(", ")}${and}${parts[parts.length - 1]}`
      : parts[0];
  const href = `/${lang}/u/${encodeURIComponent(username)}/year/${season}`;

  function dismiss() {
    setClosed(true);
    try {
      if (key) window.localStorage.setItem(key, "1");
    } catch {}
  }

  return (
    <section
      className="relative mx-(--home-gutter) my-7.5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-3 rounded-12 border border-line-strong bg-panel p-4.5 pr-12 max-sm:my-6.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]"
      aria-labelledby="recap-callout"
      data-recap-callout={season}
    >
      <span
        className="grid size-11 place-items-center rounded-full bg-brand-wash text-brand-bright"
        aria-hidden
      >
        <Sparkles size={20} />
      </span>
      <div className="min-w-0">
        <h2
          id="recap-callout"
          className="m-0 text-15 font-[640] tracking-[-0.02em] text-fg"
        >
          {tri(
            lang,
            `Seu ${season} em jogos`,
            `Your ${season} in games`,
            `Tu ${season} en juegos`,
          )}
        </h2>
        <p className="m-0 mt-1 text-12 leading-normal text-dim">
          {ongoing
            ? tri(
                lang,
                `${figures} até agora. A retrospectiva está pronta para compartilhar.`,
                `${figures} so far. Your recap is ready to share.`,
                `${figures} hasta ahora. Tu resumen está listo para compartir.`,
              )
            : tri(
                lang,
                `${figures}. A retrospectiva do ano está pronta para compartilhar.`,
                `${figures}. Your year's recap is ready to share.`,
                `${figures}. El resumen del año está listo para compartir.`,
              )}
        </p>
      </div>
      <Link
        href={href}
        className={buttonClass({
          tone: "primary",
          className: "col-span-2 sm:col-span-1",
        })}
        data-ui
      >
        {tri(lang, "Ver retrospectiva", "See your recap", "Ver resumen")}
        <ArrowRight size={15} aria-hidden />
      </Link>
      <button
        type="button"
        onClick={dismiss}
        className={iconButtonClass({
          size: "sm",
          className: "absolute top-3 right-3",
        })}
        aria-label={uiText(lang).close}
        data-ui
      >
        <X size={16} aria-hidden />
      </button>
    </section>
  );
}
