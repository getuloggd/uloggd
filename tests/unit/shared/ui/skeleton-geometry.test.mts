import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LibraryCollectionSkeleton } from "@/features/library/components/library-skeleton.tsx";
import {
  collectionFiltersClass,
  collectionSearchClass,
  collectionToolbarClass,
} from "@/features/lists/collection-toolbar-classes.ts";
import { HomePageSkeleton } from "@/features/home/components/home-page-skeleton.tsx";
import { homeIntroActionsClass } from "@/features/home/components/home-ui.ts";
import {
  HIGHLIGHT_SHOT_TILE,
  HighlightShotsSkeleton,
  highlightShotGridClass,
} from "@/features/home/components/highlight-shots-skeleton.tsx";
import {
  cardFactTimeClass,
  cardFactsClass,
  cardFactsLineClass,
  cardLineGapClass,
  cardNoteClass,
  cardPictureSpaceClass,
  cardTitleClass,
} from "@/components/shared/card-caption.tsx";
import {
  HIGHLIGHT_LIST_ROW,
  HighlightListsSkeleton,
} from "@/features/home/components/highlight-lists-skeleton.tsx";
import {
  HIGHLIGHT_REVIEW_ROW,
  HighlightReviewsSkeleton,
} from "@/features/home/components/highlight-reviews-skeleton.tsx";
import {
  REACTION_CARD_REM,
  reactionCardSkeletonClass,
  reactionClass,
  reactionsClass,
} from "@/components/shared/reaction-classes.ts";
import { AwardDetailSkeleton } from "@/features/awards/components/award-skeleton.tsx";
import { listDetailPageClass } from "@/features/lists/list-detail-classes.ts";
import { WorkspaceHeroSkeleton } from "@/components/shared/workspace-hero-skeleton.tsx";
import {
  WorkspaceHero,
  heroLeadClass,
  heroStatLabelClass,
  heroStatValueClass,
  heroTitleClass,
} from "@/components/shared/workspace-hero.tsx";
import { pageHeadingClass } from "@/components/shared/page-sections.tsx";
import { cn } from "@/shared/utils/utils.ts";
import { CoverCaptionSkeleton } from "@/components/shared/cover-card-skeleton.tsx";
import {
  ConsoleHeaderSkeleton,
  consoleHeaderClass,
} from "@/features/moderation/components/console-skeletons.tsx";
import { listMoreTriggerClass } from "@/features/lists/components/list-more-actions.tsx";

/**
 * Skeletons that landed a few pixels off their page, found by measuring the
 * hand-over in the browser: the library's covers 22px low, the home band 12px
 * tall on a phone, a legal document's article 40px high below 1280px.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

test("the library's shelf tabs wait where the shelf tabs land", async () => {
  // The rule that spaces the panel a view tab opens skips the shelves' own
  // row: the nav, and its placeholder, which is a hidden div.
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  assert.match(
    css,
    /\.library-views \+ :not\(nav, \[aria-hidden="true"\]\) \{\r?\n {2}margin-top: 18px;/,
  );
  assert.doesNotMatch(css, /\.library-views \+ :not\(nav\) \{/);
  const html = renderToStaticMarkup(createElement(LibraryCollectionSkeleton));
  // What follows the views placeholder is the shelves placeholder, hidden.
  const views = html.indexOf("library-views");
  const next = html.slice(html.indexOf("</div>", views) + "</div>".length);
  assert.match(
    next,
    /^<div aria-hidden="true" class="[^"]*\[&amp;&gt;span\]:min-h-9\.5/,
  );
  // At the shelf tabs' own height: 38px, not the 42px of a default tab.
  // 10px in at every width, with no gap between them, so the ten fit the
  // column at 1440px ("Avaliados" was cut to "Avalia...").
  const collection = await read(
    "src/features/library/components/library-collection.tsx",
  );
  assert.match(collection, /"min-h-9\.5 snap-start px-2\.5 /);
});

test("a visitor's library waits without the owner's view tabs", async () => {
  // Games / Copies / Series are the owner's (LibraryCollection draws
  // LibraryViews for the owner only), so a visitor's collection starts at
  // the shelves, in the route's skeleton and the in-page one alike.
  const visitor = renderToStaticMarkup(
    createElement(LibraryCollectionSkeleton, { views: false }),
  );
  assert.doesNotMatch(visitor, /library-views/);
  assert.match(
    visitor,
    /^<div class="library-workspace[^"]*"[^>]*><div aria-hidden="true" class="[^"]*\[&amp;&gt;span\]:min-h-9\.5/,
  );
  const collection = await read(
    "src/features/library/components/library-collection.tsx",
  );
  assert.match(
    collection,
    /owner \? <LibraryViews here=\{here\} lang=\{lang\} \/> : null/,
  );
  // Both places pass who is reading, so the two skeletons still match.
  const loader = await read(
    "src/features/library/components/library-loader.tsx",
  );
  assert.match(loader, /<LibraryCollectionSkeleton[^>]*views=\{owner\}/);
  const route = await read(
    "src/features/library/components/library-skeleton.tsx",
  );
  assert.match(route, /<LibraryCollectionSkeleton[^>]*views=\{owner\}/);
});

test("the library's toolbar waits at its controls' heights", async () => {
  // The toolbar is every shelf's panel (`collectionToolbarClass`, the
  // lists', the awards' and the captures'), and its placeholder waits in
  // the same panel and rows: the search on a row of its own below 1024px,
  // then the sort and the view switch, each a whole row on a phone. Since
  // the sort became FilterSelect (40px, where the old box was 42px),
  // placeholders of 44px for all three controls left that row, and the
  // covers under it, 4px low, and a count bar 17px tall on a 16.5px line
  // added half a pixel at every width.
  const html = renderToStaticMarkup(createElement(LibraryCollectionSkeleton));
  const frame = `<div class="${attr(collectionToolbarClass)}">`;
  assert.ok(html.includes(frame), "the bars sit in the shelf's panel");
  const toolbar = html.slice(html.indexOf(frame) + frame.length);
  const bars = [
    ...toolbar
      .slice(0, toolbar.indexOf("</div></div>"))
      .matchAll(/<span class="skeleton-block ([^"]*)"><\/span>/g),
  ].map(([, classes]) => classes.split(" "));
  assert.equal(bars.length, 3);
  const [search, sort, view] = bars;
  assert.ok(
    toolbar.includes(`<div class="${attr(collectionFiltersClass)}">`),
    "the sort and the switch in the selects' row",
  );
  const css = await globals();
  // The search field: `CollectionSearch`, 44px, its submit button
  // (`SearchSubmit`, 34px) and 4px of padding and 1px of border around it.
  const box = tokens(collectionSearchClass);
  for (const token of ["min-h-11", "py-1", "pr-1", "border"])
    assert.ok(box.includes(token), token);
  assert.equal(px(blocks(css, ".search-submit")[0], "min-height"), 34);
  assert.ok(search.includes("h-11"), "the search field's 44px");
  for (const token of ["lg:min-w-60", "lg:flex-[1_1_260px]"])
    assert.ok(
      search.includes(token) && box.includes(token),
      `${token}: a row of its own below 1024px`,
    );
  // The sort: FilterSelect is the select trigger at its default size.
  const trigger = await read("src/components/ui/field.ts");
  assert.match(trigger, /md: "min-h-10 /);
  const filter = await read("src/components/shared/filter-select.tsx");
  assert.match(filter, /className=\{selectTriggerClass\(\{\s+className:/);
  assert.ok(sort.includes("h-10"), "the sort's 40px");
  assert.ok(sort.includes("max-sm:basis-full"), "a whole row on a phone");
  // The view switch, a whole row under it on a phone.
  assert.equal(px(blocks(css, ".view-switch")[0], "min-height"), 40);
  assert.ok(view.includes("h-10"), "the view switch's 40px");
  assert.ok(view.includes("max-sm:basis-full"), "a whole row on a phone");
  // Nothing unlayered sizes the bars or the panel over those utilities any
  // more.
  for (const sheet of ["workspace.css", "privacy.css"])
    assert.doesNotMatch(
      await read(`src/features/library/styles/${sheet}`),
      /\.library-toolbar/,
      sheet,
    );
  assert.doesNotMatch(html, /library-toolbar/);
  assert.doesNotMatch(css, /\.library-results-meta > span/);
  // The count: a box of the meta's line, the bar inside it.
  assert.match(
    html,
    /<div class="library-results-meta"><span class="flex h-\[1\.5em\] items-center"><span class="skeleton-block [^"]*"><\/span><\/span><\/div>/,
  );
});

test("home's band waits in the spotlight's own lines and the links' height", async () => {
  const html = renderToStaticMarkup(createElement(HomePageSkeleton));
  const band = html.slice(0, html.indexOf("home-community-highlights"));
  assert.match(
    band,
    /<p class="home-spotlight"><span class="home-spotlight-name"><span class="skeleton-block h-\[1\.1em\][^"]*"><\/span><\/span><span class="home-spotlight-fact"><span class="skeleton-block inline-block h-\[0\.9em\][^"]*"><\/span><\/span><\/p>/,
  );
  // No line over the name, on the page or in its placeholder: "Em alta
  // agora" said what the band already says, and an unreleased game's date
  // moved to the line under the name (2026-10-26). That line is drawn, and
  // the page always has it, one line long: when a game still to come
  // arrives, uloggd's rating, or else its year and studio
  // (home-spotlight.test.mts). It was missing for a game out already that
  // nobody had rated, and a date with a wishlist count wrapped on a phone,
  // and either way everything under the band moved a line as the page came
  // in.
  assert.doesNotMatch(band, /home-spotlight-kicker/);
  const model = await read("src/features/home/home-spotlight.ts");
  assert.match(model, /^\s*fact: string;\r?$/m);
  assert.match(
    model,
    /const fact = unreleased\s*\? \[\s*`\$\{tri\(lang, "Chega em"[\s\S]*: aboutTheGame\(lang, game\);/,
  );
  assert.match(
    await read("src/features/home/components/home-spotlight.tsx"),
    /\n\s*<span className="home-spotlight-fact max-w-full truncate">\{fact\}<\/span>/,
  );
  assert.doesNotMatch(
    await read("src/features/home/components/home-spotlight.tsx"),
    /kicker/,
  );
  assert.doesNotMatch(
    await read("src/features/home/styles/community.css"),
    /\.home-spotlight-kicker/,
  );
  // The name's bar is its line: the spotlight sets line-height 1.1.
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  assert.match(css, /\.home-spotlight-name \{[^}]*line-height: 1\.1;/);
  // Two links at their 44px, not 48px blocks: a hero's call to action and
  // its partner (`primaryActionClass`, the size every hero's primary is; at
  // 40px the band's was the one smaller), in the row the page draws them
  // in, one under the other on a phone whatever the language, so the bars
  // hold the band's height.
  const ui = await read("src/features/home/components/home-ui.ts");
  assert.match(ui, /homeIntroPrimaryClass = primaryActionClass;/);
  assert.match(ui, /homeIntroSecondaryClass = secondaryActionClass;/);
  const sections = await read("src/components/shared/page-sections.tsx");
  assert.match(
    sections,
    /primaryActionClass = buttonClass\(\{ tone: "primary", size: "lg" \}\);/,
  );
  assert.match(
    sections,
    /secondaryActionClass = buttonClass\(\{\s*tone: "neutral",\s*size: "lg",?\s*\}\);/,
  );
  assert.match(await read("src/components/ui/button.ts"), /lg: "min-h-11 /);
  assert.match(homeIntroActionsClass, /^grid min-w-0 gap-2 sm:flex /);
  // The page draws its links in that row, as the buttons they are.
  const page = await read("src/app/[lang]/(platform)/(home)/page.tsx");
  assert.match(page, /className=\{homeIntroActionsClass\}/);
  assert.equal(
    page.match(/className=\{homeIntro(?:Primary|Secondary)Class\}/g)?.length,
    3,
  );
  for (const sheet of [
    "src/features/home/styles/community.css",
    "src/features/home/styles/play-next.css",
    "src/features/age/styles/access.css",
    "src/styles/controls.css",
  ])
    assert.doesNotMatch(await read(sheet), /home-community-actions/, sheet);
  const actions = band.slice(band.indexOf(`class="${homeIntroActionsClass}"`));
  assert.equal(
    (actions.match(/skeleton-block h-11 rounded-10 /g) ?? []).length,
    2,
  );
  assert.doesNotMatch(html, /home-route-skeleton-intro/);
});

test("a legal document waits with its 'On this page' row", async () => {
  const loading = await read(
    "src/app/[lang]/(platform)/legal/[document]/loading.tsx",
  );
  // fumadocs mounts the row only for an index with entries, or when asked.
  assert.match(
    loading,
    /<DocsPage toc=\{\[\]\} tableOfContentPopover=\{\{ enabled: true \}\}>/,
  );
  const docs = await read(
    "node_modules/fumadocs-ui/dist/layouts/docs/page/index.js",
  );
  assert.match(
    docs,
    /tocPopoverEnabled \?\?= Boolean\(toc\.length > 0 \|\| tocPopoverProps\.header \|\| tocPopoverProps\.footer\)/,
  );
  const page = await read(
    "src/app/[lang]/(platform)/legal/[document]/page.tsx",
  );
  assert.match(page, /<DocsPage toc=\{toc\}>/);
});

/** Every declaration block written for exactly this selector, in order. */
function blocks(css: string, selector: string) {
  const found: string[] = [];
  const opener = new RegExp(
    `(^|\\n)\\s*${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} \\{`,
    "g",
  );
  for (const match of css.matchAll(opener)) {
    const start = match.index! + match[0].length;
    found.push(css.slice(start, css.indexOf("}", start)));
  }
  return found;
}
/** A length in CSS pixels, written in px or in rem (at the usual 16px root). */
const px = (block: string, property: string) => {
  const value = new RegExp(
    `(?:^|[;\\s])${property}: (-?[\\d.]+)(px|rem);`,
  ).exec(block);
  assert.ok(value, `${property} in ${block}`);
  return Number(value[1]) * (value[2] === "rem" ? 16 : 1);
};
// With LF line ends whatever the checkout has, so a rule written over two
// lines can be named as it is written.
const globals = async () =>
  (await readProjectCss(path.join(ROOT, "src/styles/globals.css"))).replace(
    /\r\n/g,
    "\n",
  );
