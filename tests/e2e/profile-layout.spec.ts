import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveLibrary,
  giveScreenshot,
  giveShowcase,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import {
  createBlock,
  type BlockOf,
  type BlockType,
  type ProfileLayout,
} from "../../src/features/profile/layout/layout-blocks";
import { validateLayout } from "../../src/features/profile/layout/layout-validation";
import {
  DEFAULT_PAGE,
  DEFAULT_SECTION,
  LAYOUT_SCHEMA,
} from "../../src/features/profile/layout/profile-layout";

/**
 * A profile drawn from a published Profile Studio layout.
 *
 * The owner's layout is stored straight into the table (the editor and its
 * API have their own specs); what is checked here is the public page: the
 * blocks in the order the owner put them, a sidebar beside the main column
 * where there is room and above it on a phone, a block hidden on phones
 * hidden there only, nothing of the editor on the public page, and no page
 * that scrolls sideways. A profile without a layout still draws the profile
 * everybody knows.
 */

function block<T extends BlockType>(
  type: T,
  id: string,
  config: Partial<BlockOf<T>["config"]> = {},
  visibility?: BlockOf<T>["visibility"],
): BlockOf<T> {
  const made = createBlock(type, id);
  return {
    ...made,
    config: { ...made.config, ...config },
    ...(visibility ? { visibility } : {}),
  } as BlockOf<T>;
}

function customLayout(): ProfileLayout {
  return {
    schema: LAYOUT_SCHEMA,
    page: { ...DEFAULT_PAGE },
    sections: [
      {
        id: "sidebarsection",
        ...DEFAULT_SECTION,
        columns: [
          {
            id: "sidecolumn",
            span: 4,
            blocks: [
              block("identity", "identityblock", { variant: "card" }),
              block("stats", "statsblock", {
                metrics: ["library", "reviews", "lists", "screenshots"],
              }),
              block("social", "socialblock"),
            ],
          },
          {
            id: "maincolumn",
            span: 8,
            blocks: [
              block(
                "heading",
                "desktophead",
                { text: "Só em telas grandes" },
                { mobile: false, tablet: true, desktop: true },
              ),
              block("games", "gamesgrid", { variant: "grid", count: 6 }),
              block("reviews", "reviewsblock", { kinds: "both" }),
              block("text", "textblock", {
                title: "Sobre mim",
                body: "Jogo **RPG** desde sempre.",
              }),
            ],
          },
        ],
      },
      {
        id: "threesection",
        ...DEFAULT_SECTION,
        surface: "panel",
        valign: "stretch",
        columns: [
          {
            id: "firstthird",
            span: 4,
            blocks: [
              block("stats", "inlinestats", {
                title: "Conexões",
                metrics: ["followers", "following"],
                variant: "inline",
              }),
            ],
          },
          {
            id: "secondthird",
            span: 4,
            blocks: [block("screenshots", "shotsblock", { count: 2 })],
          },
          {
            id: "thirdthird",
            span: 4,
            blocks: [
              block("divider", "dividerblock"),
              block("games", "shelfgames", { count: 6 }),
            ],
          },
        ],
      },
    ],
  };
}

/** The blocks the page drew, in document order. */
const ORDER = [
  "identity",
  "stats",
  "social",
  "heading",
  "games",
  "reviews",
  "text",
  "stats",
  "screenshots",
  "divider",
  "games",
];

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

