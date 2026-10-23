import assert from "node:assert/strict";
import test from "node:test";
import {
  AXIS_PHONE,
  AXIS_WIDE,
  averageLabel,
  niceStep,
  releaseChart,
  releases,
  slotCentre,
  valueScale,
  yearTicks,
  type ReleaseYear,
} from "@/features/catalog/company-timeline.ts";

/**
 * A company's releases per year (`releaseChart`): the facts over the chart,
 * its value axis and the labels under its bars. The 2026-10-21 look at the
 * company page found "1988" and "1990" printed over each other on a phone,
 * year labels up to 195px from their bars on a wide screen, and no scale to
 * read a bar against; these hold the fixes.
 */

const span = (first: number, last: number, count = 1): ReleaseYear[] =>
  Array.from({ length: last - first + 1 }, (_, index) => ({
    year: first + index,
    count,
  }));

test("a round step, never under one release", () => {
  assert.equal(niceStep(0.3), 1);
  assert.equal(niceStep(1), 1);
  assert.equal(niceStep(1.4), 2);
  assert.equal(niceStep(4.7), 5);
  assert.equal(niceStep(6), 10);
  assert.equal(niceStep(33), 50);
  assert.equal(niceStep(120), 200);
});

test("the value axis tops the busiest year with at most three lines above zero", () => {
  assert.deepEqual(valueScale(1), { max: 1, ticks: [1] });
  assert.deepEqual(valueScale(3), { max: 3, ticks: [1, 2, 3] });
  assert.deepEqual(valueScale(14), { max: 15, ticks: [5, 10, 15] });
  assert.deepEqual(valueScale(100), { max: 100, ticks: [50, 100] });
  for (let peak = 1; peak <= 400; peak += 1) {
    const { max, ticks } = valueScale(peak);
    assert.ok(max >= peak, `peak ${peak} fits under the top`);
    assert.ok(ticks.length >= 1 && ticks.length <= 3, `peak ${peak}`);
    assert.equal(ticks[ticks.length - 1], max);
  }
});

test("year labels never touch, always name both ends and sit on round years", () => {
  const minimum = 32;
  for (const width of [AXIS_PHONE, AXIS_WIDE, 800, 1200]) {
    for (const [first, last] of [
      [1988, 2026],
      [1999, 2000],
      [2022, 2024],
      [1971, 2025],
      [1950, 2026],
      [2009, 2021],
      [1966, 2025],
    ]) {
      const years = yearTicks(first, last, width);
      const perYear = width / (last - first + 1);
      assert.equal(years[0], first, `${first}-${last} at ${width}px`);
      assert.equal(years[years.length - 1], last);
      for (let index = 1; index < years.length; index += 1) {
        const gap = (years[index] - years[index - 1]) * perYear;
        assert.ok(
          gap >= minimum,
          `${years[index - 1]} and ${years[index]} are ${gap.toFixed(1)}px apart at ${width}px`,
        );
      }
      const inner = years.slice(1, -1);
      const step = inner.length > 1 ? inner[1] - inner[0] : 1;
      for (const year of inner) assert.equal(year % step, 0);
    }
  }
});

test("1988 to 2026 reads as a period on a phone instead of '19988880'", () => {
  assert.deepEqual(
    yearTicks(1988, 2026, AXIS_PHONE),
    [1988, 2000, 2010, 2020, 2026],
  );
  assert.deepEqual(
    yearTicks(1988, 2026, AXIS_WIDE),
    [1988, 1995, 2000, 2005, 2010, 2015, 2020, 2026],
  );
  // Three years: each has its label, the busiest one included.
  assert.deepEqual(yearTicks(2022, 2024, AXIS_PHONE), [2022, 2023, 2024]);
});

