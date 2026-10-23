import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A company's releases per year, worked out for its page: the facts over the
 * chart, the chart's value axis and its year labels. Pure, so the server
 * page, the chart (a client component, for its keyboard) and the unit tests
 * read the same numbers.
 */

export type ReleaseYear = { year: number; count: number };

/** A label on the year axis, and the widths it is drawn at. */
export type YearTick = {
  year: number;
  /** Its bar's place among the years, oldest first. */
  index: number;
  /** Drawn from 621px. */
  wide: boolean;
  /** Drawn on a phone. */
  phone: boolean;
};

export type ReleaseChart = {
  first: number;
  last: number;
  /** Years from the first release to the last, the empty ones included. */
  span: number;
  total: number;
  average: number;
  /** Every year of the span, a year with nothing in it at 0. */
  years: ReleaseYear[];
  busiest: ReleaseYear;
  decade: { start: number; count: number };
  /** The value axis: its top, and the gridlines above zero. */
  scale: { max: number; ticks: number[] };
  axis: YearTick[];
  /** A short history labels every bar with its count; a long one the busiest. */
  labelAll: boolean;
};

/**
 * "1 lançamentos" was on the page in three places at once: every card that
 * counted releases spelled the plural into its own template. One word for
 * one, the plural for the rest, the number in the reader's own digits.
 */
export function releases(count: number, lang: UiLang) {
  return `${count.toLocaleString(lang)} ${releaseNoun(count, lang)}`;
}

/** The word alone, for a count drawn apart from it. */
export function releaseNoun(count: number, lang: UiLang) {
  return count === 1
    ? tri(lang, "lançamento", "release", "lanzamiento")
    : tri(lang, "lançamentos", "releases", "lanzamientos");
}

export function yearSpan(count: number, lang: UiLang) {
  return tri(
    lang,
    `${count} ${count === 1 ? "ano" : "anos"}`,
    `${count} ${count === 1 ? "year" : "years"}`,
    `${count} ${count === 1 ? "año" : "años"}`,
  );
}

/** What a bar says to a screen reader and in its tooltip. */
export function yearLabel(year: number, count: number, lang: UiLang) {
  return `${year}: ${releases(count, lang)}`;
}

