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
 * and nowhere else, sent with the comment or alone, drawn in the thread and
 * on the comment's own page, removed in an edit, and still for a reader who
 * asked for less motion. KLIPY itself is never reached: its API and its
 * media are answered from `fixtures/klipy` (`serveKlipy`).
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

/** The comment drawn in the thread whose text or GIF `has` names. */
const commentWith = (page: Page, has: Locator | string) =>
  page
    .locator('article[data-context-kind="comment"]')
    .filter(typeof has === "string" ? { hasText: has } : { has });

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
    // KLIPY's attribution: its words in the search box, its mark below.
    const search = picker.getByRole("searchbox", {
      name: "Buscar GIFs no KLIPY",
    });
    await expect(search).toHaveAttribute("placeholder", "Search KLIPY");
    await expect(picker.getByText("Powered by KLIPY")).toBeVisible();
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
    await withWords.getByRole("button", { name: "Editar" }).click();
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
    await alone.getByRole("button", { name: "Editar" }).click();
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
    await expect(picker.getByText("Powered by KLIPY")).toBeVisible();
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
