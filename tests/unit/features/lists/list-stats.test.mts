import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  assignLanes,
  barPercent,
  BREAKDOWN_TOP,
  breakdownPeak,
  computeListStats,
  contrarianPick,
  decadeLabel,
  expectedStatTiles,
  formatScore,
  laneOffset,
  median,
  scoreDomain,
  statsWorthDrawing,
  tallyBreakdown,
  tierAgreement,
  type ListStatsGame,
  type ListStatsTier,
} from "@/features/lists/list-stats.ts";
import { plotPlace } from "@/features/lists/list-stats-classes.ts";
import { TierScorePlot } from "@/features/lists/components/tier-score-plot.tsx";
import { ListStatsSection } from "@/features/lists/components/list-stats-section.tsx";
import { ListStatsSkeleton } from "@/features/lists/components/list-stats-skeleton.tsx";

let nextId = 1;
function game(overrides: Partial<ListStatsGame> = {}): ListStatsGame {
  const id = nextId++;
  return {
    igdbId: id,
    slug: `game-${id}`,
    name: `Game ${id}`,
    coverUrl: "/logo.jpg",
    fallbackUrl: "/logo.jpg",
    tierId: null,
    releaseYear: null,
    releaseTimestamp: null,
    genres: [],
    themes: [],
    platforms: [],
    developers: [],
    series: null,
    score: null,
    scoreCount: 0,
    ...overrides,
  };
}
const scored = (score: number, overrides: Partial<ListStatsGame> = {}) =>
  game({ score, scoreCount: 3, ...overrides });
const facet = (name: string) => ({ name, href: `/pt-BR/search?x=${name}` });

const tiers: ListStatsTier[] = [
  { id: "s", label: "S", color: "#e35d6a" },
  { id: "a", label: "A", color: "#f0883e" },
  { id: "b", label: "B", color: "#e3b341" },
  { id: "c", label: "C", color: "#57ab5a" },
  { id: "d", label: "D", color: "#539bf5" },
];

test("a median is the middle score, or the mean of the two middle ones", () => {
  assert.equal(median([]), null);
  assert.equal(median([70]), 70);
  assert.equal(median([90, 60, 75]), 75);
  assert.equal(median([60, 90, 70, 80]), 75);
  assert.equal(median([81, 82]), 81.5);
  assert.equal(formatScore(81.5, "pt-BR"), "81,5");
  assert.equal(formatScore(81.5, "en"), "81.5");
  assert.equal(formatScore(82, "es"), "82");
});

test("the axis widens the scores to tens, forty points at least, inside 0 to 100", () => {
  assert.deepEqual(scoreDomain([72, 88]).domain, [50, 90]);
  assert.deepEqual(scoreDomain([72, 88]).ticks, [50, 60, 70, 80, 90]);
  assert.deepEqual(scoreDomain([95, 100]).domain, [60, 100]);
  assert.deepEqual(scoreDomain([5]).domain, [0, 40]);
  assert.deepEqual(scoreDomain([12, 97]).domain, [10, 100]);
  assert.deepEqual(scoreDomain([]).domain, [0, 100]);
});

