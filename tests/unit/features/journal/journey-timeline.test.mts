import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  distinctPlayedDays,
  foldQuietDays,
  groupJourney,
  journeyGap,
  journeyGapLabel,
  journeyIndex,
  journeyPeriodLabel,
  journeySpan,
  sessionMomentTotal,
  type JourneyDay,
} from "@/features/journal/journey-timeline.ts";
import { JourneyBody } from "@/features/journal/components/journey-page.tsx";
import {
  journeyRailTitleClass,
  journeyStatusPillClass,
} from "@/features/journal/journey-page-classes.ts";

/**
 * A journey's page, worked out before it is drawn.
 *
 * The owner's screenshot (2026-10-20) was a run of forty grey cards that
 * each said only a date, the first of them a day in 1975 under a period
 * that began in 2021, beside a column of forty rows of that one date. The
 * 1975 was the member's own data (sixteen sessions logged on that day,
 * which nothing forbids), the period was the run's declared start rather
 * than its sessions, and "Sessões 40" was the size of one page, not the
 * run. These hold the rules that replaced that page.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const EM_DASH = String.fromCharCode(0x2014);

type Row = {
  played_on: string;
  ended_on: string | null;
  minutes: number | null;
};
const row = (played_on: string, extra: Partial<Row> = {}): Row => ({
  played_on,
  ended_on: null,
  minutes: null,
  ...extra,
});
const addDays = (day: string, n: number) =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

/**
 * A journey of the screenshot's shape: sixteen sessions on one day of 1975,
 * sixty-one days in a row in 2021 (two whole months), one in 2026. The
 * dates, the time and the ids are made up; the member's own are not
 * copied here.
 */
function screenshotJourney() {
  const rows: Row[] = [row("1975-05-14", { minutes: 1290 })];
  for (let i = 1; i < 16; i += 1) rows.push(row("1975-05-14"));
  for (let i = 0; i < 61; i += 1) rows.push(row(addDays("2021-05-01", i)));
  rows.push(row("2026-08-17"));
  return rows;
}

test("a day played is counted once, and a range counts every day it covers", () => {
  assert.equal(
    distinctPlayedDays([
      row("2026-01-01"),
      row("2026-01-01"),
      row("2026-01-03", { ended_on: "2026-01-05" }),
    ]),
    4,
  );
  assert.equal(distinctPlayedDays(screenshotJourney()), 63);
  assert.equal(distinctPlayedDays([]), 0);
});

test("the period is the span the sessions cover, told for one tile", () => {
  const span = journeySpan(screenshotJourney());
  assert.deepEqual(span, { from: "1975-05-14", to: "2026-08-17" });
  // Over several years, by its months; the dates keep their spaces whole
  // so the tile breaks after the dash and never inside a date.
  assert.equal(
    journeyPeriodLabel(span!, "pt-BR").replace(/ /g, " "),
    "mai. de 1975 – ago. de 2026",
  );
  assert.equal(
    journeyPeriodLabel(span!, "en").replace(/ /g, " "),
    "May 1975 – Aug 2026",
  );
  assert.equal(
    journeyPeriodLabel(span!, "es").replace(/ /g, " "),
    "may 1975 – ago 2026",
  );
  // Inside a year, the year once; one day, that day.
  assert.equal(
    journeyPeriodLabel(
      { from: "2024-08-21", to: "2024-08-28" },
      "pt-BR",
    ).replace(/ /g, " "),
    "21 de ago. – 28 de ago. de 2024",
  );
  assert.equal(
    journeyPeriodLabel({ from: "2026-10-18", to: "2026-10-18" }, "en"),
    "Oct 18, 2026",
  );
  // A range's end is the last day reached, not the last session's start.
  assert.deepEqual(
    journeySpan([
      row("2026-01-01", { ended_on: "2026-01-09" }),
      row("2026-01-04"),
    ]),
    { from: "2026-01-01", to: "2026-01-09" },
  );
  assert.equal(journeySpan([]), null);
  for (const lang of ["pt-BR", "en", "es"] as const)
    assert.ok(!journeyPeriodLabel(span!, lang).includes(EM_DASH));
});

