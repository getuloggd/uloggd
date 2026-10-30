import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveClip,
  giveJourney,
  giveLibrary,
  giveScreenshot,
  giveShowcase,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveClipMedia } from "./fixtures/clip-media";

/**
 * No page scrolls sideways by accident, at any of the widths people use.
 *
 * Every main page, signed in with an account that has something on each of
 * them (a long name, a library, a journey, a shot and a clip, a review, a
 * list, a tierlist, a pyramid, a bingo card, an award), at phone, tablet and
 * desktop widths and in landscape.
 * A page that is wider than the window is reported with the elements that
 * stick out, so the cause is named rather than hidden with overflow-x on the
 * body. Something that scrolls sideways on purpose (a shelf, a table) is
 * inside a scroller that fits the window, and is not counted.
 */
const VIEWPORTS = [
  { width: 320, height: 700 },
  { width: 360, height: 800 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 412, height: 915 },
  { width: 768, height: 1024 },
  { width: 1366, height: 768 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
  // Phones turned sideways.
  { width: 844, height: 390 },
  { width: 915, height: 412 },
];

type Overflow = { selector: string; right: number; width: number };

/**
 * A pyramid full to its base: k games in the k-th row from the top, 15 from
 * the catalogue, which a board keeps since 0142.
 */
async function fillPyramid(request: APIRequestContext, listId: string) {
  const read = await request.get(`/api/v1/lists/${listId}/tiers`);
  expect(read.ok(), await read.text()).toBe(true);
  const tiers = (
    (await read.json()).data.tiers as {
      id: string;
      label: string;
      color: string;
      position: number;
    }[]
  )
    .map(({ id, label, color, position }) => ({ id, label, color, position }))
    .sort((a, b) => a.position - b.position);
  let game = 0;
  const items = tiers.flatMap((tier, row) =>
    Array.from({ length: row + 1 }, (_, position) => {
      game += 1;
      return {
        tier_id: tier.id,
        igdb_id: 900_000 + game,
        game_slug: `e2e-game-${game}`,
        position,
      };
    }),
  );
  const saved = await request.put(`/api/v1/lists/${listId}/tiers`, {
    data: { tiers, items },
  });
  expect(saved.ok(), await saved.text()).toBe(true);
}

async function overflowing(page: Page): Promise<{
  scroll: number;
  client: number;
  offenders: Overflow[];
}> {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const client = doc.clientWidth;
    const name = (node: Element) => {
      const id = node.id ? `#${node.id}` : "";
      const classes = [...node.classList].slice(0, 3).join(".");
      return `${node.tagName.toLowerCase()}${id}${classes ? `.${classes}` : ""}`;
    };
    // The element and the two above it: an unclassed span says nothing alone.
    const describe = (node: Element) =>
      [node, node.parentElement, node.parentElement?.parentElement]
        .filter((entry): entry is Element => Boolean(entry))
        .map(name)
        .join(" < ");
    // Inside a scroller that itself fits: overflow there is deliberate.
    const contained = (node: Element) => {
      for (
        let parent = node.parentElement;
        parent && parent !== document.body;
        parent = parent.parentElement
      ) {
        const style = getComputedStyle(parent);
        if (/(auto|scroll|hidden|clip)/.test(style.overflowX)) {
          const box = parent.getBoundingClientRect();
          if (box.right <= client + 1) return true;
        }
      }
      return false;
    };
    const offenders: Overflow[] = [];
    for (const node of document.body.querySelectorAll("*")) {
      const box = node.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      if (box.right <= client + 1) continue;
      const style = getComputedStyle(node);
      if (style.position === "fixed" || style.visibility === "hidden") continue;
      if (contained(node)) continue;
      offenders.push({
        selector: describe(node),
        right: Math.round(box.right),
        width: Math.round(box.width),
      });
    }
    // The outermost offenders name the cause; their children only follow it.
    const outer = offenders.filter(
      (entry, index) =>
        !offenders
          .slice(0, index)
          .some((earlier) => earlier.right >= entry.right),
    );
    return { scroll: doc.scrollWidth, client, offenders: outer.slice(0, 6) };
  });
}