test.describe("a profile drawn from its layout", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("draws a published layout by device", async ({
    page,
    context,
  }, testInfo) => {
    test.slow();
    const owner: TestAccount = await createAccount("layout");
    try {
      const layout = customLayout();
      const valid = validateLayout(layout);
      expect(valid.ok, JSON.stringify(valid)).toBe(true);
      await fixtureQuery(
        owner,
        "update public.profiles set youtube_username='uloggd', bio='Uma bio' where id=$1",
        [owner.id],
      );
      await giveLibrary(
        owner,
        Array.from({ length: 6 }, (_, index) => ({
          game: index + 1,
          status: (["PLAYING", "COMPLETED", "BACKLOG"] as const)[index % 3],
          daysAgo: index,
        })),
      );
      await giveScreenshot(owner, { game: 1, description: "Uma captura" });
      await signIn(context, owner);
      const review = await context.request.post("/api/v1/reviews", {
        data: {
          igdb_id: 900002,
          game_slug: "e2e-game-2",
          title: "Uma avaliação",
          content: "Gostei.",
          rating: 80,
          rating_mode: "score_100",
        },
      });
      expect(review.status(), await review.text()).toBe(201);
      await fixtureQuery(
        owner,
        "insert into public.profile_layouts(profile_id,draft,published,published_version,published_at) values($1,$2::jsonb,$2::jsonb,1,now())",
        [owner.id, JSON.stringify(layout)],
      );

      await page.goto(`/pt-BR/u/${owner.username}`);
      const root = page.locator("[data-profile-layout]");
      await expect(root).toBeVisible();
      // Every block that reads data has drawn (no skeleton left).
      await expect(
        root.locator('[data-layout-block="games"] .quick-game-card').first(),
      ).toBeVisible();
      await expect(
        root
          .locator('[data-layout-block="reviews"]')
          .getByText("Uma avaliação"),
      ).toBeVisible();
      await expect(
        root.locator('[data-layout-block="screenshots"] img'),
      ).toHaveCount(1);
      // The block is the owner's Galeria, kept as "screenshots" in the
      // layout: it leads to the gallery, and each shot to its own page.
      const gallery = root.locator('[data-layout-block="screenshots"]');
      await expect(
        gallery.getByRole("heading", { name: "Galeria", exact: true }),
      ).toBeVisible();
      await expect(
        gallery.getByRole("link", { name: "Ver tudo", exact: true }),
      ).toHaveAttribute("href", `/pt-BR/gallery/${owner.username}`);
      await expect(
        gallery.getByRole("link", { name: /^Abrir shot de / }),
      ).toHaveAttribute("href", /^\/pt-BR\/shot\/.+/);
      await expect(root.locator("[aria-busy=true]")).toHaveCount(0);

      // In the order the owner arranged them.
      const types = await root
        .locator("[data-layout-block]")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-layout-block")),
        );
      expect(types).toEqual(ORDER);

      // The header carries the follow and block actions whatever its shape.
      const identity = root.locator('[data-layout-block="identity"]');
      await expect(identity.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(
        identity.getByRole("link", { name: /Editar perfil/ }),
      ).toBeVisible();
      // The owner's way into the Studio sits beside it.
      await expect(
        identity.getByRole("link", { name: /Personalizar/ }),
      ).toHaveAttribute("href", "/pt-BR/studio");
      // No banner on top of the page: the header is in a sidebar, so the
      // page starts below the site header instead of pulling itself up
      // under it, and the card's own banner is not cut off at the top.
      const main = page.locator("main.profile-page");
      await expect(main).not.toHaveAttribute("data-has-banner", "");
      await expect(main).toHaveCSS("margin-top", "0px");
      // Whatever is drawn just inside the card's top edge is the card
      // itself, not the site header lying over it.
      expect(
        await identity.evaluate((card) => {
          const box = card.getBoundingClientRect();
          const hit = document.elementFromPoint(
            box.left + box.width / 2,
            box.top + 4,
          );
          return box.top >= 0 && card.contains(hit);
        }),
      ).toBe(true);

      const heading = root.locator('[data-layout-block="heading"]');
      const games = root.locator('[data-layout-block="games"]').first();
      const identityBox = (await identity.boundingBox())!;
      const gamesBox = (await games.boundingBox())!;
      if (testInfo.project.name.startsWith("mobile")) {
        await expect(heading).toBeHidden();
        // Stacked: the sidebar first, the main column under it.
        expect(gamesBox.y).toBeGreaterThanOrEqual(
          identityBox.y + identityBox.height - 1,
        );
        expect(Math.abs(gamesBox.x - identityBox.x)).toBeLessThanOrEqual(1);
      } else {
        await expect(heading).toBeVisible();
        await expect(heading).toHaveText("Só em telas grandes");
        // Side by side: the main column starts to the right of the sidebar,
        // level with it.
        expect(gamesBox.x).toBeGreaterThan(identityBox.x + identityBox.width);
        expect(
          Math.abs(identityBox.y - (await heading.boundingBox())!.y),
        ).toBeLessThanOrEqual(1);
      }

      // A grid keeps covers a sensible size: at least three in a row on a
      // phone, more as the column widens, never a couple of screen-wide
      // tiles.
      const grid = await games
        .locator(".quick-game-card")
        .evaluateAll((cards) =>
          cards.map((card) => {
            const box = card.getBoundingClientRect();
            return { top: Math.round(box.top), width: box.width };
          }),
        );
      const firstRow = grid.filter((card) => card.top === grid[0].top);
      expect(firstRow.length).toBeGreaterThanOrEqual(3);
      for (const card of grid) expect(card.width).toBeLessThanOrEqual(180);

      // The shelf stays one row in a third of the page.
      const shelf = root.locator('[data-layout-block="games"]').last();
      const shelfTops = await shelf
        .locator(".quick-game-card")
        .evaluateAll((cards) =>
          cards
            .map((card) => card.getBoundingClientRect())
            .filter((box) => box.width > 0)
            .map((box) => Math.round(box.top)),
        );
      expect(shelfTops.length).toBeGreaterThan(0);
      expect(new Set(shelfTops).size).toBe(1);

      // The second section has a surface, and its columns stretch to the
      // same height where they sit side by side.
      const panel = root.locator("[data-layout-section]").nth(1);
      await expect(panel).not.toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
      if (!testInfo.project.name.startsWith("mobile")) {
        const heights = await panel
          .locator("[data-layout-column]")
          .evaluateAll((columns) =>
            columns.map((column) =>
              Math.round(column.getBoundingClientRect().height),
            ),
          );
        expect(new Set(heights).size).toBe(1);
      }

      // Nothing of the editor reaches the public page.
      const editorTraces = await page.evaluate(
        () =>
          [...document.querySelectorAll("*")].filter((node) =>
            [...node.attributes].some((attribute) =>
              /^data-(editor|studio)/.test(attribute.name),
            ),
          ).length,
      );
      expect(editorTraces).toBe(0);
      await expect(page.locator("[contenteditable=true]")).toHaveCount(0);
      await expect(
        page.locator("[draggable=true][data-layout-block]"),
      ).toHaveCount(0);

      await noSidewaysScroll(page);
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a profile without a layout keeps its sections", async ({ page }) => {
    test.slow();
    const owner = await createAccount("nolayout");
    try {
      await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
      await giveShowcase(owner, "Minha vitrine");
      await giveScreenshot(owner, { game: 1, description: "Uma captura" });
      await page.goto(`/pt-BR/u/${owner.username}`);
      // The page streams in hidden and is, for a moment, there twice: wait
      // for the one shown and for the hidden copy to be gone.
      await expect(
        page.locator("main.profile-page:not(.social-skeleton):visible"),
      ).toBeVisible();
      const main = page.locator("main.profile-page:not(.social-skeleton)");
      await expect(main).toHaveCount(1);
      await expect(main.locator(".profile-banner")).toHaveCount(1);
      // The header opens the page, so the page still sits up under the site
      // header with the banner behind it, as it always has.
      await expect(main).toHaveCSS("margin-top", "-76px");
      // Personalizing is the owner's: a visitor never sees the link.
      await expect(
        main.getByRole("link", { name: /Personalizar/ }),
      ).toHaveCount(0);
      await expect(main.locator(".profile-header h1")).toBeVisible();
      await expect(main.locator("nav.profile-stats")).toBeVisible();
      await expect(
        main.getByRole("heading", { name: "Vitrine", exact: true }),
      ).toBeVisible();
      await expect(main.getByText("Minha vitrine")).toBeVisible();
      await expect(
        main.getByRole("heading", { name: "Jogos recentes", exact: true }),
      ).toBeVisible();
      await expect(
        main.locator(".profile-shelf .quick-game-card").first(),
      ).toBeVisible();
      await expect(
        main.getByRole("heading", { name: "Atividade", exact: true }),
      ).toBeVisible();
      await expect(main.locator(".profile-comments")).toBeVisible();
      const types = await main
        .locator("[data-layout-block]")
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getAttribute("data-layout-block")),
        );
      // No public lists, so the lists block is left out entirely. The
      // badges block follows the recent games (0147): every account made
      // before 2027 holds the early-member badge.
      expect(types).toEqual([
        "identity",
        "shortcuts",
        "showcase",
        "games",
        "badges",
        "activity",
        "comments",
      ]);
      await noSidewaysScroll(page);
    } finally {
      await destroyAccount(owner);
    }
  });

  /**
   * The owner (2026-10-21): "no jogos recentes nem o nome da compania
   * embaixo e clicavel". The block dropped the company's slug, so the studio
   * under each cover was a word; the year never led anywhere. Both are
   * links now, above the card's own link to the game, as on every shelf.
   */
  test("the recent games' year and studio lead to the search and the studio", async ({
    page,
  }) => {
    test.slow();
    const owner = await createAccount("shelflinks");
    try {
      await giveLibrary(owner, [{ game: 1, status: "COMPLETED" }]);
      await page.goto(`/pt-BR/u/${owner.username}`);
      const shelf = page.locator(
        'main.profile-page:not(.social-skeleton) [data-layout-block="games"]',
      );
      await expect(
        shelf.getByRole("heading", { name: "Jogos recentes", exact: true }),
      ).toBeVisible();
      const card = shelf.locator(".quick-game-card").first();
      const company = card.locator(".game-meta-company");
      await expect(company).toHaveText("uloggd E2E");
      await expect(company).toHaveAttribute(
        "href",
        "/pt-BR/company/uloggd-e2e",
      );
      await expect(company).toHaveCSS("text-decoration-line", "underline");
      const year = card.getByRole("link", {
        name: "Jogos lançados em 2025",
        exact: true,
      });
      await expect(year).toHaveText("2025");
      await expect(year).toHaveAttribute(
        "href",
        "/pt-BR/search?yearFrom=2025&yearTo=2025",
      );
      await expect(year).toHaveCSS("text-decoration-line", "underline");
      // Pressed, each goes where it says, not to the game under the card's
      // own link.
      await company.click();
      await expect(page).toHaveURL(/\/pt-BR\/company\/uloggd-e2e$/);
      await page.goBack();
      await year.click();
      await expect(page).toHaveURL(
        /\/pt-BR\/search\?yearFrom=2025&yearTo=2025$/,
      );
    } finally {
      await destroyAccount(owner);
    }
  });
});