/** The average a year, with one decimal in the reader's own separator. */
export function averageLabel(average: number, lang: UiLang) {
  return average.toLocaleString(lang, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
}

/** 1, 2 or 5 times a power of ten, at least `raw`; never under one release. */
export function niceStep(raw: number) {
  if (raw <= 1) return 1;
  const power = 10 ** Math.floor(Math.log10(raw));
  for (const multiple of [1, 2, 5]) {
    if (multiple * power >= raw) return multiple * power;
  }
  return 10 * power;
}

/**
 * The value axis: at most three gridlines above zero, a round step apart,
 * the top one at or over the busiest year, so every bar is drawn to the
 * same scale and can be read against a line rather than only against its
 * neighbours.
 */
export function valueScale(peak: number) {
  const step = niceStep(peak / 3);
  const max = Math.max(step, Math.ceil(peak / step) * step);
  const ticks: number[] = [];
  for (let value = step; value <= max; value += step) ticks.push(value);
  return { max, ticks };
}

/**
 * The widths the year labels are worked out for, in pixels of the bars'
 * track: about the narrowest the track gets from 621px (480) and on a 320px
 * phone (240). Wider tracks get the same labels with more room between them.
 */
export const AXIS_WIDE = 480;
export const AXIS_PHONE = 240;
/**
 * Pixels between the centres of two round-year labels, and the least an end
 * may come to its neighbour. Four 10px digits are about 24px wide.
 */
const LABEL_GAP = 40;
const END_GAP = 32;
const STEPS = [1, 2, 5, 10, 20, 25, 50, 100];

/**
 * The years labelled under the bars, for a track `width` pixels wide: the
 * first and the last, the busiest (`peak`), and the round years between them
 * a step apart that leaves room for each. A round year too close to one of
 * those gives way to it. Each label sits under the middle of its own bar
 * (`slotCentre`).
 *
 * The busiest bar carries its count, so it carries its year too: 2015 to
 * 2027 printed the ends and the even years, and the tallest bar, 2025 with
 * its "6", stood over nothing. An end too close to it is the one that gives
 * way, a bar or two from a label that still says where the bars stop, as the
 * figures over the chart do ("de 2015 a 2027").
 *
 * The old axis printed every decade and both ends with no spacing at all,
 * so 1988 and 1990 printed over each other as "19988880", and placed them
 * by `index / (n - 1)` while the bars were centred at `(i + 0.5) / n`, up to
 * 195px from the bar they named on a wide screen.
 */
export function yearTicks(
  first: number,
  last: number,
  width: number,
  peak?: number,
) {
  const span = last - first + 1;
  const perYear = width / span;
  const step =
    STEPS.find((candidate) => candidate * perYear >= LABEL_GAP) ??
    Math.ceil(LABEL_GAP / perYear / 100) * 100;
  const closest = END_GAP / perYear;
  const near = (one: number, other: number) => Math.abs(one - other) < closest;
  const busiest =
    peak !== undefined && peak >= first && peak <= last ? peak : null;
  const ends = (first === last ? [first] : [first, last]).filter(
    (end) => busiest === null || end === busiest || !near(end, busiest),
  );
  const fixed =
    busiest === null || ends.includes(busiest) ? ends : [...ends, busiest];
  const round: number[] = [];
  for (let year = Math.ceil(first / step) * step; year <= last; year += step) {
    if (fixed.includes(year)) continue;
    if (fixed.some((one) => near(year, one))) continue;
    round.push(year);
  }
  return [...fixed, ...round].sort((a, b) => a - b);
}

/** Where the middle of a bar is along the track, as a CSS length. */
export function slotCentre(index: number, span: number) {
  return `${(((index + 0.5) / span) * 100).toFixed(4)}%`;
}

/**
 * Everything the chart and its facts draw, from the years the catalogue
 * counted (`getCompanyCatalogue`). Null under two dated years, where a chart
 * would say nothing a sentence could not.
 */
export function releaseChart(timeline: ReleaseYear[]): ReleaseChart | null {
  const dated = timeline
    .filter((entry) => entry.count > 0)
    .sort((a, b) => a.year - b.year);
  if (dated.length < 2) return null;
  const first = dated[0].year;
  const last = dated[dated.length - 1].year;
  const span = last - first + 1;
  const counts = new Map(dated.map((entry) => [entry.year, entry.count]));
  // Empty years are drawn as gaps rather than skipped, otherwise a decade of
  // silence would look like a decade of work.
  const years = Array.from({ length: span }, (_, index) => ({
    year: first + index,
    count: counts.get(first + index) ?? 0,
  }));
  const total = dated.reduce((sum, entry) => sum + entry.count, 0);
  // The first of the busiest, oldest first, as the facts have always said.
  const busiest = dated.reduce((best, entry) =>
    entry.count > best.count ? entry : best,
  );
  const perDecade = new Map<number, number>();
  for (const entry of dated) {
    const decade = Math.floor(entry.year / 10) * 10;
    perDecade.set(decade, (perDecade.get(decade) ?? 0) + entry.count);
  }
  const [start, count] = [...perDecade.entries()].reduce((best, one) =>
    one[1] > best[1] ? one : best,
  );
  const wide = new Set(yearTicks(first, last, AXIS_WIDE, busiest.year));
  const phone = new Set(yearTicks(first, last, AXIS_PHONE, busiest.year));
  const axis = [...new Set([...wide, ...phone])]
    .sort((a, b) => a - b)
    .map((year) => ({
      year,
      index: year - first,
      wide: wide.has(year),
      phone: phone.has(year),
    }));
  return {
    first,
    last,
    span,
    total,
    average: total / span,
    years,
    busiest,
    decade: { start, count },
    scale: valueScale(busiest.count),
    axis,
    labelAll: span <= 8,
  };
}
