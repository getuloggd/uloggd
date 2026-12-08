/** Brazil has kept São Paulo at UTC-3 all year since daylight saving ended in 2019. */
const SAO_PAULO_OFFSET_MS = 3 * 60 * 60 * 1000;

/**
 * Which year's recap the site invites people to, if any: the year that is
 * ending through December (`ongoing`, so the words can say "so far") and,
 * through January, the year that just ended. Counted in São Paulo, the
 * site's day, so the invitation does not turn up or go away three hours
 * apart from the calendar its readers live by.
 */
export function recapSeason(
  now: Date = new Date(),
): { year: number; ongoing: boolean } | null {
  const local = new Date(now.getTime() - SAO_PAULO_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth() + 1;
  if (month === 12) return { year, ongoing: true };
  if (month === 1) return { year: year - 1, ongoing: false };
  return null;
}
