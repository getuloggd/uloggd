import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BLOCKS,
  createBlock,
  type BlockOf,
} from "@/features/profile/layout/layout-blocks.ts";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import { validateLayout } from "@/features/profile/layout/layout-validation.ts";
import {
  blockRequests,
  heatmapDays,
  shapeBlockData,
  type HeatmapBlockData,
  type ProfileBundle,
} from "@/features/profile/layout/block-data.ts";
import {
  GenresBlock,
  HeatmapBlock,
  shortGenre,
} from "@/features/profile/components/layout/blocks/chart-blocks.tsx";
import { heatmapLevel } from "@/features/profile/components/layout/blocks/heatmap-grid.tsx";
import { BlockSkeleton } from "@/features/profile/components/layout/block-skeletons.tsx";
import { ALIGNED_BOX } from "@/features/profile/components/layout/layout-grid.tsx";
import {
  heatmapFrameClass,
  heatmapGridClass,
} from "@/features/profile/components/layout/blocks/heatmap-classes.ts";
import { genreName } from "@/features/profile/genre-names.ts";

/**
 * The activity map and the genre chart: what they ask the API, how they
 * turn its answers into something to draw, when they draw nothing, and what
 * a visitor reads in them.
 */

const bundle = {
  profile: {
    id: "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b",
    username: "Ana Maria",
  },
  isOwner: false,
  viewerId: null,
} as unknown as ProfileBundle;

const placement = { fullWidth: false, pageBanner: false };

const heatmap = () => createBlock("heatmap", "heatmapblock");
const genres = () => createBlock("genres", "genresblock");

test("both charts are optional blocks of their own category, framed, one per profile", () => {
  for (const type of ["heatmap", "genres"] as const) {
    assert.equal(BLOCKS[type].category, "charts");
    assert.equal(BLOCKS[type].required, false);
    assert.equal(BLOCKS[type].max, 1);
    assert.equal(BLOCKS[type].style.surface, "panel");
  }
  assert.deepEqual(BLOCKS.heatmap.defaults(), { title: "", days: 90 });
  assert.deepEqual(BLOCKS.genres.defaults(), { title: "", count: 6 });
});

test("a layout takes the charts with the options the editor offers, and nothing else", () => {
  const layout = defaultLayout();
  layout.sections[1].columns[0].blocks.push(heatmap(), genres());
  assert.equal(validateLayout(layout).ok, true);

  const odd = structuredClone(layout);
  (odd.sections[1].columns[0].blocks.at(-2) as BlockOf<"heatmap">).config.days =
    45 as never;
  assert.equal(validateLayout(odd).ok, false);

  const many = structuredClone(layout);
  (
    many.sections[1].columns[0].blocks.at(-1) as BlockOf<"genres">
  ).config.count = 9;
  assert.equal(validateLayout(many).ok, false);

  const twice = structuredClone(layout);
  twice.sections[1].columns[0].blocks.push(
    createBlock("heatmap", "heatmapagain"),
  );
  assert.equal(validateLayout(twice).ok, false);
});

test("each chart reads its aggregate from the profile's stats, with its option", () => {
  const map = heatmap();
  map.config.days = 365;
  assert.deepEqual(blockRequests(map, bundle), {
    days: { path: "/profiles/Ana%20Maria/stats/days?days=365", base: "v1" },
  });
  const chart = genres();
  chart.config.count = 4;
  assert.deepEqual(blockRequests(chart, bundle), {
    genres: { path: "/profiles/Ana%20Maria/stats/genres?limit=4", base: "v1" },
  });
});

