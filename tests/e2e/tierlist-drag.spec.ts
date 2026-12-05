import {
  expect,
  test,
  type APIRequestContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { randomUUID } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Dragging in the tier list editor, on the shared drag engine
 * (`components/shared/drag`). The owner's recording (2026-12-05) showed a
 * cover dragged from the bottom tier of a long list towards the top: the
 * page crawled up while the pointer rested at the edge, the ghost sat away
 * from the pointer, and the drop landed before the last cover of the line
 * above the one the pointer was on. Here a long board is crossed in a few
 * seconds and the cover lands where the line said; Esc puts it back; the
 * keyboard moves it; and a finger scrolls the page over the covers until
 * it holds one.
 *
 * The E2E catalogue has 61 games, so the board is six tiers of ten in a
 * narrow window, which makes it several screens tall.
 */

const GAME = (number: number) => 900_000 + number;
const LABELS = ["S", "A", "B", "C", "D", "E"];

type Board = {
  tiers: { id: string; label: string }[];
  items: { igdbId: number; tierId: string; position: number }[];
};

async function readRows(request: APIRequestContext, listId: string) {
  const response = await request.get(`/api/v1/lists/${listId}/tiers`);
  expect(response.status(), await response.text()).toBe(200);
  const board = (await response.json()).data as Board;
  return board.tiers.map((tier) =>
    board.items
      .filter((item) => item.tierId === tier.id)
      .sort((a, b) => a.position - b.position)
      .map((item) => item.igdbId),
  );
}

/** Six tiers of ten games each, games 1 to 60 in order; game 61 unranked. */
const SEEDED = LABELS.map((_, row) =>
  Array.from({ length: 10 }, (_, index) => GAME(row * 10 + index + 1)),
);

async function makeTierlist(page: Page, owner: TestAccount) {
  await giveLibrary(
    owner,
    Array.from({ length: 61 }, (_, index) => ({
      game: index + 1,
      status: "COMPLETED" as const,
    })),
  );
  await signIn(page.context(), owner);
  const made = await page.request.post("/api/v1/lists", {
    data: { name: "Tiers " + owner.username, kind: "TIERLIST" },
  });
  expect(made.status(), await made.text()).toBe(201);
  const list = (await made.json()).data as { id: string; public_id: string };
  const tiers = LABELS.map((label, position) => ({
    id: randomUUID(),
    label,
    color: "#7c6cf2",
    position,
  }));
  const saved = await page.request.put(`/api/v1/lists/${list.id}/tiers`, {
    data: {
      tiers,
      items: tiers.flatMap((tier, row) =>
        SEEDED[row].map((igdbId, position) => ({
          tier_id: tier.id,
          igdb_id: igdbId,
          game_slug: `e2e-game-${igdbId - 900_000}`,
          position,
        })),
      ),
    },
  });
  expect(saved.status(), await saved.text()).toBe(200);
  return list;
}

async function openEditor(page: Page, publicId: string) {
  await page.goto(`/pt-BR/lists/${publicId}?edit=1`);
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
  const rows = page.locator(".tierlist-editor [data-tier-row]");
  await expect(rows).toHaveCount(6, { timeout: 25_000 });
  return rows;
}

const centre = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

/** The ghost and the drop line, drawn in the body while a drag lasts. */
const overlays = (page: Page) =>
  page.locator("body > div[inert], body > div.bg-brand");

test.describe("dragging in the tier list editor", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("a cover crosses a long board to the end of the top tier, scrolling as it goes", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("tdrag");
    try {
      const list = await makeTierlist(page, owner);
      await page.setViewportSize({ width: 900, height: 640 });
      const rows = await openEditor(page, list.public_id);
      const source = rows.nth(5).locator(`[data-cover="${GAME(51)}"]`);
      await source.scrollIntoViewIfNeeded();
      const top = rows.nth(0);
      await expect(top).not.toBeInViewport();

      const from = await centre(source);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(from.x, from.y - 30, { steps: 4 });
      // The ghost is the cover, held where it was grabbed: 30px up from it.
      const ghost = page.locator("body > div[inert]");
      await expect(ghost).toHaveCount(1);
      const held = (await ghost.locator(":scope > *").boundingBox())!;
      const grabbed = (await source.boundingBox()) ?? held;
      expect(Math.abs(held.width - grabbed.width)).toBeLessThan(8);
      // Rest at the top edge: the page scrolls up to the top tier quickly.
      await page.mouse.move(from.x, 8, { steps: 8 });
      const started = Date.now();
      await expect
        .poll(() => page.evaluate(() => window.scrollY), { timeout: 6_000 })
        .toBe(0);
      expect(Date.now() - started).toBeLessThan(5_000);

      // Into the top tier, between its second and third covers: the line
      // is drawn there, on its first line, and the tier is lit.
      const third = (await top
        .locator(`[data-cover="${GAME(3)}"]`)
        .boundingBox())!;
      await page.mouse.move(third.x + 6, third.y + third.height / 2, {
        steps: 10,
      });
      await expect(top.locator("[data-zone]")).toHaveAttribute(
        "data-drop-over",
        "",
      );
      const line = page.locator("body > div.bg-brand");
      await expect(line).toBeVisible();
      const drawn = (await line.boundingBox())!;
      expect(Math.abs(drawn.x + drawn.width / 2 - (third.x - 2))).toBeLessThan(
        4,
      );
      expect(Math.abs(drawn.y - third.y)).toBeLessThan(4);
      await page.mouse.up();

      await expect(top.locator("[data-cover]").nth(2)).toHaveAttribute(
        "data-cover",
        String(GAME(51)),
      );
      await expect(overlays(page)).toHaveCount(0);
      await expect(page.getByText("Tudo salvo", { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      const rowsAfter = await readRows(page.request, list.id);
      expect(rowsAfter[0]).toEqual([
        ...SEEDED[0].slice(0, 2),
        GAME(51),
        ...SEEDED[0].slice(2),
      ]);
      expect(rowsAfter[5]).toEqual(SEEDED[5].slice(1));
    } finally {
      await destroyAccount(owner);
    }
  });

  test("Esc, or letting go away from every tier, puts the cover back", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("tdragesc");
    try {
      const list = await makeTierlist(page, owner);
      await page.setViewportSize({ width: 1280, height: 900 });
      const rows = await openEditor(page, list.public_id);
      const source = rows.nth(1).locator(`[data-cover="${GAME(12)}"]`);
      const target = rows.nth(0).locator(`[data-cover="${GAME(3)}"]`);

      const from = await centre(source);
      const to = await centre(target);
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move(to.x, to.y, { steps: 10 });
      // Held, its place closes up: no faded copy is left behind.
      await expect(source).toBeHidden();
      await page.keyboard.press("Escape");
      await page.mouse.up();
      await expect(source).toBeVisible();
      await expect(overlays(page)).toHaveCount(0, { timeout: 2_000 });

      // Let go over the editor's bar, away from every tier.
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      const bar = await centre(page.locator(".tierlist-editor-bar"));
      await page.mouse.move(bar.x, bar.y - 60, { steps: 10 });
      await page.mouse.up();
      await expect(overlays(page)).toHaveCount(0, { timeout: 2_000 });
      await expect(rows.nth(1).locator("[data-cover]").nth(1)).toHaveAttribute(
        "data-cover",
        String(GAME(12)),
      );
      await expect(page.getByText("Salvando", { exact: false })).toHaveCount(0);
    } finally {
      await destroyAccount(owner);
    }
  });

  test("the keyboard lifts a cover, moves it and drops it, and Esc undoes it", async ({
    page,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("tdragkey");
    try {
      const list = await makeTierlist(page, owner);
      await page.setViewportSize({ width: 1280, height: 900 });
      const rows = await openEditor(page, list.public_id);
      const cover = rows.nth(0).locator(`[data-cover="${GAME(1)}"]`);
      await cover.focus();
      await page.keyboard.press("Space");
      await expect(cover).toHaveAttribute("data-lifted", "true");
      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await expect(rows.nth(0).locator("[data-cover]").nth(2)).toHaveAttribute(
        "data-cover",
        String(GAME(1)),
      );
      // To the end of S, then down a line: into A, keeping focus on the
      // cover that moved.
      await page.keyboard.press("End");
      await page.keyboard.press("ArrowDown");
      const moved = page.locator(`[data-cover="${GAME(1)}"]`);
      await expect(moved).toBeFocused();
      await page.keyboard.press("Space");
      await expect(moved).not.toHaveAttribute("data-lifted");
      await expect(
        rows.nth(1).locator(`[data-cover="${GAME(1)}"]`),
      ).toHaveCount(1);
      await expect(page.getByText("Tudo salvo", { exact: true })).toBeVisible({
        timeout: 15_000,
      });
      const rowsAfter = await readRows(page.request, list.id);
      expect(rowsAfter[0]).toEqual(SEEDED[0].slice(1));
      expect(rowsAfter[1]).toContain(GAME(1));

      // Lifted, moved and put back with Esc: nothing changes.
      const other = rows.nth(0).locator(`[data-cover="${GAME(5)}"]`);
      await other.focus();
      await page.keyboard.press("Enter");
      await page.keyboard.press("Home");
      await page.keyboard.press("Escape");
      await expect(page.locator(`[data-cover="${GAME(5)}"]`)).toBeFocused();
      await expect(rows.nth(0).locator("[data-cover]").nth(3)).toHaveAttribute(
        "data-cover",
        String(GAME(5)),
      );
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a finger scrolls over the covers, and drags one it holds", async ({
    page,
  }, testInfo) => {
    test.skip(!testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("tdragtouch");
    try {
      const list = await makeTierlist(page, owner);
      const rows = await openEditor(page, list.public_id);
      const cdp = await page.context().newCDPSession(page);
      const touch = (
        type: "touchStart" | "touchMove" | "touchEnd",
        x = 0,
        y = 0,
      ) =>
        cdp.send("Input.dispatchTouchEvent", {
          type,
          touchPoints: type === "touchEnd" ? [] : [{ x, y }],
        });

      // A quick swipe up over a cover scrolls the page and moves nothing.
      const swiped = rows.nth(1).locator(`[data-cover="${GAME(12)}"]`);
      await swiped.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => window.scrollY);
      const start = await centre(swiped);
      await touch("touchStart", start.x, start.y);
      for (let step = 1; step <= 8; step += 1)
        await touch("touchMove", start.x, start.y - step * 25);
      await touch("touchEnd");
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .not.toBe(before);
      await expect(overlays(page)).toHaveCount(0);

      // Held, then moved: it drags, up into the first tier before its last
      // cover, both in view and away from the edges.
      const upper = (await rows.nth(0).boundingBox())!;
      const scrollTop =
        (await page.evaluate(() => window.scrollY)) +
        upper.y +
        upper.height -
        300;
      await page.evaluate(
        (top) => window.scrollTo({ top, behavior: "instant" }),
        scrollTop,
      );
      const held = rows.nth(1).locator(`[data-cover="${GAME(11)}"]`);
      const from = await centre(held);
      const end = (await rows
        .nth(0)
        .locator(`[data-cover="${GAME(10)}"]`)
        .boundingBox())!;
      const to = { x: end.x + 26, y: end.y + end.height / 2 };
      await touch("touchStart", from.x, from.y);
      await page.waitForTimeout(500);
      const scrolled = await page.evaluate(() => window.scrollY);
      for (let step = 1; step <= 10; step += 1)
        await touch(
          "touchMove",
          from.x + ((to.x - from.x) * step) / 10,
          from.y + ((to.y - from.y) * step) / 10,
        );
      // The page held still under the finger while it dragged.
      expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
      await touch("touchEnd");
      await expect(rows.nth(0).locator("[data-cover]").nth(9)).toHaveAttribute(
        "data-cover",
        String(GAME(11)),
      );
    } finally {
      await destroyAccount(owner);
    }
  });
});
