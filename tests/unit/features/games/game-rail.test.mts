import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShieldCheck } from "lucide-react";
import { resolveAgeRating } from "@/features/age/age-ratings";
import { ageRatingView } from "@/features/age/age-rating-meanings";
import {
  AgeRatingDetails,
  GameAgeRatings,
  RAIL_RATINGS,
} from "@/features/games/components/game-age-ratings";
import { GameRailHeader } from "@/features/games/components/game-rail-header";
import {
  GameTimeToBeat,
  timeToBeatBarClass,
  timeToBeatNameClass,
  timeToBeatRowClass,
} from "@/features/games/components/game-time-to-beat";
import { gameRailHeaderClass } from "@/features/games/components/game-ui";
import {
  timeToBeatLength,
  timeToBeatRows,
  timeToBeatSource,
} from "@/features/games/time-to-beat";
import type { UiLang } from "@/shared/i18n/ui-text";
import { readProjectCss } from "../../../helpers/project-css";

/**
 * The game page's rail (the owner, 2026-10-23): each age rating a button
 * opening a dialog that says what it means, the time to beat as a small bar
 * chart, and every rail panel's header with its icon centred on its lines.
 */

const PAGE = "src/app/[lang]/(platform)/game/[slug]/page.tsx";
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(element).replace(/<!-- -->/g, "");

const hours = (h: number, m = 0) => h * 3600 + m * 60;

function rating(
  organization: string,
  value: string,
  extra: {
    descriptors?: string[];
    synopsis?: string | null;
    lang?: UiLang;
  } = {},
) {
  const resolved = resolveAgeRating(organization, value);
  assert.ok(resolved);
  return ageRatingView(
    {
      ...resolved,
      descriptors: extra.descriptors ?? [],
      synopsis: extra.synopsis ?? null,
    },
    extra.lang ?? "pt-BR",
  );
}

test("the three times share one scale, the longest the full width", () => {
  const rows = timeToBeatRows({
    hastily: hours(10),
    normally: hours(20),
    completely: hours(40),
    count: 12,
  });
  assert.deepEqual(
    rows.map((row) => [row.key, row.percent]),
    [
      ["hastily", 25],
      ["normally", 50],
      ["completely", 100],
    ],
  );
  // A time far shorter than the longest still has a bar beside its label.
  const short = timeToBeatRows({
    hastily: 60,
    normally: null,
    completely: hours(100),
    count: 0,
  });
  assert.deepEqual(
    short.map((row) => [row.key, row.percent]),
    [
      ["hastily", 3],
      ["completely", 100],
    ],
  );
});

test("a time IGDB does not have is left out, and none at all is no chart", () => {
  assert.deepEqual(timeToBeatRows(null), []);
  assert.deepEqual(
    timeToBeatRows({ hastily: null, normally: 0, completely: null, count: 0 }),
    [],
  );
  assert.deepEqual(
    timeToBeatRows({
      hastily: null,
      normally: hours(8),
      completely: null,
      count: 3,
    }).map((row) => [row.key, row.percent]),
    [["normally", 100]],
  );
});

test("a time to beat is written in hours from ten, with the minutes under it", () => {
  assert.equal(timeToBeatLength(hours(14), "pt-BR"), "14h");
  assert.equal(timeToBeatLength(hours(32, 50), "pt-BR"), "33h");
  assert.equal(timeToBeatLength(hours(10), "pt-BR"), "10h");
  assert.equal(timeToBeatLength(hours(2, 15), "pt-BR"), "2h 15min");
  assert.equal(timeToBeatLength(hours(0, 45), "en"), "45 min");
  assert.equal(timeToBeatLength(20, "pt-BR"), "1 min");
  assert.equal(timeToBeatLength(hours(1234), "pt-BR"), "1.234h");
  assert.equal(timeToBeatLength(hours(1234), "en"), "1,234h");
});

test("the note says the times are IGDB's and how many sent them", () => {
  assert.equal(
    timeToBeatSource(1234, "pt-BR"),
    "Com base em 1.234 registros na IGDB.",
  );
  assert.equal(timeToBeatSource(1, "en"), "Based on 1 IGDB submission.");
  assert.equal(timeToBeatSource(0, "es"), "Promedios informados por IGDB.");
});

test("the chart is a list a screen reader reads as name and time", () => {
  const markup = html(
    createElement(GameTimeToBeat, {
      time: {
        hastily: hours(14),
        normally: hours(21, 20),
        completely: hours(38, 40),
        count: 1234,
      },
      lang: "pt-BR",
    }),
  );
  for (const [name, time, width] of [
    ["Campanha", "14h", "36%"],
    ["Com extras", "21h", "55%"],
    ["100%", "39h", "100%"],
  ])
    assert.match(
      markup,
      new RegExp(
        `<dt[^>]*><svg[^>]*aria-hidden="true"[^>]*>.*?</svg>${name}</dt><dd[^>]*><span aria-hidden="true"[^>]*><span class="${timeToBeatBarClass}" style="width:${width}"></span></span><span[^>]*>${time}</span></dd>`,
      ),
      name,
    );
  assert.match(markup, /Com base em 1\.234 registros na IGDB\./);
  assert.doesNotMatch(markup, /Duração ainda não disponível/);
});

