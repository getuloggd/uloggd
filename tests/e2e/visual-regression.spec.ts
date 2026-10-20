import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  fixtureQuery,
  giveClip,
  giveJourney,
  giveLibrary,
  giveScreenshot,
  giveShowcase,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";

/**
 * Pixel diffs of the main pages, for a styling migration that must not move
 * anything it did not mean to.
 *
 *   VISUAL=1 npx playwright test visual-regression --update-snapshots  baseline
 *   VISUAL=1 npx playwright test visual-regression                     compare
 *
 * Off unless VISUAL is set: it is a tool for reviewing a change, not a gate,
 * and its baseline lives in .visual/ (ignored by git) on the machine that took
 * it. The account it photographs is created once and kept, so names and data
 * are the same from run to run; times are hidden, motion is off, and the
 * community feed (which other tests write to) is left out. A page that differs
 * fails softly and leaves expected, actual and diff images in test-results.
 */
const ROOT = join(process.cwd(), ".visual");
const STATE = join(ROOT, "state.json");
const VIEWPORTS = [
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1440, height: 900 },
];

type State = {
  account: TestAccount;
  review: string;
  lists: string[];
  shot: string;
  /** Added with the Galeria's clips; a state saved before has none yet. */
  clip?: string;
  journey: string;
  award: string;
};

async function seed(baseURL: string, page: Page): Promise<State> {
  const account = await createAccount("visual");
  await fixtureQuery(
    account,
    "update public.profiles set display_name=$2, bio=$3 where id=$1",
    [
      account.id,
      "Visual Fixture",
      "Uma bio estável para as fotos de comparação.",
    ],
  );
  await giveLibrary(
    account,
    Array.from({ length: 10 }, (_, index) => ({
      game: index + 1,
      status: (["PLAYING", "BACKLOG", "COMPLETED"] as const)[index % 3],
      daysAgo: index,
    })),
  );
  const journey = await giveJourney(account, {
    game: 3,
    title: "Jornada de comparação",
    sessions: [
      { daysAgo: 3, minutes: 95, note: "Primeira sessão", marksStart: true },
      { daysAgo: 1, minutes: 40, note: "Segunda sessão" },
    ],
  });
  const shot = await giveScreenshot(account, {
    game: 1,
    description: "Shot de comparação",
  });
  const clip = await giveClip(account, {
    game: 2,
    description: "Clip de comparação",
  });
  await giveShowcase(
    account,
    "## Vitrine\n\n!game:grid(e2e-game-1, e2e-game-2, e2e-game-3)\n\n!game(e2e-game-4)",
  );
  await signIn(page.context(), account);
  const request = page.context().request;
  const review = await request.post(`${baseURL}/api/v1/reviews`, {
    data: {
      igdb_id: 900001,
      game_slug: "e2e-game-1",
      title: "Avaliação de comparação",
      rating: 85,
      rating_mode: "score_100",
      content: "Texto fixo da avaliação de comparação.",
      visibility: "PUBLIC",
    },
  });
  expect(review.ok(), await review.text()).toBe(true);
  const lists: string[] = [];
  for (const kind of ["COLLECTION", "TIERLIST"]) {
    const made = await request.post(`${baseURL}/api/v1/lists`, {
      data: { name: `Lista ${kind} de comparação`, kind },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const list = (await made.json()).data;
    for (let game = 1; game <= 6; game += 1)
      await request.post(`${baseURL}/api/v1/lists/${list.id}/items`, {
        data: { igdb_id: 900000 + game, game_slug: `e2e-game-${game}` },
      });
    lists.push(list.public_id);
  }
  const award = await request.post(`${baseURL}/api/v1/awards`, {
    data: {
      name: "Premiação de comparação",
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
          nominees: [900001, 900002, 900003],
          winner: 900001,
        },
      ],
    },
  });
  expect(award.ok(), await award.text()).toBe(true);
  return {
    account,
    review: (await review.json()).data.public_id,
    lists,
    shot: shot.public_id,
    clip: clip.public_id,
    journey: journey.public_id,
    award: (await award.json()).data.public_id,
  };
}

