import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { releaseChart } from "@/features/catalog/company-timeline.ts";
import { CompanyRhythm } from "@/features/catalog/components/company-rhythm.tsx";
import { CompanyReleasePlot } from "@/features/catalog/components/company-release-plot.tsx";
import { CompanyPageSkeleton } from "@/features/catalog/components/publisher-skeleton.tsx";
import {
  companyLayoutClass,
  companyMainClass,
  companyRailClass,
} from "@/features/catalog/company-page-classes.ts";

/**
 * A company's page after its redesign of 2026-10-21: the workspaces' hero,
 * the list statistics' chart style, utilities over the deleted
 * `publisher.css`. What the browser cannot be asked under the test harness
 * (whose fixture company has no catalogue, so no chart) is held here.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const PAGE = "src/app/[lang]/(platform)/publisher/[slug]/page.tsx";

const timeline = [
  { year: 1988, count: 1 },
  { year: 1989, count: 2 },
  { year: 1995, count: 6 },
  { year: 2010, count: 14 },
  { year: 2019, count: 9 },
  { year: 2026, count: 3 },
];

test("the chart is links with spoken names, one tab stop, a legend and a table, and no native title", () => {
  const chart = releaseChart(timeline)!;
  const markup = renderToStaticMarkup(
    createElement(CompanyReleasePlot, {
      chart,
      companyId: 42,
      title: "Lançamentos por ano",
      labelledBy: "company-rhythm-title",
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(markup, /\stitle="/);
  assert.doesNotMatch(markup, /role="img"/);
  const bars = markup.match(/<a [^>]*data-year="\d+"[^>]*>/g) ?? [];
  assert.equal(bars.length, timeline.length);
  assert.equal(bars.filter((bar) => /tabindex="0"/.test(bar)).length, 1);
  assert.match(bars[0] ?? "", /aria-label="1988: 1 lançamento"/);
  assert.match(
    bars[3] ?? "",
    /href="\/pt-BR\/search\?publishers=42&amp;yearFrom=2010&amp;yearTo=2010"/,
  );
  // Years with nothing in them are gaps, never focusable.
  assert.equal(
    (markup.match(/data-empty="true" aria-hidden="true"/g) ?? []).length,
    chart.span - timeline.length,
  );
  // The value axis, the average named in the legend, the table.
  assert.match(markup, /média de 0,9 por ano/);
  assert.match(markup, /<table/);
  assert.match(markup, /Sem lançamentos em 1990, 1991/);
  // The busiest year carries its count; a long history labels no other bar.
  assert.equal((markup.match(/z-\[2\]/g) ?? []).length, 1);
  // A label only one width draws is hidden at the other.
  for (const tick of chart.axis) {
    const label = new RegExp(`class="([^"]*)"[^>]*>${tick.year}</span>`);
    const classes = (label.exec(markup)?.[1] ?? "").split(/\s+/);
    assert.equal(
      classes.includes("max-sm:hidden"),
      !tick.phone,
      `${tick.year}`,
    );
    assert.equal(classes.includes("sm:hidden"), !tick.wide, `${tick.year}`);
  }
});

test("the section speaks the three languages and draws its figures", () => {
  const chart = releaseChart(timeline)!;
  const expected = {
    "pt-BR": ["Lançamentos por ano", "Ano mais cheio", "Anos 2010"],
    en: ["Releases per year", "Busiest year", "2010s"],
    es: ["Lanzamientos por año", "Año más lleno", "Años 2010"],
  } as const;
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const markup = renderToStaticMarkup(
      createElement(CompanyRhythm, { chart, counted: 40, companyId: 42, lang }),
    );
    for (const words of expected[lang]) assert.match(markup, new RegExp(words));
    assert.doesNotMatch(markup, /\u2014/);
  }
});

test("the page and its placeholder read one class module, and no legacy sheet", async () => {
  const page = await read(PAGE);
  const loading = await read(
    "src/app/[lang]/(platform)/publisher/[slug]/loading.tsx",
  );
  const skeleton = await read(
    "src/features/catalog/components/publisher-skeleton.tsx",
  );
  for (const source of [page, loading, skeleton])
    assert.doesNotMatch(source, /publisher\.css|className="publisher-/);
  for (const source of [page, skeleton])
    assert.match(source, /@\/features\/catalog\/company-page-classes/);
  // The workspaces' frame and hero, as the journey's page has them.
  for (const name of [
    "workspacePageClass",
    "heroFrameClass",
    "heroContentClass",
  ])
    assert.match(page, new RegExp(name));
  // The placeholder knows a signed-in reader has a third counter.
  assert.match(loading, /useSignedInSkeleton/);
  const visitor = renderToStaticMarkup(createElement(CompanyPageSkeleton));
  const reader = renderToStaticMarkup(
    createElement(CompanyPageSkeleton, { signedIn: true }),
  );
  assert.match(visitor, /aria-busy="true"/);
  const counters = (html: string) =>
    (html.match(/skeleton-block h-5\.5 w-9/g) ?? []).length;
  assert.equal(counters(visitor), 2);
  assert.equal(counters(reader), 3);
});

test("the catalogue's column is the room it is given, never its shelf's width", async () => {
  // A grid without a template has one `auto` column, at least as wide as its
  // widest item's content: the shelf's strip of ten covers laid the column
  // out 1130px wide on a 390px phone. The columns are named `minmax(0, 1fr)`
  // (`grid-cols-1` is the same track), in the page and in its placeholder.
  const zeroMinimum = /(?:^|\s)grid-cols-(?:1|\[minmax\(0,1fr\)\])(?:\s|$)/;
  for (const classes of [
    companyMainClass,
    companyLayoutClass(false),
    companyLayoutClass(true),
    companyRailClass,
  ])
    assert.match(classes, zeroMinimum);
  const page = await read(PAGE);
  assert.match(page, /className=\{companyMainClass\}/);
  const placeholder = renderToStaticMarkup(createElement(CompanyPageSkeleton));
  assert.ok(placeholder.includes(`class="${companyMainClass}"`));
  // Both shelves say their order, and wait with that line.
  assert.equal(
    (page.match(/description=\{shelfLead\(lang\)\}/g) ?? []).length,
    2,
  );
  assert.equal(
    (placeholder.match(/data-company-loading="covers"/g) ?? []).length,
    2,
  );
  assert.equal(
    (placeholder.match(/class="skeleton-block h-2\.5 rounded-4 w-36"/g) ?? [])
      .length,
    2,
  );
});

test("nothing on the page is drawn in the stock palette or at a text size off the scale", async () => {
  const files = [
    PAGE,
    "src/features/catalog/company-page-classes.ts",
    "src/features/catalog/components/company-release-plot.tsx",
    "src/features/catalog/components/company-rhythm.tsx",
    "src/features/catalog/components/company-breakdown.tsx",
    "src/features/catalog/components/publisher-skeleton.tsx",
  ];
  for (const file of files) {
    const source = await read(file);
    assert.doesNotMatch(
      source,
      /\b(?:bg|text|border|from|to|via)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d/,
      file,
    );
    assert.doesNotMatch(source, /\btext-(?:xs|sm|base|lg|xl)\b/, file);
    assert.doesNotMatch(source, /\u2014/, file);
  }
});
