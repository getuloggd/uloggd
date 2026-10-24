import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveJourney,
  giveLibrary,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * The composer on a game page: reviews, the diary, journeys and screenshots,
 * all behind one dialog.
 *
 * It had no coverage at all until now, because `E2E_ENABLED` nulled the
 * database on the game page and every signed-in visit bounced to the home
 * page. These pin what it does before it is taken apart, so the taking apart
 * can be checked rather than hoped about.
 */
test.describe("game log composer", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  async function ready(context: Parameters<typeof signIn>[0], label: string) {
    const owner = await createAccount(label);
    accounts.push(owner);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    await signIn(context, owner);
    return owner;
  }

  test("the chooser lists every journey of the game", async ({
    page,
    context,
  }) => {
    const owner = await ready(context, "chooser");
    await giveJourney(owner, {
      game: 1,
      title: "Primeira run",
      sessions: [
        { daysAgo: 12, minutes: 95 },
        { daysAgo: 5, minutes: 140 },
      ],
    });
    await giveJourney(owner, {
      game: 1,
      title: "New Game+",
      sessions: [{ daysAgo: 2, minutes: 60 }],
    });

    await page.goto("/pt-BR/game/e2e-game-1?session=1");
    const strip = page.locator(".journey-history-strip:visible");
    await expect(strip).toBeVisible({ timeout: 20_000 });
    await expect(strip).toContainText("Primeira run");
    await expect(strip).toContainText("New Game+");
    // Each row says how much is in it, which is what makes the list worth
    // reading rather than a set of names.
    await expect(strip).toContainText("2 registros");
    await expect(strip).toContainText("1 registro");
  });

  test("picking a journey opens its diary", async ({ page, context }) => {
    const owner = await ready(context, "pick");
    await giveJourney(owner, {
      game: 1,
      title: "Primeira run",
      sessions: [{ daysAgo: 12, minutes: 95 }],
    });

    await page.goto("/pt-BR/game/e2e-game-1?session=1");
    await expect(page.locator(".journey-history-strip:visible")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: /abrir o diário/i }).click();

    // The work step: the journey is named, and the calendar is there to
    // write into.
    await expect(page.locator(".journey-overview")).toBeVisible();
    await expect(page.locator(".journey-overview")).toContainText(
      "Primeira run",
    );
    await expect(
      page.getByRole("button", { name: /trocar jornada/i }),
    ).toBeVisible();
  });

  test("a new journey can be named and becomes the one being written to", async ({
    page,
    context,
  }) => {
    await ready(context, "create");

    await page.goto("/pt-BR/game/e2e-game-1?session=1");
    const dialog = page.locator(".social-editor-dialog");
    await expect(dialog).toBeVisible({ timeout: 20_000 });

    // With no journeys yet the naming field is already open.
    const field = dialog.getByRole("textbox").first();
    await expect(field).toBeVisible();
    await field.fill("Primeira tentativa");
    await dialog
      .getByRole("button", { name: /criar|salvar/i })
      .first()
      .click();

    await expect(page.locator(".journey-overview")).toContainText(
      "Primeira tentativa",
      { timeout: 15_000 },
    );
  });

  /**
   * The write path, which is the part a refactor of this file most easily
   * breaks and the part nothing covered: pick a day, save a session into it,
   * see it counted, open it again, and take it back out.
   */
  test("a session can be written into a day and taken back out", async ({
    page,
    context,
  }) => {
    const owner = await ready(context, "write");
    await giveJourney(owner, {
      game: 1,
      title: "Primeira run",
      sessions: [{ daysAgo: 12, minutes: 95 }],
    });

    await page.goto("/pt-BR/game/e2e-game-1?session=1");
    await expect(page.locator(".journey-history-strip:visible")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: /abrir o diário/i }).click();
    const overview = page.locator(".journey-overview");
    await expect(overview).toBeVisible();
    await expect(overview.locator("dd").first()).toHaveText("1");

    // A day the journey has nothing in yet, in the previous month. A date
    // relative to today can fall outside the calendar's displayed month.
    const calendar = page.locator(".journey-calendar:visible");
    await expect(calendar).toHaveCount(1);
    const displayedDay = await calendar
      .locator("[data-day]")
      .first()
      .getAttribute("data-day");
    expect(displayedDay).toMatch(/^\d{4}-\d{2}-01$/);
    const previousMonth = new Date(`${displayedDay}T00:00:00Z`);
    previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1);
    const day = previousMonth.toISOString().slice(0, 10);
    await calendar.getByRole("button", { name: "Mês anterior" }).click();
    const emptyDay = calendar.locator(`[data-day="${day}"]`);
    await expect(emptyDay).toHaveCount(1);
    await expect(emptyDay).not.toHaveAttribute("data-logged", "true");
    await emptyDay.click();
    await expect(page.locator(".journey-day-sheet")).toBeVisible();

    await page
      .locator(".journey-day-sheet")
      .getByRole("button", { name: /registrar|adicionar|nova/i })
      .first()
      .click();

    // Written with formatting: the day's list shows the note's words, read
    // on the server, never its Markdown.
    const tag = Date.now().toString(36);
    const note = `escrito pelo teste ${tag}`;
    await fillRichText(
      page.getByRole("textbox", { name: "O que rolou na sessão" }),
      `escrito pelo **teste** ${tag}`,
    );
    await page.getByRole("button", { name: /salvar sessão/i }).click();

    // Saving lands back on the day, which now holds what was written.
    const sheet = page.locator(".journey-day-sheet");
    await expect(sheet).toContainText(note, { timeout: 20_000 });
    await expect(sheet.locator(".journey-day-entries")).not.toContainText("**");

    // And the journey counts it. No control says "voltar": the way out of
    // the day is named for where it goes, as an icon in the heading and as
    // the footer button, which is the one pressed here.
    await expect(
      sheet.getByRole("button", { name: "Calendário", exact: true }),
    ).toHaveCount(2);
    await sheet
      .locator(".journey-day-actions")
      .getByRole("button", { name: "Calendário", exact: true })
      .click();
    await expect(overview.locator("dd").first()).toHaveText("2", {
      timeout: 20_000,
    });

    // Taking the day back out asks first, and says how much goes with it.
    // Returning to the calendar remounts it at the current month.
    await calendar.getByRole("button", { name: "Mês anterior" }).click();
    await calendar.locator(`[data-day="${day}"]`).click();
    await expect(sheet).toContainText(note);
    await sheet.locator(".journey-day-remove").click();
    const confirm = page.getByRole("dialog", { name: /excluir esse dia/i });
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText("1 registro");
    await confirm.getByRole("button", { name: /^excluir$/i }).click();

    // Removing the day closes the sheet and lands back on the calendar, so
    // the count is read there rather than walked back to.
    await expect(sheet).toBeHidden({ timeout: 20_000 });
    await expect(overview.locator("dd").first()).toHaveText("1", {
      timeout: 20_000,
    });
  });

  /**
   * An entry's edit sends `FormData`: the note goes in its editor's hidden
   * input, checked as the editor saves it, so what is written with
   * formatting is what the page draws.
   */
  test("an entry's note is edited on its page, formatting kept", async ({
    page,
    context,
  }) => {
    const owner = await ready(context, "entrynote");
    await giveJourney(owner, {
      game: 1,
      title: "Primeira run",
      sessions: [{ daysAgo: 3, minutes: 40, note: "nota antiga" }],
    });

    await page.goto("/pt-BR/game/e2e-game-1/logs");
    await page.locator('a[href*="/entry/"]').first().click();
    const note = page.locator(".diary-entry-note");
    await expect(note).toContainText("nota antiga", { timeout: 20_000 });
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});

    await page
      .locator('.activity-entry-actions [data-context-action="edit"]')
      .click();
    const dialog = page.getByRole("dialog", { name: "Editar jornada" });
    await expect(dialog).toBeVisible();
    await fillRichText(
      dialog.getByRole("textbox", { name: "O que rolou na jornada" }),
      "uma nota **nova**",
    );
    await dialog.getByRole("button", { name: "Salvar", exact: true }).click();

    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(note.locator("strong")).toHaveText("nova", {
      timeout: 20_000,
    });
    await expect(note).toContainText("uma nota nova");
    await expect(note).not.toContainText("**");
  });

  test("the summary tiles say their whole value", async ({ page, context }) => {
    const owner = await ready(context, "tiles");
    await giveJourney(owner, {
      game: 1,
      title: "Primeira run",
      // No explicit start mark, so the first session's own date fills the
      // tile: that is the long form that used to overflow it.
      sessions: [
        { daysAgo: 12, minutes: 95 },
        { daysAgo: 5, minutes: 140 },
      ],
    });

    await page.goto("/pt-BR/game/e2e-game-1?session=1");
    await expect(page.locator(".journey-history-strip:visible")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: /abrir o diário/i }).click();
    await expect(page.locator(".journey-overview")).toBeVisible();

    // A date carrying its year in a tile a fifth of the row wide is a date
    // that ends in an ellipsis.
    const cut = await page.evaluate(() => {
      const tiles = Array.from(
        document.querySelectorAll<HTMLElement>(".journey-overview dd"),
      );
      return tiles
        .filter(
          (el) =>
            el.scrollWidth > Math.ceil(el.getBoundingClientRect().width) + 1,
        )
        .map((el) => el.textContent);
    });
    expect(cut).toEqual([]);
  });

  /**
   * No session is dated before its game came out (session-dates.ts). E2E
   * Game 61 came out on 2025-06-15, so the diary's first day is the 14th, a
   * day of grace for the time zones east of UTC; E2E Game 60 is never out.
   */
  test("the diary stops at the game's release", async ({ page, context }) => {
    const owner = await ready(context, "release");
    // One session a few days after the release, so the calendar's jump to
    // the start lands on June 2025.
    await giveJourney(owner, {
      game: 61,
      title: "Lançamento",
      sessions: [
        {
          daysAgo: Math.round(
            (Date.now() - Date.UTC(2025, 5, 20, 12)) / 86_400_000,
          ),
          minutes: 30,
        },
      ],
    });

    await page.goto("/pt-BR/game/e2e-game-61?session=1");
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await expect(page.locator(".journey-history-strip:visible")).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: /abrir o diário/i }).click();
    await expect(
      page.locator(".journey-open-day:visible input[type=date]"),
    ).toHaveAttribute("min", "2025-06-14");

    const calendar = page.locator(".journey-calendar:visible");
    await expect(calendar).toHaveCount(1);
    await calendar.getByRole("button", { name: "Início", exact: true }).click();
    await expect(calendar.locator('[data-day="2025-06-14"]')).toHaveCount(1);
    await expect(calendar.locator('[data-day="2025-06-13"]')).toHaveCount(0);
    await expect(calendar.locator('[data-day="2025-06-01"]')).toHaveCount(0);
  });

  test("a game not out yet offers no session to begin", async ({
    page,
    context,
  }) => {
    await ready(context, "upcoming");

    await page.goto("/pt-BR/game/e2e-game-60");
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
    const actions = page.locator(".game-log-actions:visible");
    await expect(actions).toHaveCount(1, { timeout: 20_000 });
    // Once the reader's today is known, the cell that began a session says
    // when the game comes out instead: a control in the row's frame that
    // cannot be pressed, the reason as its description.
    const upcoming = actions.getByRole("button", { name: /^Sai em \S/ });
    await expect(upcoming).toBeVisible({ timeout: 20_000 });
    await expect(upcoming).toHaveAttribute("aria-disabled", "true");
    await expect(upcoming).toHaveAccessibleDescription(
      "As sessões abrem no lançamento.",
    );
    await expect(
      actions.getByRole("button", { name: /jogando agora/i }),
    ).toHaveCount(0);
  });
});
