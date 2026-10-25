import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LayoutLoadingStatus } from "@/features/profile/components/layout/layout-loading-status.tsx";
import { MfaChallengeSkeleton } from "@/features/auth/components/mfa-challenge-frame.tsx";
import {
  AuthStepFrame,
  AuthStepSkeleton,
} from "@/features/auth/components/auth-step-frame.tsx";
import { authCardClass } from "@/features/auth/components/auth-ui.ts";

/**
 * The moment a placeholder gives way to the page.
 *
 * Each check here is a defect the loading audit found in the browser or in
 * the code: content re-fading in after its skeleton, server HTML arriving
 * transparent, tab rows drawn six different ways, skeletons for controls a
 * page no longer has, English landmark names on every locale.
 */

const ROOT = process.cwd();
const APP = "src/app/[lang]/(platform)";
// The sign-in pages, outside the site's shell since 2026-10-21.
const ACCESS = "src/app/[lang]/(access)";
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const globals = () => readProjectCss(path.join(ROOT, "src/styles/globals.css"));

test("neither the page nor the route's wait state runs an entrance", async () => {
  const css = await globals();
  // The page that replaces a loading `main` is a new element; an entrance on
  // every `main` started it again from transparent.
  assert.doesNotMatch(css, /\.platform-content > main,/);
  assert.doesNotMatch(
    css,
    /\.platform-content > \.home-shell \{\r?\n {2}animation/,
  );
  // One on the wait state faded the skeleton in at every navigation. Both made
  // the screen flicker while a page rendered, so nothing placed directly in
  // the content frame animates in.
  assert.doesNotMatch(css, /\.platform-content > [^{}]*\{[^}]*animation/);
  // Every route skeleton still marks its root busy: that is how the hand-over
  // checks and assistive technology tell the wait state from the page.
  for (const file of [
    "src/components/shared/page-skeleton.tsx",
    "src/features/home/components/home-page-skeleton.tsx",
    "src/features/profile/components/profile-skeleton.tsx",
    "src/features/library/components/library-skeleton.tsx",
  ])
    assert.match(await read(file), /aria-busy="true"/, file);
});

test("a game card rendered on the server is not sent transparent", async () => {
  const card = await read(
    "src/features/library/components/quick-game-card.tsx",
  );
  // Motion writes `initial` into the server's HTML. Only a card joining a
  // presence list after its first render may start from opacity 0.
  assert.match(card, /useContext\(PresenceContext\) !== null/);
  assert.match(card, /initial=\{still \|\| !joining \? false :/);
});

test("handles and identifiers keep their letters (no contextual alternates)", async () => {
  const base = await read("src/styles/base.css");
  // Inter's alternates drew @33x0caa0b as 33×0caa0b.
  assert.match(base, /"calt" 0/);
  assert.doesNotMatch(base, /"calt" 1/);
});

test("every tab row waits as the shared placeholder, at the tab's height", async () => {
  const tabs = await read("src/components/ui/tabs.tsx");
  // A slot is a tab's own box, so the row lands at 42px plus its divider.
  assert.match(
    tabs,
    /export function TabBarSkeleton[\s\S]*min-h-10\.5[\s\S]*px-3\.5/,
  );
  for (const [file, row] of [
    [
      `${APP}/reviews/loading.tsx`,
      /<TabBarSkeleton count=\{4\} className="mb-3\.5"/,
    ],
    [
      `${APP}/search/loading.tsx`,
      /<TabBarSkeleton\s+count=\{SEARCH_SCOPES\.length\}/,
    ],
    [`${APP}/lists/loading.tsx`, /<TabBarSkeleton count=\{2\} \/>/],
    [`${APP}/game/[slug]/loading.tsx`, /<TabBarSkeleton count=\{5\}/],
    // The Galeria's two tabs, Shots and Clips.
    [
      "src/components/shared/workspace-body-skeletons.tsx",
      /<TabBarSkeleton count=\{2\} className="mb-3\.5"/,
    ],
    [
      "src/features/drafts/components/drafts-skeleton.tsx",
      /className="mt-3\.5 mb-5"/,
    ],
    [
      "src/features/profile/components/profile-subpage-skeleton.tsx",
      /<TabBarSkeleton count=\{2\}/,
    ],
    ["src/features/library/components/library-skeleton.tsx", /count=\{10\}/],
  ] as const)
    assert.match(await read(file), row, file);
  // The search page offers seven scopes, awards included.
  const search = await read(`${APP}/search/loading.tsx`);
  for (const scope of [
    "games",
    "reviews",
    "lists",
    "tierlists",
    "awards",
    "people",
    "companies",
  ])
    assert.match(search, new RegExp(`"${scope}"`), scope);
  // The per-feature pill rows and their copies are gone.
  const css = await globals();
  for (const selector of [
    ".skeleton-tab-row",
    ".catalog-search-scope-loading",
    ".reviews-loading-tabs",
    ".lists-loading-tabs",
    ".profile-loading-tabs",
  ])
    assert.ok(!css.includes(selector), `${selector} is still styled`);
});

test("skeletons draw only what their page draws", async () => {
  // The archive has a tab row and the stream: no workbench, no heading.
  const reviews = await read(`${APP}/reviews/loading.tsx`);
  assert.doesNotMatch(
    reviews,
    /className="[^"]*(workbench|reviews-loading-heading)/,
  );
  // The screenshot gallery does have the workbench, between tabs and heading,
  // and its grid is the gallery's own: the same grid and tile classes, read
  // from one module by both.
  const shots = await read(
    "src/components/shared/workspace-body-skeletons.tsx",
  );
  assert.match(
    shots,
    /<TabBarSkeleton[\s\S]*className=\{collectionToolbarClass\}[\s\S]*className=\{shotGridClass\}[\s\S]*className=\{shotTileClass\}/,
  );
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  assert.match(gallery, /"screenshot-gallery-grid", shotGridClass/);
  assert.match(
    gallery,
    /"screenshot-gallery-slot group\/shot",\s*shotTileClass/,
  );
  // A shot and a clip wait in their page's frame, not the review card: the
  // page's own layout, picture and card classes. Both pages draw one post
  // (`ScreenshotPost`), and each waits in its kind of the one skeleton.
  const detail = await read(
    "src/components/shared/content-detail-skeleton.tsx",
  );
  const post = await read(
    "src/features/screenshots/components/screenshot-post.tsx",
  );
  for (const frame of ["shotLayoutClass", "shotPostClass", "shotBodyClass"]) {
    assert.ok(detail.includes(`className={${frame}}`), `skeleton: ${frame}`);
    assert.ok(post.includes(`className={${frame}}`), `page: ${frame}`);
  }
  for (const [route, kind] of [
    ["shot", "screenshot"],
    ["clip", "clip"],
  ]) {
    assert.match(
      await read(`${APP}/${route}/[id]/page.tsx`),
      /<ScreenshotPost\b/,
    );
    assert.match(
      await read(`${APP}/${route}/[id]/loading.tsx`),
      new RegExp(`<ContentDetailSkeleton kind="${kind}" />`),
    );
  }
  assert.doesNotMatch(detail, /skeleton-review-card/);
  // The lists collection: the tabs, then the panel of controls under them,
  // as the library and the captures draw theirs; no heading.
  const lists = await read(`${APP}/lists/loading.tsx`);
  assert.doesNotMatch(lists, /lists-loading-heading/);
  const listsIndex = lists.slice(
    lists.indexOf("export function ListsIndexSkeleton"),
  );
  assert.ok(
    listsIndex.indexOf("<TabBarSkeleton") > 0 &&
      listsIndex.indexOf("<TabBarSkeleton") <
        listsIndex.indexOf("<ToolbarSkeleton>"),
    "the lists tabs come before the controls",
  );
  assert.match(lists, /<div className=\{collectionToolbarClass\}>/);
  const collection = await read(
    "src/features/lists/components/lists-collection.tsx",
  );
  assert.ok(
    collection.indexOf('role="tablist"') <
      collection.indexOf("className={collectionToolbarClass}"),
    "the page draws them in that order",
  );
  // The game stage has its rail, as the page does at every width.
  const game = await read(`${APP}/game/[slug]/loading.tsx`);
  assert.match(game, /className="game-stage-rail"/);
  // The library no longer draws the bar it moved into the hero: it waits in
  // the hero every workspace has, with its numbers. Who can see it is asked
  // in the privacy settings only (2026-10-21), so neither the page nor its
  // placeholder keeps a side column for it.
  const library = await read(
    "src/features/library/components/library-skeleton.tsx",
  );
  assert.doesNotMatch(library, /library-context-bar/);
  assert.match(library, /<WorkspaceHeroSkeleton/);
  assert.doesNotMatch(library, /<WorkspaceHeroSkeleton[^>]*\bside=\{/);
  const libraryScreen = await read(
    "src/features/library/components/library-screen.tsx",
  );
  assert.match(libraryScreen, /<WorkspaceHero\b/);
  assert.doesNotMatch(libraryScreen, /\bside=\{|LibraryPrivacyControl/);
  // Home: the highlights grid with its two sections, then the reviews.
  const home = await read(
    "src/features/home/components/home-page-skeleton.tsx",
  );
  assert.match(
    home,
    /home-community-highlights[\s\S]*home-highlight-lists[\s\S]*home-highlight-shots[\s\S]*home-reviews-section/,
  );
  assert.doesNotMatch(home, /home-playing-section/);
  // The profile route draws the default layout with the blocks' own
  // placeholders, not a drawing of its own.
  const profile = await read(
    "src/features/profile/components/profile-skeleton.tsx",
  );
  assert.match(profile, /defaultLayout\(\)/);
  assert.match(profile, /<BlockSkeleton block=\{block\} \/>/);
  assert.match(
    await read(`${APP}/u/[username]/loading.tsx`),
    /<ProfileSkeleton \/>/,
  );
});

test("auth wait states use the single-column frame of the page they wait for", async () => {
  // The steps that stand alone (a username, a birth date, a new password)
  // and their wait states draw one frame and one card, from the module both
  // share, where they had two copies of the legacy single-column shell.
  for (const [route, step] of [
    ["auth/reset-password", "password"],
    ["onboarding/username", "username"],
  ]) {
    assert.match(
      await read(`${ACCESS}/${route}/page.tsx`),
      /return \(\s*<AuthStepFrame>/,
      route,
    );
    assert.match(
      await read(`${ACCESS}/${route}/loading.tsx`),
      new RegExp(`return <AuthStepSkeleton step="${step}" />;`),
      route,
    );
  }
  const stepFrame = /^<main class="([^"]+)">/.exec(
    renderToStaticMarkup(createElement(AuthStepFrame, null, "x")),
  )?.[1];
  assert.ok(stepFrame, "the step's page lost its frame");
  for (const step of ["username", "password"] as const) {
    const waiting = renderToStaticMarkup(
      createElement(AuthStepSkeleton, { step }),
    );
    // The card is a size container besides (`@container/auth`), so the
    // skeleton's lines can wrap where the real text does.
    assert.ok(
      waiting.startsWith(
        `<div class="${stepFrame}" aria-busy="true" aria-hidden="true"><div class="${authCardClass} @container/auth">`,
      ),
      waiting.slice(0, 300),
    );
  }
  // The code step's card waits in the frame the page draws it in, from the
  // module both share, so the two cannot drift apart.
  const mfaLoading = await read(`${ACCESS}/auth/mfa/loading.tsx`);
  assert.match(
    await read(`${ACCESS}/auth/mfa/page.tsx`),
    /<MfaChallengeFrame>\s*<MfaChallenge\s+lang=\{lang\}\s+canTrustDevice=\{pending && !current\}\s+signedIn=\{current !== null\}\s*\/>/,
  );
  // With "Confiar neste dispositivo" where the page offers it: the pending
  // challenge of an email and password sign-in, its cookie with no session.
  // The page reads the session from the database; the wait state reads the
  // cookies, which say the same right after such a sign-in. Without the row
  // the code, the button and everything under them dropped about 34px as
  // the page replaced its skeleton.
  // And with the account's pill under the title where a session owes the
  // code (a switch, a passkey or provider sign-in): the page names it there.
  assert.match(
    mfaLoading,
    /const cookie = \(await headers\(\)\)\.get\("cookie"\);\s*return \(\s*<MfaChallengeSkeleton\s+trust=\{hasMfaChallengeCookie\(cookie\) && !hasAuthSessionCookie\(cookie\)\}\s+account=\{hasAuthSessionCookie\(cookie\)\}\s*\/>/,
  );
  const skeleton = (trust: boolean) =>
    renderToStaticMarkup(createElement(MfaChallengeSkeleton, { trust }));
  const offered = skeleton(true);
  const plain = skeleton(false);
  // The row: 12px lines, a second one where the card is too narrow for the
  // Portuguese label, then the form's 16px gap (mt-4) before the cells in
  // place of the picker's 24px (mt-6).
  assert.match(
    offered,
    /<span class="mt-6 flex w-full flex-col text-12"><span class="flex h-lh items-center"><span class="skeleton-block h-3 w-56 max-w-full"><\/span><\/span><span class="flex h-lh items-center @min-\[calc\(13\.5rem\+21px\)\]\/mfa:hidden">/,
  );
  assert.match(
    offered,
    /<span class="mt-4 flex w-full min-w-0 justify-center-safe/,
  );
  assert.doesNotMatch(plain, /text-12/);
  assert.match(
    plain,
    /<span class="mt-6 flex w-full min-w-0 justify-center-safe/,
  );
  // The real row it stands for: one 12px line beside an 18px box, first in a
  // form whose children are 16px apart.
  const form = await read("src/features/auth/components/mfa-challenge.tsx");
  assert.match(
    form,
    /className="mt-6 flex w-full min-w-0 flex-col gap-4"[\s\S]*\{canTrustDevice && \(\s*<label className="flex cursor-pointer items-center gap-2\.5 text-left text-12 text-dim">/,
  );
  // The account's pill: the skeleton's placeholder right under the title,
  // and the page's, the same element, while the list says which account it
  // is, so the help and the code below it never move when it lands.
  const pill =
    /<span class="([^"]+)" aria-hidden="true" data-account-placeholder="true">/;
  const named = renderToStaticMarkup(
    createElement(MfaChallengeSkeleton, { trust: false, account: true }),
  );
  assert.match(
    named,
    /<span class="skeleton-block h-6 w-1\/3"><\/span><\/span><\/span><span class="[^"]+" aria-hidden="true" data-account-placeholder="true">/,
  );
  assert.doesNotMatch(plain, pill);
  assert.doesNotMatch(offered, pill);
  assert.match(
    form,
    /<\/h1>\s*\{signedIn && confirming !== null && \(\s*<ConfirmingAccount account=\{confirming\} lang=\{lang\} \/>\s*\)\}/,
  );
  assert.match(form, /if \(!account\) return <MfaAccountPlaceholder \/>;/);
  const frame = await read(
    "src/features/auth/components/mfa-challenge-frame.tsx",
  );
  assert.match(frame, /<main className=\{frameClass\}>/);
  assert.match(
    frame,
    /<div className=\{frameClass\} aria-busy="true" aria-hidden>\s*<div className=\{mfaCardClass\}>/,
  );
  // forgot-password only redirects, so it has nothing to wait for.
  const entries = await readdir(
    path.join(ROOT, ACCESS, "auth/forgot-password"),
  );
  assert.ok(!entries.includes("loading.tsx"));
});

test("loading files that can never render are gone", async () => {
  // The proxy 308s these legacy profile paths before anything renders.
  for (const route of ["activity", "lists", "library"]) {
    const entries = await readdir(path.join(ROOT, APP, "u/[username]", route));
    assert.ok(!entries.includes("loading.tsx"), route);
  }
  const profile = await readdir(path.join(ROOT, APP, "u/[username]"));
  assert.ok(!profile.includes("shots"));
});

test("no wait state is named in English on every locale", async () => {
  for (const file of [
    "src/components/shared/content-detail-skeleton.tsx",
    "src/features/profile/components/profile-subpage-skeleton.tsx",
    "src/app/[lang]/(platform)/game/[slug]/logs/loading.tsx",
  ])
    assert.doesNotMatch(await read(file), /aria-label="Loading/, file);
  // The long editor's shell, which its lazy loader draws while the chunk
  // downloads, with the length row the editor has at its foot.
  const editor = await read(
    "src/components/shared/rich-text/full-editor-loading.tsx",
  );
  assert.match(editor, /"Carregando o editor de texto…"/);
  assert.match(editor, /"Loading the text editor…"/);
  assert.match(editor, /"Cargando el editor de texto…"/);
  assert.match(
    editor,
    /\n {6}<div className=\{cn\(fullFootClass, "justify-end"\)\} aria-hidden="true">/,
  );
  assert.match(
    await read("src/components/shared/rich-text/lazy-full-editor.tsx"),
    /loading: \(\) => <FullEditorLoading \/>/,
  );
});

test("placeholders share one fill and one pulse", async () => {
  const css = await globals();
  // The notification rows and the editor had their own fills and pulses.
  assert.doesNotMatch(css, /\.notification-skeleton/);
  assert.doesNotMatch(css, /md-editor-loading-pulse/);
  const inbox = await read(
    "src/features/notifications/components/notification-center.tsx",
  );
  assert.match(inbox, /function NotificationSkeleton[\s\S]*skeleton-block/);
  // Opening the inbox is not silent while it loads.
  assert.match(inbox, /aria-busy=\{status === "loading"\}/);
  assert.match(inbox, /role="status"/);
});

test("a profile mounts no live region per placeholder", async () => {
  const blocks = await read(
    "src/features/profile/components/layout/block-skeletons.tsx",
  );
  assert.doesNotMatch(blocks, /^\s+role="status"/m);
});

test("a profile says it is loading once, for the whole layout", async () => {
  const renderer = await read(
    "src/features/profile/components/layout/profile-layout-renderer.tsx",
  );
  // One status inside the layout root, before the sections, and the waiting
  // block's frame marked busy for it to find.
  assert.match(
    renderer,
    /<LayoutPage\b[^>]*\bpage=\{layout\.page\}[^>]*>\s*<LayoutLoadingStatus lang=\{shared\.lang\} \/>/,
  );
  assert.match(
    renderer,
    /<LayoutBlockFrame\s+block=\{block\}[^>]*aria-busy="true"\s*>/,
  );
  assert.equal(renderer.match(/<LayoutLoadingStatus /g)?.length, 1);
  const status = await read(
    "src/features/profile/components/layout/layout-loading-status.tsx",
  );
  assert.match(status, /^"use client";/);
  assert.match(status, /'\[data-layout-block\]\[aria-busy="true"\]'/);
  assert.match(status, /closest\("\[data-profile-layout\]"\)/);
  assert.match(status, /new MutationObserver\(read\)/);
  // Empty on the server, so the region exists before its text does and the
  // first client render matches the HTML.
  for (const lang of ["pt-BR", "en", "es"] as const)
    assert.equal(
      renderToStaticMarkup(createElement(LayoutLoadingStatus, { lang })),
      '<p role="status" class="sr-only"></p>',
    );
});

test("the phone's create button sits in the top bar, over nothing", async () => {
  const action = await read("src/components/layout/quick-create-action.tsx");
  // It floated over the bottom-right corner, which always held something.
  assert.doesNotMatch(action, /fixed right-4 bottom-/);
  const navigation = await read(
    "src/components/layout/platform-navigation.tsx",
  );
  assert.match(
    navigation,
    /<div className="mobile-header-actions">[\s\S]*<QuickCreateAction[\s\S]*placement="bar"/,
  );
  // The bar's legacy panel treatment leaves migrated controls alone, or the
  // filled button would be painted over.
  const css = await globals();
  assert.match(css, /\.mobile-header button:where\(:not\(\[data-ui\]\)\),/);
});