test.describe("no page scrolls sideways", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  let owner: TestAccount;
  const routes: string[] = [];

  // One walk over every width is enough; the projects differ only in device.
  test.beforeAll(async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop-chromium", "runs its own widths");
    test.setTimeout(180_000);
    owner = await createAccount("overflow");
    await fixtureQuery(
      owner,
      "update public.profiles set display_name=$2, bio=$3 where id=$1",
      [
        owner.id,
        "Alguém Com Um Nome Bem Comprido Demais Para Caber",
        "Uma bio longa o bastante para quebrar em várias linhas no celular, com um link https://uloggd.com/um/endereco/bem/comprido/que/nao/quebra/sozinho e mais texto depois.",
      ],
    );
    await makeStaff(owner, "ADMIN");
    await giveLibrary(
      owner,
      Array.from({ length: 12 }, (_, index) => ({
        game: index + 1,
        status: (["PLAYING", "BACKLOG", "COMPLETED"] as const)[index % 3],
        daysAgo: index,
      })),
    );
    const journey = await giveJourney(owner, {
      game: 3,
      title: "Uma jornada com um título comprido para testar a quebra",
      sessions: [
        { daysAgo: 3, minutes: 95, note: "Primeira sessão", marksStart: true },
        { daysAgo: 1, minutes: 40, note: "Segunda sessão, mais curta" },
      ],
    });
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "Um shot com uma descrição comprida o suficiente",
    });
    // Its files come from the fixtures (`serveClipMedia`, below).
    const clip = await giveClip(owner, {
      game: 2,
      description: "Um clip com uma descrição comprida o suficiente",
    });
    await giveShowcase(
      owner,
      "## Vitrine\n\n!game:grid-auto(e2e-game-1, e2e-game-2, e2e-game-3, e2e-game-4, e2e-game-5, e2e-game-6)\n\n!game(e2e-game-7)",
    );
    const context = await browser.newContext({ baseURL });
    await signIn(context, owner);
    const review = await context.request.post("/api/v1/reviews", {
      data: {
        igdb_id: 900001,
        game_slug: "e2e-game-1",
        title: "Uma avaliação com título longo para ver como quebra",
        rating: 85,
        rating_mode: "score_100",
        content: "Texto da avaliação. ".repeat(30),
        visibility: "PUBLIC",
      },
    });
    expect(review.ok(), await review.text()).toBe(true);
    // Every kind of board: a collection, a tier list, a pyramid (a tier
    // list of another shape) and a bingo card, which takes each game into
    // its first free cell.
    const lists: string[] = [];
    for (const [kind, shape] of [
      ["COLLECTION", "ROWS"],
      ["TIERLIST", "ROWS"],
      ["TIERLIST", "PYRAMID"],
      ["BINGO", "ROWS"],
    ]) {
      const made = await context.request.post("/api/v1/lists", {
        data: {
          name: `Uma lista ${shape === "PYRAMID" ? shape : kind} com nome comprido`,
          kind,
          tier_shape: shape,
        },
      });
      expect(made.ok(), await made.text()).toBe(true);
      const list = (await made.json()).data;
      for (let game = 1; game <= 8; game += 1)
        await context.request.post(`/api/v1/lists/${list.id}/items`, {
          data: { igdb_id: 900000 + game, game_slug: `e2e-game-${game}` },
        });
      // A pyramid full to its base, 15 games from the catalogue: the
      // widest its rows get, the bottom one holding five covers.
      if (shape === "PYRAMID") await fillPyramid(context.request, list.id);
      lists.push(list.public_id);
    }
    const award = await context.request.post("/api/v1/awards", {
      data: {
        name: "Premiação com um nome comprido de teste",
        year: 2026,
        mode: "PERSONAL",
        rules: "",
        source: "CATALOG",
        visibility: "PUBLIC",
        status: "PUBLISHED",
        categories: [
          {
            id: randomUUID(),
            name: "Melhor jogo do ano inteiro",
            description: "",
            max_nominees: 3,
            nominees: [900001, 900002, 900003],
            winner: 900001,
          },
        ],
      },
    });
    expect(award.ok(), await award.text()).toBe(true);
    const reviewId = (await review.json()).data.public_id;
    const awardId = (await award.json()).data.public_id;
    // A conversation six comments deep under the review, by the long name,
    // with an address that does not break: opened at its top (the replies
    // three levels in place, then "Continuar conversa") and at its foot (the
    // earlier comments folded past three).
    const chain: string[] = [];
    let parent: string | null = null;
    for (let step = 0; step < 6; step += 1) {
      const said = await context.request.post("/api/v1/comments", {
        data: {
          on: "review",
          id: (await review.json()).data.id,
          body: `Resposta ${step + 1} numa conversa funda, com um endereço https://uloggd.com/um/endereco/bem/comprido/que/nao/quebra/sozinho/${step}`,
          parent_id: parent,
        },
      });
      expect(said.ok(), await said.text()).toBe(true);
      const comment = (await said.json()).data;
      parent = comment.id;
      chain.push(comment.public_id);
    }
    await context.close();

    const u = owner.username;
    routes.push(
      "/pt-BR",
      "/pt-BR/search?q=e2e",
      "/pt-BR/search?q=e2e&scope=people",
      "/pt-BR/game/e2e-game-1",
      // The rail's full ratings panel and time-to-beat chart.
      "/pt-BR/game/e2e-game-4",
      "/pt-BR/company/uloggd-e2e",
      `/pt-BR/u/${u}`,
      `/pt-BR/u/${u}/stats`,
      `/pt-BR/u/${u}/connections`,
      // The owner's Profile Studio, full screen outside the site's shell:
      // three panes on a computer, a canvas and sheets on a phone.
      "/pt-BR/studio",
      `/pt-BR/library/${u}`,
      // The destinations of the /lists, /awards and /wallet shortcuts, not
      // the shortcuts: those answer the shell and a meta refresh, and the
      // prefetches the first document leaves behind never settle while a
      // route (serveClipMedia) intercepts the page, so networkidle never
      // comes. The overflow is measured on the page they lead to either way.
      `/pt-BR/lists/${u}`,
      ...lists.map((list) => `/pt-BR/lists/${list}`),
      `/pt-BR/review/${reviewId}`,
      // A comment's own page, with the deep conversation above.
      `/pt-BR/comment/${chain[0]}`,
      `/pt-BR/comment/${chain[chain.length - 1]}`,
      `/pt-BR/reviews/${u}`,
      `/pt-BR/shot/${shot.public_id}`,
      `/pt-BR/clip/${clip.public_id}`,
      `/pt-BR/gallery/${u}`,
      `/pt-BR/gallery/${u}?kind=clips`,
      `/pt-BR/journal/${journey.public_id}`,
      `/pt-BR/awards/${u}`,
      `/pt-BR/awards/${awardId}`,
      "/pt-BR/settings",
      "/pt-BR/settings/profile",
      "/pt-BR/moderation",
      `/pt-BR/wallet/${u}`,
      "/pt-BR/drafts",
      "/pt-BR/legal/terms",
      "/pt-BR/developers",
      "/pt-BR/arcade",
      "/pt-BR/verification",
    );
  });

  test.afterAll(async () => {
    if (owner) await destroyAccount(owner);
  });

  test("at every width", async ({ browser, baseURL }, info) => {
    test.skip(info.project.name !== "desktop-chromium", "runs its own widths");
    test.setTimeout(30 * 60_000);
    const context = await browser.newContext({ baseURL });
    await signIn(context, owner);
    const page = await context.newPage();
    const failures: string[] = [];
    // OVERFLOW_ONLY=reviews,moderation narrows the walk while fixing one page.
    const only = process.env.OVERFLOW_ONLY?.split(",").filter(Boolean);
    // The clip fixtures are served only to the pages that draw clips: a
    // page.route intercepts every request of the page, and with it on, the
    // prefetches a leaving document starts are registered after the next
    // commit and never finish, so networkidle can wait forever on any page.
    let serving = false;
    for (const route of routes) {
      if (only && !only.some((part) => route.includes(part))) continue;
      const clips = /\/(gallery|clip|shot)\//.test(route);
      if (clips && !serving) await serveClipMedia(page);
      if (!clips && serving)
        await page.unrouteAll({ behavior: "ignoreErrors" });
      serving = clips;
      for (const viewport of VIEWPORTS) {
        await page.setViewportSize(viewport);
        // Bounded, so a page that never settles fails here and names
        // itself instead of spending the whole walk. Where the clip
        // fixtures are served, a page.route intercepts every request, and
        // a leaving document's orphaned prefetches can keep networkidle
        // from ever coming: those pages wait for load, then for quiet as
        // long as it comes within 15 s.
        if (serving) {
          await page.goto(route, { waitUntil: "load", timeout: 60_000 });
          await page
            .waitForLoadState("networkidle", { timeout: 15_000 })
            .catch(() => undefined);
        } else
          await page.goto(route, {
            waitUntil: "networkidle",
            timeout: 60_000,
          });
        const found = await overflowing(page);
        if (found.scroll > found.client + 1)
          failures.push(
            `${route} @ ${viewport.width}x${viewport.height}: page ${found.scroll}px > ${found.client}px :: ${found.offenders
              .map(
                (entry) =>
                  `${entry.selector} (right ${entry.right}, w ${entry.width})`,
              )
              .join(" | ")}`,
          );
      }
    }
    await context.close();
    expect(failures, failures.join("\n")).toEqual([]);
  });
});