const APP = "src/app/[lang]/(platform)";

/** A class string as React writes it into an attribute. */
const attr = (value: string) =>
  value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;");
const tokens = (value: string) => value.split(/\s+/);
/** A class string's type, its `text-[…rem]`, in rem. */
const typeRem = (classes: string) => {
  const value = /(?:^|\s)text-\[([\d.]+)rem\](?:\s|$)/.exec(classes);
  assert.ok(value, `type in ${classes}`);
  return Number(value[1]);
};
/** A class string's `<prefix>-[…px]`, in px. */
const bracketPx = (classes: string, prefix: string) => {
  const value = new RegExp(
    `(?:^|\\s)${prefix}-\\[(-?[\\d.]+)px\\](?:\\s|$)`,
  ).exec(classes);
  assert.ok(value, `${prefix} in ${classes}`);
  return Number(value[1]);
};

test("a named workspace title waits on two lines on a phone, every hero line at its own height", async () => {
  // The hero's lines, from its own classes (workspace-hero.tsx), which its
  // loading state draws with: the title is every in-app page's (decided
  // 2026-10-18, where it had a clamp up to 42px), 28px on 32px lines on a
  // phone and 30px on 36px lines from 621px; the description 10px under it,
  // 12px type on 1.65 lines; the counters' label at 10px and number at 19px,
  // 7px apart, on the page's 1.5.
  assert.equal(heroTitleClass, pageHeadingClass);
  for (const token of ["text-28", "leading-8", "sm:text-30", "sm:leading-9"])
    assert.ok(tokens(heroTitleClass).includes(token), token);
  for (const token of ["mt-2.5", "text-12", "leading-[1.65]"])
    assert.ok(tokens(heroLeadClass).includes(token), token);
  assert.ok(tokens(heroStatLabelClass).includes("text-10"));
  for (const token of ["mt-1.75", "text-19"])
    assert.ok(tokens(heroStatValueClass).includes(token), token);

  const plain = renderToStaticMarkup(createElement(WorkspaceHeroSkeleton));
  const named = renderToStaticMarkup(
    createElement(WorkspaceHeroSkeleton, { named: true }),
  );
  const label = attr(cn(heroStatLabelClass, "h-[1.5em]"));
  const value = attr(cn(heroStatValueClass, "flex h-[1.5em] items-center"));
  for (const html of [plain, named]) {
    assert.ok(
      html.includes(
        `<div class="${attr(heroLeadClass)}"><div class="flex h-[1.65em] items-center">`,
      ),
      "the description waits in the description's classes",
    );
    assert.equal(html.split(`<dt class="${label}">`).length - 1, 3);
    assert.equal(html.split(`<dd class="${value}">`).length - 1, 3);
    // The avatar is round, as on the page (`Avatar`).
    assert.match(html, /<span class="skeleton-block size-16 rounded-full/);
  }
  // One line for a title of one word, 32px and then 36px, as
  // `PageHeaderSkeleton` draws it; for a named one, two 29px bars 6px apart
  // on a phone, the 64px its two lines take.
  assert.doesNotMatch(plain, /h-7\.25/);
  assert.match(
    plain,
    /<div class="grid gap-1\.5"><div class="skeleton-block h-8 w-\[min\(14rem,80%\)\] rounded-8 sm:h-9"><\/div><\/div>/,
  );
  assert.match(
    named,
    /<div class="grid gap-1\.5"><div class="skeleton-block h-8 w-\[min\(14rem,80%\)\] rounded-8 sm:h-9 max-sm:h-7\.25"><\/div><div class="skeleton-block h-7\.25 [^"]*sm:hidden"><\/div><\/div>/,
  );
  assert.equal(29 * 2 + 6, 2 * 32);
  // Who has a named title: anybody else's workspace. The owner's own says so
  // on one line ("Suas avaliações"), so each workspace's loading state draws
  // the named title for a visitor only.
  assert.match(
    await read(`${APP}/reviews/loading.tsx`),
    /<WorkspaceHeroSkeleton named=\{!owner\} \/>/,
  );
  // The wallet's, with "Enviar minérios" under the words for a signed-in
  // visitor, the one reader its hero has an action for (2026-10-21).
  assert.match(
    await read(`${APP}/wallet/[username]/loading.tsx`),
    /<WorkspaceHeroSkeleton named=\{!owner\} action=\{!owner && signedIn\} \/>/,
  );
  // The Galeria's, with the owner's "Publicar na galeria" under it on their
  // own gallery.
  assert.match(
    await read(`${APP}/gallery/[username]/loading.tsx`),
    /<WorkspaceHeroSkeleton named=\{!owner\} action=\{owner\} \/>/,
  );
  // The lists' and the awards' shelves, and the library.
  assert.equal(
    (await read(`${APP}/lists/loading.tsx`)).split("named={!owner}").length - 1,
    2,
  );
  assert.match(
    await read("src/features/library/components/library-skeleton.tsx"),
    /named=\{!owner\}/,
  );
  assert.match(
    await read("src/features/lists/components/lists-by-username.tsx"),
    /"Listas de \{name\}"/,
  );
  assert.match(
    await read(`${APP}/reviews/[username]/page.tsx`),
    /"Avaliações de \{name\}"/,
  );
});