test("a score on the axis's ends is drawn whole inside its track, and the ticks stay on their numbers", () => {
  nextId = 3000;
  // 40 and 90 are this axis's first and last ticks: they used to sit on the
  // track's very ends, the dot half on the plate and half past the row.
  const stats = computeListStats({
    tiers,
    games: [
      scored(90, { tierId: "s" }),
      scored(90, { tierId: "s" }),
      scored(62, { tierId: "a" }),
      scored(40, { tierId: "b" }),
    ],
  });
  assert.deepEqual(stats.domain, [40, 90]);
  const markup = renderToStaticMarkup(
    createElement(TierScorePlot, {
      rows: stats.plot!,
      domain: stats.domain,
      ticks: stats.ticks,
      title: "Você vs. a comunidade",
      lead: "Cada ponto é um jogo.",
      lang: "pt-BR",
    }),
  );
  // A dot is 8px with a 2px ring, half as large again on hover and focus:
  // it reaches 9px from its centre.
  const dot = markup.match(/<a [^>]*data-plot-dot[^>]*>/)![0];
  assert.match(dot, /\bsize-2\b/);
  assert.match(dot, /\bring-2\b/);
  assert.match(dot, /\bhover:scale-150\b/);
  const reach = (8 / 2 + 2) * 1.5;
  // `left` as the browser reads it, on a phone's track and a wide one.
  const left = (style: string, width: number) => {
    const [, inset, both, share] = style.match(
      /left:calc\((\d+)px \+ \(100% - (\d+)px\) \* ([\d.]+)\)/,
    )!;
    return Number(inset) + (width - Number(both)) * Number(share);
  };
  const dots = [...markup.matchAll(/<a [^>]*data-plot-dot[^>]*>/g)].map(
    ([tag]) => tag.match(/style="([^"]*)"/)![1],
  );
  const medians = [
    ...markup.matchAll(/<span [^>]*data-plot-median[^>]*>/g),
  ].map(([tag]) => tag.match(/style="([^"]*)"/)![1]);
  assert.equal(dots.length, 4);
  assert.equal(medians.length, 3);
  for (const width of [266, 967]) {
    const placed = dots.map((style) => left(style, width));
    assert.ok(Math.min(...placed) - reach >= 0, `${width}: the 40 is cut`);
    assert.ok(Math.max(...placed) + reach <= width, `${width}: the 90 is cut`);
    for (const style of medians) {
      const at = left(style, width);
      assert.ok(at - 1 >= 0 && at + 1 <= width, `${width}: a median is cut`);
    }
  }
  // Each tick's label sits where its hairline does, at both ends too: the
  // hairline in each of the three rows, the label once on the axis.
  const escape = (text: string) => text.replace(/[()*+.]/g, "\\$&");
  for (const tick of stats.ticks) {
    const style = `style="left:${escape(plotPlace(tick, stats.domain))}"`;
    assert.equal(
      markup.match(
        new RegExp(`class="absolute inset-y-0 w-px bg-line" ${style}`, "g"),
      )?.length,
      3,
      `the hairline at ${tick}`,
    );
    assert.match(markup, new RegExp(`${style}>${tick}</span>`));
  }
});

test("equal scores stack on lines around the middle; distinct ones share the middle", () => {
  assert.deepEqual(assignLanes([80, 80, 80], 1), [0, 1, 2]);
  assert.deepEqual(assignLanes([79, 80, 81], 1), [0, 0, 0]);
  assert.deepEqual(assignLanes([80, 80, 81, 81], 1), [0, 1, 0, 1]);
  // Past the cap a dot shares the line free longest, ringed.
  assert.deepEqual(assignLanes([50, 50, 50], 1, 2), [0, 1, 0]);
  assert.deepEqual([0, 1, 2, 3, 4].map(laneOffset), [0, -1, 1, -2, 2]);
});

test("agreement counts the pairs across tiers whose order the scores keep, a tie as half", () => {
  assert.deepEqual(
    tierAgreement([
      { tier: 0, score: 90 },
      { tier: 1, score: 80 },
      { tier: 2, score: 85 },
    ]),
    // 0>1 yes, 0>2 yes, 1>2 no.
    { share: 2 / 3, pairs: 3 },
  );
  assert.deepEqual(
    tierAgreement([
      { tier: 0, score: 70 },
      { tier: 1, score: 70 },
    ]),
    { share: 0.5, pairs: 1 },
  );
  // Games in one tier are never compared.
  assert.equal(
    tierAgreement([
      { tier: 0, score: 70 },
      { tier: 0, score: 90 },
    ]),
    null,
  );
});

test("the contrarian pick is the game whose tier is furthest from its score", () => {
  const pick = contrarianPick([
    { name: "loved", tier: 0, score: 40 },
    { name: "a", tier: 1, score: 90 },
    { name: "b", tier: 1, score: 85 },
    { name: "c", tier: 2, score: 70 },
  ]);
  assert.equal(pick?.item.name, "loved");
  assert.ok(pick!.gap > 0.9);
});

test("a breakdown counts each game once per name and folds the ninth name onwards into Outros", () => {
  const names = Array.from({ length: 11 }, (_, index) => `G${index + 1}`);
  const games = [
    // G1 three times, G2 twice, then one each; one game has G1 twice.
    game({ genres: [facet("G1"), facet("G1"), facet("G2")] }),
    game({ genres: [facet("G1"), facet("G2")] }),
    game({ genres: [facet("G1")] }),
    ...names.slice(2).map((name) => game({ genres: [facet(name)] })),
    game({ genres: [facet("G10"), facet("G1")] }),
    game(),
  ];
  const breakdown = tallyBreakdown("genres", games, (one) => one.genres)!;
  assert.equal(breakdown.rows.length, BREAKDOWN_TOP + 1);
  assert.deepEqual(breakdown.rows[0], {
    name: "G1",
    count: 4,
    href: "/pt-BR/search?x=G1",
  });
  assert.equal(breakdown.rows[1].name, "G10");
  assert.equal(breakdown.rows[1].count, 2);
  assert.equal(breakdown.rows[2].count, 2);
  const others = breakdown.rows.at(-1)!;
  assert.equal(others.name, "");
  assert.equal(others.folded, 3);
  // The games holding a folded name, each once.
  assert.equal(others.count, 3);
  assert.equal(breakdown.counted, games.length - 1);
  assert.equal(breakdown.missing, 1);
});

