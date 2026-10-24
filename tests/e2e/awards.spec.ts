import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  giveLibrary,
  type TestAccount,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";
import type { AwardAnswer } from "@/features/awards/awards";

test.describe("custom game awards", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  test.setTimeout(120_000);
  let owner: TestAccount;
  test.beforeEach(async ({ context }) => {
    owner = await createAccount("awards");
    await signIn(context, owner);
  });
  test.afterEach(async () => {
    if (owner) await destroyAccount(owner);
  });

  test("a shelf that fails to refilter says so and offers to try again", async ({
    page,
  }) => {
    await page.goto("/pt-BR/awards");
    // Streamed under the layout's loading state, so the redirect lands once
    // the page hydrates rather than as a 307.
    await expect(page).toHaveURL(
      new RegExp(`/pt-BR/awards/${owner.username}$`),
      {
        timeout: 20_000,
      },
    );
    await expect(
      page.getByRole("heading", { name: "Premiações", exact: true }),
    ).toBeVisible({
      timeout: 20_000,
    });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/api/v1/awards?*", async (route) => {
      await gate;
      await route.fulfill({
        status: 503,
        contentType: "application/json",
        body: JSON.stringify({
          error: { code: "service_unavailable", message: "Unavailable" },
        }),
      });
    });
    await page.waitForLoadState("networkidle");
    await page.getByRole("combobox", { name: "Ordenar" }).click();
    await page.getByRole("option", { name: "Mais curtidas" }).click();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
    release();
    await expect(
      page.getByRole("button", { name: "Tentar de novo", exact: true }),
    ).toBeVisible();
  });

  test("create, customize, publish and share an edition", async ({
    baseURL,
    page,
    context,
    browser,
  }) => {
    await giveLibrary(owner, [
      { game: 1, status: "COMPLETED" },
      { game: 2, status: "PLAYING" },
    ]);
    await page.goto("/pt-BR/awards");
    // Streamed under the layout's loading state, so the redirect lands once
    // the page hydrates rather than as a 307.
    await expect(page).toHaveURL(
      new RegExp(`/pt-BR/awards/${owner.username}$`),
      {
        timeout: 20_000,
      },
    );
    await page.waitForLoadState("networkidle");
    await page
      .getByRole("button", { name: "Nova premiação", exact: true })
      .click();
    const create = page.getByRole("dialog", {
      name: "Nova premiação",
      exact: true,
    });
    await expect(
      create.getByLabel("Nome da premiação", { exact: true }),
    ).toHaveAttribute("placeholder", "Ex.: Meus jogos do ano");
    // Unselected indicators unmount. The label must keep the wide column even
    // when it is the only child, rather than becoming the last-child marker.
    // Each select is the shared one (`components/ui/select.tsx`): an option
    // is its icon, its name (Base UI's ItemText, the row's only div) and the
    // tick on the chosen one.
    for (const label of [
      "Objetivo",
      "Jogos elegíveis",
      "Quem pode ver ao publicar",
      "Modelo inicial",
    ]) {
      await create.getByRole("combobox", { name: label, exact: true }).click();
      const options = page.getByRole("option");
      await expect(options.first()).toBeVisible();
      for (const option of await options.all()) {
        const row = await option.boundingBox();
        const text = await option.locator(":scope > div").boundingBox();
        expect(text!.width).toBeGreaterThan(row!.width * 0.7);
        expect(text!.x - row!.x).toBeLessThan(44);
        expect(text!.height).toBeLessThan(80);
      }
      await page.keyboard.press("Escape");
      await expect(options.first()).toBeHidden();
    }
    await create
      .getByRole("combobox", { name: "Objetivo", exact: true })
      .click();
    const selected = page.getByRole("option", {
      name: "Meus vencedores",
      exact: true,
    });
    await expect(selected).toBeVisible();
    // The chosen row ends with the tick, after its name.
    const tick = selected.locator(":scope > span").last();
    await expect(tick).toBeVisible();
    const [chosenRow, chosenTick] = [
      await selected.boundingBox(),
      await tick.boundingBox(),
    ];
    expect(
      chosenRow!.x + chosenRow!.width - (chosenTick!.x + chosenTick!.width),
    ).toBeLessThan(16);
    await selected.click();
    await create
      .getByLabel("Nome da premiação", { exact: true })
      .fill("My test awards");
    // The rules are rich text (the caption dialect): bold typed as its
    // Markdown, drawn bold on the page and on the card.
    await fillRichText(
      create.getByRole("textbox", { name: "Suas regras", exact: true }),
      "Só jogos que **zerei**",
    );
    await create
      .getByRole("combobox", { name: "Modelo inicial", exact: true })
      .click();
    await page
      .getByRole("option", { name: "Começar do zero", exact: true })
      .click();
    await create
      .getByRole("button", { name: "Criar rascunho", exact: true })
      .click();
    await expect(page).toHaveURL(/\/awards\/[a-zA-Z0-9]+\?edit=1/);
    await expect(page.locator(".awards-category")).toHaveCount(1);
    await page
      .getByLabel("Nome da categoria", { exact: true })
      .fill("Favorite story");
    // Named by a label only a screen reader reads, which names the editor
    // that takes the textarea's place too.
    await fillRichText(
      page.getByRole("textbox", {
        name: "Descrição da categoria",
        exact: true,
      }),
      "O _melhor_ enredo",
    );
    await page
      .getByRole("button", { name: "Adicionar indicado", exact: true })
      .click();
    const picker = page.getByRole("dialog", {
      name: "Escolher indicados",
      exact: true,
    });
    await picker
      .getByRole("button", { name: "Indicar E2E Game 01", exact: true })
      .click();
    await picker.getByRole("button", { name: "Fechar", exact: true }).click();
    await page
      .getByRole("button", { name: "Vencedor: E2E Game 01", exact: true })
      .click();
    await page
      .getByRole("button", { name: "Publicar edição", exact: true })
      .click();
    await expect(
      page.getByRole("button", { name: "Editar", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".awards-winner")).toHaveText("Vencedor");
    const pathname = new URL(page.url()).pathname;
    const anonymous = await browser.newContext({
      baseURL,
    });
    try {
      const shared = await anonymous.newPage();
      await shared.goto(pathname);
      await expect(
        shared.getByRole("heading", { name: "My test awards", exact: true }),
      ).toBeVisible();
      await expect(
        shared.getByRole("heading", { name: "Favorite story", exact: true }),
      ).toBeVisible();
      await expect(shared.locator(".awards-winner")).toBeVisible();
      // The rules and the description as rich text, never their markers,
      // the rules in the header paragraph's look (13px, 620px at most),
      // which its older rule no longer gives a rich text.
      const rules = shared.locator(".list-detail-header [data-rich-text]");
      await expect(rules.locator("strong")).toHaveText("zerei");
      await expect(rules).toHaveText("Só jogos que zerei");
      // Asked again until they hold: the renderer's chunk swaps the
      // server's drawing for its own element when it arrives, and a style
      // read from the element it replaced is empty.
      await expect(rules).toHaveCSS("font-size", "13px");
      await expect(rules).toHaveCSS("max-width", "620px");
      await expect(rules).toHaveCSS("white-space", "normal");
      const description = shared.locator(".awards-category [data-rich-text]");
      await expect(description.locator("em")).toHaveText("melhor");
      await expect(description).toHaveText("O melhor enredo");
      // The edition opens on its title: the eyebrow over it ("2026 · Meus
      // vencedores") is gone, the year is a fact under the author, and the
      // category is numbered in the site's count badge, lilac with white
      // text (2026-10-20).
      await expect(shared.getByText("Meus vencedores")).toHaveCount(0);
      await expect(shared.locator(".list-detail-meta")).toContainText("2026");
      const number = shared.locator(".awards-category-header > span").first();
      await expect(number).toHaveText("1");
      expect(
        await number.evaluate((badge) => {
          const probe = document.createElement("span");
          probe.style.backgroundColor = "var(--brand-blurple)";
          document.body.append(probe);
          const brand = getComputedStyle(probe).backgroundColor;
          probe.remove();
          const style = getComputedStyle(badge);
          return [style.backgroundColor === brand, style.color];
        }),
      ).toEqual([true, "rgb(255, 255, 255)"]);
      expect(
        await shared
          .locator(".awards-game-name")
          .evaluate((el) => getComputedStyle(el).textDecorationLine),
      ).toBe("none");
      await expect(shared.locator(".list-detail-author a")).toHaveAttribute(
        "href",
        `/pt-BR/u/${owner.username}`,
      );
      await expect(
        shared.getByRole("button", { name: "Editar", exact: true }),
      ).toHaveCount(0);
      await shared.screenshot({
        path: `test-results/awards-${test.info().project.name}.png`,
        fullPage: true,
      });
      expect(
        await shared.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth + 1,
        ),
      ).toBe(true);
    } finally {
      await anonymous.close();
    }
    const read = await context.request.get(
      `/api/v1/awards/${pathname.split("/").at(-1)}`,
    );
    expect(read.ok()).toBe(true);
    // Stored as Markdown, as the editor wrote it.
    const stored = ((await read.json()) as AwardAnswer).data;
    expect(stored.rules).toBe("Só jogos que **zerei**");
    expect(stored.categories[0].description).toMatch(
      /^O ([*_])melhor\1 enredo$/,
    );
    // On the shelf, the card is drawn by who won: the winner's cover as
    // tall as the frame, with the category's number in the same badge.
    await page.goto(`/pt-BR/awards/${owner.username}`);
    const picture = page
      .locator(".award-preview")
      .filter({ hasText: "My test awards" })
      .locator(".list-preview-link > span")
      .first();
    await expect(picture.getByText("1", { exact: true })).toBeVisible();
    await expect(picture.locator("img")).toHaveCount(1);
    const [frame, cover] = await Promise.all([
      picture.boundingBox(),
      picture.locator("img").boundingBox(),
    ]);
    // The frame's 1px edge and 5px inside it, top and bottom.
    expect(cover!.height).toBeGreaterThan(frame!.height - 14);
    // Its note is the rules, drawn as the page draws them. The visible card:
    // a navigation can leave the page before it in the document, hidden.
    const note = page
      .locator(".award-preview:visible")
      .filter({ hasText: "My test awards" })
      .locator("[data-rich-text]");
    await expect(note.locator("strong")).toHaveText("zerei");
    await expect(note).toHaveText("Só jogos que zerei");
  });

  test("a published edition can be liked and commented on, and its owner hears about it", async ({
    baseURL,
    context,
    browser,
  }) => {
    const made = await context.request.post("/api/v1/awards", {
      data: {
        name: "Liked awards",
        year: 2026,
        mode: "PERSONAL",
        rules: "",
        source: "CATALOG",
        visibility: "PUBLIC",
        status: "PUBLISHED",
        categories: [
          {
            id: randomUUID(),
            name: "Best game",
            description: "",
            max_nominees: 2,
            nominees: [900001],
            winner: 900001,
          },
        ],
      },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const award = (await made.json()).data;
    const reader = await createAccount("awardfan");
    const theirs = await browser.newContext({
      baseURL,
    });
    try {
      await signIn(theirs, reader);
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/awards/${award.public_id}`);
      const like = page.locator(".list-detail-social .content-like");
      await expect(like).toContainText("0");
      // The count moves before the request lands; wait for the request,
      // since what is checked below is the database's answer.
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().includes("/api/v1/likes") && response.ok(),
        ),
        like.click(),
      ]);
      await expect(like).toContainText("1");
      await fillRichText(
        page.getByRole("textbox", { name: "Inicie uma conversa" }),
        "Que lista boa de vencedores",
      );
      await Promise.all([
        page.waitForResponse(
          (response) =>
            response.url().includes("/api/v1/comments") &&
            response.request().method() === "POST" &&
            response.ok(),
        ),
        page.getByRole("button", { name: "Comentar", exact: true }).click(),
      ]);
      await expect(page.locator(".content-comments")).toContainText(
        "Que lista boa de vencedores",
      );
      // The like and the comment both reached the owner's inbox, pointing
      // at the edition.
      const inbox = await context.request.get("/api/v1/notifications");
      expect(inbox.ok()).toBe(true);
      const kinds = (await inbox.json()).data as {
        kind: string;
        path: string | null;
      }[];
      const liked = kinds.find((one) => one.kind === "award_like");
      expect(liked?.path).toBe(`awards/${award.public_id}`);
      const commented = kinds.find((one) => one.kind === "post_comment");
      expect(commented?.path).toMatch(
        new RegExp(`^awards/${award.public_id}#comment-`),
      );
    } finally {
      await theirs.close();
      await destroyAccount(reader);
    }
  });

  test("source lists restrict choices live; drafts and private pools stay private", async ({
    baseURL,
    page,
    context,
    browser,
  }) => {
    const madeList = await context.request.post("/api/v1/lists", {
      data: { name: "2026 playing", visibility: "PRIVATE" },
    });
    expect(madeList.ok(), await madeList.text()).toBe(true);
    const list = (await madeList.json()).data;
    const item = await context.request.post(`/api/v1/lists/${list.id}/items`, {
      data: { igdb_id: 900001, game_slug: "e2e-game-1" },
    });
    expect(item.ok()).toBe(true);
    const itemId = (await item.json()).data.id;
    const doc = {
      name: "Live list awards",
      year: 2026,
      mode: "PREDICTIONS",
      rules: "Only games from my source list",
      source: "LIST",
      source_list_id: list.id,
      visibility: "PUBLIC",
      status: "DRAFT",
      categories: [
        {
          id: randomUUID(),
          name: "Best game",
          description: "",
          max_nominees: 2,
          nominees: [900001],
          winner: 900001,
        },
      ],
    };
    const made = await context.request.post("/api/v1/awards", { data: doc });
    expect(made.ok(), await made.text()).toBe(true);
    const award = (await made.json()).data;
    const anonymous = await browser.newContext({
      baseURL,
    });
    try {
      expect(
        (
          await anonymous.request.get(`/api/v1/awards/${award.public_id}`)
        ).status(),
      ).toBe(404);
      // The shelf shows published editions only, so its numbers leave the
      // draft out, its categories included; the draft is still counted for
      // the drafts page's pointer.
      const shelf = await context.request.get(
        `/api/v1/awards?username=${owner.username}&status=PUBLISHED`,
      );
      expect(shelf.ok()).toBe(true);
      expect((await shelf.json()).totals).toMatchObject({
        published: 0,
        public: 0,
        drafts: 1,
        categories: 0,
      });
      const invalid = await context.request.patch(
        `/api/v1/awards/${award.public_id}`,
        {
          data: {
            ...doc,
            version: award.version,
            categories: [
              { ...doc.categories[0], nominees: [900002], winner: 900002 },
            ],
          },
        },
      );
      expect(invalid.status()).toBe(400);
      const eligible = await context.request.get(
        `/api/v1/awards/${award.public_id}/eligible?q=e2e`,
      );
      expect(eligible.ok(), await eligible.text()).toBe(true);
      expect(
        (await eligible.json()).data.map((g: { id: number }) => g.id),
      ).toEqual([900001]);
      const published = await context.request.patch(
        `/api/v1/awards/${award.public_id}`,
        { data: { ...doc, status: "PUBLISHED", version: award.version } },
      );
      expect(published.ok(), await published.text()).toBe(true);
      const stale = await context.request.patch(
        `/api/v1/awards/${award.public_id}`,
        { data: { ...doc, version: award.version } },
      );
      expect(stale.status()).toBe(409);
      expect(
        (
          await anonymous.request.get(
            `/api/v1/awards/${award.public_id}/eligible`,
          )
        ).status(),
      ).toBe(401);
      await page.goto(`/pt-BR/awards/${award.public_id}?edit=1`);
      // A prediction says so, in a pill beside the facts: its winners are
      // guesses.
      await expect(page.locator(".list-detail-meta")).toContainText(
        "Previsões",
      );
      await page
        .getByRole("button", { name: "Adicionar indicado", exact: true })
        .click();
      const picker = page.getByRole("dialog", {
        name: "Escolher indicados",
        exact: true,
      });
      await expect(picker).toContainText("Somente os jogos permitidos");
      await expect(
        picker.getByRole("button", { name: /Indicar E2E Game 02/ }),
      ).toHaveCount(0);
      await picker.getByRole("button", { name: "Fechar", exact: true }).click();
      const removed = await context.request.delete(
        `/api/v1/lists/${list.id}/items/${itemId}`,
      );
      expect(removed.ok(), await removed.text()).toBe(true);
      const live = await anonymous.request.get(
        `/api/v1/awards/${award.public_id}`,
      );
      expect(live.ok(), await live.text()).toBe(true);
      const answer = (await live.json()) as AwardAnswer;
      expect(answer.data.categories[0].nominees).toEqual([]);
      expect(answer.data.categories[0].winner).toBeNull();
      expect(answer.source_list).toBeNull();
      await page.reload();
      await expect(
        page.getByRole("status").filter({ hasText: "não pertencem mais" }),
      ).toBeVisible();
    } finally {
      await anonymous.close();
    }
  });
});
