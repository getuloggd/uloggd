import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveJourney,
  giveScreenshot,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { fillRichText } from "./fixtures/rich-text";

/**
 * A comment opened on its own page (`/{lang}/comment/<public id>`): the
 * item's card leading to the conversation on the item's page, the earlier
 * comments in a chain (the middle ones folded past three), the opened
 * comment, the reply box and the replies. Read as the reader: a visitor
 * opens a comment on a public review and is asked to sign in to reply; a
 * comment on a private review, on a followers-only one read by somebody
 * who does not follow its author, by somebody the reader blocked or by a
 * suspended author is a 404 page that says nothing of it, in its words or
 * its title; a removed comment keeps its page while a reply under it
 * remains. Its author likes it there as anyone signed in would, and in the
 * item's thread and on their wall too. The page is followed but not
 * indexed. Six levels on a post need migration 0140.
 */

async function dismissCookies(page: Page) {
  await page
    .getByRole("button", { name: "Continuar com necessários" })
    .click({ timeout: 5_000 })
    .catch(() => {});
}

const notFoundHeading = (page: Page) =>
  page.getByRole("heading", { level: 1, name: "Página não encontrada" });

/** A page's title and every description it sends a preview, as one text. */
async function headWords(page: Page) {
  const contents = await page
    .locator(
      'meta[name="description"], meta[property^="og:"], meta[name^="twitter:"]',
    )
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("content") ?? ""),
    );
  return [await page.title(), ...contents].join("\n");
}

/** A 404 page that says nothing of the comment it stands for. */
async function expectNothingSaid(page: Page, words: string, author: string) {
  await expect(notFoundHeading(page)).toBeVisible();
  await expect(page.getByText(words)).toHaveCount(0);
  const head = await headWords(page);
  expect(head).not.toContain(words);
  expect(head).not.toContain(`@${author}`);
  expect(head).not.toContain("Comentário de");
}

