import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveShowcase,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * The auto-scrolling grid in a showcase can be opened, not only dragged.
 *
 * The strip took pointer capture the moment a pointer went down on it.
 * Capture sends the click that follows to the element holding it rather than
 * to whatever was under the pointer, so no cover ever received one: every tile
 * could be dragged and none of them went anywhere. Capture is a drag's to
 * take, and a drag is only known once the pointer has moved.
 */
test.describe("a showcase's scrolling game grid", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("a tile opens its game, and a drag opens nothing", async ({
    browser,
  }, testInfo) => {
    // Two routes to compile, an account to make, and a profile that streams:
    // under `next dev` that is more than the default budget.
    test.slow();
    const owner = await createAccount("showcase");
    accounts.push(owner);
    await giveShowcase(owner, "!game:grid-auto(e2e-game-1, e2e-game-2)");

    // Motion off, so the strip holds still while the pointer is aimed at it.
    // What broke was the pointer handling, not the animation; a tile sliding
    // out from under the cursor would only make a passing test flaky.
    // The project's own device carries over: this is a context of its own
    // only so the preference can be set on it.
    const context = await browser.newContext({
      ...testInfo.project.use,
      reducedMotion: "reduce",
    });
    const page = await context.newPage();

    // Visited once first so the destination is ready: under `next dev` the
    // route compiles on its first request, and the wait for that is not a
    // wait for the click.
    await page.goto("/pt-BR/game/e2e-game-1");
    await page.goto(`/pt-BR/u/${owner.username}`);

    const tiles = page.locator(".md-gc-carousel .md-gc-quick");
    await expect(tiles.first()).toBeVisible();

    // Dragged: the strip scrolls and the page stays where it is.
    const box = (await tiles.first().boundingBox())!;
    const y = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 120, y, { steps: 8 });
    await page.mouse.up();
    await expect(page).toHaveURL(new RegExp(`/u/${owner.username}$`));

    // Clicked: it goes to the game.
    await tiles.first().click();
    await expect(page).toHaveURL(/\/pt-BR\/game\/e2e-game-\d+$/, {
      timeout: 15_000,
    });

    await context.close();
  });
});

/**
 * A spoiler in Markdown is covered line by line: a line that starts a list
 * item, a quote or a heading ends the paragraph above it, and one cover
 * across that break left the rest in the clear. The lines are still one
 * spoiler, revealed with one press.
 */
test.describe("a spoiler over several lines in a showcase", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("is covered whole and revealed at once", async ({ page }) => {
    test.slow();
    const owner = await createAccount("spoilerlines");
    accounts.push(owner);
    await giveShowcase(owner, "Antes ||Plot:\n- Aerith dies|| depois.");

    await page.goto(`/pt-BR/u/${owner.username}`);
    const body = page.locator(".markdown-body").filter({ hasText: "Antes" });
    const hidden = body.locator('[data-spoiler="hidden"]');
    await expect(hidden).toHaveCount(2);
    // The second line stays a covered line, not a list item in the clear.
    await expect(body.locator("li")).toHaveCount(0);
    await hidden.first().click();
    await expect(body.locator('[data-spoiler="revealed"]')).toHaveCount(2);
    await expect(hidden).toHaveCount(0);
    await expect(body).toContainText("- Aerith dies");
  });
});

/** One of the harness catalogue's games, as its search answers it. */
const GAMES = [
  {
    id: 900_001,
    name: "E2E Game 01",
    slug: "e2e-game-1",
    coverUrl: "/api/e2e/cover/900001",
  },
];

/**
 * The catalogue's search, answered here, so the pick does not depend on
 * what the test database's search finds. The profile then draws the card
 * from the harness catalogue, by its slug.
 */
async function answerGames(page: Page) {
  await page.route(/\/api\/igdb\/search\?/, (route) =>
    route.fulfill({ json: { results: GAMES } }),
  );
}

/**
 * A source editor's lines exactly as written, one per line of the stored
 * text: `toHaveText` would fold a blank line away.
 */
const linesOf = (text: Locator) =>
  text.locator("[data-line]").allTextContents();

/** What the editor holds selected, as its state has it. */
async function selectedText(text: Locator) {
  return text.evaluate((element) => {
    type State = {
      doc: { textBetween(a: number, b: number, separator: string): string };
      selection: { from: number; to: number };
    };
    const { state } = (element as HTMLElement & { editor: { state: State } })
      .editor;
    return state.doc.textBetween(
      state.selection.from,
      state.selection.to,
      "\n",
    );
  });
}

