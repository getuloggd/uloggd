import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * Popups inside the window, and over what was open before them.
 *
 * Two bugs of 2026-10-20. A long select ran past the bottom of the window:
 * "Denunciar" had its last reason, "Outro", cut off and out of reach, and
 * the copy dialog's "Loja" its last stores. Every select, menu and popover
 * is now bounded by the room Base UI measures (`--available-height`) and
 * scrolls inside it (`components/ui/popup-bounds.ts`).
 *
 * And the level dialog, opened from the account menu, left that menu bright
 * over its veil, as if the dialog were under it. Every portaled popup is on
 * one layer now, where the one opened later is on top
 * (`popup-layers.test.mts`): a dialog covers the menu it came from, and a
 * select opened in a dialog is over that dialog.
 */

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/** The open select's popup, the list's parent, as the window has it. */
async function openPopup(page: Page) {
  return page.evaluate(() => {
    const list = [...document.querySelectorAll('[role="listbox"]')]
      .filter((one) => one.getClientRects().length > 0)
      .at(-1);
    const popup = list?.parentElement;
    if (!popup) return null;
    const box = popup.getBoundingClientRect();
    const style = getComputedStyle(popup);
    const centre = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return {
      top: box.top,
      bottom: box.bottom,
      left: box.left,
      right: box.right,
      width: innerWidth,
      height: innerHeight,
      scrollTop: popup.scrollTop,
      scrollHeight: popup.scrollHeight,
      clientHeight: popup.clientHeight,
      overflowY: style.overflowY,
      overscroll: style.overscrollBehaviorY,
      // What a pointer would hit in the middle of it: the list, not the
      // dialog it was opened in.
      topmost: Boolean(centre && popup.contains(centre)),
    };
  });
}

/** An option entirely inside the popup's visible part and the window. */
async function expectInView(page: Page, option: Locator) {
  const popup = await openPopup(page);
  const box = await option.boundingBox();
  expect(popup).not.toBeNull();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(popup!.top - 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(popup!.bottom + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(popup!.height + 1);
}

/**
 * Opens a select, checks it is inside the window and scrolls, reaches its
 * last option and chooses it; then opens it again on that choice and walks
 * it with the keyboard.
 */
async function exerciseList(
  page: Page,
  trigger: Locator,
  first: string,
  last: string,
) {
  await trigger.click();
  const lastOption = page.getByRole("option", { name: last, exact: true });
  await expect(lastOption).toBeAttached();
  // Past its opening animation.
  await page.waitForTimeout(400);
  const popup = await openPopup(page);
  expect(popup).not.toBeNull();
  const { top, bottom, left, right, width, height } = popup!;
  expect(top).toBeGreaterThanOrEqual(0);
  expect(bottom).toBeLessThanOrEqual(height + 0.5);
  expect(left).toBeGreaterThanOrEqual(0);
  expect(right).toBeLessThanOrEqual(width + 0.5);
  expect(popup!.overflowY).toBe("auto");
  expect(popup!.overscroll).toBe("contain");
  expect(popup!.topmost).toBe(true);

  // When the options do not fit, the wheel scrolls the list, not the page.
  if (popup!.scrollHeight > popup!.clientHeight + 1) {
    await page.mouse.move(
      (left + right) / 2,
      top + Math.min(40, (bottom - top) / 2),
    );
    await page.mouse.wheel(0, 4_000);
    await expect
      .poll(async () => (await openPopup(page))?.scrollTop ?? 0)
      .toBeGreaterThan(0);
  }
  await expectInView(page, lastOption);
  await lastOption.click();
  await expect(trigger).toContainText(last);

  // Opened again, the chosen option is in view, and the keyboard carries
  // the list with its highlight.
  await trigger.click();
  await page.waitForTimeout(400);
  await expectInView(page, lastOption);
  await page.keyboard.press("Home");
  await expectInView(page, page.getByRole("option", { name: first }));
  await page.keyboard.press("End");
  await expectInView(page, lastOption);
  await page.keyboard.press("Escape");
  await expect(lastOption).toBeHidden();
}

test.describe("long selects stay inside the window", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(180_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  // A phone, and a wide window as short as a laptop's with its toolbars.
  const sizes = [
    { width: 390, height: 700 },
    { width: 1440, height: 700 },
  ];

  test("the report dialog's reasons, down to Outro", async ({
    page,
    context,
  }) => {
    const reporter = await createAccount("boundsrep");
    accounts.push(reporter);
    const target = await createAccount("boundstgt");
    accounts.push(target);
    await signIn(context, reporter);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto(`/pt-BR/u/${target.username}`);
      await dismissCookies(page);
      await page.getByRole("button", { name: "Mais ações" }).first().click();
      await page.getByRole("menuitem", { name: /^denunciar$/i }).click();
      const dialog = page.locator("[data-report-dialog]");
      await expect(dialog).toBeVisible();
      // The menu item closed its menu on the way (by its markup: a modal
      // hides the rest of the page from the accessibility tree).
      await expect(page.locator('[role="menu"]')).toHaveCount(0);
      await exerciseList(
        page,
        dialog.getByRole("combobox", { name: /motivo/i }),
        "Falsidade ideológica",
        "Outro",
      );
    }
  });

  test("the copy dialog's stores, down to the last", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("boundscopy");
    accounts.push(owner);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    await signIn(context, owner);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto("/pt-BR/game/e2e-game-1");
      await dismissCookies(page);
      const copies = page.locator(".game-copies:visible");
      await expect(copies).toHaveCount(1, { timeout: 30_000 });
      await copies.locator("header button").click();
      const dialog = page.locator(".game-copy-dialog");
      await expect(dialog).toBeVisible();
      await dialog.locator(".game-copy-more").click();
      // Platform, medium, then the store.
      await exerciseList(
        page,
        dialog.locator(".editor-select-trigger").nth(2),
        "Steam",
        "Outra",
      );
      await dialog
        .getByRole("button", { name: /fechar/i })
        .first()
        .click();
      // Closing with an edit asks first; the store is one.
      await page
        .getByRole("button", { name: "Descartar", exact: true })
        .click({ timeout: 5_000 })
        .catch(() => {});
      await expect(dialog).toBeHidden();
    }
  });
});