/** A named hero's h1, rendered, with no picture to draw. */
function namedHeading(template: string, name: string) {
  const html = renderToStaticMarkup(
    createElement(WorkspaceHero, {
      profile: {
        username: "ana",
        display_name: name,
        avatar_url: null,
        banner_url: null,
      },
      title: { template, name },
      description: "",
      stats: [],
    }),
  );
  return html.slice(html.indexOf("<h1"), html.indexOf("</h1>") + 5);
}
const LINE = 'class="-my-\\[0\\.15em\\] truncate py-\\[0\\.15em\\]';
const unescape = (html: string) => html.replace(/&#x27;/g, "'");

test("a named workspace title is the two lines it waited in, whatever the name", async () => {
  // A display name can be 80 characters: three or four lines at 28px on a
  // phone, where the skeleton holds two; a short one fit beside the words
  // on one line and landed a line higher. On a phone the title is a grid of
  // exactly two rows, the words and the name, each one line cut with an
  // ellipsis. A clamp to two lines could not keep the accents and tails
  // inside its box without its padding showing the top of the third line.
  const long =
    "Joãozinho Pêgo da Silva Gonçalves Pimentel Araújo Ávila Quiñones";
  for (const [template, first, second, glued] of [
    ["Avaliações de {name}", "Avaliações de", long, ""],
    ["Reseñas de {name}", "Reseñas de", long, ""],
    // English puts the name first, and "'s" stays with it, uncut.
    ["{name}'s reviews", long, "reviews", "&#x27;s"],
  ]) {
    const h1 = namedHeading(template, long);
    // The whole title, in its language's order, as one text: what 621px and
    // up draws, on one line cut like the phone's (the hero has no minimum
    // height to take a second line any more), and on a phone what a screen
    // reader reads, the lines beside it hidden from it. The h1 is in the
    // title's classes.
    const open = `<h1 class="${attr(heroTitleClass)}"><span class="-my-[0.15em] truncate py-[0.15em] block max-sm:sr-only">`;
    assert.ok(h1.startsWith(open), h1.slice(0, 160));
    const whole = h1.slice(open.length, h1.indexOf("</span>"));
    assert.equal(unescape(whole), template.replace("{name}", long));
    const words = `<span ${LINE}">${first === long ? second : first}</span>`;
    const name = `<span class="flex"><span ${LINE} min-w-0">${long}</span>${glued}</span>`;
    assert.match(
      h1,
      new RegExp(
        `<span class="hidden grid-cols-1 max-sm:grid" aria-hidden="true">${first === long ? `${name}${words}` : `${words}${name}`}</span></h1>$`,
      ),
      template,
    );
  }
  // A short name is still on its own line.
  assert.match(
    namedHeading("Listas de {name}", "Ana"),
    new RegExp(`<span ${LINE}">Listas de</span><span class="flex">`),
  );
  // A title of one word is just the h1.
  const plain = renderToStaticMarkup(
    createElement(WorkspaceHero, {
      profile: {
        username: "ana",
        display_name: null,
        avatar_url: null,
        banner_url: null,
      },
      title: "Listas",
      description: "",
      stats: [],
    }),
  );
  assert.ok(plain.includes(`<h1 class="${attr(heroTitleClass)}">Listas</h1>`));
  // Lines only 4px taller than the type would have the ellipsis's overflow
  // cut accents and descenders; the padding gives them room and the margins
  // of the same size take it back, so each line stays 32px. The h1 keeps its
  // own display, so the phone's grid of lines is inside it.
  assert.ok(tokens(heroTitleClass).includes("leading-8"));
  assert.ok(
    !tokens(heroTitleClass).some((token) =>
      /^(?:[a-z-]+:)*(?:block|flex|grid|inline|inline-block|hidden|contents)$/.test(
        token,
      ),
    ),
    heroTitleClass,
  );
  // Every workspace names its owner to a visitor, in three languages, and
  // says "Sua" or "Suas" to its owner on one line, as the library did.
  for (const file of [
    `${APP}/reviews/[username]/page.tsx`,
    `${APP}/gallery/[username]/page.tsx`,
    `${APP}/wallet/[username]/page.tsx`,
    "src/features/awards/components/awards-shelf.tsx",
    "src/features/library/components/library-screen.tsx",
  ])
    assert.match(
      await read(file),
      /\?\s*tri\(\s*lang,\s*"Suas? [^"]+",\s*"Your [^"]+",\s*"Tus? [^"]+",?\s*\)\s*:\s*\{\s*name,\s*template: tri\(\s+lang,\s+"[^"]+ de \{name\}",\s+"\{name\}'s [^"]+",\s+"[^"]+ de \{name\}",\s+\),\s+\}/,
      file,
    );
  assert.match(
    await read("src/features/lists/components/lists-by-username.tsx"),
    /<WorkspaceHero\s+profile=\{profile\}\s+title=\{\{\s+name,\s+template: tri\(\s+lang,\s+"Listas de \{name\}",\s+"\{name\}'s lists",\s+"Listas de \{name\}",\s+\),\s+\}\}/,
  );
  // The owner's lists are a component of their own, on one line only.
  const ownLists = await read(
    "src/features/lists/components/lists-owner-workspace.tsx",
  );
  assert.doesNotMatch(ownLists, /template: tri\(/);
  assert.match(
    ownLists,
    /title=\{tri\(lang, "Suas listas", "Your lists", "Tus listas"\)\}/,
  );
});

test("an empty archive keeps the room of the stream its placeholder drew", async () => {
  const css = await globals();
  // ArchiveStreamSkeleton's card, from its rules: the header's 30px face,
  // the verb, the rating, three copy lines and the footer, 10px apart.
  const height = (selector: string, property = "height") =>
    px(blocks(css, selector)[0], property);
  const inner =
    height(".reviews-loading-entry > div > header > span:first-child") +
    height(".reviews-loading-verb") +
    height(".reviews-loading-rating") +
    3 * height(".reviews-loading-copy span") +
    2 * height(".reviews-loading-copy", "gap") +
    height(".reviews-loading-entry footer", "padding-top") +
    1 +
    height(".reviews-loading-entry footer span") +
    4 * height(".reviews-loading-entry > div", "gap");
  const [desktop, phone] = blocks(css, ".reviews-loading-entry");
  const gap = height(".reviews-loading-stream", "gap");
  const stream = (card: string) =>
    3 * (inner + 2 * px(card, "padding") + 2) + 2 * gap;
  assert.equal(stream(phone), 173.5 * 4);
  assert.equal(stream(desktop), 179.5 * 4);
  const archive = await read(
    "src/features/profile/components/profile-archive.tsx",
  );
  assert.match(
    archive,
    /const empty = entries\.length === 0 && !archive\.error && !archive\.loading;/,
  );
  assert.match(
    archive,
    /empty && "min-h-173\.5 content-start sm:min-h-179\.5"/,
  );
});

test("the moderation console is a window tall in its placeholder and its page", async () => {
  // One page class for both, so the hand-over moves nothing.
  for (const file of [
    `${APP}/moderation/loading.tsx`,
    "src/features/moderation/components/moderation-console.tsx",
  ])
    assert.match(
      await read(file),
      /<main[^>]*className=\{consolePageClass\}/,
      file,
    );
  const skeletons = await read(
    "src/features/moderation/components/console-skeletons.tsx",
  );
  const start = skeletons.indexOf("export const consolePageClass");
  assert.ok(start >= 0, "consolePageClass is gone");
  const page = skeletons.slice(start, skeletons.indexOf(");", start));
  // The page column's gutters and top, as Settings and Arcade open.
  assert.match(page, /\bpageColumnClass\b/);
  // A window tall at every width, so the footer never comes into view.
  assert.match(page, /"[^"]*(?<![\w:-])min-h-lvh\b[^"]*"/);
});

test("the moderation console's title waits at the height it lands", async () => {
  // The row is pulled up by what centring the title in the sections'
  // height adds (5px, 6px from 621px). The loaded header and its
  // placeholder take one class, or the title jumped when the page arrived.
  const console = await read(
    "src/features/moderation/components/moderation-console.tsx",
  );
  assert.match(console, /<header className=\{consoleHeaderClass\}>/);
  const classes = consoleHeaderClass.split(/\s+/);
  assert.ok(classes.includes("-mt-1.25"), consoleHeaderClass);
  assert.ok(classes.includes("sm:-mt-1.5"), consoleHeaderClass);
  const html = renderToStaticMarkup(createElement(ConsoleHeaderSkeleton));
  assert.ok(
    html.startsWith(`<div class="${consoleHeaderClass}">`),
    html.slice(0, 160),
  );
});

test("home's screenshot tiles wait with the caption's lines, in the room the grid keeps", async () => {
  const css = await globals();
  // A tile is the list cards' caption under its picture (card-caption.tsx):
  // its lines 4px apart, 7px under the picture (11px with the gap), the
  // name on one line, the byline, the facts, then two lines of the words at
  // most, 2px under them.
  assert.deepEqual(
    tokens(HIGHLIGHT_SHOT_TILE).filter((name) =>
      /^(?:grid|content-start|gap-)/.test(name),
    ),
    ["grid", "content-start", "gap-[4px]"],
  );
  assert.equal(cardLineGapClass, "gap-[4px]");
  assert.equal(cardPictureSpaceClass, "mb-1.75");
  assert.ok(tokens(cardTitleClass()).includes("truncate"));
  assert.ok(tokens(cardNoteClass).includes("line-clamp-2"));
  assert.ok(tokens(cardNoteClass).includes("leading-normal"));
  // No rule of the home's own sizes or spaces the tile or its lines.
  for (const selector of [
    ".home-highlight-shot",
    ".home-highlight-shot-game",
    ".home-highlight-shot-meta",
    ".home-highlight-shot-author",
  ])
    assert.deepEqual(blocks(css, selector), [], selector);
  // The byline's 18px face, pulled 2px up, as on a list card.
  assert.equal(px(blocks(css, ".list-preview-owner")[0], "margin-top"), -2);
  assert.equal(px(blocks(css, ".list-preview-owner-avatar")[0], "height"), 18);
  assert.ok(1.5 * px(blocks(css, ".list-preview-owner")[0], "font-size") <= 18);
  // The room: the picture's clamp, the four gaps and the 2px either way in
  // px, the 7px and the lines in rem (13.5px, 10.5px and two of 11.5px on
  // the page's 1.5, the byline's 1.125rem), twice and 12px apart from 621px.
  for (const selector of [
    ".home-highlight-photo-loading",
    ".home-highlight-shot-image",
  ])
    assert.ok(
      blocks(css, selector)[0].includes("height: clamp(104px, 9vw, 160px);"),
      selector,
    );
  const fixed =
    4 * bracketPx(cardLineGapClass, "gap") +
    px(blocks(css, ".list-preview-owner")[0], "margin-top") +
    bracketPx(cardNoteClass, "mt");
  // The facts are one line whatever the tile's width, the language or the
  // reading size: the row never wraps and its time gives way with an
  // ellipsis (cardFactTimeClass), at the list card's type. The like and the
  // comment sit at its end, 24px tall (h-6, 1.5rem), taller than the facts'
  // line, so the line is theirs.
  const facts = tokens(cardFactsLineClass);
  assert.ok(facts.includes("flex"), facts.join(" "));
  assert.ok(!facts.includes("flex-wrap"), facts.join(" "));
  assert.equal(typeRem(cardFactsLineClass), typeRem(cardFactsClass));
  assert.deepEqual(tokens(cardFactTimeClass).sort(), [
    "basis-[2em]",
    "grow",
    "max-w-max",
    "min-w-0",
    "truncate",
  ]);
  const button = tokens(reactionClass({ size: "card", kind: "like" }));
  assert.ok(button.includes("h-6"), button.join(" "));
  assert.equal(REACTION_CARD_REM, 1.5);
  assert.ok(REACTION_CARD_REM > 1.5 * typeRem(cardFactsLineClass));
  const lines =
    0.4375 +
    1.5 * typeRem(cardTitleClass()) +
    1.125 +
    REACTION_CARD_REM +
    2 * 1.5 * typeRem(cardNoteClass);
  assert.equal(fixed, 16);
  assert.equal(lines, 6.484375);
  const gap = px(blocks(css, ".home-highlight-photo-grid")[0], "gap");
  assert.equal(gap, 12);
  const tile = `clamp(104px,9vw,160px)_+_${fixed}px_+_${lines}rem`;
  assert.deepEqual(tokens(highlightShotGridClass()), [
    "home-highlight-photo-grid",
    "content-start",
    `min-h-[calc(${tile})]`,
    `sm:min-h-[calc(2*(${tile})_+_${gap}px)]`,
  ]);
  // Two shots or fewer fill one row and keep the room of one.
  assert.deepEqual(tokens(highlightShotGridClass(2)), [
    "home-highlight-photo-grid",
    "content-start",
    `min-h-[calc(${tile})]`,
  ]);
  // The placeholder: four tiles in that grid, each the picture's frame and
  // the caption's lines at their tallest, which is the room's tile.
  const html = renderToStaticMarkup(createElement(HighlightShotsSkeleton));
  assert.ok(
    html.startsWith(
      `<div class="${attr(highlightShotGridClass())}" aria-hidden="true">`,
    ),
  );
  const tiles = html
    .split(`<div class="${attr(HIGHLIGHT_SHOT_TILE)}">`)
    .slice(1);
  assert.equal(tiles.length, 4);
  // The facts' line at the buttons' 24px, with the like's and the
  // comment's placeholders at its end, at their size.
  const reactions = `<span class="${attr(cn(reactionsClass("card"), "ml-auto"))}"><span class="${attr(reactionCardSkeletonClass)}"></span><span class="${attr(reactionCardSkeletonClass)}"></span></span>`;
  assert.ok(tokens(reactionCardSkeletonClass).includes("h-6"));
  assert.ok(
    tokens(reactionCardSkeletonClass).includes(
      tokens(reactionClass({ size: "card", kind: "like" })).find((name) =>
        name.startsWith("rounded-"),
      )!,
    ),
  );
  for (const tile of tiles) {
    assert.match(
      tile,
      /^<span class="skeleton-block home-highlight-photo-loading mb-1\.75"><\/span><span class="flex h-\[1\.5em\] items-center text-\[0\.84375rem\]">.*<span class="-mt-0\.5 flex h-4\.5 [^"]*">.*<span class="flex items-center gap-2\.5 h-6 text-\[0\.65625rem\]">.*<span class="mt-0\.5 block text-\[0\.71875rem\]"><span class="flex h-\[1\.5em\] items-center">.*<span class="flex h-\[1\.5em\] items-center">/,
    );
    assert.ok(tile.includes(`${reactions}</span><span class="mt-0.5 block`));
  }
  // The route draws these tiles; the section's own first read is to draw
  // the same ones, and its tiles are drawn in the same classes and room.
  assert.match(
    await read("src/features/home/components/home-page-skeleton.tsx"),
    /<HighlightShotsSkeleton \/>/,
  );
  const section = await read(
    "src/features/home/components/community-highlights.tsx",
  );
  // Waiting for the gallery's read, and for its words' renderer when a tile
  // has words (`useDescriptionRenderer`), the band is that skeleton.
  assert.match(section, /const shotsWaiting =\s*gallery\.loading \|\|/);
  assert.match(section, /shotsWaiting \? \(\s*<HighlightShotsSkeleton \/>/);
  assert.match(
    section,
    /<div className=\{highlightShotGridClass\(shots\.length\)\}>[\s\S]*className=\{HIGHLIGHT_SHOT_TILE\}[\s\S]*cardPictureSpaceClass[\s\S]*cardTitleLinkClass[\s\S]*list-preview-owner home-highlight-shot-author[\s\S]*<CardFacts\s+line\s+className="home-highlight-shot-meta"\s+reactions=\{\s*<Reactions[\s\S]*className=\{cardFactTimeClass\}[\s\S]*cardNoteClass/,
  );
});

test("home's popular lists hold the room of the tallest card, whatever the lists", async () => {
  const css = await globals();
  const rule = (selector: string) => {
    const [block] = blocks(css, selector);
    assert.ok(block, selector);
    return block;
  };
  const rem = (block: string, property: string) => {
    const value = new RegExp(`(?:^|[;\\s])${property}: ([\\d.]+)rem;`).exec(
      block,
    );
    assert.ok(value, `${property} in ${block}`);
    return Number(value[1]);
  };
  // A card's picture is one frame whatever it previews
  // (listPreviewFrameClass): a panel the card's width at 5:2 and never under
  // 104px, with 7px (mb-1.75, in rem) under it, for a collection's fan and a
  // tierlist's or an edition's board alike, so cards side by side keep one
  // frame and a phone's board is not 67px tall.
  const preview = await read(
    "src/features/lists/components/list-preview-card.tsx",
  );
  const frame = /export const listPreviewFrameClass =\s*"([^"]+)";/.exec(
    preview,
  )?.[1];
  assert.ok(frame, "listPreviewFrameClass");
  assert.deepEqual(
    tokens(frame).filter((name) => /^(?:aspect|mb|min-h)-/.test(name)),
    ["mb-1.75", "aspect-5/2", "min-h-[104px]"],
  );
  assert.match(preview, /cn\(\s*listPreviewFrameClass,\s*"list-preview-stack /);
  assert.match(preview, /cn\(\s*listPreviewFrameClass,\s*"grid /);
  const frameFor = (card: number) => Math.max((card * 2) / 5, 104);
  // A card is a third of the row less its two gaps; on a phone the row
  // scrolls, a card at most 220px, so its frame is the 104px.
  const [wide, phone] = blocks(css, ".home-highlight-list-grid");
  assert.match(wide, /grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  const gap = px(wide, "gap");
  assert.equal(gap, 16);
  assert.match(phone, /grid-auto-columns: min\(64vw, 220px\);/);
  assert.equal(frameFor(220), 104);
  // The gaps of the card and of its link, the byline pulled 2px up, the
  // description 2px down (the caption's, card-caption.tsx), in px; the
  // frame's 7px in rem.
  const fixed =
    px(rule(".list-preview-link"), "gap") +
    3 * px(rule(".list-preview"), "gap") +
    px(rule(".list-preview-owner"), "margin-top") +
    bracketPx(cardNoteClass, "mt");
  // The lines, in rem: two of the name (the home's, on lines of 1.25 and
  // cut at two: the card's `nameLines={2}`), the byline at its 18px face
  // (1.125rem holds it, and the 11px line beside it), the facts' line at
  // the like's and the comment's 24px (REACTION_CARD_REM, taller than the
  // facts on the page's 1.5), two of the description (`leading-normal`,
  // Tailwind's 1.5).
  const homeName = tokens(cardTitleClass({ lines: 2 }));
  assert.ok(homeName.includes("leading-[1.25]"), homeName.join(" "));
  assert.ok(homeName.includes("line-clamp-2"), homeName.join(" "));
  assert.match(preview, /cardTitleClass\(\{ lines: nameLines \}\)/);
  assert.match(
    await read("src/features/home/components/community-highlights.tsx"),
    /<ListPreviewCard\b[^>]*\bnameLines=\{2\}/,
  );
  const note = tokens(cardNoteClass);
  assert.ok(note.includes("leading-normal"), note.join(" "));
  assert.ok(note.includes("line-clamp-2"), note.join(" "));
  assert.equal(px(rule(".list-preview-owner-avatar"), "height"), 18);
  assert.ok(1.5 * rem(rule(".list-preview-owner"), "font-size") <= 1.125);
  assert.ok(REACTION_CARD_REM > 1.5 * typeRem(cardFactsClass));
  assert.match(preview, /<CardFacts\s+reactions=\{\s*<Reactions/);
  const lines =
    2 * 1.25 * typeRem(cardTitleClass({ lines: 2 })) +
    1.125 +
    REACTION_CARD_REM +
    2 * 1.5 * typeRem(cardNoteClass);
  assert.equal(fixed, 16);
  assert.equal(lines, 6.890625);
  // The row reads its width from the box around it (100cqw), so the
  // minimum is the tallest card at the width its cards have: the frame at a
  // third of the row less its gaps, 2/5 of that being (row - 32px) * 2/15.
  assert.equal(
    HIGHLIGHT_LIST_ROW,
    `auto-rows-[minmax(calc(max((100cqw_-_${2 * gap}px)*2/15,104px)_+_${fixed}px_+_${0.4375 + lines}rem),auto)]`,
  );
  const tallest = (row: number, root = 16) =>
    frameFor((row - 2 * gap) / 3) + fixed + (0.4375 + lines) * root;
  // A phone's row (237.25px; the minimum for a 395px card, 291.25px, left
  // about 70px of empty room under a 220px card) and the widest row, below
  // a window about 2300px wide.
  assert.equal(tallest(366), 237.25);
  assert.equal(tallest(1217), 291.25);
  // The placeholder sits in that row: the picture's own frame, one line of
  // the name, the byline, the facts and two lines of the description, each
  // at its height.
  const html = renderToStaticMarkup(createElement(HighlightListsSkeleton));
  assert.ok(
    html.startsWith(
      `<div class="@container" aria-hidden="true"><div class="home-highlight-list-grid *:self-start ${HIGHLIGHT_LIST_ROW}">`,
    ),
  );
  const cards = html.split('<div class="grid min-w-0 content-start gap-1">');
  assert.equal(cards.length - 1, 3);
  const placeholderFrame = attr(cn("skeleton-block", frame)).replace(
    /[.*+?^${}()|[\]\\/]/g,
    "\\$&",
  );
  for (const card of cards.slice(1))
    assert.match(
      card,
      new RegExp(
        `^<span class="${placeholderFrame}"><\\/span><span class="flex h-\\[1\\.25em\\] items-center text-\\[0\\.84375rem\\]">.*<span class="-mt-0\\.5 flex h-4\\.5 [^"]*">.*<span class="flex items-center gap-2\\.5 h-6 text-\\[0\\.65625rem\\]">.*<span class="skeleton-block h-6 [^"]*"><\\/span><span class="skeleton-block h-6 [^"]*"><\\/span><\\/span><\\/span><span class="mt-0\\.5 block text-\\[0\\.71875rem\\]"><span class="flex h-\\[1\\.5em\\] items-center">.*<span class="flex h-\\[1\\.5em\\] items-center">`,
      ),
    );
  // In rem where Tailwind's spacing is: 7px, the four 4px gaps and the 2px
  // either way are 1.4375rem. The frame is the card's on both sides, at any
  // width; the rest is never taller than the row's, at any reading size, so
  // the row's height is the one both sides have.
  const placeholder = (root: number) =>
    (1.4375 + lines - 1.25 * 0.84375) * root;
  assert.equal(placeholder(16), 116.375);
  for (const root of [16, 16 * 1.12, 16 * 1.24])
    assert.ok(
      placeholder(root) <= fixed + (0.4375 + lines) * root,
      `${root}px`,
    );
  // The route draws it, and the section's own first read, and the real row
  // takes the same height in the same box.
  assert.match(
    await read("src/features/home/components/home-page-skeleton.tsx"),
    /<HighlightListsSkeleton \/>/,
  );
  const section = await read(
    "src/features/home/components/community-highlights.tsx",
  );
  assert.match(section, /popular\.loading \? \(\s*<HighlightListsSkeleton \/>/);
  // Each card at its own height at the top of the row, on both sides: a
  // card stretched to the row made the room under a short one part of its
  // link (`.list-preview-link::after` covers the card, inset 0).
  assert.match(
    section,
    /<div className="@container">\s*<div\s*className=\{cn\(\s*"home-highlight-list-grid \*:self-start",\s*HIGHLIGHT_LIST_ROW,?\s*\)\}/,
  );
  assert.match(
    css,
    /\.list-preview-link::after \{[^}]*position: absolute;[^}]*inset: 0;/,
  );
  assert.doesNotMatch(
    css,
    /(?:\.list-preview|\.home-highlight-list-grid > \*)\s*\{[^}]*align-self:/,
  );
  assert.ok(!css.includes(".home-highlight-list-loading"));
});

test("home's featured reviews hold a review card's room under the lists, whatever the reviews", async () => {
  const css = await globals();
  const rule = (selector: string) => {
    const [block] = blocks(css, selector);
    assert.ok(block, selector);
    return block;
  };
  // A review card is a list card's frame, link and caption
  // (review-preview-card.tsx): the frame's class, the name on one line, the
  // byline, the facts with the like and the comment, then the words.
  const card = await read(
    "src/features/reviews/components/review-preview-card.tsx",
  );
  assert.match(card, /cn\(\s*listPreviewFrameClass,\s*"flex /);
  assert.match(
    card,
    /className="list-preview-link group\/card"[\s\S]*cardTitleClass\(\)[\s\S]*className="list-preview-owner"[\s\S]*<CardFacts\s+line\s+reactions=\{\s*<Reactions[\s\S]*className=\{cardFactTimeClass\}[\s\S]*className=\{cardNoteClass\}/,
  );
  assert.doesNotMatch(card, /cardTitleClass\(\{ lines: 2 \}\)/);
  // The row: the lists' grid and its 16px gap, with the room of the
  // tallest review card at the width its cards have. The px parts are the
  // card's gaps, the byline's pull and the words' 2px; the rem parts the
  // frame's 7px, one line of the name on the page's 1.5, the byline's 18px
  // face, the buttons' 24px and two lines of the words.
  const gap = px(blocks(css, ".home-highlight-list-grid")[0], "gap");
  assert.equal(gap, 16);
  const fixed =
    px(rule(".list-preview-link"), "gap") +
    3 * px(rule(".list-preview"), "gap") +
    px(rule(".list-preview-owner"), "margin-top") +
    bracketPx(cardNoteClass, "mt");
  const lines =
    0.4375 +
    1.5 * typeRem(cardTitleClass()) +
    1.125 +
    REACTION_CARD_REM +
    2 * 1.5 * typeRem(cardNoteClass);
  assert.equal(fixed, 16);
  assert.equal(lines, 6.484375);
  assert.equal(
    HIGHLIGHT_REVIEW_ROW,
    `auto-rows-[minmax(calc(max((100cqw_-_${2 * gap}px)*2/15,104px)_+_${fixed}px_+_${lines}rem),auto)]`,
  );
  // The placeholder: three cards in that row, each the frame and the
  // caption's lines at their heights, the name on one line.
  const html = renderToStaticMarkup(createElement(HighlightReviewsSkeleton));
  assert.ok(
    html.startsWith(
      `<div class="@container" aria-hidden="true"><div class="home-highlight-list-grid *:self-start ${HIGHLIGHT_REVIEW_ROW}">`,
    ),
  );
  const cards = html.split(
    `<div class="grid min-w-0 content-start ${cardLineGapClass}">`,
  );
  assert.equal(cards.length - 1, 3);
  const preview = await read(
    "src/features/lists/components/list-preview-card.tsx",
  );
  const frame = /export const listPreviewFrameClass =\s*"([^"]+)";/.exec(
    preview,
  )?.[1];
  assert.ok(frame, "listPreviewFrameClass");
  for (const placeholder of cards.slice(1))
    assert.ok(
      placeholder.startsWith(
        `<span class="${attr(cn("skeleton-block", frame))}"></span><span class="flex h-[1.5em] items-center text-[0.84375rem]">`,
      ) &&
        /<span class="-mt-0\.5 flex h-4\.5 [^"]*">.*<span class="flex items-center gap-2\.5 h-6 text-\[0\.65625rem\]">.*<span class="mt-0\.5 block text-\[0\.71875rem\]"><span class="flex h-\[1\.5em\] items-center">.*<span class="flex h-\[1\.5em\] items-center">/.test(
          placeholder,
        ),
      placeholder,
    );
  // The row's height at any reading size: the bars' lines are the card's,
  // in rem, its four gaps the card's 4px, and the byline's pull and the
  // words' 2px (-mt-0.5 and mt-0.5) cancel out.
  for (const root of [16, 16 * 1.12, 16 * 1.24])
    assert.ok(
      4 * bracketPx(cardLineGapClass, "gap") + lines * root <=
        fixed + lines * root + 1e-9,
    );
  // The route draws it under the lists' placeholder, in the column the page
  // draws; the section's own first read draws it too, and its cards sit in
  // the same row and box.
  const route = await read(
    "src/features/home/components/home-page-skeleton.tsx",
  );
  assert.match(
    route,
    /<div className="home-highlight-lists flex flex-col gap-7">[\s\S]*<HighlightListsSkeleton \/>[\s\S]*<HighlightReviewsSkeleton \/>[\s\S]*home-highlight-shots/,
  );
  const section = await read(
    "src/features/home/components/community-highlights.tsx",
  );
  assert.match(
    section,
    /<div className="home-highlight-lists flex flex-col gap-7">/,
  );
  assert.match(
    section,
    /featured\.loading \? \(\s*<HighlightReviewsSkeleton \/>/,
  );
  assert.match(
    section,
    /<div className="@container">\s*<div\s*className=\{cn\(\s*"home-highlight-list-grid \*:self-start",\s*HIGHLIGHT_REVIEW_ROW,?\s*\)\}\s*>\s*\{reviews\.map\(\(review\) => \(\s*<ReviewPreviewCard/,
  );
});

test("a cover waits with the card's caption, in the library and on a profile", async () => {
  const css = await globals();
  // QuickGameCard: 9px, the name's 11px line on 1.5, 3px, then the meta's
  // two lines of 1.1.
  const [name] = blocks(css, ".quick-game-card h3");
  assert.match(name, /margin: 9px 0 3px;/);
  assert.match(name, /font-size: 0\.6875rem;/);
  assert.match(
    blocks(css, ".quick-card-meta > span")[0],
    /min-height: 2\.2em;/,
  );
  assert.equal(
    renderToStaticMarkup(createElement(CoverCaptionSkeleton)),
    '<span class="block pt-2.25 text-11"><span class="flex h-[1.5em] items-center"><span class="skeleton-block h-3 w-[88%] rounded-4"></span></span><span class="mt-0.75 block h-[2.2em] pt-px"><span class="skeleton-block h-2.5 w-[70%] rounded-4"></span></span></span>',
  );
  const library = renderToStaticMarkup(
    createElement(LibraryCollectionSkeleton),
  );
  assert.equal(
    (
      library.match(
        /<div class="library-loading-card"><i class="skeleton-block"><\/i><span class="block pt-2\.25 text-11">/g,
      ) ?? []
    ).length,
    12,
  );
  // The profile's games, shelf and grid alike, are whole cards in the
  // columns the page's cards take, not fixed 144px covers.
  const profile = await read(
    "src/features/profile/components/layout/block-skeletons.tsx",
  );
  assert.doesNotMatch(profile, /shelf-cover-skeleton/);
  assert.equal((profile.match(/<CoverCardSkeleton\b/g) ?? []).length, 2);
  // On a phone and in a narrow block the shelf slides, 104px a card, as
  // profile.css sizes the real ones.
  assert.match(
    profile,
    /className="max-sm:w-26 max-sm:flex-\[0_0_104px\] @max-\[30rem\]\/block:w-26 @max-\[30rem\]\/block:flex-\[0_0_104px\]"/,
  );
  // profile.css comes with the profile's routes, not the global sheet. The
  // phone's rule and the narrow block's, each sizing the real card.
  const sheet = await read("src/features/profile/styles/profile.css");
  assert.equal(
    (
      sheet.match(
        /\.profile-page \.profile-shelf \.cover-shelf \.quick-game-card\b[^{]*\{\s*flex: 0 0 104px;\s*width: 104px;/g,
      ) ?? []
    ).length,
    2,
  );
});

test("a profile's shortcuts and connections wait at their lines' heights", async () => {
  const sheet = (await read("src/features/profile/styles/profile.css")).replace(
    /\r\n/g,
    "\n",
  );
  // A shortcut, as `.profile-stat-label` stacks it: the 62px circle, 7px,
  // the label's 11px line on the page's 1.5. The count is absolute.
  const [label] = blocks(sheet, ".profile-stat-label");
  assert.equal(px(label, "gap"), 7);
  assert.match(label, /font-size: 0\.6875rem;/);
  const [icon] = blocks(sheet, ".profile-stat-icon");
  assert.equal(px(icon, "height"), 62);
  const shortcut = px(icon, "height") + px(label, "gap") + 11 * 1.5;
  // The strip: its padding (16px, 10px on a phone, written in rem) and its
  // two rules.
  const strips = blocks(sheet, ".profile-stats").filter((block) =>
    /padding: [\d.]+(px|rem) 0;/.test(block),
  );
  const padding = strips.map((block) => {
    const [, value, unit] = /padding: ([\d.]+)(px|rem) 0;/.exec(block)!;
    return Number(value) * (unit === "rem" ? 16 : 1);
  });
  assert.deepEqual(padding, [16, 10, 10]);
  assert.match(strips[0], /border-block: 1px solid/);
  assert.equal(shortcut + 2 * 16 + 2, 119.5);
  assert.equal(shortcut + 2 * 10 + 2, 107.5);
  const blocksSource = await read(
    "src/features/profile/components/layout/blocks/shortcuts-block.tsx",
  );
  assert.match(blocksSource, /"absolute top-0 right-0\.5 /);
  const skeleton = await read(
    "src/features/profile/components/profile-skeleton.tsx",
  );
  assert.match(
    skeleton,
    /className="grid flex-\[0_0_76px\] justify-items-center gap-1\.75"[\s\S]*?<span className="skeleton-block size-15\.5 rounded-full" \/>\s+<span className="flex h-\[1\.5em\] items-center text-11">\s+<span className="skeleton-block h-2\.75 w-14 rounded-4" \/>\s+<\/span>/,
  );
  // The followers and following line: the counts' 12px on 1.5 sets it, the
  // 11px labels beside them sit on their baseline.
  assert.match(
    blocks(sheet, ".profile-connections-summary strong")[0],
    /font-size: 0\.75rem;/,
  );
  assert.match(
    blocks(sheet, ".profile-connections-summary a")[0],
    /font-size: 0\.6875rem;/,
  );
  const connections = skeleton.slice(
    skeleton.indexOf('<div className="profile-connections-summary">'),
  );
  assert.equal(
    (
      connections
        .slice(0, connections.indexOf("</div>"))
        .match(/<span className="flex h-\[1\.5em\] items-center text-12">/g) ??
      []
    ).length,
    2,
  );
});

test("'Alterar capa' cannot make a game's stage taller", async () => {
  const cover = await read(
    "src/features/library/components/cover-selector.tsx",
  );
  // Over the cover's corner below 961px, where the cover's column sets the
  // stage's height; under it from 961px, where the stage's 522px does.
  assert.doesNotMatch(cover, /className="game-cover-change"/);
  assert.match(cover, /"absolute right-1\.5 bottom-1\.5 z-2 /);
  assert.match(
    cover,
    /"min-\[961px\]:static min-\[961px\]:mt-3 min-\[961px\]:min-h-9 /,
  );
  assert.match(cover, /<span className="sr-only min-\[961px\]:not-sr-only">/);
  // Over the cover the chip is 28px, too small for a finger: on a touch
  // screen it answers 44px through an absolute layer, which grows neither
  // the chip nor the column. Only below 961px (Tailwind's max-[961px] is
  // "under 961", the exact rest of min-[961px]): from there the chip is
  // static, and the layer would hang from the cover's column instead.
  assert.match(cover, / z-2 flex min-h-7 /);
  for (const layer of [
    "absolute",
    "-inset-x-1\\.5",
    "-inset-y-2",
    "content-\\[''\\]",
  ])
    assert.match(
      cover,
      new RegExp(`max-\\[961px\\]:pointer-coarse:before:${layer}[ "]`),
      layer,
    );
  assert.doesNotMatch(cover, /(?<!max-\[961px\]:pointer-coarse:)before:/);
  const css = await globals();
  const [stage] = blocks(css, ".game-stage-inner");
  assert.match(stage, /min-height: 522px;/);
  // Its sides are the page's gutters, utilities on the stage
  // (gameGutterClass); the sheet keeps the top and the bottom.
  assert.match(stage, /padding-block: 144px 24px;/);
  // 144 + the tallest cover column from 961px (200px wide at 3:4, then the
  // button's 12px and 36px) + 24 stays under 522.
  assert.ok(144 + (200 * 4) / 3 + 12 + 36 + 24 < 522);
});

test("an award edition waits in its page's header rows", async () => {
  const loading = await read(
    "src/features/awards/components/award-skeleton.tsx",
  );
  // In the page's own column (`listDetailPageClass`, the page column's top,
  // as a list's page), not `.social-page`, whose unlayered 32px top put the
  // edition 21px lower than every other page.
  assert.ok(
    renderToStaticMarkup(createElement(AwardDetailSkeleton)).startsWith(
      `<main class="${attr(cn(listDetailPageClass, "social-skeleton awards-page awards-detail"))}" aria-busy="true"><header class="list-detail-header" aria-hidden="true">`,
    ),
  );
  assert.ok(tokens(listDetailPageClass).includes("pt-5"));
  for (const file of [
    "src/features/awards/components/award-detail.tsx",
    `${APP}/lists/[id]/page.tsx`,
    "src/features/lists/components/list-detail-skeleton.tsx",
  ])
    assert.doesNotMatch(await read(file), /social-page/, file);
  assert.doesNotMatch(loading, /list-detail-loading-header/);
  const page = await read("src/features/awards/components/award-detail.tsx");
  // The same rows, in the same order, as AwardDetail's header, which opens
  // on its title as a list's page does: the eyebrow over it ("2026 · Meus
  // vencedores") is gone from both (2026-10-20).
  let at = 0;
  let pageAt = page.indexOf('<header className="list-detail-header');
  for (const row of [
    'className="list-detail-header',
    "<h1 className={pageHeadingClass}>",
    'className="list-detail-author',
    'className="list-detail-meta flex-wrap"',
    'className="list-detail-social"',
  ]) {
    const inPage = page.indexOf(row, pageAt);
    assert.ok(inPage >= pageAt, `the page draws ${row} in order`);
    pageAt = inPage;
    const next = loading.indexOf(row, at);
    assert.ok(next >= at, `the skeleton draws ${row} in order`);
    at = next;
  }
  // Nothing between the header's opening and the title in either.
  for (const [source, from] of [
    [page, '<header className="list-detail-header">'],
    [loading, '<header className="list-detail-header" aria-hidden="true">'],
  ] as const)
    assert.match(
      source.slice(source.indexOf(from) + from.length),
      /^\s*<h1 className=\{pageHeadingClass\}>/,
    );
});

test("an edition's address waits in the edition, from outside /awards too", async () => {
  // Coming from elsewhere, the boundary on screen is the awards segment's,
  // which is the lists' loading state: for a public id it has to draw the
  // edition, as it draws a list's header for a list's id, not the shelf.
  assert.match(
    await read(`${APP}/awards/loading.tsx`),
    /export \{ default \} from "@\/app\/\[lang\]\/\(platform\)\/lists\/loading";/,
  );
  const shared = await read(`${APP}/lists/loading.tsx`);
  assert.match(shared, /const item = Boolean\(id && contentKey\(id\)\);/);
  assert.match(
    shared,
    /if \(section === "awards"\)\s+return item \? \(\s+<AwardDetailSkeleton \/>\s+\) : \(\s+<AwardsShelfSkeleton owner=\{owner\} \/>/,
  );
  assert.match(
    shared,
    /if \(section === "lists" && item\)\s+return <ListDetailSkeleton signedIn=\{signedIn\} \/>;/,
  );
  // And the edition's own boundary draws the same one.
  const own = await read(`${APP}/awards/[id]/loading.tsx`);
  assert.match(
    own,
    /if \(!contentKey\(id\)\) return <ShelfLoading \/>;\s+return <AwardDetailSkeleton \/>;/,
  );
});

test("the list's more menu sits level with like and share", async () => {
  const css = await globals();
  // The like is utilities in its component now (reaction-classes.ts): at a
  // post's size 32px tall (min-h-8), edged in the card edge (border-edge,
  // `--surface-border`) with 8px corners, as the "..." beside it is. The
  // report button that stood there, the same 32px, is in that menu since
  // 2026-11-26.
  assert.deepEqual(blocks(css, ".content-like"), []);
  const like = tokens(reactionClass({ size: "post", kind: "like" }));
  for (const utility of ["min-h-8", "px-2.5", "border-edge", "rounded-8"])
    assert.ok(like.includes(utility), like.join(" "));
  const more = tokens(listMoreTriggerClass);
  for (const utility of ["size-8", "border", "border-edge", "rounded-8"])
    assert.ok(more.includes(utility), more.join(" "));
  // No touch size of its own: 40px on a phone would make the row taller
  // than the like and share and than its placeholder.
  assert.ok(!more.some((name) => name.startsWith("pointer-coarse:")));
  assert.match(
    await read("src/styles/tokens.css"),
    /--color-edge: var\(--surface-border\);/,
  );
  // The placeholder draws it for every reader, at its size.
  const skeleton = await read(
    "src/features/lists/components/list-detail-skeleton.tsx",
  );
  assert.match(
    skeleton,
    /<span className="skeleton-block size-8 rounded-8" \/>/,
  );
  assert.doesNotMatch(skeleton, /w-23\.5/);
});

test("a copied link keeps its green edge under the pointer", async () => {
  // The site's hover outline (controls.css) drew a 1px accent edge over the
  // green while the pointer stayed on the button. The answers are migrated
  // controls now: `data-ui` keeps that rule off them, and the green edge is
  // their own.
  const source = await read("src/components/shared/share-button.tsx");
  const buttons = [
    ...source.matchAll(
      /<button\s+type="button"\s+className=\{shareActionClass\}[^>]*>/g,
    ),
  ];
  assert.equal(buttons.length, 2);
  for (const [button] of buttons) assert.match(button, /\bdata-ui\b/);
  assert.match(source, /data-success:border-success\/40/);
});

test("the studio waits in the loaded studio's own frames, with its palette, properties and page", async () => {
  const { StudioSkeleton } =
    await import("@/features/profile/studio/studio-skeleton.tsx");
  const { MobileToolbar } =
    await import("@/features/profile/studio/studio-chrome.tsx");
  const ui = await import("@/features/profile/studio/studio-ui.ts");
  const geometry = await import("@/features/profile/studio/studio-geometry.ts");
  const { BLOCKS, BLOCK_CATEGORIES, BLOCK_TYPES } =
    await import("@/features/profile/layout/layout-blocks.ts");
  const html = renderToStaticMarkup(createElement(StudioSkeleton));
  const workspace = await read(
    "src/features/profile/studio/studio-workspace.tsx",
  );
  const stage = await read("src/features/profile/studio/studio-canvas.tsx");
  const attr = (classes: string) =>
    `class="${classes.replaceAll("&", "&amp;").replaceAll(">", "&gt;")}"`;

  // The stage: the workspace's own room and frame on both sides, with no
  // padding of its own on a phone (the canvas's banner reaches the edges).
  assert.match(workspace, /className=\{stageRoomClass\}/);
  assert.match(workspace, /stageFrameClass,\r?\n/);
  assert.ok(html.includes(attr(ui.stageRoomClass)), "the room");
  assert.ok(html.includes(attr(ui.stageFrameClass)), "the frame");
  assert.doesNotMatch(html, /px-3 py-4/);
  // In it, the default profile with the public page's own pieces, under the
  // canvas's room for the section tabs.
  const page = html.slice(html.indexOf("data-stage-skeleton"));
  for (const piece of [
    'class="profile-page"',
    'class="profile-header"',
    'class="profile-stats"',
    "@container/profile",
  ])
    assert.ok(page.includes(piece), piece);
  assert.match(stage, /preview \? stagePreviewTopClass : stageTopClass/);
  assert.ok(page.includes(ui.stageTopClass), "the tabs' room");
  // Laid out at a desktop page's width and zoomed to the frame, as
  // `canvasFrame` does once the room is measured: a fitted frame is that
  // page and the frame's border.
  const gutter = geometry.pageGutter("desktop", { width: "standard" });
  assert.equal(geometry.DESKTOP_PAGE_WIDTH, 1088);
  assert.equal(
    geometry.canvasFrame({ device: "desktop", available: 800, gutter })!.width,
    geometry.DESKTOP_PAGE_WIDTH + 2 * geometry.FRAME_BORDER,
  );
  assert.match(
    page,
    new RegExp(`--stage-page:${geometry.DESKTOP_PAGE_WIDTH}px`),
  );
  assert.ok(
    page.includes(
      "lg:w-[max(100cqw,var(--stage-page))] lg:[zoom:min(1,tan(atan2(100cqw,var(--stage-page))))]",
    ),
  );
  // The workspace draws the same placeholder over its page until the room
  // is measured, instead of a blank frame.
  assert.match(
    workspace,
    /\{!measured && \(\s+<StageSkeleton className="absolute inset-x-0 top-0" \/>\s+\)\}/,
  );
  assert.match(
    workspace,
    /!measured && "relative \[&>\.profile-page\]:invisible"/,
  );
  assert.doesNotMatch(workspace, /!measured && "invisible"/);

  // The palette: the tab row with its fold button, the two-tab row with no
  // label over it (the tab already says "Adicionar"), the search, the
  // templates card, and every category with as many rows as it has blocks.
  assert.match(
    workspace,
    /tabBarClass\(\{\s+className: "min-w-0 flex-1 border-b-0 px-2",\s+\}\)/,
  );
  assert.match(
    html,
    /<span class="flex flex-none items-stretch border-b border-line pr-1"><div aria-hidden="true" class="[^"]*min-w-0 flex-1 border-b-0 px-2"><span class="[^"]*flex-1 basis-0 justify-center px-2">/,
  );
  const rows = (
    html.match(/rounded-9 border border-line bg-inset p-0\.75/g) ?? []
  ).length;
  assert.equal(rows, 3, "Blocos / Imagens, the width and the space");
  assert.match(html, /skeleton-block mx-3 mt-3 block h-9\.5/);
  assert.match(html, /border border-dashed border-line-strong p-2/);
  for (const category of BLOCK_CATEGORIES) {
    const from = html.indexOf(`data-skeleton-category="${category}"`);
    assert.ok(from > 0, category);
    const next = html.indexOf("data-skeleton-category=", from + 1);
    const section = html.slice(
      from,
      next < 0 ? html.indexOf("</span></div>", from) : next,
    );
    assert.equal(
      (
        section.match(/grid grid-cols-\[36px_minmax\(0,1fr\)\] items-start/g) ??
        []
      ).length,
      BLOCK_TYPES.filter((type) => BLOCKS[type].category === category).length,
      category,
    );
  }

  // The properties: their row at the tab row's height, and the page's
  // settings in the panel's group.
  assert.match(
    html,
    /<span class="flex flex-none items-center justify-between gap-2 border-b border-line pr-1 pl-4"><span class="flex min-h-10\.5 items-center text-10">/,
  );
  assert.ok(
    html.includes(
      `data-skeleton-panel-group="true" ${attr(ui.panelGroupClass)}`,
    ),
  );

  // The phone's toolbar, in the toolbar's own columns.
  const toolbar = renderToStaticMarkup(
    createElement(MobileToolbar, {
      lang: "pt-BR",
      preview: false,
      canUndo: false,
      canRedo: false,
      onSheet: () => undefined,
      onPreview: () => undefined,
      onUndo: () => undefined,
      onRedo: () => undefined,
    }),
  );
  assert.ok(toolbar.includes(ui.toolbarGridClass));
  const columns = ui.toolbarGridClass.replace(/[[\]()]/g, "\\$&");
  assert.match(
    html,
    new RegExp(`data-skeleton-toolbar="true" class="[^"]*${columns}`),
  );
  assert.doesNotMatch(html, /grid-cols-6/);

  // The bar's zoom: drawn beside the device switch from the first paint at
  // the zoom button's least size, and kept as a box of that size by the
  // switch until the stage is measured, so the switch never moves when the
  // real zoom arrives.
  const { DeviceSwitch } =
    await import("@/features/profile/studio/studio-top-bar.tsx");
  const topBar = await read("src/features/profile/studio/studio-top-bar.tsx");
  assert.ok(html.includes('<span class="skeleton-block h-8 w-12 rounded-8">'));
  assert.match(
    topBar,
    /data-studio-zoom\s+aria-label=\{label\}\s+className="inline-flex min-h-8 min-w-12 /,
  );
  const unmeasured = renderToStaticMarkup(
    createElement(DeviceSwitch, {
      lang: "pt-BR",
      device: "desktop",
      onChange: () => undefined,
      frame: null,
      zoom: "fit",
      onZoom: () => undefined,
    }),
  );
  assert.ok(
    unmeasured.includes(
      '<span aria-hidden="true" class="min-h-8 min-w-12"></span>',
    ),
    unmeasured,
  );
});

test("the studio's image lists wait in tiles with the tiles' own corners", async () => {
  const library = await read(
    "src/features/profile/studio/studio-media-library.tsx",
  );
  assert.match(
    library,
    /const tileClass =\s+"relative block aspect-video w-full cursor-pointer overflow-hidden rounded-8 /,
  );
  const placeholders = library.match(/"skeleton-block [^"]*"/g) ?? [];
  assert.deepEqual(placeholders, [
    '"skeleton-block aspect-video rounded-8"',
    '"skeleton-block aspect-video rounded-8"',
    '"skeleton-block aspect-[3/4] rounded-8"',
  ]);
});

test("a feed waits in its own columns, its cards at the posts' usual heights", async () => {
  const { StreamSkeleton, STREAM_SKELETON_CARD } =
    await import("@/features/activity/components/stream-skeleton.tsx");
  const { streamColumnsClass, streamFrameClass, streamGapClass } =
    await import("@/features/activity/stream-classes.ts");
  const { ActivityStream } =
    await import("@/features/activity/components/activity-stream.tsx");
  const { BlockSkeleton } =
    await import("@/features/profile/components/layout/block-skeletons.tsx");
  const { createBlock } =
    await import("@/features/profile/layout/layout-blocks.ts");
  const skeleton = (props: Parameters<typeof StreamSkeleton>[0]) =>
    renderToStaticMarkup(createElement(StreamSkeleton, props));
  const cards = (html: string, posts: keyof typeof STREAM_SKELETON_CARD) =>
    html.split(`${STREAM_SKELETON_CARD[posts]}"`).length - 1;

  // The stream's own frame and threshold: two columns where the posts take
  // two (the stream's 856px), one on a phone, at the stream's gaps.
  const reviews = skeleton({ posts: "reviews", count: 4 });
  assert.ok(
    reviews.startsWith(
      `<div class="${streamFrameClass}" aria-busy="true" aria-hidden="true" data-shelf-skeleton="stream"><div class="grid ${streamGapClass(false)} ${streamColumnsClass}">`,
    ),
    reviews,
  );
  assert.equal(cards(reviews, "reviews"), 4);
  assert.ok(
    skeleton({ posts: "updates", count: 6, tight: true }).includes(
      `<div class="grid ${streamGapClass(true)} ${streamColumnsClass}">`,
    ),
  );
  assert.doesNotMatch(skeleton({ posts: "mixed", count: 1 }), /grid-cols-2/);
  const entry = {
    id: "e1",
    kind: "diary",
    profileId: "p1",
    profile: {
      username: "ana",
      display_name: null,
      avatar_url: null,
      verified: false,
    },
    igdbId: 1,
    gameSlug: "celeste",
    game: null,
    playedOn: "2026-10-20",
    spoilers: false,
    visibility: "PUBLIC",
    createdAt: "2026-10-21T12:00:00.000Z",
  };
  const { AppRouterContext } =
    await import("next/dist/shared/lib/app-router-context.shared-runtime");
  const router = {
    back() {},
    forward() {},
    refresh() {},
    push() {},
    replace() {},
    prefetch() {},
  };
  const stream = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(ActivityStream, {
        entries: [entry, { ...entry, id: "e2" }] as never,
        lang: "pt-BR",
      }),
    ),
  );
  assert.ok(stream.startsWith(`<div class="${streamFrameClass}">`), stream);
  assert.ok(
    stream.includes(
      `class="activity-stream grid ${streamGapClass(false)} ${streamColumnsClass}"`,
    ),
  );

  // The heights against what the feed measured (stream-skeleton.tsx): in two
  // columns half the cards and their gaps come within 40px of the median
  // feed at 1440 and at 1920; in one column, within 40px of the middle of
  // what a phone and 768px measured (a share moves with the width there).
  const height = (posts: keyof typeof STREAM_SKELETON_CARD, wide: boolean) =>
    Number(
      (wide ? /@min-\[856px\]\/stream:h-\[(\d+)px\]/ : /^h-\[(\d+)px\]/).exec(
        STREAM_SKELETON_CARD[posts],
      )![1],
    );
  for (const [posts, count, gap, [phone, tablet], measured] of [
    ["reviews", 4, 16, [1064, 1069], [577, 550]],
    ["updates", 6, 10, [1958, 1899], [1073, 1093]],
    ["mixed", 8, 16, [2269, 2570], [1316, 1298]],
  ] as const) {
    const rows = count / 2;
    const wide = rows * height(posts, true) + (rows - 1) * gap;
    for (const median of measured)
      assert.ok(Math.abs(wide - median) <= 40, `${posts}: ${wide} ${median}`);
    const narrow =
      count * height(posts, false) +
      (count - 1) * (posts === "updates" ? 10 : 12);
    const middle = (phone + tablet) / 2;
    assert.ok(Math.abs(narrow - middle) <= 40, `${posts}: ${narrow} ${middle}`);
  }

  // The home's two feeds wait in it, the route's placeholder and the
  // section's own alike, a card for each post they show.
  const home = renderToStaticMarkup(createElement(HomePageSkeleton));
  const recent = home.slice(home.indexOf('class="home-reviews-section"'));
  const latest = home.slice(home.indexOf('class="home-activity-section"'));
  assert.ok(
    home.indexOf("home-activity-section") >
      home.indexOf("home-reviews-section"),
  );
  assert.equal(
    cards(recent.slice(0, recent.indexOf("home-activity-section")), "reviews"),
    4,
  );
  assert.equal(cards(latest, "updates"), 6);
  assert.match(latest, /<div class="grid gap-2\.5 @min-\[856px\]/);
  const feed = await read("src/features/home/components/community-feed.tsx");
  assert.match(
    feed,
    /<StreamSkeleton posts="reviews" count=\{HOME_RECENT_REVIEWS\} \/>/,
  );
  assert.match(
    feed,
    /<StreamSkeleton posts="updates" count=\{HOME_UPDATES\} tight \/>/,
  );
  assert.match(feed, /\.slice\(0, HOME_UPDATES\)/);
  assert.match(feed, /\.slice\(0, HOME_RECENT_REVIEWS\)/);

  // A profile's feed blocks: a card for each post the block asks for, up
  // to six.
  const block = (
    type: "activity" | "reviews",
    config: Record<string, unknown>,
  ) => {
    const base = createBlock(type, `b-${type}`) as unknown as {
      config: Record<string, unknown>;
    };
    return renderToStaticMarkup(
      createElement(BlockSkeleton, {
        block: { ...base, config: { ...base.config, ...config } } as never,
        lang: "pt-BR",
      }),
    );
  };
  assert.equal(cards(block("activity", { count: 20 }), "mixed"), 6);
  assert.equal(cards(block("activity", { count: 4 }), "mixed"), 4);
  assert.equal(
    cards(block("reviews", { count: 3, kinds: "reviews" }), "reviews"),
    3,
  );
  assert.equal(
    cards(block("reviews", { count: 5, kinds: "both" }), "mixed"),
    5,
  );

  // Nothing of the one-column placeholders they replace is left to win
  // over the utilities.
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  assert.doesNotMatch(
    css,
    /\.home-loading-(reviews|rows)|\.skeleton-stream|\.skeleton-entry[ {>]/,
  );
});
