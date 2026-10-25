import { randomUUID } from "node:crypto";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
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
 * remains. The page is followed but not indexed. Six levels on a post need
 * migration 0140.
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
    // Every live reply under it, as "Continuar conversa" counts them.
    await expect(article(page, "focal")).toContainText("3 respostas");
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