test("a pause is told from a week on, in the unit it reads best in", () => {
  assert.equal(journeyGap("2026-01-01", "2026-01-07"), null);
  assert.deepEqual(journeyGap("2026-01-01", "2026-01-08"), {
    unit: "day",
    count: 7,
  });
  assert.deepEqual(journeyGap("2026-01-01", "2026-01-22"), {
    unit: "week",
    count: 3,
  });
  assert.deepEqual(journeyGap("2025-12-20", "2026-02-14"), {
    unit: "month",
    count: 2,
  });
  assert.deepEqual(journeyGap("1975-05-14", "2021-05-01"), {
    unit: "year",
    count: 46,
  });
  assert.equal(
    journeyGapLabel({ unit: "year", count: 46 }, "pt-BR"),
    "46 anos depois",
  );
  assert.equal(
    journeyGapLabel({ unit: "month", count: 1 }, "pt-BR"),
    "1 mês depois",
  );
  assert.equal(
    journeyGapLabel({ unit: "week", count: 2 }, "en"),
    "2 weeks later",
  );
  assert.equal(
    journeyGapLabel({ unit: "day", count: 9 }, "es"),
    "9 días después",
  );
});

test("a page is grouped by month, then by day, each said once", () => {
  const page = screenshotJourney().slice(0, 40);
  const months = groupJourney(page);
  assert.deepEqual(
    months.map((month) => [month.key, month.days.length]),
    [
      ["1975-05", 1],
      ["2021-05", 24],
    ],
  );
  assert.equal(months[0].days[0].sessions.length, 16);
  assert.equal(months[0].days[0].gap, null);
  assert.deepEqual(months[1].days[0].gap, { unit: "year", count: 46 });
  assert.equal(months[1].days[1].gap, null);
  // Page two's first day still hears about the pause before it.
  const all = screenshotJourney();
  const second = groupJourney(all.slice(40, 80), all[39]);
  assert.equal(second[0].days[0].gap, null);
  assert.deepEqual(second.at(-1)!.days[0].gap, { unit: "year", count: 5 });
});

test("the index lists the months played, with counts, time and their page", () => {
  const index = journeyIndex(screenshotJourney());
  assert.deepEqual(
    index.map((year) => [year.year, year.count, year.minutes]),
    [
      [1975, 16, 1290],
      [2021, 61, 0],
      [2026, 1, 0],
    ],
  );
  assert.deepEqual(
    index.flatMap((year) =>
      year.months.map((month) => [month.key, month.count, month.page]),
    ),
    [
      ["1975-05", 16, 1],
      ["2021-05", 31, 1],
      ["2021-06", 30, 2],
      ["2026-08", 1, 2],
    ],
  );
});

test("three quiet days side by side fold into one stretch, a long pause ends it", () => {
  const day = (
    date: string,
    quiet: boolean,
    gap: JourneyDay<Row>["gap"] = null,
  ): JourneyDay<Row & { quiet: boolean }> => ({
    day: date,
    sessions: [{ ...row(date), quiet }],
    gap,
  });
  const items = foldQuietDays(
    [
      day("2021-03-01", true),
      day("2021-03-02", true),
      day("2021-03-03", true),
      day("2021-03-05", false),
      day("2021-03-06", true),
      day("2021-03-07", true),
      day("2021-03-20", true, { unit: "day", count: 13 }),
      day("2021-03-21", true),
      day("2021-03-23", true),
    ],
    (session) => session.quiet,
  );
  assert.deepEqual(
    items.map((item) =>
      item.kind === "day"
        ? item.day.day
        : `${item.days.length}${item.consecutive ? " in a row" : ""}`,
    ),
    ["3 in a row", "2021-03-05", "2021-03-06", "2021-03-07", "3"],
  );
});