test("a breakdown nobody shares, or with one name, is left out", () => {
  assert.equal(
    tallyBreakdown(
      "developers",
      [game({ developers: [facet("A")] }), game({ developers: [facet("B")] })],
      (one) => one.developers,
    ),
    null,
  );
  assert.equal(
    tallyBreakdown(
      "platforms",
      [game({ platforms: [facet("PC")] }), game({ platforms: [facet("PC")] })],
      (one) => one.platforms,
    ),
    null,
  );
});

test("decades read in their own order, and the undated are counted as missing", () => {
  const stats = computeListStats({
    tiers: null,
    games: [
      game({ releaseYear: 2015 }),
      game({ releaseYear: 1998 }),
      game({ releaseYear: 2019 }),
      game({ releaseYear: 1994 }),
      game({ releaseYear: 2023 }),
      game(),
    ],
  });
  const decades = stats.breakdowns.find((one) => one.key === "decades")!;
  assert.deepEqual(
    decades.rows.map((row) => [row.name, row.count]),
    [
      ["1990", 2],
      ["2010", 2],
      ["2020", 1],
    ],
  );
  assert.equal(decades.missing, 1);
  assert.equal(stats.oldest?.year, 1994);
  assert.equal(stats.newest?.year, 2023);
  assert.equal(decadeLabel(1990, "pt-BR"), "Anos 90");
  assert.equal(decadeLabel(2010, "pt-BR"), "Anos 2010");
  assert.equal(decadeLabel(1990, "en"), "1990s");
  assert.equal(decadeLabel(1980, "es"), "Años 80");
  assert.equal(decadeLabel(2000, "es"), "Años 2000");
});

test("a tierlist's plot keeps the tiers' order, skips empty tiers and never draws a missing score", () => {
  nextId = 1000;
  const games = [
    scored(92, { tierId: "s" }),
    scored(88, { tierId: "s" }),
    scored(54, { tierId: "s", name: "Contrarian" }),
    scored(85, { tierId: "a" }),
    scored(81, { tierId: "a" }),
    scored(81, { tierId: "a" }),
    game({ tierId: "a" }),
    scored(70, { tierId: "b" }),
    scored(66, { tierId: "b" }),
    // A score of 0 from nobody is no score.
    game({ tierId: "d", score: 0, scoreCount: 0 }),
  ];
  const stats = computeListStats({ tiers, games });
  assert.equal(stats.games, 10);
  assert.equal(stats.scored, 8);
  assert.deepEqual(
    stats.plot?.map((row) => row.label),
    ["S", "A", "B", "D"],
  );
  const [s, a, b, d] = stats.plot!;
  assert.deepEqual(
    s.dots.map((dot) => dot.score),
    [54, 88, 92],
  );
  assert.equal(s.median, 88);
  assert.equal(a.median, 81);
  assert.deepEqual(
    a.dots.map((dot) => dot.lane),
    [0, 1, 0],
  );
  assert.equal(a.unscored.length, 1);
  assert.equal(b.median, 68);
  assert.equal(d.dots.length, 0);
  assert.equal(d.median, null);
  assert.equal(d.unscored.length, 1);
  assert.ok(
    stats.plot!.flatMap((row) => row.dots).every((dot) => dot.score > 0),
  );
  assert.deepEqual(stats.domain, [50, 100]);
  assert.ok(stats.agreement && stats.agreement.pairs >= 6);
  assert.equal(stats.contrarian?.game.name, "Contrarian");
  assert.equal(stats.contrarian?.tier.label, "S");
  assert.equal(stats.contrarian?.direction, 1);
  // The best score is the plot's to show on a tierlist.
  assert.equal(stats.best, null);
  assert.equal(Math.round(stats.averageScore!), 77);
});