test("the busiest year is always named, and no label touches it", () => {
  const minimum = 32;
  for (const width of [AXIS_PHONE, AXIS_WIDE, 800]) {
    for (const [first, last] of [
      [1988, 2026],
      [1999, 2000],
      [2015, 2027],
      [2015, 2022],
      [1971, 2025],
      [1950, 2026],
    ]) {
      const perYear = width / (last - first + 1);
      for (let peak = first; peak <= last; peak += 1) {
        const where = `${first}-${last}, busiest ${peak}, at ${width}px`;
        const years = yearTicks(first, last, width, peak);
        assert.ok(years.includes(peak), where);
        for (let index = 1; index < years.length; index += 1) {
          const gap = (years[index] - years[index - 1]) * perYear;
          assert.ok(gap >= minimum, `${where}: ${years.join(", ")}`);
        }
        // An end goes only where the busiest year has taken its room.
        for (const end of [first, last]) {
          if (!years.includes(end))
            assert.ok(Math.abs(end - peak) * perYear < minimum, where);
        }
      }
    }
  }
});

test("2015 to 2027 names 2025, its tallest bar, at every width", () => {
  // The fixture company's history (`igdb-e2e.ts`): the ends and the even
  // years left 2025 and its "6" with no year under them.
  assert.deepEqual(
    yearTicks(2015, 2027, AXIS_WIDE, 2025),
    [2015, 2016, 2018, 2020, 2022, 2024, 2025, 2026, 2027],
  );
  assert.deepEqual(
    yearTicks(2015, 2027, AXIS_PHONE, 2025),
    [2015, 2020, 2025, 2027],
  );
  // Beside the last year on a phone, the busiest takes the end's room.
  assert.deepEqual(
    yearTicks(1988, 2026, AXIS_PHONE, 2025),
    [1988, 2000, 2010, 2025],
  );
  const chart = releaseChart([
    ...span(2015, 2024, 5),
    { year: 2025, count: 6 },
    { year: 2026, count: 4 },
    { year: 2027, count: 1 },
  ])!;
  assert.deepEqual(chart.busiest, { year: 2025, count: 6 });
  const busiest = chart.axis.find((tick) => tick.year === 2025);
  assert.deepEqual(busiest, { year: 2025, index: 10, wide: true, phone: true });
});

test("a label sits under the middle of its own bar", () => {
  assert.equal(slotCentre(0, 3), "16.6667%");
  assert.equal(slotCentre(1, 3), "50.0000%");
  assert.equal(slotCentre(38, 39), "98.7179%");
});

test("the chart fills the gaps, finds the busiest year and decade, and says which labels each width draws", () => {
  assert.equal(releaseChart([]), null);
  assert.equal(releaseChart([{ year: 2020, count: 4 }]), null);
  const chart = releaseChart([
    { year: 2024, count: 2 },
    { year: 2019, count: 6 },
    { year: 2021, count: 6 },
    { year: 2008, count: 1 },
  ])!;
  assert.equal(chart.first, 2008);
  assert.equal(chart.last, 2024);
  assert.equal(chart.span, 17);
  assert.equal(chart.years.length, 17);
  assert.equal(chart.years.find((entry) => entry.year === 2012)?.count, 0);
  assert.equal(chart.total, 15);
  assert.deepEqual(chart.busiest, { year: 2019, count: 6 });
  assert.deepEqual(chart.decade, { start: 2020, count: 8 });
  assert.deepEqual(chart.scale, { max: 6, ticks: [2, 4, 6] });
  assert.equal(chart.labelAll, false);
  for (const tick of chart.axis) {
    assert.equal(tick.index, tick.year - chart.first);
    assert.ok(tick.wide || tick.phone);
  }
  assert.ok(chart.axis.some((tick) => tick.year === 2008 && tick.phone));
  assert.ok(chart.axis.some((tick) => tick.year === 2024 && tick.wide));
  assert.equal(releaseChart(span(2022, 2024))!.labelAll, true);
});

test("counts and averages are written the reader's way", () => {
  assert.equal(releases(1, "pt-BR"), "1 lançamento");
  assert.equal(releases(1234, "pt-BR"), "1.234 lançamentos");
  assert.equal(releases(2, "en"), "2 releases");
  assert.equal(releases(1, "es"), "1 lanzamiento");
  assert.equal(averageLabel(5.79, "pt-BR"), "5,8");
  assert.equal(averageLabel(2, "en"), "2.0");
});