test.describe("visual regression", () => {
  test.skip(!process.env.VISUAL, "a review tool: set VISUAL=1 to run it");
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("main pages look as they did", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop-chromium", "takes its own widths");
    test.setTimeout(30 * 60_000);
    mkdirSync(ROOT, { recursive: true });
    const context = await browser.newContext({
      baseURL,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();
    let state: State | null = existsSync(STATE)
      ? JSON.parse(readFileSync(STATE, "utf8"))
      : null;
    if (state) {
      const alive = await fixtureQuery(
        state.account,
        "select 1 from public.profiles where id=$1",
        [state.account.id],
      ).catch(() => []);
      if (!alive.length) state = null;
    }
    if (!state) {
      state = await seed(baseURL!, page);
      writeFileSync(STATE, JSON.stringify(state, null, 2));
    }
    // A state saved before clips gets its clip now, so the baseline's other
    // pages stay the ones it was taken from.
    if (!state.clip) {
      state.clip = (
        await giveClip(state.account, {
          game: 2,
          description: "Clip de comparação",
        })
      ).public_id;
      writeFileSync(STATE, JSON.stringify(state, null, 2));
    }
    await serveClipMedia(page);
    await signIn(context, state.account);
    // Cookies already answered, so the banner is not in every picture.
    await context.addInitScript(() =>
      window.localStorage.setItem(
        "uloggd_cookie_preferences_v1",
        JSON.stringify({ necessary: true }),
      ),
    );

    const u = state.account.username;
    const routes: Array<[string, string]> = [
      ["profile", `/pt-BR/u/${u}`],
      ["stats", `/pt-BR/u/${u}/stats`],
      ["connections", `/pt-BR/u/${u}/connections`],
      ["library", `/pt-BR/library/${u}`],
      // The shortcut's destination: /pt-BR/lists answers a meta refresh whose
      // leftover prefetches keep networkidle from coming while a route
      // intercepts the page (responsive-overflow.spec.ts says more).
      ["lists", `/pt-BR/lists/${u}`],
      ["list", `/pt-BR/lists/${state.lists[0]}`],
      ["tierlist", `/pt-BR/lists/${state.lists[1]}`],
      ["review", `/pt-BR/review/${state.review}`],
      ["reviews", `/pt-BR/reviews/${u}`],
      ["shot", `/pt-BR/shot/${state.shot}`],
      ["clip", `/pt-BR/clip/${state.clip}`],
      // Named as before the Galeria, so a baseline taken at /shots compares
      // with the page that replaced it.
      ["shots", `/pt-BR/gallery/${u}`],
      ["clips", `/pt-BR/gallery/${u}?kind=clips`],
      ["journal", `/pt-BR/journal/${state.journey}`],
      ["award", `/pt-BR/awards/${state.award}`],
      ["search", "/pt-BR/search?q=e2e"],
      ["search-people", `/pt-BR/search?q=${u}&scope=people`],
      ["game", "/pt-BR/game/e2e-game-1"],
      ["settings", "/pt-BR/settings"],
      ["settings-profile", "/pt-BR/settings/profile"],
      ["drafts", "/pt-BR/drafts"],
      ["legal", "/pt-BR/legal/terms"],
      ["developers", "/pt-BR/developers"],
      ["verification", "/pt-BR/verification"],
    ];
    const only = process.env.VISUAL_ONLY?.split(",").filter(Boolean);
    for (const [name, route] of routes) {
      if (only && !only.includes(name)) continue;
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        await page.goto(route, { waitUntil: "networkidle", timeout: 60_000 });
        // Times are hidden but still take their width, and "há 5 horas"
        // becomes "há 1 dia" as the clock moves: the same text everywhere,
        // so a row does not change width between runs.
        await page.evaluate(() => {
          for (const time of document.querySelectorAll("time"))
            time.textContent = "há 1 dia";
        });
        await page.addStyleTag({
          content:
            "time,.cookie-banner,nextjs-portal,[data-toc-popover-trigger],#nd-toc{visibility:hidden!important}",
        });
        // Walk to the end and back: cards that reveal on scroll would
        // otherwise be photographed before they appear, on some runs only.
        await page.evaluate(async () => {
          for (let y = 0; y < document.body.scrollHeight; y += 600) {
            window.scrollTo(0, y);
            await new Promise((done) => requestAnimationFrame(done));
          }
          window.scrollTo(0, 0);
        });
        // Settled: nothing still loading (a skeleton showing, or a region
        // marked busy) for half a second. networkidle comes before a streamed
        // section has painted, which photographed some pages half drawn.
        await page
          .waitForFunction(
            () => {
              const busy =
                [
                  ...document.querySelectorAll(
                    ".skeleton-block, [aria-busy='true']",
                  ),
                ].some((node) => (node as HTMLElement).offsetParent !== null) ||
                // A streamed section Next has received but not yet moved into
                // place waits in a hidden div at the end of the body.
                document.querySelector("body > div[hidden][id^='S:']") !==
                  null ||
                document.readyState !== "complete" ||
                // Motion animates in JavaScript, which animations:"disabled"
                // does not reach: an entrance still under way leaves an inline
                // opacity below 1 on what it is fading in.
                [
                  ...document.querySelectorAll<HTMLElement>(
                    "[style*='opacity']",
                  ),
                ].some((node) => {
                  const value = Number.parseFloat(node.style.opacity);
                  return value > 0 && value < 1;
                }) ||
                [
                  ...document.querySelectorAll<HTMLElement>(
                    "[style*='opacity: 0']",
                  ),
                ].some((node) => node.getBoundingClientRect().height > 0);
              const win = window as unknown as { quietSince?: number };
              if (busy) win.quietSince = undefined;
              else win.quietSince ??= performance.now();
              return !busy && performance.now() - win.quietSince! > 500;
            },
            undefined,
            { timeout: 15_000, polling: 100 },
          )
          .catch(() => {});
        // Soft, so one page that moved does not hide the others. A failure
        // leaves expected, actual and diff images in test-results.
        await expect
          .soft(page)
          .toHaveScreenshot(`${name}@${viewport.width}.png`, {
            fullPage: true,
            animations: "disabled",
            caret: "hide",
            maxDiffPixels: 0,
            timeout: 15_000,
          });
      }
    }
    await context.close();
  });
});