test("uloggd's own median is a row on IGDB's scale, with its own note", () => {
  const rows = timeToBeatRows(
    { hastily: hours(10), normally: null, completely: hours(40), count: 3 },
    { players: 7, minutes: 20 * 60 },
  );
  assert.deepEqual(
    rows.map((row) => [row.key, row.percent]),
    [
      ["hastily", 25],
      ["completely", 100],
      ["community", 50],
    ],
  );
  const markup = html(
    createElement(GameTimeToBeat, {
      time: { hastily: hours(10), normally: null, completely: null, count: 3 },
      community: { players: 7, minutes: 12 * 60 },
      lang: "pt-BR",
    }),
  );
  assert.match(markup, /<\/svg>No uloggd<\/dt>/);
  assert.match(markup, /Com base em 3 registros na IGDB\./);
  assert.match(
    markup,
    /No uloggd: mediana de 7 pessoas que marcaram como jogado\./,
  );
});

test("a game with only uloggd's time draws it, without IGDB's note", () => {
  const markup = html(
    createElement(GameTimeToBeat, {
      time: null,
      community: { players: 5, minutes: 95 },
      lang: "en",
    }),
  );
  assert.match(markup, /<\/svg>On uloggd<\/dt>/);
  assert.match(
    markup,
    /On uloggd: the median of 5 people who marked it played\./,
  );
  assert.doesNotMatch(markup, /IGDB/);
  assert.doesNotMatch(markup, /border-dashed/);
});

test("a game without times draws the empty state, not three dashes", () => {
  const markup = html(
    createElement(GameTimeToBeat, { time: null, lang: "pt-BR" }),
  );
  assert.match(markup, /border-dashed/);
  assert.match(markup, /Duração ainda não disponível na IGDB\./);
  assert.doesNotMatch(markup, /<dl/);
  assert.doesNotMatch(markup, />-</);
});

test("the chart follows the site's chart rules", async () => {
  // One series in the accent, thin, anchored at the baseline with a 4px end.
  assert.match(timeToBeatBarClass, /\bbg-brand-bright\b/);
  assert.match(timeToBeatBarClass, /\bh-2\b/);
  assert.match(timeToBeatBarClass, /\brounded-r-4\b/);
  // The rows share their columns, so every bar starts on one line.
  assert.match(timeToBeatRowClass, /\bgrid-cols-subgrid\b/);
  // No animation on the first render.
  const source = await readFile(
    "src/features/games/components/game-time-to-beat.tsx",
    "utf8",
  );
  assert.doesNotMatch(source, /animate-|transition-|@keyframes/);
});

test("every rail panel header centres its icon on its title, with no label over it", async () => {
  assert.match(gameRailHeaderClass, /\bitems-center\b/);
  assert.doesNotMatch(gameRailHeaderClass, /\bitems-start\b/);
  assert.match(gameRailHeaderClass, /\[&>svg\]:flex-none/);
  const header = html(
    createElement(GameRailHeader, {
      id: "x",
      icon: ShieldCheck,
      title: "Faixa etária",
    }),
  );
  // The icon, then the title alone: "Classificação" over "Faixa etária" and
  // "Duração" over "Tempo para zerar" said each title twice (2026-10-26).
  assert.match(
    header,
    /^<header class="[^"]*items-center[^"]*"><svg[^>]*aria-hidden="true"[^>]*>.*?<\/svg><h2 id="x" class="[^"]*\bmin-w-0\b[^"]*">Faixa etária<\/h2><\/header>$/,
  );
  assert.doesNotMatch(
    await readFile(
      "src/features/games/components/game-rail-header.tsx",
      "utf8",
    ),
    /eyebrow/i,
  );
  // Each row's icon is centred on its name too.
  assert.match(timeToBeatNameClass, /\bflex\b.*\bitems-center\b/);

  // Both panels draw that header, and the rules that pinned the clock to the
  // top of its pair are gone.
  const page = await readFile(PAGE, "utf8");
  const rail = page.slice(
    page.indexOf('<aside className="game-context-rail">'),
    page.indexOf(
      "</aside>",
      page.indexOf('<aside className="game-context-rail">'),
    ),
  );
  assert.match(rail, /data-game-rail="age"[\s\S]*?<GameRailHeader/);
  assert.match(rail, /<GameTimeToBeat\s/);
  const time = await readFile(
    "src/features/games/components/game-time-to-beat.tsx",
    "utf8",
  );
  assert.match(time, /<GameRailHeader/);
  const css = await readProjectCss(
    path.join(process.cwd(), "src/styles/globals.css"),
  );
  assert.doesNotMatch(
    css,
    /\.game-time-panel|\.game-age-panel|\.game-age-rating/,
  );
});

