import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListDetailSkeleton } from "@/features/lists/components/list-detail-skeleton.tsx";
import { ProfileActionsPlaceholder } from "@/features/profile/components/profile-actions-skeleton.tsx";
import { GameRouteSkeleton } from "@/app/[lang]/(platform)/game/[slug]/loading.tsx";

/**
 * Route skeletons that take the reader's shape.
 *
 * A route's loading state knows the address and nothing else, and three
 * pages differ for somebody signed in: the game (the log actions, the status
 * panel and the copies), a profile (a fourth button in its header) and a
 * list (the reader's progress over it; its report is in the "..." every
 * reader gets since 2026-11-26). Drawn for one
 * reader only, they were 60 to 120px off the page for the other, measured in
 * the browser by navigating with the page's request held.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const count = (html: string, pattern: RegExp) =>
  (html.match(pattern) ?? []).length;

test("the skeletons learn who is signed in from the account menu in the sidebar", async () => {
  const viewer = await read("src/components/shared/skeleton-viewer.ts");
  assert.match(viewer, /^"use client";/);
  assert.match(
    viewer,
    /export function useSignedInSkeleton\(\)[\s\S]*document\.querySelector\("\.sidebar \[data-account\]"\) !== null,\s*\(\) => false,/,
  );
  // The signal it reads: the account menu, inside the sidebar, only for
  // somebody signed in.
  const menu = await read("src/components/layout/account-menu.tsx");
  assert.match(menu, /data-ui\s+data-account/);
  const navigation = await read(
    "src/components/layout/platform-navigation.tsx",
  );
  assert.match(
    navigation,
    /<aside className="sidebar [\s\S]*\) : account \? \(\s*<AccountMenu account=\{account\} lang=\{lang\} \/>\s*\) : null\}[\s\S]*<\/aside>/,
  );
});

test("a list waits in its header's own rows, with the reader's progress for somebody signed in", async () => {
  const visitor = renderToStaticMarkup(
    createElement(ListDetailSkeleton, { signedIn: false }),
  );
  const reader = renderToStaticMarkup(
    createElement(ListDetailSkeleton, { signedIn: true }),
  );
  for (const html of [visitor, reader]) {
    // The page's own header and rows, the author's included: the old grid of
    // bars never drew the author and was 38px short before anything else.
    assert.match(
      html,
      /<header class="list-detail-header" aria-hidden="true">/,
    );
    // The title at the scale every in-app page title has (pageHeadingClass).
    assert.match(html, /<h1 class="[^"]*\btext-28\b[^"]*\bsm:text-30\b[^"]*">/);
    assert.match(html, /class="list-detail-author"/);
    assert.match(html, /class="list-detail-meta"/);
    assert.match(html, /class="list-detail-social"/);
    assert.match(html, /class="list-detail-loading-body"/);
  }
  // The same title the page draws for every kind of list (a collection, a
  // tier list, a bingo card), line for line, first in its header with no
  // margin over it, so it opens at the page column's top as every page
  // title does (`listDetailPageClass`; a 9px margin over `.social-page`'s
  // 32px top put a list's title 21px lower than Settings' at 1440px).
  const title = "<h1 className={pageHeadingClass}>";
  assert.ok(
    (
      await read("src/features/lists/components/list-detail-skeleton.tsx")
    ).split(title).length === 2,
  );
  assert.equal(
    (await read("src/app/[lang]/(platform)/lists/[id]/page.tsx")).split(title)
      .length - 1,
    3,
  );
  // The progress panel in ListPlayedStats' own frame, only when signed in.
  const stats = await read(
    "src/features/lists/components/list-played-stats.tsx",
  );
  const frame =
    "mt-4 grid w-full max-w-140 min-w-0 gap-2.5 rounded-10 border border-line bg-panel px-3.5 py-3";
  assert.ok(stats.includes(`className="${frame}"`), "the panel's frame moved");
  assert.ok(reader.includes(`class="${frame}"`));
  assert.ok(!visitor.includes(frame));
  // Like, share and the "..." for everybody: the report moved into that
  // menu with Duplicar (2026-11-26), so a signed-in reader's row is no
  // longer a button longer than a visitor's.
  const social = (html: string) =>
    html.slice(html.indexOf('class="list-detail-social"')).split("</div>")[0];
  assert.equal(count(social(visitor), /skeleton-block/g), 3);
  assert.equal(count(social(reader), /skeleton-block/g), 3);
  assert.match(social(visitor), /skeleton-block size-8 rounded-8/);
});

test("collections and rankings can be reported from their page, as tier lists can", async () => {
  const page = await read("src/app/[lang]/(platform)/lists/[id]/page.tsx");
  // Every branch (a tier list, a bingo card, a collection) draws the more
  // menu for every reader, and offers the report in it under the same
  // condition as before: signed in, and not one of the people who edit the
  // list. Duplicating is offered on anything but somebody else's draft.
  const menus = [
    ...page.matchAll(
      /<ListMoreActions\s+listId=\{list\.id\}\s+name=\{list\.name\}\s+ownerUsername=\{owner\.username\}\s+signedIn=\{Boolean\(user\)\}\s+canDuplicate=\{isOwner \|\| !list\.draft\}\s+canReport=\{Boolean\(user\) && !canEdit\}/g,
    ),
  ];
  assert.equal(menus.length, 3);
  assert.equal(count(page, /<ListMoreActions\b/g), 3);
  assert.doesNotMatch(page, /<ListReport\b/);
  const collection = page.indexOf('list.kind === "TIERLIST"');
  assert.ok(
    menus.some((match) => match.index! > page.indexOf("isRanked", collection)),
    "the collection branch reports too",
  );
});

test("the game stage waits in the signed-in shape or the visitor's", async () => {
  const signedIn = renderToStaticMarkup(
    createElement(GameRouteSkeleton, { signedIn: true }),
  );
  const visitor = renderToStaticMarkup(
    createElement(GameRouteSkeleton, { signedIn: false }),
  );
  const rail = (html: string) =>
    html.slice(html.indexOf('class="game-stage-rail"')).split("</aside>")[0];
  // Signed in: the five actions every reader gets, the status panel and the
  // copies over the share button and the community card.
  assert.match(signedIn, /class="game-log-actions gap-2"/);
  assert.equal(
    count(
      signedIn.slice(signedIn.indexOf("game-log-actions")).split("</div>")[0],
      /skeleton-block/g,
    ),
    5,
  );
  // The status panel at its measured 206px, the empty copies card at 82px.
  assert.match(rail(signedIn), /h-51\.5/);
  assert.match(rail(signedIn), /h-20\.5/);
  // A visitor: no actions, one line where the panel goes, no copies.
  assert.doesNotMatch(visitor, /game-log-actions/);
  assert.doesNotMatch(rail(visitor), /h-51\.5|h-20\.5/);
  assert.match(rail(visitor), /mb-6 flex h-4/);
  // The share button at its 116px, at the rail's right edge at every width
  // (the page's is never full width), and the community card with its
  // player row at 141px, in both. From 960px down (the sheet's
  // `max-width: 960px`, so `max-[961px]`) the card is a 101px row across the
  // rail, under the panel and the column beside it, as on a phone: in that
  // column it ran past the panel and left a blank under it. (145px and 100px
  // while the caption was 10px capitals and a "uloggd" tag opened the player
  // row, 2026-10-26.)
  for (const html of [signedIn, visitor]) {
    assert.match(rail(html), /skeleton-block h-9\.5 w-29 justify-self-end /);
    assert.doesNotMatch(rail(html), /max-sm:w-full/);
    assert.match(
      rail(html),
      /skeleton-block h-35\.25 [^"]*max-\[961px\]:col-span-full max-\[961px\]:h-25\.25"/,
    );
  }
  // What those heights are made of: the caption at 11px on its font's own
  // line, and the player row with no tag in it.
  const stage = await read("src/features/games/styles/game-stage.css");
  assert.match(
    stage,
    /\.game-stage-rail \.game-score-line > span \{[^}]*font: 600 0\.6875rem var\(--interface-font-family\);/,
  );
  assert.match(
    stage,
    /\.game-stage-rail \.game-score-line > \.game-external-score \{[^}]*grid-template-columns: auto minmax\(0, 1fr\);/,
  );
  assert.doesNotMatch(stage, /\.game-external-score > span/);
  assert.doesNotMatch(
    rail(signedIn),
    /max-\[960px\]:/,
    "the rail's variants end where the sheet's rule does",
  );
  // The page draws that row for every game, so the card is one height and
  // the skeleton can draw it.
  const card = (await read("src/app/[lang]/(platform)/game/[slug]/page.tsx"))
    .split('<div className="game-score-line">')[1]
    .split("</aside>")[0];
  assert.match(card, /^\s*<span>[\s\S]*<div className="game-external-score">/);
  assert.doesNotMatch(card, /&& \(\s*<div className="game-external-score">/);
  // With no count it has "-" in the count's place, as the score above does.
  // It said nobody here had the game, but the counts are a snapshot rebuilt
  // every few minutes and their read can fail: the first person to shelve a
  // game read "nobody" beside their own status.
  const row = card.split('<div className="game-external-score">')[1];
  // The row opens on its count: the "uloggd" tag before it said again what
  // the line above says, that the figures are uloggd's (2026-10-26).
  assert.match(row, /^\s*<strong>/);
  // The card's caption is written as the words are, not in capitals.
  assert.match(
    card,
    /^\s*<span>\s*\{tri\(\s*lang,\s*"Nota da comunidade",\s*"Community score",\s*"Nota de la comunidad",?\s*\)\}\s*<\/span>/,
  );
  assert.match(
    row,
    /<strong>\s*\{activity && activity\.libraryCount > 0\s*\? activity\.libraryCount\.toLocaleString\(lang\)\s*: "-"\}\s*<\/strong>/,
  );
  assert.doesNotMatch(card, /Ninguém por aqui|Nobody here|Nadie por aquí/);
  // One is singular in every language ("1 jogadores" was on the page); the
  // "-" with no count reads with the plural.
  assert.match(
    row,
    /activity\?\.libraryCount === 1\s*\? tri\(lang, "jogador", "player", "jugador"\)\s*: tri\(lang, "jogadores", "players", "jugadores"\)/,
  );
  assert.match(
    row,
    /activity\.completedCount === 1\s*\? tri\(lang, "terminou", "finished", "terminó"\)\s*: tri\(lang, "terminaram", "finished", "terminaron"\)/,
  );
  assert.match(
    card,
    /communityRating\.count === 1\s*\? tri\(\s*lang,\s*"avaliação no uloggd",\s*"rating on uloggd",\s*"valoración en uloggd",\s*\)/,
  );
  // What the page does for each: the actions and the copies only for a
  // signed-in reader, one sentence in place of the panel otherwise.
  const page = await read("src/app/[lang]/(platform)/game/[slug]/page.tsx");
  assert.match(page, /\{user && \(\s*<GameLogActions/);
  assert.match(
    await read("src/features/library/components/game-copies.tsx"),
    /if \(!enabled\) return null;/,
  );
  assert.match(
    await read("src/features/library/components/game-action-panel.tsx"),
    /if \(!enabled\)\s*return \(\s*<p className="game-actions-signed-out">/,
  );
  // And the route asks who is reading.
  assert.match(
    await read("src/app/[lang]/(platform)/game/[slug]/loading.tsx"),
    /^"use client";[\s\S]*const signedIn = useSignedInSkeleton\(\);\s*return <GameRouteSkeleton signedIn=\{signedIn\} \/>;/,
  );
});

test("a profile's header waits with as many buttons as it will have", async () => {
  const placeholders = (signedIn: boolean) =>
    count(
      renderToStaticMarkup(
        createElement(ProfileActionsPlaceholder, { signedIn }),
      ),
      /skeleton-block/g,
    );
  assert.equal(placeholders(false), 3);
  assert.equal(placeholders(true), 4);
  // The page: the more menu and the awards link for everybody, then two for
  // the owner, the follow button for anybody else and the minerals for a
  // signed-in one.
  const parts = await read(
    "src/features/profile/components/layout/blocks/block-parts.tsx",
  );
  const actions = parts.slice(parts.indexOf("export function IdentityActions"));
  for (const control of [
    "<ProfileActions",
    '"Premiações"',
    '"Editar perfil"',
    '"Personalizar"',
    "<FollowButton",
  ])
    assert.ok(actions.includes(control), control);
  assert.match(actions, /\{viewerId && \(\s*<SendMinerals/);
  // In two pairs that wrap as pairs, so a phone's two rows are two and two
  // ("Personalizar" was left alone on the second), and the placeholder draws
  // the same pairs in the same classes.
  const pair = /export const PROFILE_ACTION_PAIR =\s*"([^"]+)";/.exec(
    parts,
  )?.[1];
  assert.ok(pair, "the header's pairs");
  assert.equal(count(actions, /className=\{PROFILE_ACTION_PAIR\}/g), 3);
  for (const signedIn of [false, true])
    assert.equal(
      renderToStaticMarkup(
        createElement(ProfileActionsPlaceholder, { signedIn }),
      ).split(`<div class="${pair}">`).length - 1,
      2,
    );
  const skeleton = await read(
    "src/features/profile/components/profile-skeleton.tsx",
  );
  assert.match(skeleton, /<ProfileActionsSkeleton \/>/);
  assert.doesNotMatch(skeleton, /className="profile-action-cluster"/);
});