test("the path of the screenshot's journey is two months, a fold and a stretch", () => {
  const all = screenshotJourney().map((one, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    public_id: `Session${String(index).padStart(3, "0")}`,
    profile_id: "p1",
    igdb_id: 1,
    game_slug: "e2e-game-1",
    played_on: one.played_on,
    ended_on: null,
    started_at: null,
    minutes: one.minutes,
    note: null,
    marks_start: false,
    marks_finish: false,
    contains_spoilers: false,
    sensitive: false,
    visibility: "PUBLIC" as const,
    comments_scope: "EVERYONE" as const,
    created_at: "2026-08-17T19:32:10Z",
    updated_at: "2026-08-17T19:32:10Z",
    journey_id: "j1",
    journeys: null,
    profiles: {} as never,
  }));
  const html = renderToStaticMarkup(
    createElement(JourneyBody, {
      journey: {
        id: "j1",
        public_id: "TestJrny22",
        game_slug: "e2e-game-1",
      } as never,
      sessions: {
        data: all.slice(0, 40),
        summary: all.map((one) => ({
          played_on: one.played_on,
          ended_on: one.ended_on,
          minutes: one.minutes,
          visibility: one.visibility,
          updated_at: one.updated_at,
        })),
        reviews: [],
        images: {},
        moments: {},
        reactions: Object.fromEntries(
          all.map((one) => [
            one.id,
            { like_count: 0, liked_by_viewer: false, comment_count: 0 },
          ]),
        ),
      },
      shots: [],
      page: 1,
      viewerId: null,
      isOwner: false,
      ownerEntry: () => null,
      gameName: "E2E Game 01",
      lang: "pt-BR",
    }),
  );
  // Each month once, with the whole journey's count for it.
  assert.equal(html.match(/data-journey-month="/g)?.length, 2);
  assert.match(html, /maio de 1975/);
  assert.match(html, /16 sessões · 21h 30min/);
  // The day of sixteen shows three and folds thirteen.
  assert.match(html, /Mais 13 sessões neste dia/);
  // The pause is said where it falls.
  assert.match(html, /46 anos depois/);
  // May 2021's 24 bare days on this page are one stretch.
  assert.match(html, /24 dias seguidos sem anotações/);
  // The index: four months over three years, June and August on page 2.
  assert.match(html, /href="#month-1975-05"/);
  assert.match(
    html,
    /href="\/pt-BR\/journal\/TestJrny22\?page=2#month-2021-06"/,
  );
  // Each session's reply is the site's comment button, named for the run's
  // game as the feed's card names a session's, and so is its like.
  assert.match(
    html,
    /data-reaction="comment" aria-label="Comentar na sessão de E2E Game 01"/,
  );
  assert.match(html, /aria-label="Entre para curtir a sessão de E2E Game 01"/);
  // Nothing repeats a date forty times any more.
  assert.equal(html.match(/14 de mai\./g), null);
  assert.ok(!html.includes(EM_DASH));
});

test("a session's moments say how many it has in all, past the ones carried", () => {
  // The answer carries a session's first twelve (2026-10-20) and counts the
  // rest; an answer from before the count is taken at what it carried.
  assert.equal(sessionMomentTotal(new Array(12), 30), 30);
  assert.equal(sessionMomentTotal(new Array(3), undefined), 3);
  assert.equal(sessionMomentTotal(new Array(3), 2), 3);
  assert.equal(sessionMomentTotal([], undefined), 0);

  const session = (index: number) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    public_id: `Moments${String(index).padStart(3, "0")}`,
    profile_id: "p1",
    igdb_id: 1,
    game_slug: "e2e-game-1",
    played_on: `2026-08-${String(10 + index).padStart(2, "0")}`,
    ended_on: null,
    started_at: null,
    minutes: 30,
    note: null,
    marks_start: false,
    marks_finish: false,
    contains_spoilers: false,
    sensitive: false,
    visibility: "PUBLIC" as const,
    comments_scope: "EVERYONE" as const,
    created_at: "2026-08-17T19:32:10Z",
    updated_at: "2026-08-17T19:32:10Z",
    journey_id: "j1",
    journeys: null,
    profiles: {} as never,
  });
  const moment = (index: number) => ({
    public_id: `Moment${String(index).padStart(4, "2")}`,
    image_url: "https://media.test/moment.webp",
    thumbnail_url: null,
    contains_spoilers: false,
    sensitive: false,
    kind: "shot" as const,
  });
  const many = session(1);
  const few = session(2);
  const all = [many, few];
  const html = renderToStaticMarkup(
    createElement(JourneyBody, {
      journey: {
        id: "j1",
        public_id: "TestJrny22",
        game_slug: "e2e-game-1",
      } as never,
      sessions: {
        data: all,
        summary: all.map((one) => ({
          played_on: one.played_on,
          ended_on: one.ended_on,
          minutes: one.minutes,
          visibility: one.visibility,
          updated_at: one.updated_at,
        })),
        reviews: [],
        images: {},
        moments: {
          [many.id]: Array.from({ length: 12 }, (_, index) => moment(index)),
          [few.id]: [moment(20), moment(21)],
        },
        moment_counts: { [many.id]: 30, [few.id]: 2 },
        reactions: {},
      },
      shots: [],
      page: 1,
      viewerId: null,
      isOwner: false,
      ownerEntry: () => null,
      gameName: "E2E Game 01",
      lang: "pt-BR",
    }),
  );
  // Six drawn of thirty: "+24", not the "+6" of the twelve carried.
  assert.match(html, /aria-label="Mais 24 na sessão"[^>]*>\+24</);
  assert.equal(html.match(/Mais \d+ na sessão/g)?.length, 1);
});

