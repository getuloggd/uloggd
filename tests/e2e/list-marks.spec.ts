import { expect, test, type Page, type Response } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * Painting the items of a list.
 *
 * This used to be a tick that meant "done", which is one meaning out of many:
 * a list here can be games somebody wants to buy, games they recommend, the
 * best of a series, a challenge. So the site offers a colour or a dimming and
 * the author says what it means, in the list's own description.
 *
 * What these prove is exactly that: the treatment is stored, it survives a
 * reload and a reorder, a reader sees it, and nothing anywhere calls it
 * finished or counts how much of the list is "done".
 */
test.describe("painting a list", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test("three items, three treatments, and a reader sees them", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("listmark");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();

    const made = await page.request.post("/api/v1/lists", {
      data: {
        name: "Da franquia",
        visibility: "PUBLIC",
        description: "Verde = recomendo. Vermelho = não. Cinza = não joguei.",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const listId = (await made.json()).data.public_id as string;
    for (const game of [1, 2, 3]) {
      const added = await page.request.post(`/api/v1/lists/${listId}/items`, {
        data: { igdb_id: 900_000 + game, game_slug: `e2e-game-${game}` },
      });
      expect(added.status(), await added.text()).toBe(201);
    }

    await page.goto(`/pt-BR/lists/${listId}?edit=1`);
    await page
      .getByRole("button", { name: "Continuar com necessários", exact: true })
      .click();
    const items = page.locator(".ranked-list-item");
    await expect(items).toHaveCount(3, { timeout: 25_000 });

    async function paint(index: number, choose: () => Promise<void>) {
      const written = page.waitForResponse(
        (response) =>
          response.request().method() === "PATCH" &&
          /\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/.test(
            new URL(response.url()).pathname,
          ),
      );
      await items.nth(index).locator(".list-item-mark").click();
      await choose();
      expect((await written).status()).toBe(200);
    }

    await paint(0, () =>
      page.getByRole("button", { name: "Vermelho" }).click(),
    );
    await paint(1, () => page.getByRole("button", { name: "Verde" }).click());
    await paint(2, () => page.getByRole("button", { name: "Ofuscar" }).click());

    await expect(items.nth(0)).toHaveAttribute("data-mark-color", "RED");
    await expect(items.nth(1)).toHaveAttribute("data-mark-color", "GREEN");
    await expect(items.nth(2)).toHaveAttribute("data-mark", "DIM");

    // Nothing here counts anything, because there is nothing to count: the
    // site does not know what any of those three mean.
    await expect(page.locator(".list-mark-progress")).toHaveCount(0);
    await expect(page.locator("body")).not.toContainText("concluídos");

    // Written, not only on screen.
    await page.reload();
    await expect(
      page.locator('.ranked-list-item[data-mark-color="RED"]'),
    ).toHaveCount(1, { timeout: 25_000 });
    await expect(
      page.locator('.ranked-list-item[data-mark="DIM"]'),
    ).toHaveCount(1);

    // And it belongs to the item, not to the row it happens to sit in: moving
    // one down takes its colour with it.
    const moved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await page
      .locator(".ranked-list-item")
      .first()
      .getByRole("button", { name: /abaixo|Mover para baixo|down/i })
      .click();
    expect((await moved).status()).toBe(200);
    await page.reload();
    await expect(page.locator(".ranked-list-item").nth(1)).toHaveAttribute(
      "data-mark-color",
      "RED",
      { timeout: 25_000 },
    );

    // A reader sees the treatments and has nothing to change them with.
    const stranger = await browser.newContext();
    const strangerPage = await stranger.newPage();
    await strangerPage.goto(`/pt-BR/lists/${listId}`);
    await expect(
      strangerPage.locator('.ranked-list-item[data-mark-color="RED"]'),
    ).toHaveCount(1, { timeout: 25_000 });
    await expect(
      strangerPage.locator('.ranked-list-item[data-mark-color="GREEN"]'),
    ).toHaveCount(1);
    await expect(
      strangerPage.locator('.ranked-list-item[data-mark="DIM"]'),
    ).toHaveCount(1);
    await expect(strangerPage.locator(".list-item-mark")).toHaveCount(0);
    const dimmed = strangerPage.locator('.ranked-list-item[data-mark="DIM"]');
    for (const theme of ["light", "dark"]) {
      await strangerPage.evaluate(
        (value) => document.documentElement.setAttribute("data-theme", value),
        theme,
      );
      await dimmed.hover();
      await expect(dimmed.locator(".quick-cover > img")).toHaveCSS(
        "filter",
        "grayscale(1) brightness(0.6)",
      );
      await expect(dimmed.locator(".quick-cover")).toHaveCSS("filter", "none");
    }
    // The legend is the author's, in the description, and the site never
    // writes one of its own.
    await expect(strangerPage.locator("body")).toContainText(
      "Verde = recomendo",
    );
    await expect(strangerPage.locator("body")).not.toContainText("concluídos");
    await stranger.close();

    // And it comes off.
    const removed = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await page
      .locator('.ranked-list-item[data-mark-color="RED"] .list-item-mark')
      .click();
    await page
      .locator(".list-mark-popover")
      .getByRole("button", { name: "Remover" })
      .click();
    expect((await removed).status()).toBe(200);
    await expect(
      page.locator('.ranked-list-item[data-mark-color="RED"]'),
    ).toHaveCount(0);
    await context.close();
  });

  test("a custom colour survives the picker closing and opens on the last choice", async ({
    browser,
  }) => {
    const owner = await createAccount("listcustommark");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    const made = await page.request.post("/api/v1/lists", {
      data: { name: "Cores próprias", visibility: "PUBLIC" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const listId = (await made.json()).data.public_id as string;
    for (const game of [1, 2]) {
      const added = await page.request.post(`/api/v1/lists/${listId}/items`, {
        data: { igdb_id: 900_000 + game, game_slug: `e2e-game-${game}` },
      });
      expect(added.status(), await added.text()).toBe(201);
    }

    await page.goto(`/pt-BR/lists/${listId}?edit=1`);
    const items = page.locator(".ranked-list-item");
    await expect(items).toHaveCount(2, { timeout: 25_000 });
    await page
      .getByRole("button", { name: "Continuar com necessários", exact: true })
      .click();
    const markTrigger = items.first().locator(".list-item-mark");
    await expect(markTrigger).not.toHaveAttribute("title");
    // Open and close once to establish that the client trigger is interactive.
    await markTrigger.click();
    await expect(page.locator(".list-mark-popover")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".list-mark-popover")).toHaveCount(0);
    await page
      .getByRole("heading", { name: "Cores próprias", exact: true })
      .hover();
    await markTrigger.hover();
    await expect(page.locator(".app-tooltip[data-open]")).toBeVisible();
    await expect(page.locator(".app-tooltip[data-open]")).toContainText(
      "Destacar item",
    );
    await items.first().locator(".list-item-mark").click();
    await page
      .locator(".list-mark-popover")
      .getByRole("button", { name: "Cor personalizada" })
      .click();
    const firstPicker = items.first().locator(".list-mark-native-color");
    await expect(firstPicker).toBeAttached();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await expect(page.locator(".list-mark-popover")).toHaveCount(0);

    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await firstPicker.fill("#5e8571");
    expect((await saved).status()).toBe(200);
    await expect(items.first()).toHaveAttribute("data-mark-color", "#5e8571");

    await items.nth(1).locator(".list-item-mark").click();
    await expect(items.nth(1).locator(".list-mark-native-color")).toHaveValue(
      "#5e8571",
    );
    const secondSaved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/.test(
          new URL(response.url()).pathname,
        ),
    );
    await items.nth(1).locator(".list-mark-native-color").fill("#a44366");
    expect((await secondSaved).status()).toBe(200);
    await page.keyboard.press("Escape");
    await items.first().locator(".list-item-mark").click();
    await expect(items.first().locator(".list-mark-native-color")).toHaveValue(
      "#a44366",
    );
    await expect(items.first()).toHaveAttribute("data-mark-color", "#5e8571");

    await page.reload();
    await expect(items.first()).toHaveAttribute("data-mark-color", "#5e8571", {
      timeout: 25_000,
    });
    await items.first().locator(".list-item-mark").click();
    await expect(items.first().locator(".list-mark-native-color")).toHaveValue(
      "#a44366",
    );
    await context.close();
  });

  test("a reader cannot paint somebody else's list", async ({ browser }) => {
    const owner = await createAccount("markowner");
    const reader = await createAccount("markreader");
    accounts.push(owner, reader);
    const ownerContext = await browser.newContext();
    await signIn(ownerContext, owner);
    const made = await ownerContext.request.post("/api/v1/lists", {
      data: { name: "Somebody else's list", visibility: "PUBLIC" },
    });
    const listId = (await made.json()).data.public_id as string;
    const added = await ownerContext.request.post(
      `/api/v1/lists/${listId}/items`,
      { data: { igdb_id: 900_001, game_slug: "e2e-game-1" } },
    );
    const itemId = (await added.json()).data.id as string;
    await ownerContext.close();

    const readerContext = await browser.newContext();
    await signIn(readerContext, reader);
    const refused = await readerContext.request.patch(
      `/api/v1/lists/${listId}/items/${itemId}`,
      { data: { mark_mode: "COLOR", mark_color: "RED" } },
    );
    expect(refused.status()).toBeGreaterThanOrEqual(400);
    // And the door that used to exist answers the same way.
    const legacy = await readerContext.request.patch(
      `/api/v1/lists/${listId}/items/${itemId}`,
      { data: { marked: true } },
    );
    expect(legacy.status()).toBeGreaterThanOrEqual(400);
    await readerContext.close();
  });
});

/**
 * A list's description and its items' notes are rich text (`caption`,
 * docs/architecture/rich-text.md, section 6): written in the compact field,
 * drawn by `RichText`, read as plain words where Markdown cannot be drawn.
 *
 * The three forms that write them are React form actions (`action={fn}`),
 * which read the field from `FormData`: the textarea's `name` while the
 * editor is on its way, the editor's hidden input once it has taken the
 * textarea's place. Both are sent here, and so is the draft that Mod+Enter
 * in a new list's description creates through the form's first button.
 */
test.describe("a list's description and its items' notes", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  /** The editor's chunk: TipTap's own code, in no route's first load. */
  const EDITOR_MARK = "data-tiptap-style";

  /**
   * Holds every request for the editor's chunks until `release()`, so the
   * fields stay the server's textareas. `held()` counts them, so a spec
   * knows the page asked for the editor and was kept waiting.
   */
  async function holdEditor(page: Page) {
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = 0;
    await page.route("**/_next/static/chunks/**", async (route) => {
      const response = await route.fetch();
      const body = await response.text();
      if (body.includes(EDITOR_MARK)) {
        held += 1;
        await released;
      }
      await route.fulfill({ response, body });
    });
    return { release: () => release(), held: () => held };
  }

  async function dismissCookies(page: Page) {
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
  }

  /** The answer to a call the page makes to the API. */
  const answer = (page: Page, method: string, pattern: RegExp) =>
    page.waitForResponse(
      (response: Response) =>
        response.request().method() === method &&
        pattern.test(new URL(response.url()).pathname),
    );

  const LIST_CALL = /^\/api\/v1\/lists$/;
  const LIST_PATCH = /^\/api\/v1\/lists\/[^/]+$/;
  const ITEM_PATCH = /^\/api\/v1\/lists\/[^/]+\/items\/[^/]+$/;

  /** Opens "Nova lista" on the owner's lists page and names the list. */
  async function newListDialog(page: Page, username: string, name: string) {
    await page.goto(`/pt-BR/lists/${username}`);
    await dismissCookies(page);
    await page.getByRole("button", { name: "Nova lista", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Criar lista" });
    await dialog.getByRole("textbox", { name: "Nome" }).fill(name);
    return dialog;
  }

  /** One game in the list, so the page offers its note. */
  async function addGame(page: Page, listId: string) {
    const added = await page.request.post(`/api/v1/lists/${listId}/items`, {
      data: { igdb_id: 900_001, game_slug: "e2e-game-1" },
    });
    expect(added.status(), await added.text()).toBe(201);
  }

  test("a description keeps its paragraphs and its bold in the header's look, and the byline is not tracked out", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("listtext");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    const made = await context.request.post("/api/v1/lists", {
      data: {
        name: "Do zeldinha",
        visibility: "PUBLIC",
        description: [
          "Minha lista de jogos",
          "",
          "**ATENÇÃO**: os ofuscados eu já zerei",
        ].join(String.fromCharCode(10)),
      },
    });
    const listId = (await made.json()).data.public_id as string;
    await page.goto(`/pt-BR/lists/${listId}`);

    const description = page.locator(
      ".list-detail-header:visible [data-rich-text]",
    );
    await expect(description).toHaveCount(1);
    await expect(description).toBeVisible({ timeout: 25_000 });
    // Somebody who pressed enter twice meant it: two paragraphs a line
    // apart, rather than both sentences run together, and the bold is bold.
    const paragraphs = description.locator("p");
    await expect(paragraphs).toHaveCount(2);
    await expect(paragraphs.first()).toHaveText("Minha lista de jogos");
    await expect(description.locator("strong")).toHaveText("ATENÇÃO");
    const first = await paragraphs.first().boundingBox();
    const second = await paragraphs.nth(1).boundingBox();
    expect(second!.y - (first!.y + first!.height)).toBeGreaterThan(15);
    // The header paragraph's look, which the markup carries now: 620px at
    // most, 8px under the byline, 13px at 1.65 in the dim colour.
    const look = await description.evaluate((node) => {
      const style = getComputedStyle(node);
      const probe = document.createElement("span");
      probe.style.color = "var(--screen-dim)";
      document.body.append(probe);
      const dim = getComputedStyle(probe).color;
      probe.remove();
      return {
        maxWidth: style.maxWidth,
        marginTop: style.marginTop,
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        dim: style.color === dim,
      };
    });
    expect(look).toEqual({
      maxWidth: "620px",
      marginTop: "8px",
      fontSize: "13px",
      lineHeight: "21.45px",
      dim: true,
    });
    // Where Markdown cannot be drawn, the words alone.
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      "content",
      "Minha lista de jogos ATENÇÃO: os ofuscados eu já zerei",
    );

    // And the author line is a sentence, not a label: the eyebrow's tracking
    // was reaching it because both are spans in the same header.
    const byline = page.locator(".list-detail-author small:visible");
    await expect(byline).toHaveCount(1);
    expect(
      await byline.evaluate((node) => getComputedStyle(node).letterSpacing),
    ).toBe("normal");
    await context.close();
  });

  test("the description and a note are sent from the textarea while the editor is on its way", async ({
    browser,
  }) => {
    const owner = await createAccount("listwait");
    accounts.push(owner);
    // No service worker: once it controls the page it answers the chunks
    // itself, where `page.route` never sees them to hold them.
    const context = await browser.newContext({ serviceWorkers: "block" });
    await signIn(context, owner);
    const page = await context.newPage();
    const editor = await holdEditor(page);
    try {
      // Made in the dialog: the textarea's own `name` reaches `FormData`.
      const dialog = await newListDialog(page, owner.username, "Sem editor");
      const description = dialog.getByRole("textbox", { name: "Descrição" });
      await expect.poll(editor.held, { timeout: 15_000 }).toBeGreaterThan(0);
      await expect(description).toHaveJSProperty("tagName", "TEXTAREA");
      await description.fill("Linha um\nLinha **dois**");
      const created = answer(page, "POST", LIST_CALL);
      await dialog
        .getByRole("button", { name: "Criar lista", exact: true })
        .click();
      const response = await created;
      expect(response.status()).toBe(201);
      expect(response.request().postDataJSON()).toMatchObject({
        name: "Sem editor",
        description: "Linha um\nLinha **dois**",
      });
      const listId = (await response.json()).data.public_id as string;
      await addGame(page, listId);

      // Its settings, the same way.
      await page.goto(`/pt-BR/lists/${listId}?edit=1`);
      await page
        .getByRole("button", { name: "Configurações", exact: true })
        .click();
      const settings = page.getByRole("dialog", {
        name: "Configurações da lista",
      });
      const edited = settings.getByRole("textbox", { name: "Descrição" });
      await expect(edited).toHaveJSProperty("tagName", "TEXTAREA");
      await expect(edited).toHaveValue("Linha um\nLinha **dois**");
      await edited.fill("Mudada antes do editor");
      const patched = answer(page, "PATCH", LIST_PATCH);
      await settings
        .getByRole("button", { name: "Salvar", exact: true })
        .click();
      expect((await patched).request().postDataJSON()).toMatchObject({
        description: "Mudada antes do editor",
      });
      await expect(settings).toBeHidden();

      // And a game's note.
      await page.getByRole("button", { name: "Editar nota" }).first().click();
      const noteDialog = page.getByRole("dialog", {
        name: "Por que este jogo está aqui?",
      });
      const note = noteDialog.getByRole("textbox", { name: "Nota (opcional)" });
      await expect(note).toHaveJSProperty("tagName", "TEXTAREA");
      await note.fill("Nota sem editor");
      const noted = answer(page, "PATCH", ITEM_PATCH);
      await noteDialog
        .getByRole("button", { name: "Salvar", exact: true })
        .click();
      const noteResponse = await noted;
      expect(noteResponse.status()).toBe(200);
      expect(noteResponse.request().postDataJSON()).toEqual({
        note: "Nota sem editor",
      });
      // Every field was still its textarea: the editor never came.
      expect(editor.held()).toBeGreaterThan(0);
    } finally {
      editor.release();
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await context.close();
    }
  });

  test("the description and a note are sent from the editor, and the note's tooltip is its words", async ({
    browser,
  }) => {
    const owner = await createAccount("listedit");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();

    // Made in the dialog: the editor's hidden input reaches `FormData`, with
    // the bold written as Markdown.
    const dialog = await newListDialog(page, owner.username, "Com editor");
    await fillRichText(
      dialog.getByRole("textbox", { name: "Descrição" }),
      "Uma lista ",
    );
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type("forte");
    await page.keyboard.press("ControlOrMeta+b");
    const created = answer(page, "POST", LIST_CALL);
    await dialog
      .getByRole("button", { name: "Criar lista", exact: true })
      .click();
    const response = await created;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON()).toMatchObject({
      name: "Com editor",
      description: "Uma lista **forte**",
    });
    const listId = (await response.json()).data.public_id as string;
    await addGame(page, listId);

    await page.goto(`/pt-BR/lists/${listId}?edit=1`);
    await expect(
      page.locator(".list-detail-header:visible [data-rich-text] strong"),
    ).toHaveText("forte", { timeout: 25_000 });

    // Its settings start from the saved text, and send the editor's.
    await page
      .getByRole("button", { name: "Configurações", exact: true })
      .click();
    const settings = page.getByRole("dialog", {
      name: "Configurações da lista",
    });
    const edited = settings.getByRole("textbox", { name: "Descrição" });
    await expect(edited).toHaveAttribute("contenteditable", "true", {
      timeout: 15_000,
    });
    // The saved Markdown, markers and all, its bold drawn over its words.
    await expect(edited.locator("[data-line]")).toHaveText([
      "Uma lista **forte**",
    ]);
    await expect(edited.locator('[data-look="strong"]')).toHaveText("forte");
    await fillRichText(edited, "Mudada no editor");
    const patched = answer(page, "PATCH", LIST_PATCH);
    await settings.getByRole("button", { name: "Salvar", exact: true }).click();
    expect((await patched).request().postDataJSON()).toMatchObject({
      description: "Mudada no editor",
    });
    await expect(settings).toBeHidden();

    // And a game's note, drawn with its bold, its tooltip the plain words.
    await page.getByRole("button", { name: "Editar nota" }).first().click();
    const noteDialog = page.getByRole("dialog", {
      name: "Por que este jogo está aqui?",
    });
    await fillRichText(
      noteDialog.getByRole("textbox", { name: "Nota (opcional)" }),
      "Nota ",
    );
    await page.keyboard.press("ControlOrMeta+b");
    await page.keyboard.type("curta");
    await page.keyboard.press("ControlOrMeta+b");
    const noted = answer(page, "PATCH", ITEM_PATCH);
    await noteDialog
      .getByRole("button", { name: "Salvar", exact: true })
      .click();
    const noteResponse = await noted;
    expect(noteResponse.status()).toBe(200);
    expect(noteResponse.request().postDataJSON()).toEqual({
      note: "Nota **curta**",
    });
    await expect(noteDialog).toBeHidden();
    const drawn = page.locator(".ranked-list-item [data-rich-text]");
    await expect(drawn.locator("strong")).toHaveText("curta", {
      timeout: 25_000,
    });
    await page
      .getByRole("heading", { name: "Com editor", exact: true })
      .hover();
    await drawn.hover();
    const tooltip = page.locator(".app-tooltip[data-open]");
    await expect(tooltip).toBeVisible();
    await expect(tooltip).toHaveText("Nota curta");
    await context.close();
  });

  test("Mod+Enter in a new list's description creates it as a draft", async ({
    browser,
  }) => {
    const owner = await createAccount("listdraft");
    accounts.push(owner);
    const context = await browser.newContext();
    await signIn(context, owner);
    const page = await context.newPage();
    const dialog = await newListDialog(page, owner.username, "Pelo atalho");
    await fillRichText(
      dialog.getByRole("textbox", { name: "Descrição" }),
      "Feita com o atalho",
    );
    // Through the form's first button, "Criar como rascunho", as Enter in
    // the name would: the submit names it, so the draft intent is sent.
    const created = answer(page, "POST", LIST_CALL);
    await page.keyboard.press("ControlOrMeta+Enter");
    const response = await created;
    expect(response.status()).toBe(201);
    expect(response.request().postDataJSON()).toMatchObject({
      name: "Pelo atalho",
      description: "Feita com o atalho",
      draft: true,
    });
    const listId = (await response.json()).data.public_id as string;
    // A draft opens in its editor.
    await expect(page).toHaveURL(
      new RegExp(`/pt-BR/lists/${listId}\\?edit=1$`),
      { timeout: 25_000 },
    );
    await context.close();
  });
});