/**
 * The Vitrine written in the settings, in the long source editor
 * (docs/architecture/rich-text.md): the text is the Markdown as typed,
 * markers and all, its formatting drawn over it. The "+" menu writes its
 * Markdown too: a game card picked from the catalogue's search, a callout
 * with its words selected to type over. Saving sends the text as typed,
 * the profile draws the card and the callout, and Revert puts back what
 * was saved, loaded into the editor from outside.
 */
test.describe("the Vitrine written in the settings", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("bold, a game card and a callout, saved, drawn on the profile, and reverted", async ({
    page,
    context,
  }) => {
    // The settings and the profile to compile, and the editor's chunk.
    test.slow();
    const owner = await createAccount("vitrine");
    accounts.push(owner);
    await signIn(context, owner);
    await answerGames(page);
    await page.goto("/pt-BR/settings?tab=profile");
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});

    const card = page.getByRole("region", { name: "Vitrine", exact: true });
    const text = card.getByRole("textbox", { name: "Vitrine", exact: true });
    await expect(text).toHaveAttribute("contenteditable", "true", {
      timeout: 20_000,
    });

    // Bold typed: the asterisks stay, dimmed, the words between them bold.
    await text.click();
    await page.keyboard.type("**Meus favoritos**");
    await expect(text.locator('[data-look="strong"]')).toHaveText(
      "Meus favoritos",
    );
    await expect(text.locator('[data-look="marker"]')).toHaveText(["**", "**"]);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");

    // "+", then "Card de jogo": the game picked from the search is written
    // as its shortcode where the caret is, its slug drawn as a game. The
    // page stays where it was while the picker opens with its search
    // focused: focused before the picker was placed, it sent the page to
    // its top (2026-10-25).
    const insert = card.getByRole("button", { name: "Inserir", exact: true });
    await insert.click();
    const scrolled = await page.evaluate(() => window.scrollY);
    expect(scrolled).toBeGreaterThan(0);
    await page
      .getByRole("menuitem", { name: "Card de jogo", exact: true })
      .click();
    const picker = page.getByRole("dialog", { name: "Card de jogo" });
    await expect(picker).toBeVisible();
    const search = picker.getByRole("searchbox", { name: "Buscar jogos" });
    await expect(search).toBeFocused();
    expect(
      Math.abs((await page.evaluate(() => window.scrollY)) - scrolled),
    ).toBeLessThanOrEqual(1);
    await search.fill("e2e game");
    await picker
      .getByRole("button", { name: "E2E Game 01", exact: true })
      .click();
    await expect(picker).toBeHidden();
    await expect(text.locator('[data-look="game"]')).toHaveText(["e2e-game-1"]);

    // A callout from the same menu: a block after the card's line, its
    // words selected, so typing replaces them.
    await insert.click();
    await page.getByRole("menuitem", { name: "Destaque", exact: true }).click();
    await expect(text).toBeFocused();
    await expect.poll(() => selectedText(text)).toBe("Texto do alerta");
    await page.keyboard.type("Zerado em 2026");
    const typed = [
      "**Meus favoritos**",
      "",
      "!game(e2e-game-1)",
      "",
      ":::info",
      "Zerado em 2026",
      ":::",
    ];
    await expect.poll(() => linesOf(text)).toEqual(typed);
    await expect(text.locator('[data-looks~="callout"]')).toHaveCount(3);

    // Saved as typed.
    const sent = page.waitForRequest(
      (request) =>
        request.method() === "PATCH" &&
        new URL(request.url()).pathname === "/api/v1/profile",
    );
    await card.getByRole("button", { name: "Salvar vitrine" }).click();
    expect((await sent).postDataJSON()).toMatchObject({
      drawer: typed.join("\n"),
    });
    await expect(
      card.getByText("Vitrine salva e já visível no seu perfil."),
    ).toBeVisible({ timeout: 20_000 });

    // A change after the save, then Revert: the saved text is back in the
    // editor, and nothing is left unsaved.
    await text.locator("[data-line]").last().click();
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("Rascunho");
    await expect(card.getByText("Alterações não salvas")).toBeVisible();
    const revert = card.getByRole("button", { name: "Reverter", exact: true });
    await revert.click();
    await expect.poll(() => linesOf(text)).toEqual(typed);
    await expect(revert).toHaveCount(0);
    await expect(card.getByText("Alterações não salvas")).toHaveCount(0);

    // The profile draws what was saved: the bold words, the game's card and
    // the callout.
    await page.goto(`/pt-BR/u/${owner.username}`);
    const shown = page
      .locator(".markdown-body")
      .filter({ hasText: "Meus favoritos", visible: true });
    await expect(
      shown.locator("strong", { hasText: "Meus favoritos" }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(shown.locator(".md-gc .md-gc-title")).toHaveText(
      "E2E Game 01",
      { timeout: 20_000 },
    );
    await expect(shown.locator(".md-alert")).toContainText("Zerado em 2026");
  });
});
