import { randomUUID } from "node:crypto";
import { expect, test, type Page, type Request } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fileReport,
  giveClip,
  giveJourney,
  giveLibrary,
  giveScreenshot,
  makeStaff,
  rebuildCommunityStats,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";

test("a delayed library uses the actual card widths and gaps", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);
  const owner = await createAccount("loadinggrid");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await giveLibrary(
      owner,
      Array.from({ length: 12 }, (_, index) => ({
        game: index + 1,
        status: "PLAYING" as const,
      })),
    );
    await signIn(context, owner);
    await page.route("**/api/v1/profiles/*/library?*", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/pt-BR/library/${owner.username}`);
    const skeleton = page.locator(
      '.library-page:not(.library-loading):visible [data-shelf-skeleton="library"]',
    );
    await expect(skeleton).toBeVisible();
    const covers = skeleton.locator(".library-loading-card > i");
    await expect(covers.first()).toBeVisible();
    await expect(covers.nth(1)).toBeVisible();
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click();
    await covers.first().scrollIntoViewIfNeeded();
    const before = await covers.first().boundingBox();
    const secondBefore = await covers.nth(1).boundingBox();
    expect(before).not.toBeNull();
    expect(secondBefore).not.toBeNull();
    await page.screenshot({
      path: `test-results/library-loading-${test.info().project.name}.png`,
    });
    release();
    await expect(skeleton).toHaveCount(0);
    const real = page.locator(
      '.library-results[data-view="grid"] .quick-cover',
    );
    await expect(real).toHaveCount(12);
    const after = await real.first().boundingBox();
    const secondAfter = await real.nth(1).boundingBox();
    expect(Math.abs(after!.width - before!.width)).toBeLessThan(2);
    expect(Math.abs(after!.height - before!.height)).toBeLessThan(2);
    expect(Math.abs(after!.y - before!.y)).toBeLessThan(4);
    expect(
      Math.abs(secondAfter!.x - after!.x - (secondBefore!.x - before!.x)),
    ).toBeLessThan(2);
    await page.screenshot({
      path: `test-results/library-loaded-${test.info().project.name}.png`,
    });
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await destroyAccount(owner);
  }
});

test("opening Series never inserts a collection while its answer is delayed", async ({
  page,
  context,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);
  const owner = await createAccount("loadingseries");
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    await signIn(context, owner);
    await page.route("**/api/v1/library/series?*", async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`/pt-BR/library/${owner.username}?shelf=series`);
    const workspace = page.locator(
      '.series-workspace[data-loaded="false"]:visible',
    );
    await expect(workspace).toBeVisible();
    await expect(workspace.locator(".library-series-skeleton-row")).toHaveCount(
      6,
    );
    await expect(
      page.locator('[data-shelf-skeleton="library"]:visible'),
    ).toHaveCount(0);
    await page.screenshot({
      path: `test-results/series-loading-${test.info().project.name}.png`,
    });
    release();
    await expect(
      page.locator('.series-workspace[data-loaded="true"]'),
    ).toBeVisible();
    await expect(
      page.locator(".library-series-skeleton-row:visible"),
    ).toHaveCount(0);
    await expect(page.locator(".library-stats-skeleton:visible")).toHaveCount(
      0,
    );
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    await destroyAccount(owner);
  }
});

for (const scope of ["lists", "people", "companies", "reviews"]) {
  test(`a delayed ${scope} search keeps its own result shape`, async ({
    page,
  }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(`**/api/v1/search/${scope}?*`, async (route) => {
      await held;
      await route.fulfill({ json: { data: [], total: 0, total_pages: 0 } });
    });
    try {
      await page.goto(`/pt-BR/search?scope=${scope}`);
      const results = page.locator(".entity-search-results:visible");
      await expect(results).toBeVisible();
      await expect(
        page.locator(".catalog-results-loading-grid:visible"),
      ).toHaveCount(0);
      if (scope === "reviews")
        await expect(
          results.locator('[data-shelf-skeleton="stream"]'),
        ).toBeVisible();
      else
        await expect(results.locator(".entity-result-loading")).toHaveCount(24);
      release();
      await expect(
        results.locator(".entity-result-loading, [data-shelf-skeleton]"),
      ).toHaveCount(0);
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
    }
  });
}

/**
 * How far a page moves when its placeholders give way to it.
 *
 * Every skeleton regression the audit found (the reviews workbench, the
 * moderation rail, the settings tabs, the profile banner) slipped in because
 * only the library and search had a check.
 *
 * A route's skeleton only exists on a navigation inside the site: a full load
 * gets the server's HTML with the page already in it. The first version of
 * this check loaded each address and waited, with no limit, for a placeholder
 * that a server-rendered page never shows, so game, profile, lists and
 * moderation could only hang and were never measured. Each case now starts on
 * a light page in the same shell, has the router prefetch the address (the
 * prefetch is what carries the route's loading state), holds the navigation's
 * own request and the browser's API reads, navigates with the router, waits
 * for the route skeleton, and then lets everything go.
 *
 * Three details of that sequence decide whether the numbers mean anything:
 *
 * - The prefetch is more than one request. The route tree answers first; the
 *   request carrying the route's loading.tsx comes after it, and the router
 *   drops it once it has read that far. Navigating on the first answer put
 *   the platform's generic skeleton on screen instead of the route's in every
 *   probe, so the navigation waits until no prefetch is in flight, and a
 *   case that still gets the generic one fails.
 * - The skeleton used to fade in rising 6px; pages no longer animate in (the
 *   owner's rule, 2026-10-14). It is still measured once any animation on it
 *   and on what it sits in has finished, so a stray one cannot skew a probe.
 * - Replacing the long start page with a short skeleton moves the footer,
 *   which is the navigation's shift, not the hand-over's (0.29 on settings at
 *   1440). Shifts count from the moment the skeleton is on screen and still.
 *
 * Three things are measured across the hand-over:
 *
 * - the layout shift the browser reports (`layout-shift` entries without
 *   recent input, the same sum as CLS), under Google's "good" line. It sees
 *   the page's own placeholders giving way to their content;
 * - how far the first thing under the page's hero moves between the route
 *   skeleton and the settled page, the same element on both sides, and on
 *   some pages a block further down too (home's recent reviews, under the
 *   community highlights; a profile's games, under its shortcuts; the footer
 *   under an empty archive). The browser
 *   reports no shift for that, because the page's elements are new nodes
 *   rather than the skeleton's moved, and that is how the game, profile and
 *   list skeletons came to be 60 to 120px off their pages (measured by hand
 *   in the browser). 8px, twice what the library check allows its covers,
 *   because a route skeleton is drawn without the page's data;
 * - on the moderation console, that the footer is below the window under the
 *   placeholder and under the page. Its five placeholder reports and an empty
 *   queue cannot be the same height, so the console is at least a window
 *   tall instead, and what matters is that the footer never comes into view.
 *
 * The fixture data decides some of the shape. The skeletons draw the common
 * case (a list with a one-line description, an award edition with no rules, a
 * reader with games on a shelf, a game somebody here plays, a moderation
 * queue with reports in it, four community screenshots on the home page), and
 * the cases where a page differs from it are measured too, with the same
 * budgets: a game nobody here has (its community card shows "-" in the row
 * where the player count goes), a game with alternative covers (a visitor on
 * a phone gets "Alterar capa" over the cover's corner), an archive with no
 * reviews and an empty moderation queue. Home's popular lists are whatever
 * the test database holds, and the row keeps the room of the tallest card
 * whichever they are.
 * The player counts come from game_community_stats, which only the catalogue
 * sync rebuilds, so the spec rebuilds it after handing out its shelves, and a
 * game case that cannot get its kind of game fails rather than skips.
 * Settings has its heading in a layout outside the loading boundary, so only
 * the shift applies there. The Studio is outside the site's shell, so its
 * skeleton is looked for in the whole window (`scope`).
 *
 * Desktop project only: it sets both widths itself, a phone's and a wide
 * window's.
 */
const LAYOUT_SHIFT_BUDGET = 0.1;
const LANDMARK_BUDGET = 8;
const PHONE = { width: 390, height: 844 };
const WIDE = { width: 1440, height: 900 };
// Light, in the platform shell, and none of the pages measured.
const START = "/pt-BR/about";
// How long no router prefetch has been in flight before the router is taken
// to hold the loading state: each request of a prefetch starts within a few
// milliseconds of the one before it answering.
const PREFETCH_QUIET_MS = 400;
// Fixture games (src/integrations/igdb/igdb-e2e.ts). Both accounts shelve 1
// to 10. Game 3 is the shape the game skeleton draws: somebody here plays it,
// it has one cover and no Spawnd tab (game 1 has one). Game 2 is the same
// with alternative covers. The game nobody here has is the first of the
// standalone games past the shelved ones (34 to 61), other than the one with
// similar games (39), the expansion (45) and the remake in a series (60),
// that the rebuilt numbers leave without players.
const PLAYED_GAME = 3;
const COVERS_GAME = 2;
const UNPLAYED_GAMES = Array.from(
  { length: 28 },
  (_, index) => 34 + index,
).filter((game) => ![39, 45, 60].includes(game));
// The home page's community screenshots: four, the tiles its skeleton draws
// at 1440 (a phone shows the first two). Of games no case here opens, so no
// game page gains a picture.
const SHOT_GAMES = [5, 6, 7, 8];

type NextWindow = {
  next?: { router: { prefetch(href: string): void; push(href: string): void } };
  __shifts: { value: number; at: number; sources: string[] }[];
};

/** A block measured in the skeleton and in the page, the same on both sides. */
type Landmark = {
  /** What it is, for the failure message. */
  what: string;
  skeleton: string;
  page: string;
  edge: "top" | "bottom";
};

async function edgeOf(page: Page, selector: string, edge: Landmark["edge"]) {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (node, which) => node.getBoundingClientRect()[which] + window.scrollY,
      edge,
      { timeout: 10_000 },
    );
}

/** How far below the window's bottom edge a block starts (negative: in view). */
async function belowWindow(page: Page, selector: string) {
  return page
    .locator(selector)
    .first()
    .evaluate(
      (node) => node.getBoundingClientRect().top - window.innerHeight,
      undefined,
      { timeout: 10_000 },
    );
}

/**
 * Waits until nothing is animating a block or anything it sits in, so its box
 * is where it rests. Endless animations (a placeholder's shimmer) are left
 * out: they never end and move nothing.
 */
async function stillAt(page: Page, selector: string) {
  const outcome = await page
    .locator(selector)
    .first()
    .evaluate(
      async (node) => {
        const moving = document.getAnimations().filter((animation) => {
          const effect = animation.effect as KeyframeEffect | null;
          return (
            Boolean(effect?.target?.contains(node)) &&
            Number.isFinite(Number(effect!.getComputedTiming().endTime))
          );
        });
        const limit = new Promise<string>((resolve) =>
          setTimeout(() => resolve("still animating after 3s"), 3_000),
        );
        return Promise.race([
          Promise.all(
            moving.map((animation) => animation.finished.catch(() => null)),
          ).then(() => "still"),
          limit,
        ]);
      },
      undefined,
      { timeout: 10_000 },
    );
  expect(outcome, selector).toBe("still");
}

async function handOver(
  page: Page,
  path: string,
  landmarks: Landmark[],
  fold: string | null,
  /** Where the route's skeleton is drawn: the platform's content, or the whole window for the editor. */
  scope = ".platform-content",
) {
  const target = new URL(path, "http://localhost").pathname;
  // Every router prefetch on the page, from its start until it answers or
  // the router drops it, watched from before the start page loads: its own
  // links prefetch some of these addresses (the header's, on a wide window),
  // so a watch that began later saw none start for them and waited for one
  // that never came; and the router queues a prefetch behind the ones
  // already running, so all of them count, not only the address's.
  const prefetching = new Set<Request>();
  let quietSince = Date.now();
  const started = (request: Request) => {
    if (request.headers()["next-router-prefetch"]) prefetching.add(request);
  };
  const ended = (request: Request) => {
    if (prefetching.delete(request)) quietSince = Date.now();
  };
  page.on("request", started);
  page.on("requestfinished", ended);
  page.on("requestfailed", ended);
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  try {
    await page.addInitScript(() => {
      const store = window as unknown as NextWindow;
      store.__shifts = [];
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as unknown as {
          value: number;
          hadRecentInput: boolean;
          startTime: number;
          sources?: { node: Node | null }[];
        }[])
          if (!entry.hadRecentInput)
            store.__shifts.push({
              value: entry.value,
              at: entry.startTime,
              // What moved, so a failure names it.
              sources: (entry.sources ?? []).map(({ node }) =>
                node instanceof Element
                  ? [node.tagName.toLowerCase(), ...node.classList]
                      .slice(0, 3)
                      .join(".")
                  : String(node?.nodeName ?? "?").toLowerCase(),
              ),
            });
      }).observe({ type: "layout-shift", buffered: true });
    });
    await page.goto(START);
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.waitForFunction(
      () => Boolean((window as unknown as NextWindow).next?.router),
      undefined,
      { timeout: 30_000 },
    );
    // The navigation's own request waits; the prefetch, which brings the
    // loading state, does not.
    await page.route(
      (url) => url.pathname === target,
      async (route) => {
        const headers = route.request().headers();
        if (headers.rsc === "1" && !headers["next-router-prefetch"]) await held;
        await route.continue();
      },
    );
    await page.route("**/api/v1/**", async (route) => {
      await held;
      await route.continue();
    });
    quietSince = Date.now();
    await page.evaluate(
      (href) => (window as unknown as NextWindow).next!.router.prefetch(href),
      path,
    );
    // Settled: no prefetch in flight for a moment. The address's own may
    // have been fetched already by a link, in which case none starts, and
    // the check after the navigation still says whose skeleton came.
    await expect
      .poll(
        () =>
          prefetching.size === 0 &&
          Date.now() - quietSince >= PREFETCH_QUIET_MS,
        {
          message: `the router's prefetch of ${target} settles`,
          timeout: 15_000,
          intervals: [100],
        },
      )
      .toBe(true);
    await page.evaluate(
      (href) => (window as unknown as NextWindow).next!.router.push(href),
      path,
    );
    // The route's own skeleton is on screen at the new address, not the
    // platform's generic one.
    await expect
      .poll(
        () =>
          page.evaluate(
            ([pathname, within]) => {
              if (location.pathname !== pathname) return "the old address";
              const shown = [
                ...document.querySelectorAll(`${within} [aria-busy='true']`),
              ].filter((node) => (node as HTMLElement).offsetParent !== null);
              if (!shown.length) return "no skeleton";
              return shown.some((node) => node.closest(".page-loading"))
                ? "the platform's generic skeleton"
                : "the route's skeleton";
            },
            [target, scope],
          ),
        { message: `${target} shows its own skeleton`, timeout: 15_000 },
      )
      .toBe("the route's skeleton");
    await stillAt(page, `${scope} [aria-busy='true']:visible`);
    for (const mark of landmarks) await stillAt(page, mark.skeleton);
    // Shifts count from here, two frames after the skeleton came to rest, so
    // the frame that swapped the start page for it is behind the line.
    const from = await page.evaluate(
      () =>
        new Promise<number>((resolve) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => resolve(performance.now())),
          ),
        ),
    );
    const before: number[] = [];
    for (const mark of landmarks)
      before.push(await edgeOf(page, mark.skeleton, mark.edge));
    const foldBefore = fold ? await belowWindow(page, fold) : null;
    release();
    // Settled: no placeholder left on screen for a moment.
    await page.waitForFunction(
      () =>
        document.readyState === "complete" &&
        ![
          ...document.querySelectorAll(".skeleton-block, [aria-busy='true']"),
        ].some((node) => {
          const box = (node as HTMLElement).getBoundingClientRect();
          return (
            (node as HTMLElement).offsetParent !== null &&
            box.top < window.innerHeight
          );
        }),
      undefined,
      { timeout: 30_000 },
    );
    // And none above a measured block, wherever that block is: on a phone it
    // can sit below the window, under sections still on their placeholders.
    for (const mark of landmarks)
      await expect
        .poll(
          () =>
            page.evaluate((selector) => {
              const block = document.querySelector(selector);
              if (!block) return -1;
              const line = block.getBoundingClientRect().top;
              return [
                ...document.querySelectorAll(
                  ".skeleton-block, [aria-busy='true']",
                ),
              ].filter(
                (node) =>
                  (node as HTMLElement).offsetParent !== null &&
                  node.getBoundingClientRect().top < line,
              ).length;
            }, mark.page),
          {
            message: `${mark.what} is on the page with no placeholder above it`,
            timeout: 15_000,
          },
        )
        .toBe(0);
    await page.waitForTimeout(500);
    const drifts: { what: string; drift: number }[] = [];
    for (const [index, mark] of landmarks.entries()) {
      await stillAt(page, mark.page);
      drifts.push({
        what: mark.what,
        drift: (await edgeOf(page, mark.page, mark.edge)) - before[index],
      });
    }
    const foldAfter = fold ? await belowWindow(page, fold) : null;
    const shifts = await page.evaluate(
      (since) =>
        (window as unknown as NextWindow).__shifts.filter(
          (entry) => entry.at >= since,
        ),
      from,
    );
    return {
      shift: shifts.reduce((sum, entry) => sum + entry.value, 0),
      movers: shifts
        .filter((entry) => entry.value >= 0.005)
        .map(
          (entry) =>
            `${entry.value.toFixed(3)} ${entry.sources.join(" + ") || "?"}`,
        )
        .join("; "),
      drifts,
      fold:
        foldBefore !== null && foldAfter !== null
          ? { skeleton: foldBefore, page: foldAfter }
          : null,
    };
  } finally {
    page.off("request", started);
    page.off("requestfinished", ended);
    page.off("requestfailed", ended);
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
}

