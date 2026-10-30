import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { serveKlipy } from "./fixtures/klipy/serve-klipy";
import { fillRichText } from "./fixtures/rich-text";

/**
 * GIFs in comments (docs/architecture/rich-text.md, "GIFs in comments"):
 * one KLIPY GIF per comment, picked from KLIPY's picker in a comment form
 * (whose open views have a way back to the tiles) and nowhere else, sent
 * with the comment or alone, drawn in the thread and on the comment's own
 * page, removed in an edit, and still for a reader who asked for less
 * motion. KLIPY itself is never reached: its API and its media are answered
 * from `fixtures/klipy` (`serveKlipy`).
 *
 * The build under test needs `NEXT_PUBLIC_KLIPY_APP_KEY` (without it no GIF
 * button is drawn, and the first test says so) and the policy's
 * `connect-src` naming `https://api.klipy.com`, or the picker's calls are
 * refused before they leave the page.
 */

/** KLIPY's victory dance, as a comment stores it (`toCommentGif`). */
const VICTORY = {
  provider: "klipy",
  slug: "e2e-victory-dance",
  title: "Victory dance",
  width: 480,
  height: 270,
  mp4: "https://static.klipy.com/ii/e2e0victory/md/victory.mp4",
  webp: "https://static1.klipy.com/ii/e2e0victory/md/victory.webp",
  poster: "https://static2.klipy.com/ii/e2e0victory/md/victory.jpg",
};

/** KLIPY's thumbs up, for the comment that is a GIF alone. */
const THUMBS = {
  provider: "klipy",
  slug: "e2e-thumbs-up",
  title: "Thumbs up",
  width: 360,
  height: 360,
  mp4: "https://static.klipy.com/ii/e2e0thumbs/md/thumbs.mp4",
  webp: "https://static.klipy.com/ii/e2e0thumbs/md/thumbs.webp",
  poster: "https://static.klipy.com/ii/e2e0thumbs/md/thumbs.jpg",
};

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

/**
 * KLIPY's attribution in the picker (its guideline): "Search KLIPY" in the
 * box, in the reader's language ("Buscar no KLIPY" here, the owner's choice
 * of 2026-10-30), and its "Powered by KLIPY" mark at the end of the search
 * row, the black one on the light theme and the white one on the others,
 * one of them in sight; never the words alone.
 */
async function expectKlipyAttribution(page: Page, picker: Locator) {
  const search = picker.getByRole("searchbox", {
    name: "Buscar GIFs no KLIPY",
  });
  await expect(search).toHaveAttribute("placeholder", "Buscar no KLIPY");
  const mark = picker.getByRole("img", { name: "Powered by KLIPY" });
  await expect(mark).toHaveCount(1);
  await expect(mark).toBeVisible();
  const theme = await page.evaluate(
    () => document.documentElement.dataset.theme,
  );
  await expect(mark).toHaveAttribute(
    "src",
    theme === "light"
      ? "/klipy/powered-by-klipy-black.svg"
      : "/klipy/powered-by-klipy-white.svg",
  );
  await expect(picker.getByText("Powered by KLIPY")).toHaveCount(0);
  // In the search row: level with the box, past its right edge.
  const box = await search.boundingBox();
  const at = await mark.boundingBox();
  if (!box || !at) throw new Error("the search box or KLIPY's mark has no box");
  expect(at.x).toBeGreaterThanOrEqual(box.x + box.width);
  expect(at.y).toBeGreaterThanOrEqual(box.y);
  expect(at.y + at.height).toBeLessThanOrEqual(box.y + box.height);
}

/**
 * The box's placeholder whole inside it: its words, measured in the box's
 * own font, no wider than the room its padding leaves (the icon's on the
 * left, the clear button's on the right while it is there).
 */
async function expectPlaceholderWhole(search: Locator) {
  const fit = await search.evaluate(async (node) => {
    await document.fonts.ready;
    const field = node as HTMLInputElement;
    const style = getComputedStyle(field);
    const pen = document.createElement("canvas").getContext("2d");
    if (!pen) throw new Error("no canvas");
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return {
      words: pen.measureText(field.placeholder).width,
      room:
        field.clientWidth -
        Number.parseFloat(style.paddingLeft) -
        Number.parseFloat(style.paddingRight),
    };
  });
  expect(fit.words).toBeLessThanOrEqual(fit.room);
}