test("a tierlist with too few scores has no plot, and a list without tiers names its best game", () => {
  const thin = computeListStats({
    tiers,
    games: [
      scored(80, { tierId: "s" }),
      game({ tierId: "a" }),
      game({ tierId: "b" }),
    ],
  });
  assert.equal(thin.plot, null);
  assert.equal(thin.agreement, null);
  const list = computeListStats({
    tiers: null,
    games: [
      scored(70),
      scored(91, { name: "Best", scoreCount: 2 }),
      scored(91, { name: "Most rated", scoreCount: 9 }),
    ],
  });
  assert.equal(list.plot, null);
  assert.equal(list.best?.game.name, "Most rated");
});

test("a game listed twice counts once, and two games are not worth a section", () => {
  const one = game({ releaseYear: 2001 });
  const stats = computeListStats({
    tiers: null,
    games: [one, { ...one }, game({ releaseYear: 2010 })],
  });
  assert.equal(stats.games, 2);
  assert.equal(statsWorthDrawing(stats), false);
});

function sampleStats() {
  nextId = 2000;
  return computeListStats({
    tiers,
    games: [
      scored(92, { tierId: "s", genres: [facet("RPG")], releaseYear: 1998 }),
      scored(80, { tierId: "s", genres: [facet("RPG")], releaseYear: 2004 }),
      scored(75, { tierId: "a", genres: [facet("Puzzle")], releaseYear: 2016 }),
      scored(61, { tierId: "b", genres: [facet("Puzzle")], releaseYear: 2022 }),
      game({ tierId: "b", name: "Sem nota" }),
      scored(70, { tierId: "c", genres: [facet("RPG")], releaseYear: 2011 }),
    ],
  });
}