test("the map draws every day of the window, the empty ones as zero", () => {
  const data = heatmapDays({
    from: "2026-02-26",
    to: "2026-03-02",
    days: [
      { day: "2026-02-28", sessions: 2, reviews: 1, shots: 0 },
      { day: "2026-03-02", sessions: 0, reviews: 0, shots: 3 },
    ],
  });
  assert.deepEqual(
    data.days.map((day) => [day.day, day.count]),
    [
      ["2026-02-26", 0],
      ["2026-02-27", 0],
      ["2026-02-28", 3],
      ["2026-03-01", 0],
      ["2026-03-02", 3],
    ],
  );
  assert.equal(data.total, 6);
  assert.equal(data.active, 2);
  assert.equal(data.max, 3);
});

test("a chart with nothing to show is not drawn", () => {
  assert.equal(
    shapeBlockData(
      heatmap(),
      { days: { data: { from: "2026-09-03", to: "2026-12-01", days: [] } } },
      bundle,
    ),
    null,
  );
  assert.equal(shapeBlockData(heatmap(), { days: null }, bundle), null);
  assert.equal(
    shapeBlockData(
      genres(),
      { genres: { data: { genres: [], games: 0 } } },
      bundle,
    ),
    null,
  );
  assert.equal(shapeBlockData(genres(), { genres: null }, bundle), null);
});

test("the genre chart keeps at most the count it asks for", () => {
  const chart = genres();
  chart.config.count = 3;
  const shaped = shapeBlockData(
    chart,
    {
      genres: {
        data: {
          games: 12,
          genres: ["Adventure", "Indie", "Shooter", "Platform"].map(
            (name, index) => ({ name, games: 10 - index, minutes: 0 }),
          ),
        },
      },
    },
    bundle,
  );
  assert.equal(shaped?.genres.length, 3);
  assert.equal(shaped?.games, 12);
});

test("shades go from empty to the busiest day in four steps", () => {
  assert.equal(heatmapLevel(0, 8), 0);
  assert.equal(heatmapLevel(1, 8), 1);
  assert.equal(heatmapLevel(4, 8), 2);
  assert.equal(heatmapLevel(6, 8), 3);
  assert.equal(heatmapLevel(8, 8), 4);
});

test("a genre's name is short around the chart and whole in its list", () => {
  assert.equal(shortGenre("Role-playing (RPG)"), "RPG");
  assert.equal(shortGenre("Hack and slash/Beat 'em up"), "Hack and slash");
  assert.equal(shortGenre("Indie"), "Indie");
});

const sample: HeatmapBlockData = heatmapDays({
  from: "2026-09-03",
  to: "2026-12-01",
  days: [{ day: "2026-11-30", sessions: 1, reviews: 0, shots: 0 }],
});