/** The comment drawn in the thread whose text or GIF `has` names. */
const commentWith = (page: Page, has: Locator | string) =>
  page
    .locator('article[data-context-kind="comment"]')
    .filter(typeof has === "string" ? { hasText: has } : { has });

/** Picks a row of a comment's more menu, where Editar and Excluir live. */
async function fromMenu(page: Page, comment: Locator, row: string) {
  await comment
    .getByRole("button", { name: "Mais ações do comentário" })
    .click();
  await page.getByRole("menuitem", { name: row, exact: true }).click();
}

test.describe("GIFs in comments", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  let reader: TestAccount;
  let reviewPath = "";

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  test.beforeAll(async ({ browser }) => {
    const owner = await createAccount("gifowner");
    accounts.push(owner);
    reader = await createAccount("gifreader");
    accounts.push(reader);
    const [review] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC')
       returning id, public_id`,
      [owner.id, 900_023, "e2e-game-23", "Uma conversa com GIFs", "Curta."],
    );
    reviewPath = `/pt-BR/review/${review.public_id}`;
    // Two comments already there: words with a GIF, and a GIF alone.
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, reader);
      for (const data of [
        { body: "Com palavras e um GIF", gif: VICTORY },
        { body: "", gif: THUMBS },
      ]) {
        const said = await theirs.request.post("/api/v1/comments", {
          data: { on: "review", id: review.id, ...data },
        });
        expect(said.status(), await said.text()).toBe(201);
      }
    } finally {
      await theirs.close();
    }
  });

  test("a GIF picked in the picker is sent alone, drawn in the thread and on its page", async ({
    context,
    page,
  }) => {
    const klipy = await serveKlipy(page);
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);

    const composer = page.locator("form.profile-comment-composer");
    const button = composer.getByRole("button", { name: "Adicionar GIF" });
    await expect(
      button,
      "the build needs NEXT_PUBLIC_KLIPY_APP_KEY for the GIF button",
    ).toBeEnabled({ timeout: 30_000 });
    // Beside the emoji button, in the field's corner.
    await expect(
      composer
        .locator("[data-compact-field]")
        .getByRole("button", { name: "Inserir emoji" }),
    ).toBeVisible();

    await button.click();
    const picker = page.getByRole("dialog", { name: "Escolher um GIF" });
    await expect(picker).toBeVisible();
    // KLIPY's attribution, on the light theme (the browser's, followed by
    // the automatic theme).
    await expectKlipyAttribution(page, picker);
    const search = picker.getByRole("searchbox", {
      name: "Buscar GIFs no KLIPY",
    });
    // Trending first, then the categories in the reader's language.
    await expect(picker.getByRole("button", { name: "Em alta" })).toBeVisible();
    await expect(
      picker.getByRole("button", { name: "Chefe final" }),
    ).toBeVisible();

    // From trending: the first pick.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await picker.getByRole("button", { name: "Victory dance" }).click();
    await expect(picker).toBeHidden();
    const attached = composer.locator("[data-gif-attachment]");
    await expect(attached).toHaveCount(1);
    await expect(
      attached.getByRole("img", { name: "GIF: Victory dance" }),
    ).toBeVisible();
    await expect(attached.locator("[data-klipy-watermark]")).toBeVisible();

    // A search replaces it: one GIF per comment.
    await button.click();
    await expect(picker).toBeVisible();
    await search.fill("chefe");
    await picker.getByRole("button", { name: "Boss down" }).click();
    await expect(picker).toBeHidden();
    await expect(attached).toHaveCount(1);
    await expect(
      attached.getByRole("img", { name: "GIF: Boss down" }),
    ).toBeVisible();

    // What went to KLIPY: from the browser, the filter on every call, the
    // reader's place and language, and nothing that names the reader or the
    // page they are on (no `customer_id`, no referrer).
    const asked = klipy.calls.filter((call) => call.kind !== "share");
    expect(asked.map((call) => call.kind)).toEqual(
      expect.arrayContaining(["categories", "trending", "search"]),
    );
    for (const call of asked) {
      expect(call.params.content_filter).toBe("medium");
      expect(call.params).not.toHaveProperty("customer_id");
      expect(call.referer).toBeUndefined();
      expect(JSON.stringify(call)).not.toContain(reader.id);
    }
    expect(
      asked.find((call) => call.kind === "categories")?.params,
    ).toMatchObject({ locale: "pt_BR" });
    expect(asked.find((call) => call.kind === "search")?.params).toMatchObject({
      q: "chefe",
      locale: "br",
    });

    // A GIF alone is a comment: Comentar works with no words.
    const send = composer.getByRole("button", { name: "Comentar" });
    await expect(send).toBeEnabled();
    const posting = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/v1/comments" &&
        response.request().method() === "POST",
    );
    await send.click();
    const posted = await posting;
    expect(posted.status()).toBe(201);
    const sent = posted.request().postDataJSON() as Record<string, unknown>;
    expect(sent.body).toBe("");
    expect(sent.gif).toMatchObject({
      provider: "klipy",
      slug: "e2e-boss-down",
      mp4: "https://static.klipy.com/ii/e2e0boss/md/boss.mp4",
    });
    const publicId = ((await posted.json()) as { data: { public_id: string } })
      .data.public_id;
    await expect(attached).toHaveCount(0);

    // KLIPY's share event, with the search that found it.
    await expect
      .poll(() => klipy.calls.filter((call) => call.kind === "share"))
      .toEqual([
        expect.objectContaining({
          slug: "e2e-boss-down",
          body: { q: "chefe" },
          referer: undefined,
        }),
      ]);

    // In the thread, playing while it is on screen.
    const gif = page
      .locator(`#comment-${publicId}`)
      .locator("[data-comment-gif]");
    await expect(
      gif.getByRole("img", { name: "GIF: Boss down" }),
    ).toBeVisible();
    await expect.poll(() => klipy.media.includes("mp4")).toBe(true);
    // KLIPY's watermark in its bottom-left corner, over the playing clip.
    const watermark = gif.locator("[data-klipy-watermark]");
    await expect(watermark).toBeVisible();
    // Both boxes from one layout: the thread is still settling after the
    // send, and two separate reads catch it at two different places.
    const { fromLeft, fromBottom } = await gif.evaluate((node) => {
      const mark = node.querySelector("[data-klipy-watermark]");
      if (!mark) throw new Error("the GIF has no watermark");
      const frame = node.getBoundingClientRect();
      const corner = mark.getBoundingClientRect();
      return {
        fromLeft: corner.left - frame.left,
        fromBottom: frame.bottom - corner.bottom,
      };
    });
    // Inside the box (never pushed out and clipped away), near the corner.
    expect(fromLeft).toBeGreaterThanOrEqual(0);
    expect(fromLeft).toBeLessThanOrEqual(8);
    expect(fromBottom).toBeGreaterThanOrEqual(0);
    expect(fromBottom).toBeLessThanOrEqual(8);

    // On the comment's own page.
    await page.goto(`/pt-BR/comment/${publicId}`);
    await expect(
      page
        .locator("[data-comment-gif]")
        .getByRole("img", { name: "GIF: Boss down" })
        .first(),
    ).toBeVisible({ timeout: 30_000 });
  });

  test("an edit takes a GIF away from words; a GIF alone keeps it until there are words", async ({
    context,
    page,
  }) => {
    await serveKlipy(page);
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);

    const withWords = commentWith(page, "Com palavras e um GIF");
    await expect(withWords.locator("[data-comment-gif]")).toBeVisible({
      timeout: 30_000,
    });
    await fromMenu(page, withWords, "Editar");
    const form = withWords.locator("form");
    await expect(form.locator("[data-gif-attachment]")).toHaveCount(1);
    await form.getByRole("button", { name: "Remover GIF" }).click();
    await expect(form.locator("[data-gif-attachment]")).toHaveCount(0);
    const saving = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.startsWith("/api/v1/comments/") &&
        response.request().method() === "PATCH",
    );
    await form.getByRole("button", { name: "Salvar" }).click();
    const saved = await saving;
    expect(saved.status()).toBe(200);
    // Null takes the GIF away; leaving it out would have kept it.
    expect(saved.request().postDataJSON()).toMatchObject({
      body: "Com palavras e um GIF",
      gif: null,
    });
    await expect(form).toHaveCount(0);
    await expect(withWords.locator("[data-comment-gif]")).toHaveCount(0);

    // A GIF alone: no words, so its GIF is not offered for removal.
    const alone = commentWith(
      page,
      page.getByRole("img", { name: "GIF: Thumbs up" }),
    );
    await fromMenu(page, alone, "Editar");
    const aloneForm = alone.locator("form");
    await expect(aloneForm.locator("[data-gif-attachment]")).toHaveCount(1);
    await expect(
      aloneForm.getByRole("button", { name: "Remover GIF" }),
    ).toHaveCount(0);
    await fillRichText(
      aloneForm.getByRole("textbox", { name: "Editar comentário" }),
      "Agora com palavras",
    );
    await expect(
      aloneForm.getByRole("button", { name: "Remover GIF" }),
    ).toBeVisible();
    await aloneForm.getByRole("button", { name: "Cancelar" }).click();
    await expect(aloneForm).toHaveCount(0);
  });

  test("for a reader who asked for less motion a GIF is a still that plays when asked", async ({
    context,
    page,
  }) => {
    const klipy = await serveKlipy(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);

    const alone = commentWith(
      page,
      page.getByRole("img", { name: "GIF: Thumbs up" }),
    );
    const gif = alone.locator("[data-comment-gif]");
    await expect(gif.getByRole("img", { name: "GIF: Thumbs up" })).toBeVisible({
      timeout: 30_000,
    });
    const play = gif.getByRole("button", { name: "Reproduzir GIF" });
    await expect(play).toBeVisible();
    // The still alone: the clip is not even fetched.
    await page.waitForTimeout(1_500);
    expect(klipy.media).not.toContain("mp4");
    await play.click();
    await expect(
      gif.getByRole("button", { name: "Pausar GIF" }),
    ).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => klipy.media.includes("mp4")).toBe(true);
  });

  test("KLIPY refusing reads as GIFs unavailable for now", async ({
    context,
    page,
  }) => {
    await serveKlipy(page, { refuse: true });
    // On a dark theme, so the white mark is the one checked here.
    await page.addInitScript(() =>
      localStorage.setItem("uloggd:theme", "dark"),
    );
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);
    const composer = page.locator("form.profile-comment-composer");
    await composer
      .getByRole("button", { name: "Adicionar GIF" })
      .click({ timeout: 30_000 });
    const picker = page.getByRole("dialog", { name: "Escolher um GIF" });
    await expect(
      picker.getByText("GIFs indisponíveis agora, tente mais tarde."),
    ).toBeVisible();
    // KLIPY's attribution stays while its GIFs are unavailable.
    await expectKlipyAttribution(page, picker);
  });

  test("an open category is named beside the way back, which returns to the tiles without asking KLIPY again", async ({
    context,
    page,
  }) => {
    const klipy = await serveKlipy(page);
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);
    const composer = page.locator("form.profile-comment-composer");
    await composer
      .getByRole("button", { name: "Adicionar GIF" })
      .click({ timeout: 30_000 });
    const picker = page.getByRole("dialog", { name: "Escolher um GIF" });
    const search = picker.getByRole("searchbox", {
      name: "Buscar GIFs no KLIPY",
    });
    const back = picker.getByRole("button", { name: "Voltar às categorias" });
    const bar = picker.locator("[data-gif-view]");
    const chefe = picker.getByRole("button", { name: "Chefe final" });
    // The tiles have no way back.
    await expect(chefe).toBeVisible();
    await expect(back).toHaveCount(0);

    // A category: its search in the box, its name (KLIPY's, in the
    // reader's language) beside the way back, over its results.
    await chefe.click();
    await expect(search).toHaveValue("chefe final");
    await expect(bar).toHaveCount(1);
    await expect(
      bar.getByRole("heading", { name: "Chefe final", exact: true }),
    ).toBeVisible();
    await expect(
      bar.getByRole("button", { name: "Voltar às categorias" }),
    ).toBeVisible();
    await expect(
      picker.getByRole("button", { name: "Boss down" }),
    ).toBeVisible();
    // Under the search row, outside what scrolls.
    const row = await search.boundingBox();
    const at = await back.boundingBox();
    if (!row || !at) throw new Error("the box or the way back has no box");
    expect(at.y).toBeGreaterThanOrEqual(row.y + row.height);

    // Back: the tiles again, the box empty, from the categories already
    // held: KLIPY was asked for them once.
    await back.click();
    await expect(bar).toHaveCount(0);
    await expect(search).toHaveValue("");
    await expect(chefe).toBeVisible();
    await expect(picker.getByRole("button", { name: "Em alta" })).toBeVisible();
    // Past the typing's rest (350ms), nothing is asked for: the box is
    // empty, so the category's search is not asked for again.
    await page.waitForTimeout(600);
    expect(
      klipy.calls.filter((call) => call.kind === "categories"),
    ).toHaveLength(1);
    expect(klipy.calls.filter((call) => call.kind === "search")).toHaveLength(
      1,
    );

    // Trending, then Escape: first the tiles, then the picker closes.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await expect(
      bar.getByRole("heading", { name: "Em alta", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(chefe).toBeVisible();
    await expect(picker).toBeVisible();

    // A click on what holds no focus, the view's name here: the picker's
    // frame keeps the focus, so Escape still goes back first.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await bar.getByRole("heading", { name: "Em alta", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(picker).toBeVisible();

    // Escape from a control that goes with the view, the way back or a
    // result: the picker stays, on the tiles, and the box takes the focus.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await back.focus();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(search).toBeFocused();
    await chefe.click();
    await picker.getByRole("button", { name: "Boss down" }).focus();
    await page.keyboard.press("Escape");
    await expect(bar).toHaveCount(0);
    await expect(picker).toBeVisible();
    await expect(search).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(picker).toBeHidden();
  });

  test("at 350px on the default size, KLIPY's mark shares the row and Buscar no KLIPY stays whole beside the clear button", async ({
    context,
    page,
  }) => {
    await serveKlipy(page);
    // Just wider than the narrowest window where the mark still fits beside
    // the box (about 342px), so the box is close to its 12rem, the least
    // room the placeholder gets beside the mark.
    await page.setViewportSize({ width: 350, height: 700 });
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);
    const composer = page.locator("form.profile-comment-composer");
    await composer
      .getByRole("button", { name: "Adicionar GIF" })
      .click({ timeout: 30_000 });
    const picker = page.getByRole("dialog", { name: "Escolher um GIF" });
    // Trending: the box is empty, so the placeholder shows beside the clear
    // button, the narrowest it gets.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await expect(
      picker.getByRole("button", { name: "Limpar busca" }),
    ).toBeVisible();
    const search = picker.getByRole("searchbox", {
      name: "Buscar GIFs no KLIPY",
    });
    await expect(search).toHaveAttribute("placeholder", "Buscar no KLIPY");
    await expectPlaceholderWhole(search);
    // The mark beside the box, level with it, inside the popup.
    const mark = picker.getByRole("img", { name: "Powered by KLIPY" });
    await expect(mark).toBeVisible();
    const box = await search.boundingBox();
    const at = await mark.boundingBox();
    const frame = await picker.boundingBox();
    if (!box || !at || !frame)
      throw new Error("the box, KLIPY's mark or the picker has no box");
    expect(at.x).toBeGreaterThanOrEqual(box.x + box.width);
    expect(at.y).toBeGreaterThanOrEqual(box.y);
    expect(at.y + at.height).toBeLessThanOrEqual(box.y + box.height);
    expect(at.x + at.width).toBeLessThanOrEqual(frame.x + frame.width);
  });

  test("at 320px on the largest reading size, KLIPY's mark goes under the box and Buscar no KLIPY stays whole", async ({
    context,
    page,
  }) => {
    await serveKlipy(page);
    await page.setViewportSize({ width: 320, height: 640 });
    // The reading sizes grow the rem, and with it the box's icon, padding
    // and words, while the popup stays the window's width.
    await page.addInitScript(() =>
      localStorage.setItem(
        "uloggd:interface-preferences",
        JSON.stringify({ readingSize: "extra-large" }),
      ),
    );
    await signIn(context, reader);
    await page.goto(reviewPath);
    await dismissCookies(page);
    await expect(page.locator("html")).toHaveAttribute(
      "data-reading-size",
      "extra-large",
    );
    const composer = page.locator("form.profile-comment-composer");
    await composer
      .getByRole("button", { name: "Adicionar GIF" })
      .click({ timeout: 30_000 });
    const picker = page.getByRole("dialog", { name: "Escolher um GIF" });
    // Trending: the box is empty, so "Buscar no KLIPY" shows, beside the
    // clear button, the narrowest it gets.
    await picker.getByRole("button", { name: "Em alta" }).click();
    await expect(
      picker.getByRole("button", { name: "Limpar busca" }),
    ).toBeVisible();
    const search = picker.getByRole("searchbox", {
      name: "Buscar GIFs no KLIPY",
    });
    await expect(search).toHaveAttribute("placeholder", "Buscar no KLIPY");
    await expectPlaceholderWhole(search);
    // The mark, on a row of its own under the box, at its end, inside the
    // popup.
    const mark = picker.getByRole("img", { name: "Powered by KLIPY" });
    await expect(mark).toBeVisible();
    const box = await search.boundingBox();
    const at = await mark.boundingBox();
    const frame = await picker.boundingBox();
    if (!box || !at || !frame)
      throw new Error("the box, KLIPY's mark or the picker has no box");
    expect(at.y).toBeGreaterThanOrEqual(box.y + box.height);
    expect(at.x + at.width).toBeLessThanOrEqual(frame.x + frame.width);
    expect(at.x + at.width).toBeGreaterThan(box.x + box.width - 16);
    // The way back and trending's name, under the search row and inside
    // the popup.
    const bar = picker.locator("[data-gif-view]");
    await expect(
      bar.getByRole("button", { name: "Voltar às categorias" }),
    ).toBeVisible();
    await expect(
      bar.getByRole("heading", { name: "Em alta", exact: true }),
    ).toBeVisible();
    const row = await bar.boundingBox();
    if (!row) throw new Error("the way back's row has no box");
    expect(row.y).toBeGreaterThanOrEqual(at.y + at.height);
    expect(row.x).toBeGreaterThanOrEqual(frame.x);
    expect(row.x + row.width).toBeLessThanOrEqual(frame.x + frame.width);
  });

  test("the GIF button is a comment's alone: not in a review, the bio or the Vitrine", async ({
    context,
    page,
  }) => {
    await serveKlipy(page);
    await signIn(context, reader);
    const gifButtons = page.getByRole("button", { name: "Adicionar GIF" });

    // The review editor: its fields have the emoji button, never a GIF.
    await page.goto("/pt-BR/game/e2e-game-1?review=1");
    await dismissCookies(page);
    await page
      .getByRole("button", { name: "Escrever nova avaliação" })
      .click({ timeout: 30_000 });
    const title = page.getByRole("textbox", { name: "Título", exact: true });
    await expect(
      page
        .locator("[data-compact-field]", { has: title })
        .getByRole("button", { name: "Inserir emoji" }),
    ).toBeEnabled({ timeout: 30_000 });
    await expect(gifButtons).toHaveCount(0);

    // The bio and the Vitrine, in the profile's settings.
    await page.goto("/pt-BR/settings?tab=profile");
    await dismissCookies(page);
    const bio = page.getByRole("textbox", { name: "Bio", exact: true });
    await expect(bio).toHaveAttribute("contenteditable", "true", {
      timeout: 30_000,
    });
    await expect(
      page
        .getByRole("region", { name: "Vitrine", exact: true })
        .getByRole("textbox", { name: "Vitrine", exact: true }),
    ).toHaveAttribute("contenteditable", "true", { timeout: 30_000 });
    await expect(gifButtons).toHaveCount(0);
  });
});
