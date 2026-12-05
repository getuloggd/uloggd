import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
} from "./fixtures/account";

/**
 * The owner (2026-12-05): "o drag funciona bonito e tals mas não consigo
 * alterar a posição após soltar". A list's grid is both the drag engine's
 * root and its one drop zone, and the engine only looked for zones inside
 * the root, so every drop on a list went back home without a save.
 */
test("a list card dragged by its grip keeps its new place", async ({
  page,
}) => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const owner = await createAccount("listdrag");
  try {
    await signIn(page.context(), owner);
    const made = await page.request.post("/api/v1/lists", {
      data: { name: "Drag" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data;
    for (const number of [1, 2, 3, 4])
      expect(
        (
          await page.request.post(`/api/v1/lists/${list.id}/items`, {
            data: {
              igdb_id: 900_000 + number,
              game_slug: `e2e-game-${number}`,
            },
          })
        ).status(),
      ).toBe(201);
    await page.goto(`/pt-BR/lists/${list.public_id}?edit=1`);
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    const order = () =>
      page
        .locator(".ranked-list-item")
        .evaluateAll((items) =>
          items.map((item) => item.getAttribute("data-drag-item")),
        );
    const before = await order();
    expect(before).toHaveLength(4);
    const grip = page.getByRole("button", {
      name: "Arrastar E2E Game 01 para reordenar",
    });
    await grip.scrollIntoViewIfNeeded();
    const from = (await grip.boundingBox())!;
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        response.url().includes(`/lists/${list.id}/items/`),
    );
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + 10, { steps: 4 });
    const last = (await page
      .locator(".ranked-list-item")
      .nth(3)
      .boundingBox())!;
    await page.mouse.move(last.x + last.width - 5, last.y + last.height / 2, {
      steps: 15,
    });
    await page.mouse.up();
    expect((await saved).status()).toBe(200);
    await expect.poll(order).toEqual([...before.slice(1), before[0]]);
    await page.reload();
    await expect.poll(order).toEqual([...before.slice(1), before[0]]);
  } finally {
    await destroyAccount(owner);
  }
});
