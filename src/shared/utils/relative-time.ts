import type { UiLang } from "@/shared/i18n/ui-text";

const UNITS = [
  [60, "second"],
  [60, "minute"],
  [24, "hour"],
  [7, "day"],
  [4.345, "week"],
  [12, "month"],
  [Number.POSITIVE_INFINITY, "year"],
] as const;

// Under this many seconds either way, the moment is "now". Something created
// a second ago used to read "há 0 segundo": the difference rounded to minus
// zero, and Intl spells -0 with the sign's wording and the singular.
const JUST_NOW_SECONDS = 10;

/** One relative-time policy for every piece of community chronology. */
export function formatRelativeTime(
  value: string | Date,
  lang: UiLang,
  now = Date.now(),
) {
  const seconds = (new Date(value).getTime() - now) / 1000;
  // `numeric: "auto"` only for this one case: it says "agora", "now" and
  // "ahora". Everywhere else the number stays ("há 1 dia", not "ontem"),
  // because callers place the phrase inside sentences of their own.
  if (Math.abs(seconds) < JUST_NOW_SECONDS)
    return new Intl.RelativeTimeFormat(lang, { numeric: "auto" }).format(
      0,
      "second",
    );

  let amount = seconds;
  let unit: Intl.RelativeTimeFormatUnit = "second";
  for (const [limit, nextUnit] of UNITS) {
    unit = nextUnit;
    // Compared after rounding, or 59.6 seconds reads "há 60 segundos" instead
    // of moving on to "há 1 minuto".
    if (Math.abs(Math.round(amount)) < limit) break;
    amount /= limit;
  }

  // `|| 0` folds a rounded minus zero into zero, so no sign leaks through.
  return new Intl.RelativeTimeFormat(lang, { numeric: "always" }).format(
    Math.round(amount) || 0,
    unit,
  );
}