test("the page orders the rail's ratings on the boards' short names", async () => {
  const page = await readFile(PAGE, "utf8");
  // On `organization` (the full name) only ClassInd ever moved up.
  assert.match(
    page,
    /orderAgeRatings\(\s*game\.ageRatings\.map\(\(rating\) => ageRatingView\(rating, lang\)\),\s*lang,\s*\)/,
  );
  assert.doesNotMatch(page, /rank\(a\.organization\)/);
});

test("each rating in the rail is a button that says what it means", () => {
  const ratings = [
    rating("ESRB", "E10"),
    rating("PEGI", "3"),
    rating("CLASS_IND", "L"),
    rating("USK", "6"),
  ];
  const markup = html(
    createElement(GameAgeRatings, {
      ratings,
      gameName: "E2E Game 04",
      lang: "pt-BR",
    }),
  );
  const buttons = markup.match(/<button[^>]*aria-haspopup="dialog"/g) ?? [];
  // The rail's three, and one to see them all.
  assert.equal(buttons.length, RAIL_RATINGS + 1);
  assert.match(
    markup,
    /A partir de 10 anos<\/strong><small[^>]*>ESRB E10\+ · US\/CA<\/small>/,
  );
  assert.match(
    markup,
    /Livre para todos<\/strong><small[^>]*>PEGI 3 · EU<\/small>/,
  );
  assert.doesNotMatch(markup, /USK 6/);
  assert.match(markup, /Ver as 4 classificações/);
  // Three or fewer: no button to see more.
  const three = html(
    createElement(GameAgeRatings, {
      ratings: ratings.slice(0, 3),
      gameName: "E2E Game 04",
      lang: "pt-BR",
    }),
  );
  assert.doesNotMatch(three, /Ver as/);
});

test("the dialog shows the badge, the board, what it means and what the board said", () => {
  const esrb = rating("ESRB", "E10", {
    descriptors: ["Fantasy Violence", "Mild Blood"],
    synopsis: "Players use swords and magic.",
  });
  const markup = html(
    createElement(AgeRatingDetails, { rating: esrb, lang: "pt-BR" }),
  );
  assert.match(markup, /<img[^>]*alt=""[^>]*class="size-full object-contain"/);
  assert.match(markup, /<h3[^>]*>ESRB E10\+<\/h3>/);
  assert.match(markup, />Entertainment Software Rating Board</);
  assert.match(markup, />Estados Unidos e Canadá \(US\/CA\)</);
  assert.match(markup, />A partir de 10 anos</);
  assert.match(markup, /Everyone 10\+: adequado a partir de 10 anos/);
  assert.match(markup, /Descritores de conteúdo/);
  assert.match(
    markup,
    /<li[^>]*>Fantasy Violence<\/li><li[^>]*>Mild Blood<\/li>/,
  );
  assert.match(markup, /Por que recebeu esta classificação/);
  assert.match(markup, />Players use swords and magic\.</);
  assert.match(markup, /Nas palavras do órgão, pela IGDB, sem tradução\./);
  assert.match(
    markup,
    /<a href="https:\/\/www\.esrb\.org\/" target="_blank" rel="noopener noreferrer"[^>]*>.*Site da ESRB/,
  );

  // A rating IGDB has nothing more about: no empty sections.
  const pegi = html(
    createElement(AgeRatingDetails, {
      rating: rating("PEGI", "3", { lang: "en" }),
      lang: "en",
    }),
  );
  assert.match(pegi, /<h3[^>]*>PEGI 3<\/h3>/);
  assert.match(pegi, />All ages</);
  assert.match(pegi, />Europe \(EU\)</);
  assert.doesNotMatch(pegi, /Content descriptors|Why it got|untranslated/);
  assert.match(pegi, /PEGI website/);
});

test("a rating's badge fits its frame whatever its shape, and the dialog's tabs wrap", async () => {
  // The ESRB badge is tall (242 by 363): as a grid item sized `size-full`
  // its height did not resolve in an auto row, so it kept its own and the
  // 56px frame cut its top and bottom (2026-10-23). The frame has one
  // fixed row and column now, inside its padding. On
  // a 390px phone four ratings ran past the tab strip's edge with nothing
  // saying so; a short set wraps, as moderation's statuses do.
  const source = await readFile(
    path.join("src", "features", "games", "components", "game-age-ratings.tsx"),
    "utf8",
  );
  assert.match(
    source,
    /"grid flex-none grid-cols-1 grid-rows-1 place-items-center overflow-hidden/,
  );
  assert.match(source, /className="size-full object-contain"/);
  assert.match(source, /tabBarClass\(\{ wrap: true,/);
});