test.describe("a modal over what was open before it", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(180_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  const sizes = [
    { width: 1440, height: 900, account: ".sidebar button[data-account]" },
    {
      width: 390,
      height: 844,
      account: ".mobile-drawer button[data-account]",
    },
  ];

  /** What a pointer would hit at a point: the menu, the dialog or its veil. */
  const hitAt = (page: Page, x: number, y: number) =>
    page.evaluate(
      ([px, py]) => {
        const hit = document.elementFromPoint(px, py);
        if (!hit) return "nothing";
        if (hit.closest('[role="menu"]')) return "menu";
        if (hit.closest('[role="dialog"]')) return "dialog";
        // A veil is drawn beside its dialog, in the same portal.
        const portal = hit.parentElement;
        if (
          portal &&
          [...portal.children].some(
            (child) => child.getAttribute("role") === "dialog",
          )
        )
          return "veil";
        return `${hit.tagName.toLowerCase()}.${hit.className}`;
      },
      [x, y] as const,
    );

  test("the level badge in the account menu closes the menu, opens its dialog and gives focus back", async ({
    page,
    context,
  }) => {
    const owner = await createAccount("layerlevel");
    accounts.push(owner);
    await signIn(context, owner);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto("/pt-BR");
      await dismissCookies(page);
      if (size.width < 621) await page.locator(".mobile-menu-button").click();
      await page.locator(size.account).click();
      const menu = page.getByRole("menu");
      await expect(menu).toBeVisible();
      await page.waitForTimeout(300);
      const box = (await menu.boundingBox())!;
      const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      expect(await hitAt(page, centre.x, centre.y)).toBe("menu");

      await menu.getByRole("button", { name: /ver detalhes de xp/i }).click();
      await expect(page.locator(".level-dialog")).toBeVisible();
      await expect(
        page.getByRole("dialog", { name: /^Nível \d+$/ }),
      ).toBeVisible();
      // The badge is a menu entry that opens a dialog, so the menu closes as
      // the dialog opens (the dialog lives beside the menu, not inside it).
      await expect(menu).toBeHidden();
      // Closed, or under the dialog's veil: never over it.
      await expect
        .poll(() => hitAt(page, centre.x, centre.y), { timeout: 5_000 })
        .toMatch(/^(dialog|veil)$/);
      await page.keyboard.press("Escape");
      await expect(page.locator(".level-dialog")).toBeHidden();
      // The badge went with the menu; focus goes back to the account button.
      await expect(page.locator(size.account)).toBeFocused();
    }
  });

  test("a select opened in a dialog is drawn over it", async ({
    page,
    context,
  }) => {
    const reporter = await createAccount("layersel");
    accounts.push(reporter);
    const target = await createAccount("layerseltgt");
    accounts.push(target);
    await signIn(context, reporter);
    for (const size of sizes) {
      await page.setViewportSize(size);
      await page.goto(`/pt-BR/u/${target.username}`);
      await dismissCookies(page);
      await page.getByRole("button", { name: "Mais ações" }).first().click();
      await page.getByRole("menuitem", { name: /^denunciar$/i }).click();
      const dialog = page.locator("[data-report-dialog]");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("combobox", { name: /motivo/i }).click();
      await expect(page.getByRole("listbox")).toBeVisible();
      await page.waitForTimeout(400);
      const popup = await openPopup(page);
      expect(popup?.topmost).toBe(true);
      // And a pointer there chooses from the list, not the dialog behind.
      const spam = page.getByRole("option", { name: "Spam" });
      await expectInView(page, spam);
      await spam.click();
      await expect(
        dialog.getByRole("combobox", { name: /motivo/i }),
      ).toContainText("Spam");
      await page.keyboard.press("Escape");
      await expect(dialog).toBeHidden();
    }
  });
});