test("the rail's cards have titles, and a run's state is one pill everywhere", async () => {
  const [page, index, runs] = await Promise.all([
    read("src/features/journal/components/journey-page.tsx"),
    read("src/features/journal/components/journey-index.tsx"),
    read("src/features/journal/components/profile-journeys.tsx"),
  ]);
  // The cards' names were the small label in spaced capitals, which read
  // as tags (2026-10-26); they are small titles in normal case.
  for (const source of [page, index]) {
    assert.match(source, /<h2[^>]*className=\{journeyRailTitleClass\}/);
    assert.doesNotMatch(source, /<h2[^>]*eyebrowClass/);
  }
  assert.doesNotMatch(journeyRailTitleClass, /uppercase|tracking-/);
  // The profile's list of runs had the one status pill in capitals; it
  // draws the state as the run's own page does.
  assert.match(page, /journeyStatusPillClass\(status\)/);
  assert.match(runs, /journeyStatusPillClass\(status\)/);
  assert.doesNotMatch(runs, /<b data-status/);
  for (const status of [
    "PLANNED",
    "PLAYING",
    "ON_HOLD",
    "COMPLETED",
    "DROPPED",
  ] as const)
    assert.doesNotMatch(journeyStatusPillClass(status), /uppercase|tracking-/);
});

test("the page and its placeholder are drawn from the same classes", async () => {
  const skeleton = await read(
    "src/features/journal/components/journey-page-skeleton.tsx",
  );
  const page = await read("src/features/journal/components/journey-page.tsx");
  for (const frame of [
    "heroFrameClass",
    "heroContentClass",
    "journeyIdentityClass",
    "journeyHeroRowClass",
    "journeyStatsClass",
    "journeyStatClass",
    "journeyPeriodStatClass",
    "journeyRailClass",
    "journeyRailCardClass",
  ]) {
    assert.ok(skeleton.includes(frame), `skeleton: ${frame}`);
    assert.ok(page.includes(frame), `page: ${frame}`);
  }
  // The owner's extras (the facts' line, "Registrar sessão") only for a
  // reader who is signed in, as the route can tell.
  const loading = await read(
    "src/app/[lang]/(platform)/journal/[id]/loading.tsx",
  );
  assert.match(loading, /const signedIn = useSignedInSkeleton\(\);/);
  assert.match(loading, /<JourneyPageSkeleton signedIn=\{signedIn\} \/>/);
  // The route reads the whole journey's count, not one page's.
  assert.match(page, /summary\.length\.toLocaleString\(lang\)/);
});