test("the map is labelled by weekday and period in every language, with its legend", () => {
  for (const [lang, weekdays, period, less, more] of [
    ["pt-BR", "STQQSSD", "Últimos 90 dias", "Menos", "Mais"],
    ["en", "MTWTFSS", "Last 90 days", "Less", "More"],
    ["es", "LMXJVSD", "Últimos 90 días", "Menos", "Más"],
  ] as const) {
    const html = renderToStaticMarkup(
      h(HeatmapBlock, {
        block: heatmap(),
        data: sample,
        bundle,
        lang,
        placement,
      }),
    );
    const labels = [...html.matchAll(/font-semibold text-muted">([A-Z])</g)]
      .map((match) => match[1])
      .join("");
    assert.equal(labels, weekdays, lang);
    for (const words of [period, less, more])
      assert.ok(html.includes(words), lang);
    // One picture for assistive technology, named by what it counts.
    assert.match(html, /role="img" aria-label="1 [a-z]+ /, lang);
    assert.doesNotMatch(html, /\u2014/);
  }
  // Ninety days from a Thursday: thirteen full weeks and the Monday of the
  // fourteenth, padded to its Sunday.
  const html = renderToStaticMarkup(
    h(HeatmapBlock, {
      block: heatmap(),
      data: sample,
      bundle,
      lang: "pt-BR",
      placement,
    }),
  );
  assert.match(html, /--weeks:14/);
});

test("the genres are a radar from three of them and a list below that", () => {
  const data = (count: number) => ({
    games: 9,
    genres: ["Role-playing (RPG)", "Indie", "Shooter", "Platform"]
      .slice(0, count)
      .map((name, index) => ({ name, games: 8 - index, minutes: 0 })),
  });
  const radar = renderToStaticMarkup(
    h(GenresBlock, {
      block: genres(),
      data: data(4),
      bundle,
      lang: "pt-BR",
      placement,
    }),
  );
  assert.match(radar, /<svg[^>]*aria-hidden/);
  assert.equal(radar.match(/<polygon/g)?.length, 5, "four rings and the shape");
  assert.ok(radar.includes(">RPG</text>"));
  // In the reader's language, around the chart and in the list.
  for (const word of [
    ">Tiro</text>",
    ">Plataforma</text>",
    ">Tiro<",
    ">Plataforma<",
  ])
    assert.ok(radar.includes(word), word);
  assert.doesNotMatch(radar, />Shooter</);
  assert.ok(radar.includes("9 jogos"));

  const spanish = renderToStaticMarkup(
    h(GenresBlock, {
      block: genres(),
      data: data(4),
      bundle,
      lang: "es",
      placement,
    }),
  );
  assert.ok(spanish.includes(">Rol (RPG)<"), "the list keeps the whole name");
  assert.ok(spanish.includes(">Disparos<"));
  const english = renderToStaticMarkup(
    h(GenresBlock, {
      block: genres(),
      data: data(4),
      bundle,
      lang: "en",
      placement,
    }),
  );
  assert.ok(english.includes(">Role-playing (RPG)<"));

  const list = renderToStaticMarkup(
    h(GenresBlock, {
      block: genres(),
      data: data(2),
      bundle,
      lang: "en",
      placement,
    }),
  );
  assert.doesNotMatch(list, /<svg/);
  assert.ok(list.includes("Top genres"));
});

test("a genre the list does not know keeps the catalogue's name", () => {
  assert.equal(genreName("Adventure", "pt-BR"), "Aventura");
  assert.equal(genreName("Adventure", "es"), "Aventura");
  assert.equal(genreName("Adventure", "en"), "Adventure");
  assert.equal(genreName("Shoegaze", "pt-BR"), "Shoegaze");
});

test("the map and its legend share one frame, which grows with the block up to a measure and centres", () => {
  const html = renderToStaticMarkup(
    h(HeatmapBlock, {
      block: heatmap(),
      data: sample,
      bundle,
      lang: "pt-BR",
      placement,
    }),
  );
  const frame = html.indexOf(heatmapFrameClass);
  assert.ok(frame > 0, "the frame");
  assert.ok(html.indexOf("Menos", frame) > frame, "the legend inside it");
  // Where it sits is the block's alignment, and a new map is centred.
  assert.ok(heatmapFrameClass.includes(ALIGNED_BOX));
  assert.equal(BLOCKS.heatmap.style.align, "center");
  assert.match(heatmapFrameClass, /\bw-full\b/);
  const skeleton = renderToStaticMarkup(
    h(BlockSkeleton, { block: heatmap(), lang: "pt-BR" }),
  );
  assert.ok(skeleton.includes(heatmapFrameClass), "the placeholder's frame");
  assert.ok(skeleton.includes(heatmapGridClass), "the placeholder's grid");
});

test("both charts wait in their own shape, under their title", () => {
  const map = renderToStaticMarkup(
    h(BlockSkeleton, { block: heatmap(), lang: "es" }),
  );
  assert.ok(map.includes("Mapa de actividad"));
  assert.ok(map.includes("Últimos 90 días"));
  assert.match(map, /aria-busy="true"/);
  const chart = renderToStaticMarkup(h(BlockSkeleton, { block: genres() }));
  assert.match(chart, /aria-busy="true"/);
  assert.equal(chart.match(/h-1 w-full rounded-full/g)?.length, 6);
});