test.describe("the hand-over from skeleton to page stays within a layout-shift budget", () => {
  // In order, in one worker, because the cases share the accounts below. Not
  // serial: one page off its skeleton must not hide how the others measure.
  test.describe.configure({ mode: "default" });
  // The owner is staff, with a library, three reviews, a public list and
  // five reports filed on other accounts. The reader is somebody else with a
  // library and no reviews, who opens that list and the games: not staff, so
  // no removal control joins the list's buttons. A third account posts the
  // shots the home page shows, and a clip, whose gallery and page are cases
  // of their own.
  let owner: TestAccount | null = null;
  let reader: TestAccount | null = null;
  let photographer: TestAccount | null = null;
  let clipId: string | null = null;
  let journeyId: string | null = null;
  let listId: string | null = null;
  let awardId: string | null = null;
  let unplayedGame: number | null = null;
  const accounts: TestAccount[] = [];

  test.beforeAll(async ({ browser }, testInfo) => {
    // Every case skips on the phone project (it sets its own widths), so
    // nothing is made for it.
    if (!canSignIn || testInfo.project.name !== "desktop-chromium") return;
    const context = await browser.newContext();
    try {
      owner = await createAccount("loadingshift");
      accounts.push(owner);
      reader = await createAccount("loadingreader");
      accounts.push(reader);
      await makeStaff(owner);
      for (const account of [owner, reader])
        await giveLibrary(
          account,
          Array.from({ length: 10 }, (_, index) => ({
            game: index + 1,
            status: "PLAYING" as const,
          })),
        );
      await signIn(context, owner);
      // The owner's archive has something in it; the reader's empty one is
      // its own case.
      for (const game of [1, 2, 3]) {
        const made = await context.request.post("/api/v1/reviews", {
          data: {
            igdb_id: 900_000 + game,
            game_slug: `e2e-game-${game}`,
            title: `Hand-over review ${game}`,
            rating: 80,
            rating_mode: "score_100",
            content: "Uma avaliação para medir a troca do esqueleto.",
            visibility: "PUBLIC",
          },
        });
        expect(made.status(), await made.text()).toBe(201);
      }
      const list = await context.request.post("/api/v1/lists", {
        data: {
          name: "Troca do esqueleto",
          visibility: "PUBLIC",
          description: "Seis jogos para medir a troca.",
        },
      });
      expect(list.status(), await list.text()).toBe(201);
      listId = (await list.json()).data.public_id as string;
      for (const game of [1, 2, 3, 4, 5, 6]) {
        const added = await context.request.post(
          `/api/v1/lists/${listId}/items`,
          { data: { igdb_id: 900_000 + game, game_slug: `e2e-game-${game}` } },
        );
        expect(added.status(), await added.text()).toBe(201);
      }
      // A published edition of awards, the shape its skeleton draws: no
      // rules, so its header is the eyebrow, the title, the author, the
      // meta row and the like and share buttons.
      const award = await context.request.post("/api/v1/awards", {
        data: {
          name: "Troca do esqueleto",
          year: 2026,
          mode: "PERSONAL",
          rules: "",
          source: "CATALOG",
          visibility: "PUBLIC",
          status: "PUBLISHED",
          categories: [
            {
              id: randomUUID(),
              name: "Melhor jogo",
              description: "",
              max_nominees: 3,
              nominees: [900_001, 900_002, 900_003],
              winner: 900_001,
            },
          ],
        },
      });
      expect(award.ok(), await award.text()).toBe(true);
      awardId = (await award.json()).data.public_id as string;
      // A queue with work in it, the console's usual state and what its
      // skeleton draws: five open reports, the reader and four others, filed
      // by the owner (one open report per account and reporter). Whatever
      // else the test database holds, the queue is never shorter than this,
      // where it used to be whatever an earlier run had left: empty on a
      // fresh database, which is a case of its own below.
      for (const label of ["one", "two", "three", "four"]) {
        const reported = await createAccount(`loadingreported${label}`);
        accounts.push(reported);
      }
      for (const target of accounts.filter((account) => account !== owner))
        await fileReport(owner!, target, {
          details: "Uma denúncia para medir a troca do esqueleto.",
        });
      // The home page's community screenshots, from somebody of their own:
      // on the owner's or the reader's account they would join the profile
      // and the archives measured below.
      photographer = await createAccount("loadingshots");
      accounts.push(photographer);
      for (const game of SHOT_GAMES)
        await giveScreenshot(photographer, {
          game,
          description: "Um shot para medir a troca do esqueleto.",
        });
      // Of a game the home's shots already have, so no game page gains one.
      clipId = (
        await giveClip(photographer, {
          game: SHOT_GAMES[0],
          description: "Um clip para medir a troca do esqueleto.",
        })
      ).public_id;

      // A journey of somebody of its own, on a game no case opens, read by a
      // visitor: seventy-five days from its first session to its last, so
      // it covers two months or more and the phone draws the index of them
      // over the path, as the skeleton does.
      const traveller = await createAccount("loadingjourney");
      accounts.push(traveller);
      journeyId = (
        await giveJourney(traveller, {
          game: 9,
          // Short, so the title is one line on a phone, as its skeleton is.
          title: "Uma troca",
          sessions: [
            { daysAgo: 75, minutes: 95, note: "Uma sessão para medir." },
            { daysAgo: 40, minutes: 30 },
            { daysAgo: 3, minutes: 60 },
          ],
        })
      ).public_id;

      // The player counts as the catalogue sync would have them now.
      await rebuildCommunityStats();
      const ids = [PLAYED_GAME, COVERS_GAME, ...UNPLAYED_GAMES].map(
        (game) => 900_000 + game,
      );
      const stats = await context.request.get(
        `/api/v1/games/stats?ids=${ids.join(",")}`,
      );
      expect(stats.status(), await stats.text()).toBe(200);
      const players = new Map(
        (
          (await stats.json()).data as {
            igdb_id: number;
            library_count: number;
          }[]
        ).map((row) => [
          Number(row.igdb_id) - 900_000,
          Number(row.library_count),
        ]),
      );
      for (const game of [PLAYED_GAME, COVERS_GAME])
        expect(
          players.get(game) ?? 0,
          `players of e2e-game-${game} in game_community_stats`,
        ).toBeGreaterThan(0);
      unplayedGame = UNPLAYED_GAMES.find((game) => !players.get(game)) ?? null;
      expect(
        unplayedGame,
        "a fixture game nobody in the test database has",
      ).not.toBeNull();
    } finally {
      await context.close();
    }
  });

  test.afterAll(async () => {
    // One at a time, as every spec deletes its accounts: the suite's rule,
    // which tests/unit/shared/architecture/e2e-teardown.test.mts holds it to.
    for (const account of accounts) await destroyAccount(account);
    // And the player counts back to the rows that are left, so no other
    // spec reads the deleted shelves.
    if (accounts.length) await rebuildCommunityStats();
    accounts.length = 0;
  });

  const gameLandmark: Landmark = {
    // The row of tabs itself on both sides, the first thing under the stage.
    // Its section lets the row's 14px top margin through on both sides now
    // (the skeleton's used to keep it inside), so the row is what is level.
    what: "the tab row",
    skeleton: ".game-route-skeleton > .game-tabs > :first-child",
    page: '.game-page:not([aria-busy="true"]) > .game-tabs > [role="tablist"]',
    edge: "top",
  };
  const reviewsLandmark: Landmark = {
    what: "the archive",
    skeleton: '.reviews-page[aria-busy="true"] > .workspace-page-body',
    page: '.reviews-page:not([aria-busy="true"]) > .workspace-page-body',
    edge: "top",
  };
  const moderationLandmark: Landmark = {
    what: "the queue",
    skeleton: 'main[data-moderation][aria-busy="true"] > div > section',
    page: 'main[data-moderation]:not([aria-busy="true"]) > div > section:not([hidden])',
    edge: "top",
  };
  // The profile's shortcuts on the Studio's stage: the skeleton's, then the
  // canvas's own (inside the layout's root, so not the drawing the
  // workspace shows until it has measured its room).
  const studioStatsLandmark: Landmark = {
    what: "the shortcuts on the stage",
    skeleton: "main[data-studio-skeleton] .profile-stats",
    page: "main[data-studio] [data-profile-layout] .profile-stats",
    edge: "top",
  };
  // The same element on both sides: the footer is the platform layout's, and
  // the hand-over only moves it.
  const footerLandmark: Landmark = {
    what: "the footer",
    skeleton: "footer.platform-footer",
    page: "footer.platform-footer",
    edge: "top",
  };
  const routes: {
    name: string;
    path: () => string;
    as: "owner" | "reader" | null;
    landmarks: Landmark[];
    /** A block that has to stay below the window on both sides. */
    fold?: string;
    widths?: { width: number; height: number }[];
    /** Where its skeleton is drawn, when not in the platform's content. */
    scope?: string;
  }[] = [
    {
      // The intro band, then the recent reviews under the community
      // highlights: the popular lists, in a row that keeps the room of the
      // tallest card whatever the lists are (HIGHLIGHT_LIST_ROW), and the
      // featured reviews under them in a row that keeps a review card's
      // (HIGHLIGHT_REVIEW_ROW), beside the four screenshots, which wait in
      // the tiles they land in (HighlightShotsSkeleton), whether the route
      // or the section itself is waiting. The test data has hundreds of
      // reviews, so the featured row is always there. From 1101px the
      // column of lists and reviews is the taller one, so the recent
      // reviews' top is its bottom.
      name: "home",
      path: () => "/pt-BR",
      as: null,
      landmarks: [
        {
          what: "the intro band",
          skeleton: '[data-page-skeleton="home"] .home-community-intro',
          page: '.home-shell:not([aria-busy="true"]) .home-community-intro',
          edge: "bottom",
        },
        {
          what: "the featured reviews",
          skeleton:
            '[data-page-skeleton="home"] .home-highlight-lists > section:nth-child(2)',
          page: '.home-shell:not([aria-busy="true"]) .home-highlight-lists > section[aria-labelledby="home-featured-reviews-title"]',
          edge: "bottom",
        },
        {
          what: "the recent reviews",
          skeleton: '[data-page-skeleton="home"] .home-reviews-section',
          page: '.home-shell:not([aria-busy="true"]) .home-reviews-section',
          edge: "top",
        },
      ],
    },
    {
      name: "game",
      path: () => `/pt-BR/game/e2e-game-${PLAYED_GAME}`,
      as: null,
      landmarks: [gameLandmark],
    },
    {
      // The reader has the game on a shelf and no run of it: the five
      // actions, the status panel and an empty copies card.
      name: "game, signed in",
      path: () => `/pt-BR/game/e2e-game-${PLAYED_GAME}`,
      as: "reader",
      landmarks: [gameLandmark],
    },
    {
      // Nobody here has it: the community card shows "-" in the row where
      // the player count goes, and keeps its height.
      name: "game nobody here plays",
      path: () => `/pt-BR/game/e2e-game-${unplayedGame}`,
      as: null,
      landmarks: [gameLandmark],
    },
    {
      // "Alterar capa", a chip over the cover's corner below 961px. Only a
      // visitor on a phone: there the cover's column is the tallest thing in
      // the stage, so a button under it pushed the tabs down.
      name: "game with alternative covers",
      path: () => `/pt-BR/game/e2e-game-${COVERS_GAME}`,
      as: null,
      landmarks: [gameLandmark],
      widths: [PHONE],
    },
    {
      name: "profile",
      path: () => `/pt-BR/u/${owner!.username}`,
      as: "owner",
      // The shortcuts strip, then the games under it: the strip's top says
      // the header is level, the games' top that the strip is as tall as
      // the page's (its labels were bars 5.5px shorter than their line).
      landmarks: [
        {
          what: "the stats",
          skeleton: '.profile-page[aria-busy="true"] .profile-stats',
          page: '.profile-page:not([aria-busy="true"]) .profile-stats',
          edge: "top",
        },
        {
          what: "the games",
          skeleton: '.profile-page[aria-busy="true"] .profile-shelf',
          page: '.profile-page:not([aria-busy="true"]) .profile-shelf',
          edge: "top",
        },
      ],
    },
    {
      name: "reviews",
      path: () => `/pt-BR/reviews/${owner!.username}`,
      as: "owner",
      landmarks: [reviewsLandmark],
    },
    {
      // The empty box where the stream of placeholders was, in the room of
      // the three placeholder cards, so the footer under it stays put.
      name: "reviews, empty archive",
      path: () => `/pt-BR/reviews/${reader!.username}`,
      as: "reader",
      landmarks: [reviewsLandmark, footerLandmark],
    },
    {
      // The Galeria's Shots tab: the tabs, the panel of filters (the game,
      // the spoilers and the order) and the heading over the grid, drawn
      // where the gallery lands them.
      name: "gallery",
      path: () => `/pt-BR/gallery/${photographer!.username}`,
      as: null,
      landmarks: [
        {
          what: "the grid",
          skeleton:
            '.reviews-page[aria-busy="true"] [data-shelf-skeleton="gallery"] > :last-child',
          page: '.reviews-page:not([aria-busy="true"]) .screenshot-gallery-grid',
          edge: "top",
        },
      ],
    },
    {
      // A clip's page: the 16:9 player where the skeleton's frame is, and
      // the post beside it (from 1100px) or under it.
      name: "a clip",
      path: () => `/pt-BR/clip/${clipId}`,
      as: null,
      landmarks: [
        {
          what: "the post",
          skeleton: 'main.content-detail-skeleton-clip [data-shot-part="card"]',
          page: 'main.screenshot-page:not([aria-busy="true"]) [data-shot-part="card"]',
          edge: "top",
        },
      ],
    },
    {
      // A journey's page (2026-10-20): the hero with the share alone and no
      // line of facts (the run declared none, and a visitor has no
      // "Editar"), then the path of sessions where the skeleton drew it.
      name: "a journey",
      path: () => `/pt-BR/journal/${journeyId}`,
      as: null,
      landmarks: [
        {
          what: "the path",
          skeleton:
            'main[data-journey-page][aria-busy="true"] [data-journey-path]',
          page: 'main[data-journey-page]:not([aria-busy="true"]) [data-journey-path]',
          edge: "top",
        },
      ],
    },
    {
      name: "lists",
      path: () => `/pt-BR/lists/${owner!.username}`,
      as: "owner",
      landmarks: [
        {
          what: "the collection",
          skeleton: '.lists-page[aria-busy="true"] .workspace-page-body',
          page: '.lists-page:not([aria-busy="true"]) .workspace-page-body',
          edge: "top",
        },
      ],
    },
    {
      name: "a list",
      path: () => `/pt-BR/lists/${listId}`,
      as: "reader",
      landmarks: [
        {
          what: "the like and share row",
          skeleton: ".list-detail-loading .list-detail-social",
          page: 'main:not([aria-busy="true"]) > .list-detail-header .list-detail-social',
          edge: "top",
        },
      ],
    },
    {
      // From outside /awards the awards segment's boundary is the one on
      // screen, and it has to draw the edition, not the awards shelf: until
      // it did, this address waited in a hero and cards.
      name: "an award edition",
      path: () => `/pt-BR/awards/${awardId}`,
      as: "reader",
      landmarks: [
        {
          what: "the like and share row",
          skeleton: 'main.awards-detail[aria-busy="true"] .list-detail-social',
          page: 'main.awards-detail:not([aria-busy="true"]) .list-detail-social',
          edge: "top",
        },
      ],
    },
    {
      name: "settings",
      path: () => "/pt-BR/settings",
      as: "owner",
      landmarks: [],
    },
    {
      // The five open reports filed above.
      name: "moderation",
      path: () => "/pt-BR/moderation",
      as: "owner",
      landmarks: [moderationLandmark],
      fold: "footer.platform-footer",
    },
    {
      // Nothing to show: "Minhas", the reports the owner has claimed, which
      // is none. The skeleton draws its cards before it can know.
      name: "moderation, empty queue",
      path: () => "/pt-BR/moderation?mine=1",
      as: "owner",
      landmarks: [moderationLandmark],
      fold: "footer.platform-footer",
    },
    {
      // The editor, full screen outside the site's shell, where its own
      // skeleton (studio-skeleton.tsx) gives way to the workspace, which
      // draws the same stage until it has measured its room. On a wide
      // window: the palette's first category and the page's settings where
      // the panels put them (the tab row, the "Blocos / Imagens" row, the
      // search and the templates card above the one; the properties' row and
      // the page's header above the other), and the profile's shortcuts on
      // the stage, zoomed to the frame as the workspace zooms the page. The
      // owner has never saved a layout, so the templates card is there.
      name: "studio",
      path: () => "/pt-BR/studio",
      as: "owner",
      scope: "body",
      landmarks: [
        {
          what: "the palette's first category",
          skeleton:
            'main[data-studio-skeleton] [data-skeleton-category="identity"]',
          page: 'main[data-studio] section[aria-labelledby="studio-insert-identity"]',
          edge: "top",
        },
        {
          what: "the page's settings",
          skeleton: "main[data-studio-skeleton] [data-skeleton-panel-group]",
          page: 'main[data-studio] aside[data-studio-panel="properties"] header + section',
          edge: "top",
        },
        studioStatsLandmark,
      ],
      widths: [WIDE],
    },
    {
      // On a phone the panels are sheets: the stage is the whole width, with
      // no margin of its own, and the toolbar sits under it.
      name: "studio on a phone",
      path: () => "/pt-BR/studio",
      as: "owner",
      scope: "body",
      landmarks: [
        studioStatsLandmark,
        {
          what: "the toolbar",
          skeleton: "main[data-studio-skeleton] [data-skeleton-toolbar]",
          page: 'main[data-studio] nav[aria-label="Ferramentas"]',
          edge: "top",
        },
      ],
      widths: [PHONE],
    },
  ];

  for (const route of routes)
    for (const size of route.widths ?? [PHONE, WIDE])
      test(`${route.name} at ${size.width}px`, async ({
        page,
        context,
      }, testInfo) => {
        test.skip(
          testInfo.project.name !== "desktop-chromium",
          "sets both widths itself",
        );
        // Every case reads what beforeAll makes, home's screenshots too.
        test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
        test.setTimeout(90_000);
        await page.setViewportSize(size);
        if (route.as === "owner") await signIn(context, owner!);
        if (route.as === "reader") await signIn(context, reader!);
        // The clip's files, from the fixtures: a poster or a video that
        // failed to load would be the unavailable state, not the page.
        await serveClipMedia(page);
        const { shift, movers, drifts, fold } = await handOver(
          page,
          route.path(),
          route.landmarks,
          route.fold ?? null,
          route.scope,
        );
        testInfo.annotations.push({
          type: "hand-over",
          description:
            [
              `shift ${shift.toFixed(3)}`,
              ...drifts.map(
                ({ what, drift }) => `${what} drift ${drift.toFixed(1)}px`,
              ),
              ...(fold
                ? [
                    `footer below the window by ${fold.skeleton.toFixed(1)}px, then ${fold.page.toFixed(1)}px`,
                  ]
                : []),
            ].join(", ") + (movers ? ` (${movers})` : ""),
        });
        await page.screenshot({
          path: `test-results/handover-${route.name.replace(/\W+/g, "-")}-${size.width}.png`,
        });
        expect(
          shift,
          `${route.name} moved by ${shift.toFixed(3)} at ${size.width}px: ${movers}`,
        ).toBeLessThan(LAYOUT_SHIFT_BUDGET);
        for (const { what, drift } of drifts)
          expect(
            Math.abs(drift),
            `${route.name}: ${what} moved ${drift.toFixed(1)}px from its skeleton at ${size.width}px`,
          ).toBeLessThan(LANDMARK_BUDGET);
        if (fold) {
          expect(
            fold.skeleton,
            `${route.name}: the footer is in view under the skeleton at ${size.width}px`,
          ).toBeGreaterThanOrEqual(0);
          expect(
            fold.page,
            `${route.name}: the footer is in view under the page at ${size.width}px`,
          ).toBeGreaterThanOrEqual(0);
        }
      });
});
