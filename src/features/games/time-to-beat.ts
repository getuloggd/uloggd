import { barPercent } from "@/features/lists/list-stats";
import { playtime, playtimeHours } from "@/features/play/playtime";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** IGDB's time to beat as the game page has it, in seconds. */
export type TimeToBeat = {
  hastily: number | null;
  normally: number | null;
  completely: number | null;
  count: number;
};

/**
 * uloggd's own time: the median playtime of the people who finished the
 * game, from five public libraries on (public.game_completion_times).
 */
export type CommunityTime = { players: number; minutes: number };

export type TimeToBeatRow = {
  key: "hastily" | "normally" | "completely" | "community";
  seconds: number;
  /** The bar's length, a share of the longest time on the card. */
  percent: number;
};

const KEYS = ["hastily", "normally", "completely"] as const;

/**
 * The rows of the "Tempo para zerar" chart: the times IGDB has, in the
 * order the card names them (Campanha, Com extras, 100%), then uloggd's own
 * median when the site has one, each bar a share of the longest of them, so
 * all are read on one scale. A time that is missing is left out rather than
 * drawn as a dash or a zero bar, and a game with none has no rows: the card
 * says so instead.
 */
export function timeToBeatRows(
  time: TimeToBeat | null,
  community: CommunityTime | null = null,
): TimeToBeatRow[] {
  const known: { key: TimeToBeatRow["key"]; seconds: number }[] = time
    ? KEYS.flatMap((key) => {
        const seconds = time[key];
        return seconds && seconds > 0 ? [{ key, seconds }] : [];
      })
    : [];
  if (community && community.minutes > 0)
    known.push({ key: "community", seconds: community.minutes * 60 });
  const peak = Math.max(1, ...known.map((row) => row.seconds));
  return known.map((row) => ({
    ...row,
    // The site's breakdown bars (`barPercent`): never under 3%, so a short
    // time still shows a bar beside its label.
    percent: barPercent(row.seconds, peak),
  }));
}

/**
 * A time to beat, written out. IGDB's times are averages of what people
 * sent, so from ten hours the minutes are noise and the time is rounded to
 * the hour (`playtimeHours`, "32h"); under that it is the sentence form
 * (`playtime`, "2h 15min"), where a quarter of an hour is a share worth
 * reading.
 */
export function timeToBeatLength(seconds: number, lang: UiLang) {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 600) return playtime(minutes);
  return playtimeHours(Math.round(minutes / 60) * 60, lang);
}

/**
 * Where the times come from, under the chart: how many people sent one when
 * IGDB says, and that they are IGDB's either way (the catalogue's rule: an
 * IGDB figure is shown as IGDB's).
 */
export function timeToBeatSource(count: number, lang: UiLang) {
  if (count > 0) {
    const n = count.toLocaleString(lang);
    return count === 1
      ? tri(
          lang,
          "Com base em 1 registro na IGDB.",
          "Based on 1 IGDB submission.",
          "Basado en 1 registro de IGDB.",
        )
      : tri(
          lang,
          `Com base em ${n} registros na IGDB.`,
          `Based on ${n} IGDB submissions.`,
          `Basado en ${n} registros de IGDB.`,
        );
  }
  return tri(
    lang,
    "Médias informadas pela IGDB.",
    "Averages reported by IGDB.",
    "Promedios informados por IGDB.",
  );
}

/** Where uloggd's own row comes from, under the chart. */
export function communityTimeSource(players: number, lang: UiLang) {
  const n = players.toLocaleString(lang);
  return tri(
    lang,
    `No uloggd: mediana de ${n} pessoas que marcaram como jogado.`,
    `On uloggd: the median of ${n} people who marked it played.`,
    `En uloggd: la mediana de ${n} personas que lo marcaron como jugado.`,
  );
}