test("the plot is links with spoken names, one tab stop, a legend and a table, and no native title", () => {
  const stats = sampleStats();
  const markup = renderToStaticMarkup(
    createElement(TierScorePlot, {
      rows: stats.plot!,
      domain: stats.domain,
      ticks: stats.ticks,
      title: "Você vs. a comunidade",
      lead: "Cada ponto é um jogo.",
      agreementNote: true,
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(markup, /\stitle="/);
  assert.match(markup, /<table/);
  assert.match(
    markup,
    /<caption class="sr-only">Você vs. a comunidade<\/caption>/,
  );
  assert.match(markup, /Ver como tabela/);
  assert.match(markup, /mediana da tier/);
  assert.match(markup, /eixo: nota média na comunidade do uloggd/);
  assert.match(
    markup,
    /1 jogo ainda sem nota na comunidade ficou fora do gráfico/,
  );
  assert.match(markup, /aria-label="Game 2000: nota 92 na comunidade, tier S"/);
  assert.equal(markup.match(/data-plot-dot/g)?.length, 5);
  assert.equal(markup.match(/tabindex="0"/g)?.length, 1);
  // The unscored game is in the table, said as such, and not a dot.
  assert.match(markup, /Sem nota<\/a><\/td><td[^>]*>sem nota/);
  // Every tier name is written beside its row, not left to the colour.
  for (const label of ["S", "A", "B", "C"])
    assert.match(markup, new RegExp(`>${label}</span>`));
});

test("the section speaks the three languages, without an em dash or a native title", () => {
  const stats = sampleStats();
  const expected = {
    "pt-BR": ["Estatísticas", "Você vs. a comunidade", "Mais antigo"],
    en: ["Statistics", "You vs. the community", "Oldest"],
    es: ["Estadísticas", "Tú vs. la comunidad", "Más antiguo"],
  } as const;
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const markup = renderToStaticMarkup(
      createElement(ListStatsSection, {
        stats,
        tierlist: true,
        ownerName: null,
        lang,
      }),
    );
    const [heading, plot, oldest] = expected[lang];
    assert.match(markup, new RegExp(heading));
    assert.match(markup, new RegExp(plot));
    assert.match(markup, new RegExp(oldest));
    assert.doesNotMatch(markup, /\u2014/);
    assert.doesNotMatch(markup, /\stitle="/);
  }
  const visitor = renderToStaticMarkup(
    createElement(ListStatsSection, {
      stats,
      tierlist: true,
      ownerName: "Ana",
      lang: "pt-BR",
    }),
  );
  assert.match(visitor, /Ana vs\. a comunidade/);
  assert.match(visitor, /gosto de Ana, não da maioria/);
});

test("a list without tiers draws the figures and the bars, never the plot", () => {
  nextId = 3000;
  const stats = computeListStats({
    tiers: null,
    games: [
      scored(90, { genres: [facet("RPG")], releaseYear: 1999 }),
      scored(70, { genres: [facet("RPG")], releaseYear: 2020 }),
      scored(60, { genres: [facet("Puzzle")], releaseYear: 2021 }),
    ],
  });
  const markup = renderToStaticMarkup(
    createElement(ListStatsSection, {
      stats,
      tierlist: false,
      ownerName: null,
      lang: "en",
    }),
  );
  assert.doesNotMatch(markup, /data-tier-plot/);
  assert.match(markup, /Best community score/);
  assert.match(markup, /data-breakdown="genres"/);
  assert.match(markup, /games in this list/);
});

test("the placeholder draws a row per tier and the figures it expects", () => {
  const markup = renderToStaticMarkup(
    createElement(ListStatsSkeleton, { tiles: 4, tiers: 4 }),
  );
  assert.match(markup, /aria-hidden="true"/);
  // The plot's own columns, the plate at 7rem beside the track (4.5rem cut
  // a name of 26 characters after its second line).
  assert.equal(markup.match(/sm:grid-cols-\[7rem_minmax/g)?.length, 4);
  assert.equal(markup.match(/px-4\.25 py-3\.75/g)?.length, 4);
  // Each figure is its three lines: the label, the number, the line under.
  const figures = markup.split("px-4.25 py-3.75").slice(1);
  assert.deepEqual(
    figures.map(
      (figure) => figure.split("</div>")[0].match(/skeleton-block/g)?.length,
    ),
    [3, 3, 3, 3],
  );
});

test("the placeholder expects the figures a tierlist or a collection draws, never the contrarian pick", () => {
  // Average, agreement, the two release dates.
  assert.equal(expectedStatTiles([4, 3, 3, 2]), 4);
  // Six games, one pair short of the agreement.
  assert.equal(expectedStatTiles([5, 1]), 3);
  // Every game in one tier: nothing to compare.
  assert.equal(expectedStatTiles([7, 0]), 3);
  // A collection: average, best, the two release dates.
  assert.equal(expectedStatTiles(null), 4);
  // A board of six that agrees with the crowd has no contrarian pick, and
  // the placeholder waits with the figures the section then draws.
  nextId = 6000;
  const games = [
    scored(90, { tierId: "s", releaseYear: 1998 }),
    scored(88, { tierId: "s", releaseYear: 2001 }),
    scored(75, { tierId: "a", releaseYear: 2005 }),
    scored(72, { tierId: "a", releaseYear: 2010 }),
    scored(60, { tierId: "b", releaseYear: 2015 }),
    scored(58, { tierId: "b", releaseYear: 2020 }),
  ];
  const stats = computeListStats({ tiers, games });
  assert.equal(stats.contrarian, null);
  const markup = renderToStaticMarkup(
    createElement(ListStatsSection, {
      stats,
      tierlist: true,
      ownerName: null,
      lang: "pt-BR",
    }),
  );
  assert.equal(
    markup.match(/data-stat="/g)?.length,
    expectedStatTiles([2, 2, 2]),
  );
});

test("the contrarian pick needs ten points against the other side, and equal scores have none", () => {
  const tiered = (rows: number[][]) =>
    rows.flatMap((scores, tier) =>
      scores.map((score, index) => ({ name: `${tier}:${index}`, tier, score })),
    );
  // Every game at 80, in three tiers.
  assert.equal(
    contrarianPick(
      tiered([
        [80, 80],
        [80, 80],
        [80, 80],
      ]),
    ),
    null,
  );
  // The S game at 79 sits a point or two from the A games and above the Bs.
  assert.equal(
    contrarianPick(
      tiered([
        [79, 95],
        [80, 81],
        [70, 72],
      ]),
    ),
    null,
  );
  // A B game at 80 among games that are nearly all 80.
  assert.equal(
    contrarianPick(
      tiered([
        [80, 80, 100],
        [80, 80],
        [80, 60],
      ]),
    ),
    null,
  );
  // Through the section's own reading too: none of the three gets a figure.
  for (const rows of [
    [
      [80, 80],
      [80, 80],
      [80, 80],
    ],
    [
      [79, 95],
      [80, 81],
      [70, 72],
    ],
    [
      [80, 80, 100],
      [80, 80],
      [80, 60],
    ],
  ]) {
    const games = rows.flatMap((scores, tier) =>
      scores.map((score) => scored(score, { tierId: tiers[tier].id })),
    );
    assert.equal(computeListStats({ tiers, games }).contrarian, null);
  }
  // Ten points under the median of the tiers below is enough; nine is not.
  const loved = (score: number) =>
    contrarianPick(
      tiered([
        [score, 90],
        [80, 82],
        [75, 70],
      ]),
    );
  assert.equal(loved(66)?.item.name, "0:0");
  assert.equal(loved(68), null);
  // Placed below the crowd: measured against the tiers above.
  const overlooked = contrarianPick(
    tiered([
      [70, 72],
      [66, 68],
      [60, 95],
    ]),
  );
  assert.equal(overlooked?.item.name, "2:1");
  assert.ok(overlooked!.gap < 0);
});

test("the contrarian figure says which way the author went against the crowd", () => {
  nextId = 4000;
  const games = [
    scored(40, { tierId: "s", name: "Loved" }),
    scored(90, { tierId: "s" }),
    scored(88, { tierId: "a" }),
    scored(86, { tierId: "a" }),
    scored(75, { tierId: "b" }),
    scored(72, { tierId: "b" }),
  ];
  const above = computeListStats({ tiers, games });
  assert.equal(above.contrarian?.direction, 1);
  const below = computeListStats({
    tiers,
    games: [
      scored(60, { tierId: "s" }),
      scored(62, { tierId: "s" }),
      scored(58, { tierId: "a" }),
      scored(56, { tierId: "a" }),
      scored(50, { tierId: "b" }),
      scored(95, { tierId: "b", name: "Overlooked" }),
    ],
  });
  assert.equal(below.contrarian?.game.name, "Overlooked");
  assert.equal(below.contrarian?.direction, -1);
  const words = {
    "pt-BR": ["tier S, acima da comunidade", "tier B, abaixo da comunidade"],
    en: ["tier S, above the community", "tier B, below the community"],
    es: [
      "tier S, por encima de la comunidad",
      "tier B, por debajo de la comunidad",
    ],
  } as const;
  for (const lang of ["pt-BR", "en", "es"] as const)
    [above, below].forEach((stats, index) => {
      const markup = renderToStaticMarkup(
        createElement(ListStatsSection, {
          stats,
          tierlist: true,
          ownerName: null,
          lang,
        }),
      );
      assert.match(
        markup,
        new RegExp(`data-contrarian-direction="true">${words[lang][index]}<`),
      );
    });
});

test("a ninth name is drawn as itself; Outros begins at two folded names", () => {
  const withNames = (count: number) =>
    Array.from({ length: count }, (_, index) =>
      // The first name on every game, so each breakdown has a shared one.
      game({ genres: [facet("Shared"), facet(`N${index}`)] }),
    );
  const nine = tallyBreakdown("genres", withNames(8), (one) => one.genres)!;
  // "Shared" and eight others: nine names, all drawn.
  assert.equal(nine.rows.length, BREAKDOWN_TOP + 1);
  assert.ok(nine.rows.every((row) => row.folded === undefined));
  const ten = tallyBreakdown("genres", withNames(9), (one) => one.genres)!;
  assert.equal(ten.rows.length, BREAKDOWN_TOP + 1);
  assert.equal(ten.rows.at(-1)?.folded, 2);
});

test("the bars are drawn against the longest named row, and Outros stops at the full width", () => {
  const rows = [
    { name: "RPG", count: 4, href: null },
    { name: "Indie", count: 2, href: null },
    { name: "", count: 9, href: null, folded: 6 },
  ];
  assert.equal(breakdownPeak(rows), 4);
  assert.equal(barPercent(4, 4), 100);
  assert.equal(barPercent(2, 4), 50);
  assert.equal(barPercent(9, 4), 100);
  assert.equal(barPercent(0, 4), 3);
  // In the section: the longest named bar is full, so is Outros, never wider.
  nextId = 5000;
  const names = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "K", "L"];
  const stats = computeListStats({
    tiers: null,
    games: [
      game({ genres: [facet("RPG")] }),
      game({ genres: [facet("RPG")] }),
      ...names.map((name) => game({ genres: [facet(name)] })),
    ],
  });
  const genres = stats.breakdowns.find((one) => one.key === "genres")!;
  assert.equal(genres.rows.at(-1)?.folded, 5);
  assert.equal(genres.rows.at(-1)?.count, 5);
  const markup = renderToStaticMarkup(
    createElement(ListStatsSection, {
      stats,
      tierlist: false,
      ownerName: null,
      lang: "pt-BR",
    }),
  );
  const widths = [...markup.matchAll(/style="width:(\d+)%"/g)].map((match) =>
    Number(match[1]),
  );
  assert.equal(widths[0], 100);
  assert.equal(widths.at(-1), 100);
  assert.ok(widths.slice(1, -1).every((width) => width === 50));
});