test.describe("a comment's own page", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(120_000);
  const accounts: TestAccount[] = [];
  let owner: TestAccount;
  let reader: TestAccount;
  let review: { id: string; public_id: string };
  type Said = { id: string; public_id: string };
  const said: Record<string, Said> = {};

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  /** `make` in a context signed in as `account`, closed after. */
  async function as<T>(
    browser: Browser,
    account: TestAccount,
    make: (context: BrowserContext) => Promise<T>,
  ) {
    const theirs = await browser.newContext();
    try {
      await signIn(theirs, account);
      return await make(theirs);
    } finally {
      await theirs.close();
    }
  }

  /** Comments `body` as `name`, on the review unless `where` says otherwise. */
  async function say(
    context: BrowserContext,
    name: string,
    body: string,
    parent: string | null,
    where: { on: string; id: string } = { on: "review", id: review.id },
  ) {
    const answer = await context.request.post("/api/v1/comments", {
      data: { ...where, body, parent_id: parent },
    });
    expect(answer.status(), await answer.text()).toBe(201);
    const { id, public_id } = (await answer.json()).data;
    said[name] = { id, public_id };
    return id as string;
  }

  test.beforeAll(async ({ browser }) => {
    owner = await createAccount("cpageowner");
    accounts.push(owner);
    reader = await createAccount("cpagereader");
    accounts.push(reader);
    [review] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC')
       returning id, public_id`,
      [owner.id, 900_023, "e2e-game-23", "Uma conversa para abrir", "Curta."],
    );
    await as(browser, reader, async (theirs) => {
      // A chain five comments long, and a comment nobody answered.
      const root = await say(theirs, "root", "Comentário raiz", null);
      const middle = await say(theirs, "middle", "No meio da conversa", root);
      const focal = await say(theirs, "focal", "O comentário aberto", middle);
      const below = await say(theirs, "below", "Uma resposta a ele", focal);
      await say(theirs, "deeper", "Mais fundo ainda", below);
      await say(theirs, "leaf", "Ninguém respondeu", null);
    });
  });

  const article = (page: Page, name: string) =>
    page.locator(`article#comment-${said[name].public_id}`);

  /** A comment's more menu, open. */
  const menuOf = (page: Page) =>
    page.getByRole("menu").filter({
      has: page.getByRole("menuitem", {
        name: "Copiar link do comentário",
        exact: true,
      }),
    });

  test("a visitor opens a comment on a public review, its card leading to the thread", async ({
    browser,
  }) => {
    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(`/pt-BR/comment/${said.focal.public_id}`);
      await dismissCookies(page);

      // The item first, one link to its conversation at the chain's top.
      const card = page.locator("a[data-comment-context]");
      await expect(card).toHaveAttribute(
        "href",
        `/pt-BR/review/${review.public_id}#comment-${said.root.public_id}`,
      );
      await expect(card).toContainText("Avaliação de");
      await expect(card).toContainText("Uma conversa para abrir");
      await expect(card).toContainText(`por @${owner.username}`);

      // The chain above, the comment, and what answers it.
      await expect(article(page, "root")).toContainText("Comentário raiz");
      await expect(article(page, "middle")).toContainText(
        "No meio da conversa",
      );
      await expect(article(page, "focal")).toContainText("O comentário aberto");
      await expect(
        page.getByRole("heading", {
          level: 1,
          name: `Comentário de @${reader.username}`,
        }),
      ).toBeAttached();
      // Followed, never indexed: the conversation is indexed on its item's
      // page. One robots line, the layout's (and Google's own) replaced.
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        "content",
        "noindex, follow",
      );
      await expect(page.locator('meta[name="googlebot"]')).toHaveCount(0);
      await expect(page).toHaveTitle(
        new RegExp(`^Comentário de @${reader.username}\\b`),
      );
      await expect(page.locator('meta[name="description"]')).toHaveAttribute(
        "content",
        "O comentário aberto",
      );
      const replies = page.getByRole("region", { name: "Respostas" });
      await expect(article(page, "below")).toBeVisible();
      await expect(replies).toContainText("Uma resposta a ele");
      await expect(replies).toContainText("Mais fundo ainda");
      await expect(
        page.getByText("Entre na sua conta para responder."),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: `Responder a @${reader.username}` }),
      ).toHaveCount(0);

      // The card opens the item's thread on the chain's first comment.
      await card.click();
      await expect(page).toHaveURL(
        new RegExp(
          `/pt-BR/review/${review.public_id}#comment-${said.root.public_id}$`,
        ),
        { timeout: 30_000 },
      );
      await expect(
        page.locator(`article#comment-${said.root.public_id}:visible`),
      ).toHaveAttribute("data-highlight", "true", { timeout: 30_000 });
    } finally {
      await visitor.close();
    }
  });

  test("every other kind of item names itself on the card and leads to its page", async ({
    browser,
  }) => {
    // A list, a tier list, a shot, a session, an edition of awards and the
    // owner's wall (the review is above; a clip is a shot's card with its
    // own word).
    const items = await as(browser, owner, async (theirs) => {
      const list = async (kind: string, name: string) => {
        const made = await theirs.request.post("/api/v1/lists", {
          data: { name, kind, visibility: "PUBLIC" },
        });
        expect(made.status(), await made.text()).toBe(201);
        return (await made.json()).data as { id: string; public_id: string };
      };
      const award = await theirs.request.post("/api/v1/awards", {
        data: {
          name: "Premiação para conversar",
          year: 2026,
          mode: "PERSONAL",
          rules: "",
          source: "CATALOG",
          visibility: "PUBLIC",
          status: "PUBLISHED",
          categories: [
            {
              id: randomUUID(),
              name: "Melhor jogo",
              description: "",
              max_nominees: 3,
              nominees: [900001, 900002, 900003],
              winner: 900001,
            },
          ],
        },
      });
      expect(award.ok(), await award.text()).toBe(true);
      return {
        collection: await list("COLLECTION", "Lista para conversar"),
        tierlist: await list("TIERLIST", "Tier list para conversar"),
        award: (await award.json()).data as { id: string; public_id: string },
      };
    });
    const shot = await giveScreenshot(owner, {
      game: 5,
      description: "Um shot para conversar",
    });
    await giveJourney(owner, {
      game: 6,
      title: "Uma jornada para conversar",
      sessions: [{ daysAgo: 1, minutes: 30, note: "Sessão curta" }],
    });
    const [session] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      "select id, public_id from public.diary_entries where profile_id = $1 order by created_at desc limit 1",
      [owner.id],
    );

    const kinds = [
      {
        name: "onList",
        where: { on: "list", id: items.collection.id },
        page: `lists/${items.collection.public_id}`,
        eyebrow: "Lista",
        title: "Lista para conversar",
      },
      {
        name: "onTier",
        where: { on: "list", id: items.tierlist.id },
        page: `lists/${items.tierlist.public_id}`,
        eyebrow: "Tier list",
        title: "Tier list para conversar",
      },
      {
        name: "onShot",
        where: { on: "screenshot", id: shot.id },
        page: `shot/${shot.public_id}`,
        eyebrow: "Shot de E2E Game 05",
        title: "Um shot para conversar",
      },
      {
        name: "onSession",
        where: { on: "diary", id: session.id },
        page: `entry/${session.public_id}`,
        eyebrow: "Sessão de E2E Game 06",
        title: "E2E Game 06",
      },
      {
        name: "onAward",
        where: { on: "award", id: items.award.id },
        page: `awards/${items.award.public_id}`,
        eyebrow: "Premiação",
        title: "Premiação para conversar",
      },
      {
        name: "onWall",
        where: { on: "profile", id: owner.username },
        page: `u/${owner.username}`,
        eyebrow: `Mural de @${owner.username}`,
        title: "E2E cpageowner",
      },
    ];
    await as(browser, reader, async (theirs) => {
      for (const kind of kinds)
        await say(theirs, kind.name, `Sobre ${kind.title}`, null, kind.where);
    });

    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      for (const kind of kinds) {
        await page.goto(`/pt-BR/comment/${said[kind.name].public_id}`);
        const card = page.locator("a[data-comment-context]");
        await expect(card, kind.name).toHaveAttribute(
          "href",
          `/pt-BR/${kind.page}#comment-${said[kind.name].public_id}`,
        );
        await expect(card, kind.name).toContainText(kind.eyebrow);
        await expect(card, kind.name).toContainText(kind.title);
        await expect(article(page, kind.name)).toContainText(
          `Sobre ${kind.title}`,
        );
      }
    } finally {
      await visitor.close();
    }
  });

  test("a comment's uuid goes to its public id", async ({ page }) => {
    await page.goto(`/pt-BR/comment/${said.focal.id}`);
    await expect(page).toHaveURL(
      new RegExp(`/pt-BR/comment/${said.focal.public_id}$`),
    );
    await expect(article(page, "focal")).toBeVisible();
  });

  test("past three earlier comments the middle ones fold", async ({ page }) => {
    await page.goto(`/pt-BR/comment/${said.deeper.public_id}`);
    await dismissCookies(page);
    await expect(article(page, "root")).toBeVisible();
    await expect(article(page, "below")).toBeVisible();
    await expect(article(page, "middle")).toHaveCount(0);
    await expect(article(page, "focal")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Mostrar 2 comentários anteriores" })
      .click();
    await expect(article(page, "middle")).toBeVisible();
    await expect(article(page, "focal")).toBeVisible();
    await expect(page.getByRole("region", { name: "Respostas" })).toContainText(
      "Ainda não há respostas.",
    );
  });

  test("a reply written on the page lands among its replies", async ({
    context,
  }) => {
    await signIn(context, owner);
    const page = await context.newPage();
    await page.goto(`/pt-BR/comment/${said.focal.public_id}`);
    await dismissCookies(page);
    const field = page
      .getByRole("textbox", { name: `Responder a @${reader.username}` })
      .filter({ visible: true });
    await fillRichText(field, "Uma resposta pela página");
    await page
      .locator("form.profile-comment-composer")
      .getByRole("button", { name: "Responder" })
      .click();
    const replies = page.getByRole("region", { name: "Respostas" });
    await expect(
      replies
        .locator('article[data-context-kind="comment"]')
        .filter({ hasText: "Uma resposta pela página" }),
    ).toBeVisible({ timeout: 30_000 });
    // Every live reply under it, as "Continuar conversa" counts them, said
    // once: on the replies' header, not again over the opened comment.
    await expect(
      page.locator("[data-comment-replies] header h2 + span"),
    ).toHaveText("3");
    await expect(article(page, "focal")).not.toContainText("respostas");
  });

  /** The replies' first level, top down, as public ids. */
  const firstLevel = (page: Page) => () =>
    page
      .getByRole("region", { name: "Respostas" })
      .locator("[data-thread-root] > article")
      .evaluateAll((nodes) =>
        nodes.map((node) => node.id.replace(/^comment-/, "")),
      );
  const ids = (...names: string[]) => names.map((name) => said[name].public_id);

  test("the replies' order: relevant first, recent and most liked reorder, and the choice is kept", async ({
    browser,
  }) => {
    // The replies come from an account of their own. The database takes 15
    // comments in five minutes from one account (`rate_limit_comment`), and
    // the reader has spent 11 above when the file runs whole: with these
    // four, the reply written on the page below was the 16th, refused with a
    // 429, and never drawn.
    const replier = await createAccount("cpagereplier");
    accounts.push(replier);
    // The owner's comment, and four replies to it, oldest first: the
    // replier's, which the owner likes; the replier's, answered once; the
    // owner's own; the replier's newest.
    await as(browser, owner, async (theirs) => {
      await say(theirs, "sortOpen", "Uma conversa para ordenar", null);
    });
    await as(browser, replier, async (theirs) => {
      await say(theirs, "sortLiked", "Resposta curtida", said.sortOpen.id);
      await say(
        theirs,
        "sortAnswered",
        "Resposta respondida",
        said.sortOpen.id,
      );
    });
    await as(browser, owner, async (theirs) => {
      await say(theirs, "sortOwn", "Resposta da autora", said.sortOpen.id);
      const liked = await theirs.request.post("/api/v1/likes", {
        data: { on: "content_comment", id: said.sortLiked.id },
      });
      expect(liked.ok(), await liked.text()).toBe(true);
    });
    await as(browser, replier, async (theirs) => {
      await say(
        theirs,
        "sortUnder",
        "Resposta à respondida",
        said.sortAnswered.id,
      );
      await say(theirs, "sortNewest", "Resposta mais nova", said.sortOpen.id);
    });
    const relevant = ids("sortOwn", "sortAnswered", "sortLiked", "sortNewest");
    const recent = ids("sortNewest", "sortOwn", "sortAnswered", "sortLiked");
    const liked = ids("sortLiked", "sortNewest", "sortOwn", "sortAnswered");

    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(`/pt-BR/comment/${said.sortOpen.public_id}`);
      await dismissCookies(page);
      const order = firstLevel(page);
      const sort = page.getByRole("button", { name: /^Ordenar respostas/ });

      // Relevant by default: the author's own reply, then the one with a
      // reply under it (twice), then the liked one, then the newer rest.
      await expect.poll(order).toEqual(relevant);
      await expect(sort).toContainText("Relevantes");
      await sort.click();
      await expect(page.getByRole("menu")).toContainText("Ordenar respostas");
      await expect(
        page.getByRole("menuitemradio", { name: "Relevantes" }),
      ).toHaveAttribute("aria-checked", "true");
      await page.getByRole("menuitemradio", { name: "Recentes" }).click();
      await expect.poll(order).toEqual(recent);
      await expect(sort).toContainText("Recentes");
      // A reply's own branch keeps its order inside.
      await expect(article(page, "sortUnder")).toBeVisible();

      // Kept on this browser: a reload draws the same order.
      await page.reload();
      await expect(sort).toContainText("Recentes");
      await expect.poll(order).toEqual(recent);

      await sort.click();
      await page.getByRole("menuitemradio", { name: "Mais curtidas" }).click();
      await expect.poll(order).toEqual(liked);
      await page.reload();
      await expect(sort).toContainText("Mais curtidas");
      await expect.poll(order).toEqual(liked);
    } finally {
      await visitor.close();
    }

    // A reply the reader has just posted leads, whatever the order, until
    // the conversation is next loaded; then it takes its place.
    await as(browser, replier, async (theirs) => {
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.sortOpen.public_id}`);
      await dismissCookies(page);
      const order = firstLevel(page);
      await page.getByRole("button", { name: /^Ordenar respostas/ }).click();
      await page.getByRole("menuitemradio", { name: "Mais curtidas" }).click();
      await expect.poll(order).toEqual(liked);
      const field = page
        .getByRole("textbox", { name: `Responder a @${owner.username}` })
        .filter({ visible: true });
      await fillRichText(field, "Acabei de responder");
      await page
        .locator("form.profile-comment-composer")
        .getByRole("button", { name: "Responder" })
        .click();
      const first = page
        .getByRole("region", { name: "Respostas" })
        .locator("[data-thread-root] > article");
      await expect(first.first()).toContainText("Acabei de responder", {
        timeout: 30_000,
      });
      await page.reload();
      await expect(first.nth(1)).toContainText("Acabei de responder");

      // The order holds still while the reader answers inside a branch:
      // ranked again by the fresh counts after the re-read, the newest
      // reply's branch would jump from last to second (a reply under it is
      // worth two, as the answered one's is, and the newer wins the tie).
      const mine = (await first.nth(1).getAttribute("id"))?.replace(
        /^comment-/,
        "",
      );
      expect(mine).toBeTruthy();
      await page.getByRole("button", { name: /^Ordenar respostas/ }).click();
      await page.getByRole("menuitemradio", { name: "Relevantes" }).click();
      const held = [
        ...ids("sortOwn", "sortAnswered", "sortLiked"),
        mine,
        said.sortNewest.public_id,
      ];
      await expect.poll(order).toEqual(held);
      await article(page, "sortNewest")
        .locator('[data-context-action="reply"]')
        .click();
      const inner = page
        .getByRole("textbox", { name: /^Respondendo a / })
        .filter({ visible: true });
      await fillRichText(inner, "Dentro do ramo");
      await page
        .locator("form", { has: inner })
        .getByRole("button", { name: "Responder" })
        .click();
      await expect(
        page.locator("article", { hasText: "Dentro do ramo" }),
      ).toBeVisible({ timeout: 30_000 });
      expect(await order()).toEqual(held);
    });
  });

  test("an author likes their own comment on its page, in the item's thread and on their wall, and takes it back", async ({
    context,
  }) => {
    // Liking what is yours is allowed everywhere (owner, 2026-10-26),
    // comments included. A post of the owner's own, so no other test here
    // shares its thread, with a comment of theirs under it, and a comment of
    // theirs on their own wall.
    const [mine] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,80,'score_10',$4,$5,'PUBLIC')
       returning id, public_id`,
      [owner.id, 900_026, "e2e-game-26", "Uma conversa minha", "Curta."],
    );
    await signIn(context, owner);
    await say(context, "selfLiked", "Curto o meu próprio comentário", null, {
      on: "review",
      id: mine.id,
    });
    await say(context, "selfWall", "Curto o meu próprio recado", null, {
      on: "profile",
      id: owner.username,
    });
    const page = await context.newPage();

    /** The comment as drawn (a streamed page may hold a hidden copy). */
    const drawn = (name: string) =>
      page
        .locator(`article#comment-${said[name].public_id}`)
        .filter({ visible: true });
    // By its hook rather than its name, which turns to "Remover curtida".
    const like = (name: string) =>
      drawn(name).locator('[data-context-action="like"]');
    const likeAnswer = () =>
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/likes") &&
          response.request().method() === "POST",
      );
    /** Where a control sits on the page, whatever the scroll. */
    const placeOf = (target: Locator) =>
      target.evaluate((node) => {
        const box = node.getBoundingClientRect();
        return {
          x: Math.round(box.left + window.scrollX),
          y: Math.round(box.top + window.scrollY),
        };
      });
    const place = (name: string) => placeOf(like(name));
    /** The more menu after the like, which a first count used to push. */
    const morePlace = (name: string) =>
      placeOf(
        drawn(name).getByRole("button", { name: "Mais ações do comentário" }),
      );
    /** Presses the like and waits for the database's answer. */
    async function press(name: string) {
      const answer = likeAnswer();
      await like(name).click();
      expect((await answer).ok()).toBe(true);
    }
    /** The like as its author sees it: a button, pressed and counted or not. */
    async function expectLiked(name: string, liked: boolean) {
      await expect(like(name)).toHaveAttribute("aria-pressed", String(liked), {
        timeout: 30_000,
      });
      await expect(like(name)).toHaveAccessibleName(
        liked ? "Remover curtida" : "Curtir comentário",
      );
      await expect(like(name)).toHaveText(liked ? "1" : "");
      await expect(like(name).locator("svg")).toHaveAttribute(
        "fill",
        liked ? "currentColor" : "none",
      );
    }

    // On the comment's own page: the like in its row, counted on itself
    // alone. A line of counts over the row used to appear with the first
    // like and push the row 44px down under the pointer, and the first
    // count pushed the more menu beside it; nothing moves now.
    await page.goto(`/pt-BR/comment/${said.selfLiked.public_id}`);
    await dismissCookies(page);
    await expectLiked("selfLiked", false);
    await expect(drawn("selfLiked")).not.toContainText("curtida");
    const before = await place("selfLiked");
    const moreBefore = await morePlace("selfLiked");
    await press("selfLiked");
    await expectLiked("selfLiked", true);
    expect(await place("selfLiked")).toEqual(before);
    expect(await morePlace("selfLiked")).toEqual(moreBefore);
    await expect(drawn("selfLiked")).not.toContainText("curtida");
    await page.reload();
    await expectLiked("selfLiked", true);
    await press("selfLiked");
    await expectLiked("selfLiked", false);
    expect(await place("selfLiked")).toEqual(before);
    expect(await morePlace("selfLiked")).toEqual(moreBefore);
    await expect(drawn("selfLiked")).not.toContainText("curtida");

    // In the review's thread, and the right-click menu offers it too, as
    // "Remover curtida" once it is theirs.
    await page.goto(`/pt-BR/review/${mine.public_id}`);
    await expectLiked("selfLiked", false);
    await press("selfLiked");
    await expectLiked("selfLiked", true);
    await page.reload();
    await expectLiked("selfLiked", true);
    await drawn("selfLiked")
      .locator("[data-context-text]")
      .click({ button: "right" });
    const menu = page.getByRole("menu", {
      name: "Menu de contexto",
      exact: true,
    });
    const answer = likeAnswer();
    await menu
      .getByRole("menuitem", { name: "Remover curtida", exact: true })
      .click();
    expect((await answer).ok()).toBe(true);
    await expectLiked("selfLiked", false);

    // On their own wall.
    await page.goto(`/pt-BR/u/${owner.username}`);
    await expectLiked("selfWall", false);
    await press("selfWall");
    await expectLiked("selfWall", true);
    await page.reload();
    await expectLiked("selfWall", true);
    await press("selfWall");
    await expectLiked("selfWall", false);
  });

  test("the opened comment's actions: the like and one more menu, edited, reported and deleted from it", async ({
    browser,
  }) => {
    // An account of its own, as the sort test's replier: the reader has
    // spent most of the comments the database takes from one account in
    // five minutes.
    const author = await createAccount("cpageactions");
    accounts.push(author);
    await as(browser, author, async (theirs) => {
      await say(theirs, "actionsOpen", "Um comentário para agir", null);
      await say(
        theirs,
        "actionsReply",
        "Uma resposta para agir",
        said.actionsOpen.id,
      );
    });

    // Another reader: the like, no Responder (the box is right under it),
    // one more menu, which offers the report.
    await as(browser, reader, async (theirs) => {
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.actionsOpen.public_id}`);
      await dismissCookies(page);
      const opened = article(page, "actionsOpen");
      const row = opened.locator(".profile-comment-actions");
      await expect(
        row.getByRole("button", { name: "Curtir comentário" }),
      ).toBeVisible();
      await expect(row.getByRole("button", { name: "Responder" })).toHaveCount(
        0,
      );
      const more = opened.getByRole("button", {
        name: "Mais ações do comentário",
      });
      await expect(more).toHaveCount(1);
      await more.click();
      await expect(menuOf(page).getByRole("menuitem")).toHaveText([
        "Copiar link do comentário",
        "Denunciar comentário",
      ]);
      await menuOf(page)
        .getByRole("menuitem", { name: "Denunciar comentário" })
        .click();
      const report = page.getByRole("dialog", {
        name: "Denunciar comentário",
      });
      await expect(report).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(report).toBeHidden();
    });

    await as(browser, author, async (theirs) => {
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.actionsOpen.public_id}`);
      await dismissCookies(page);
      const opened = article(page, "actionsOpen");
      // Its author's menu: the link, then theirs to change, the delete in
      // the danger tone. A reply's menu opens it on its page as well.
      await opened
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await expect(menuOf(page).getByRole("menuitem")).toHaveText([
        "Copiar link do comentário",
        "Editar",
        "Excluir",
      ]);
      await page.keyboard.press("Escape");
      await article(page, "actionsReply")
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await expect(menuOf(page).getByRole("menuitem")).toHaveText([
        "Abrir comentário",
        "Copiar link do comentário",
        "Editar",
        "Excluir",
      ]);
      await page.keyboard.press("Escape");

      // On the reply's page the comment is the earlier one in its chain:
      // Responder opens its page, as its time does, so its menu does not
      // offer the way there a third time.
      await page.goto(`/pt-BR/comment/${said.actionsReply.public_id}`);
      const earlier = article(page, "actionsOpen");
      await expect(
        earlier.getByRole("button", { name: "Responder" }),
      ).toBeVisible();
      await earlier
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await expect(menuOf(page).getByRole("menuitem")).toHaveText([
        "Copiar link do comentário",
        "Editar",
        "Excluir",
      ]);
      await page.keyboard.press("Escape");
      await page.goto(`/pt-BR/comment/${said.actionsOpen.public_id}`);

      // Edited in place from the menu.
      await opened
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await menuOf(page)
        .getByRole("menuitem", { name: "Editar", exact: true })
        .click();
      const form = opened.locator("form");
      await fillRichText(
        form.getByRole("textbox", { name: "Editar comentário" }),
        "Um comentário editado",
      );
      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname.startsWith("/api/v1/comments/") &&
          response.request().method() === "PATCH",
      );
      await form.getByRole("button", { name: "Salvar" }).click();
      expect((await saved).ok()).toBe(true);
      await expect(form).toHaveCount(0, { timeout: 30_000 });
      await expect(opened).toContainText("Um comentário editado");

      // Deleted from the menu, after the question; with a reply under it,
      // it keeps its page as a tombstone.
      await opened
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await menuOf(page)
        .getByRole("menuitem", { name: "Excluir", exact: true })
        .click();
      const ask = page.getByRole("dialog", {
        name: "Excluir este comentário?",
      });
      await ask.getByRole("button", { name: "Excluir", exact: true }).click();
      await expect(ask).toBeHidden({ timeout: 30_000 });
      await expect(opened).toContainText("Comentário excluído");
      await expect(
        page.getByRole("region", { name: "Respostas" }),
      ).toContainText("Uma resposta para agir");
    });
  });

  test("a wall comment's page offers the wall's block, and blocking its author leads to the wall", async ({
    browser,
  }) => {
    // Accounts of their own: a block hides each from the other everywhere.
    const writer = await createAccount("cpagewallw");
    accounts.push(writer);
    const blocker = await createAccount("cpagewallb");
    accounts.push(blocker);
    await as(browser, writer, async (theirs) => {
      await say(theirs, "wallBlock", "Um recado para bloquear", null, {
        on: "profile",
        id: owner.username,
      });
    });
    await as(browser, blocker, async (theirs) => {
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.wallBlock.public_id}`);
      await dismissCookies(page);
      // The wall's menu for another reader's comment, here as there.
      await article(page, "wallBlock")
        .getByRole("button", { name: "Mais ações do comentário" })
        .click();
      await expect(menuOf(page).getByRole("menuitem")).toHaveText([
        "Copiar link do comentário",
        "Denunciar comentário",
        "Bloquear usuário",
      ]);
      await menuOf(page)
        .getByRole("menuitem", { name: "Bloquear usuário" })
        .click();
      const ask = page.getByRole("dialog", {
        name: `Bloquear @${writer.username}?`,
      });
      await expect(ask).toBeVisible();
      const blocked = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/social/blocks/${writer.username}` &&
          response.request().method() === "PUT",
      );
      await ask.getByRole("button", { name: "Bloquear", exact: true }).click();
      expect((await blocked).ok()).toBe(true);
      // Nothing of the comment is left to show here: the wall, without it.
      await expect(page).toHaveURL(
        new RegExp(`/pt-BR/u/${owner.username}#profile-comments-title$`),
        { timeout: 30_000 },
      );
      await expect(
        page.getByRole("heading", { level: 2, name: "Comentários" }),
      ).toBeVisible();
      await expect(page.getByText("Um recado para bloquear")).toHaveCount(0);
    });
  });

  test("a removed comment keeps its page while a reply under it remains", async ({
    browser,
    page,
  }) => {
    await as(browser, reader, async (theirs) => {
      for (const name of ["middle", "leaf"]) {
        const removed = await theirs.request.delete(
          `/api/v1/comments/${said[name].id}`,
        );
        expect(removed.status(), await removed.text()).toBe(200);
      }
    });
    await page.goto(`/pt-BR/comment/${said.middle.public_id}`);
    await dismissCookies(page);
    await expect(article(page, "middle")).toContainText("Comentário excluído");
    await expect(article(page, "middle")).not.toContainText(
      "No meio da conversa",
    );
    await expect(page.getByRole("region", { name: "Respostas" })).toContainText(
      "O comentário aberto",
    );
    // Nothing answers a removed comment, and nothing says to sign in to.
    await expect(
      page.getByText("Entre na sua conta para responder."),
    ).toHaveCount(0);

    // One nobody answered is gone, page and all.
    await page.goto(`/pt-BR/comment/${said.leaf.public_id}`);
    await expect(notFoundHeading(page)).toBeVisible();
  });

  test("a comment the reader may not see is a page that does not exist", async ({
    browser,
  }) => {
    // On a private review: its author reads it, nobody else does.
    const [hidden] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,60,'score_10',$4,$5,'PRIVATE')
       returning id, public_id`,
      [owner.id, 900_024, "e2e-game-24", "Só para mim", "Curta."],
    );
    await as(browser, owner, async (theirs) => {
      await say(theirs, "secret", "Uma nota para mim", null, {
        on: "review",
        id: hidden.id,
      });
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.secret.public_id}`);
      await expect(article(page, "secret")).toContainText("Uma nota para mim");
    });
    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(`/pt-BR/comment/${said.secret.public_id}`);
      await expectNothingSaid(page, "Uma nota para mim", owner.username);
      // Its uuid says no more: no redirect to the public id.
      await page.goto(`/pt-BR/comment/${said.secret.id}`);
      await expect(page).toHaveURL(new RegExp(`/comment/${said.secret.id}$`));
      await expectNothingSaid(page, "Uma nota para mim", owner.username);
    } finally {
      await visitor.close();
    }

    // By somebody the reader blocked: hidden from them, so not found.
    const stranger = await createAccount("cpagestranger");
    accounts.push(stranger);
    await as(browser, stranger, async (theirs) => {
      const blocked = await theirs.request.put(
        `/api/v1/social/blocks/${reader.username}`,
      );
      expect(blocked.status(), await blocked.text()).toBe(200);
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.below.public_id}`);
      await expectNothingSaid(page, "Uma resposta a ele", reader.username);
    });
  });

  test("a comment on a followers-only review opens for a follower, and for nobody else", async ({
    browser,
  }) => {
    const [guarded] = await fixtureQuery<{ id: string; public_id: string }>(
      owner,
      `insert into public.reviews(profile_id,igdb_id,game_slug,rating,rating_mode,title,content,visibility)
       values($1,$2,$3,70,'score_10',$4,$5,'FOLLOWERS')
       returning id, public_id`,
      [owner.id, 900_025, "e2e-game-25", "Para quem me segue", "Curta."],
    );
    await as(browser, owner, async (theirs) => {
      await say(theirs, "guarded", "Só para quem me segue", null, {
        on: "review",
        id: guarded.id,
      });
    });

    // A visitor, and somebody signed in who does not follow the author.
    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(`/pt-BR/comment/${said.guarded.public_id}`);
      await expectNothingSaid(page, "Só para quem me segue", owner.username);
    } finally {
      await visitor.close();
    }
    await as(browser, reader, async (theirs) => {
      const page = await theirs.newPage();
      await page.goto(`/pt-BR/comment/${said.guarded.public_id}`);
      await expectNothingSaid(page, "Só para quem me segue", owner.username);

      // Once they follow, it is theirs to read, card and all.
      const followed = await theirs.request.put(
        `/api/v1/social/following/${owner.username}`,
      );
      expect(followed.status(), await followed.text()).toBe(200);
      await page.goto(`/pt-BR/comment/${said.guarded.public_id}`);
      await expect(article(page, "guarded")).toContainText(
        "Só para quem me segue",
      );
      await expect(page.locator("a[data-comment-context]")).toHaveAttribute(
        "href",
        `/pt-BR/review/${guarded.public_id}#comment-${said.guarded.public_id}`,
      );
      await theirs.request.delete(`/api/v1/social/following/${owner.username}`);
    });
  });

  test("a suspended author's comment is a 404 page, and a reply to it opens under a placeholder", async ({
    browser,
  }) => {
    const suspended = await createAccount("cpagesuspended");
    accounts.push(suspended);
    await as(browser, suspended, async (theirs) => {
      await say(theirs, "suspended", "Palavras de quem foi suspenso", null);
    });
    await as(browser, reader, async (theirs) => {
      await say(
        theirs,
        "toSuspended",
        "Uma resposta a quem foi suspenso",
        said.suspended.id,
      );
    });
    await fixtureQuery(
      suspended,
      `insert into public.profile_moderation_state (profile_id, banned_until, reason)
       values ($1, now() + interval '1 day', 'e2e suspension')`,
      [suspended.id],
    );

    const visitor = await browser.newContext();
    try {
      const page = await visitor.newPage();
      await page.goto(`/pt-BR/comment/${said.suspended.public_id}`);
      await expectNothingSaid(
        page,
        "Palavras de quem foi suspenso",
        suspended.username,
      );

      // The reply keeps its page; the chain above it stops at a placeholder
      // that sends nothing of the hidden comment, and the card leads to the
      // first comment the reader can see, the reply itself.
      await page.goto(`/pt-BR/comment/${said.toSuspended.public_id}`);
      await dismissCookies(page);
      await expect(article(page, "toSuspended")).toContainText(
        "Uma resposta a quem foi suspenso",
      );
      await expect(page.locator("[data-comment-unavailable]")).toContainText(
        "Este comentário não está disponível.",
      );
      await expect(article(page, "suspended")).toHaveCount(0);
      expect(await page.content()).not.toContain(
        "Palavras de quem foi suspenso",
      );
      await expect(page.locator("a[data-comment-context]")).toHaveAttribute(
        "href",
        `/pt-BR/review/${review.public_id}#comment-${said.toSuspended.public_id}`,
      );
    } finally {
      await visitor.close();
    }
  });
});
