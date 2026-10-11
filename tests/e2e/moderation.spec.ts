import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fileReport,
  fixtureQuery,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * The moderation console, from where a moderator stands.
 *
 * Everything here needs staff rights, which no signed-in caller can grant
 * itself: `role` is revoked from `authenticated` and the page's own gate asks
 * a definer function. So the specs make a throwaway account, raise it through
 * the service role, and delete it afterwards.
 *
 * The console is utilities now, so the specs find its parts by role and by
 * the data attributes the markup carries (`data-moderation`,
 * `data-report-id`, `data-account-card`, `data-moderation-dialog`,
 * `data-written-row`) rather than by stylesheet class names.
 */
test.describe("moderation", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  const accounts: TestAccount[] = [];
  const moderators = new Set<string>();

  // One at a time, the accounts acted on before the moderators who acted on
  // them. Deleting a moderator sets `moderator_id` to null on the audit rows
  // that deleting the account they acted on removes; the two in parallel
  // deadlocked on those rows and left every account behind.
  test.afterAll(async () => {
    const order = [
      ...accounts.filter((account) => !moderators.has(account.id)),
      ...accounts.filter((account) => moderators.has(account.id)),
    ];
    for (const account of order) await destroyAccount(account);
    accounts.length = 0;
    moderators.clear();
  });

  /** Staff rights, and a place last in the teardown. */
  async function promote(account: TestAccount) {
    moderators.add(account.id);
    await makeStaff(account);
  }

  async function staffed(context: Parameters<typeof signIn>[0]) {
    const moderator = await createAccount("mod");
    accounts.push(moderator);
    await promote(moderator);
    await signIn(context, moderator);
    return moderator;
  }

  /** The cookie banner arrives after hydration and covers the foot of the page. */
  async function dismissCookies(page: Page) {
    await page
      .getByRole("button", { name: "Continuar com necessários" })
      .click({ timeout: 5_000 })
      .catch(() => {});
  }

  /** One of the console's three sections, by the name on its button. */
  function section(page: Page, name: RegExp) {
    return page
      .getByRole("navigation", { name: "Seções" })
      .getByRole("button", { name });
  }

  /** Opens the accounts section and hands back its search field. */
  async function accountSearch(page: Page) {
    await section(page, /^Contas/).click();
    return page.getByLabel(/buscar usuário/i);
  }

  function reportCard(page: Page, text: string) {
    return page.locator("[data-report-id]:visible").filter({ hasText: text });
  }

  test("the queue is closed to everybody who is not staff", async ({
    page,
    context,
  }) => {
    const plain = await createAccount("plain");
    accounts.push(plain);
    await signIn(context, plain);
    await page.goto("/pt-BR/moderation");
    // The gate is `notFound()`, so a non-moderator is told the address does
    // not exist rather than that they are not allowed.
    await expect(
      page.getByRole("heading", { level: 1, name: "Página não encontrada" }),
    ).toBeVisible();
    await expect(page.locator("main[data-moderation]")).toHaveCount(0);

    const rsc = await context.request.get("/pt-BR/moderation?_rsc=denied", {
      headers: { RSC: "1" },
    });
    expect(rsc.headers()["content-type"]).toContain("text/x-component");
    expect(await rsc.text()).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  });

  test("a report can be read, noted and decided", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("offender");
    accounts.push(offender);
    const details = `evidence ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto("/pt-BR/moderation");
    await expect(page).toHaveTitle(/Moderação/);
    const card = reportCard(page, details);
    await expect(card).toHaveCount(1);

    // Both sides are named, and the reporter's words are labelled as theirs.
    await expect(card).toContainText(offender.username);
    await expect(card).toContainText(moderator.username);
    await expect(card).toContainText("Detalhes do denunciante");

    await card.getByRole("button", { name: /^resolver$/i }).click();
    await expect(reportCard(page, details)).toBeHidden({ timeout: 15_000 });

    // Decided on the server, not only on screen, and drawn as decided: who
    // decided, and the note as text rather than an input.
    await page.goto("/pt-BR/moderation?status=RESOLVED");
    const decided = reportCard(page, details);
    await expect(decided).toBeVisible();
    await expect(decided).toContainText(/decidida por/i);
    await expect(decided.locator("textarea")).toHaveCount(0);
  });

  /**
   * "Assumir análise" failed on every report: the route only accepted
   * RESOLVED and DISMISSED, so the take came back refused.
   */
  test("a report can be taken, and waits under Em análise", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("taken");
    accounts.push(offender);
    const details = `take ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto("/pt-BR/moderation");
    await reportCard(page, details)
      .getByRole("button", { name: /assumir análise/i })
      .click();
    await expect(reportCard(page, details)).toBeHidden({ timeout: 15_000 });

    await page.goto("/pt-BR/moderation?status=REVIEWING");
    const taken = reportCard(page, details);
    await expect(taken).toBeVisible();
    await expect(taken).toContainText(/em análise com você/i);
    await expect(
      taken.getByRole("button", { name: /devolver à fila/i }),
    ).toBeVisible();

    // "Minhas" holds what this moderator took, read by the database.
    await page.getByRole("tab", { name: /minhas/i }).click();
    await expect(page).toHaveURL(/[?&]mine=1/);
    await expect(reportCard(page, details)).toBeVisible();

    // The audit line of the take opens that report by id.
    await page.goto(`/pt-BR/moderation?view=audit&who=${offender.username}`);
    await page
      .getByRole("button", { name: /ver a denúncia/i })
      .first()
      .click();
    await expect(page).toHaveURL(/[?&]report=[0-9a-f-]{36}/);
    await expect(reportCard(page, details)).toBeVisible();
  });

  /**
   * Two moderators on a stale queue could overwrite each other's decision.
   * The decision names the status the card showed, and the database refuses
   * when the report has moved on.
   */
  test("a decision on a report somebody else decided says so", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("stale");
    accounts.push(offender);
    const details = `stale ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto("/pt-BR/moderation");
    const card = reportCard(page, details);
    await expect(card).toBeVisible();

    // Somebody else resolves it while this page still shows it open.
    await fixtureQuery(
      moderator,
      "update public.reports set status='RESOLVED' where reporter_id=$1 and details=$2",
      [moderator.id, details],
    );

    await card.getByRole("button", { name: /^descartar$/i }).click();
    // Said at the foot of the window, which outlives the refresh that takes
    // the card away and is in view wherever the card was. On the card it
    // lasted one round trip, and went with it; at the top of the console it
    // was out of view on a phone.
    const alert = page.locator("main[data-moderation]").getByRole("alert");
    await expect(alert).toContainText(/outra pessoa já decidiu/i, {
      timeout: 15_000,
    });
    await expect(card).toBeHidden({ timeout: 15_000 });
    await expect(alert).toContainText(/outra pessoa já decidiu/i);
    await expect(alert).toBeInViewport();
    // Focus goes to the queue (the next card, or the list), not the page.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .not.toBe("BODY");
  });

  test("a closed report can be reopened for eight seconds", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("undo");
    accounts.push(offender);
    const details = `undo ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto("/pt-BR/moderation");
    await dismissCookies(page);
    await reportCard(page, details)
      .getByRole("button", { name: /^descartar$/i })
      .click();
    await page.getByRole("button", { name: /^desfazer$/i }).click();

    await page.goto("/pt-BR/moderation?status=REVIEWING");
    await expect(reportCard(page, details)).toBeVisible({ timeout: 15_000 });
  });

  test("the keyboard works the queue", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("keys");
    accounts.push(offender);
    const details = `keys ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto("/pt-BR/moderation?sort=newest");
    await expect(reportCard(page, details)).toBeVisible();
    // The server draws the cards before the key handlers exist; a "?" pressed
    // then did nothing. The console says when they are in.
    await expect(
      page.locator('main[data-moderation][data-hydrated="true"]'),
    ).toHaveCount(1);
    await page.keyboard.press("?");
    await expect(
      page.getByRole("dialog", { name: /atalhos do teclado/i }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // Newest first, so the report just filed is the first card.
    await page.keyboard.press("j");
    await expect(page.locator("[data-report-id]").first()).toBeFocused();
    await page.keyboard.press("r");
    await expect(reportCard(page, details)).toBeHidden({ timeout: 15_000 });
  });

  test("filters and the view are kept in the address", async ({
    page,
    context,
  }) => {
    await staffed(context);
    await page.goto("/pt-BR/moderation");
    await section(page, /^Auditoria/).click();
    await expect(page).toHaveURL(/view=audit/);
    await page.reload();
    await expect(page.getByRole("combobox", { name: /^ação/i })).toBeVisible();

    await section(page, /^Denúncias/).click();
    await page.getByRole("combobox", { name: /^motivo/i }).click();
    await page.getByRole("option", { name: "Spam" }).click();
    await expect(page).toHaveURL(/reason=SPAM/);
  });

  /**
   * Deciding one report used to throw away everything else on the page: the
   * console was keyed on its data, so every refresh remounted it.
   */
  test("deciding one report keeps the rest of the page", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    // Two targets: the database allows a reporter one open report per
    // account.
    const offender = await createAccount("keeps");
    const other = await createAccount("keeps2");
    accounts.push(offender, other);
    const first = `first ${Date.now().toString(36)}`;
    const second = `second ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details: first });
    await fileReport(moderator, other, { details: second });

    await page.goto("/pt-BR/moderation");
    const kept = reportCard(page, second);
    await expect(kept).toHaveCount(1);

    // A note in progress on the report that is not being decided.
    await kept.locator("summary").click();
    const note = kept.locator("textarea");
    await note.fill("halfway through writing this");

    // And a search in the other section: both are mounted, so leaving one
    // and coming back must not be the same as reloading it.
    const search = await accountSearch(page);
    await search.fill(offender.username);
    await search.press("Enter");
    await expect(page.locator("[data-account-card]")).toHaveCount(1, {
      timeout: 15_000,
    });
    await section(page, /^Denúncias/).click();

    const refresh = page.waitForResponse(
      (response) =>
        response.url().includes("/moderation") &&
        response.url().includes("_rsc="),
    );
    await reportCard(page, first)
      .getByRole("button", { name: /^descartar$/i })
      .click();
    await expect(reportCard(page, first)).toBeHidden({ timeout: 15_000 });

    await refresh;
    await page.waitForTimeout(1200);

    await expect(note).toHaveValue("halfway through writing this");
    await section(page, /^Contas/).click();
    await expect(page.locator("[data-account-card]")).toHaveCount(1);
  });

  test("an account can be banned and unbanned from the console", async ({
    page,
    context,
  }) => {
    await staffed(context);
    const offender = await createAccount("banned");
    accounts.push(offender);

    await page.goto("/pt-BR/moderation");
    const search = await accountSearch(page);
    // Two letters typed are not a search: no "nobody found" yet.
    await search.fill(offender.username.slice(0, 2));
    await expect(page.getByText(/ninguém encontrado/i)).toHaveCount(0);
    await search.fill(offender.username);
    await search.press("Enter");
    const card = page.locator("[data-account-card]").first();
    await expect(card).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: /^banir$/i }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    await expect(dialog).toBeVisible();
    // The ban says what it does before it is applied.
    await expect(dialog).toContainText(/tela de suspensão/i);

    // The reason is required, so the confirm stays out of reach until there
    // is one; a saved reason is a tap away.
    const confirm = dialog.getByRole("button", { name: /confirmar/i });
    await expect(confirm).toBeDisabled();
    await dialog
      .getByRole("group", { name: /motivos frequentes/i })
      .getByRole("button")
      .first()
      .click();
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(dialog).toBeHidden({ timeout: 15_000 });
    // The badge itself, not the fixture's name, which also says "banned".
    await expect(card.locator("span[data-banned]")).toHaveText(/banida/i);
    await expect(
      card.getByRole("button", { name: /desbanir|unban/i }),
    ).toBeVisible();
  });

  /**
   * The action between doing nothing and taking the account away, followed
   * all the way into the other account's inbox.
   */
  test("a warning reaches the account it is about", async ({
    page,
    context,
    browser,
  }) => {
    await staffed(context);
    const offender = await createAccount("warned");
    accounts.push(offender);

    await page.goto("/pt-BR/moderation");
    const search = await accountSearch(page);
    await search.fill(offender.username);
    await search.press("Enter");
    const card = page.locator("[data-account-card]").first();
    await expect(card).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: /^avisar$/i }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    await expect(dialog).toBeVisible();
    const confirm = dialog.getByRole("button", { name: /confirmar/i });
    await expect(confirm).toBeDisabled();
    await dialog.locator("textarea").fill("spoilers sem aviso, segunda vez");
    await confirm.click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });

    // The warning does not touch the account, and the record now shows it.
    await expect(card.getByRole("button", { name: /^banir$/i })).toBeVisible();
    await expect(card).toContainText(/1 aviso/i, { timeout: 15_000 });

    // The audit log finds it by the account's handle.
    await page.goto(`/pt-BR/moderation?view=audit&who=${offender.username}`);
    await expect(page.getByText("Avisou uma conta").first()).toBeVisible();

    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const inbox = await theirs.request.get("/api/v1/notifications");
    expect(inbox.status(), await inbox.text()).toBe(200);
    const notices = (await inbox.json()).data as {
      kind: string;
      target_title: string | null;
    }[];
    expect(notices[0]?.kind).toBe("moderation_warning");
    expect(notices[0]?.target_title).toBe("spoilers sem aviso, segunda vez");

    // And it reads as moderation in the inbox, never as a person.
    const theirPage = await theirs.newPage();
    await theirPage.goto("/pt-BR");
    const bell = theirPage.locator(".notification-trigger:visible").first();
    // The unread count on the bell: the shared count badge, a number.
    await expect(bell.getByText(/^(\d+|9\+)$/)).toBeVisible({
      timeout: 30_000,
    });
    await bell.click();
    await expect(theirPage.locator(".notification-dialog")).toBeVisible({
      timeout: 15_000,
    });
    const item = theirPage.locator(".notification-item").first();
    await expect(item).toContainText(/Moderação/i, { timeout: 30_000 });
    await expect(item).not.toContainText(new RegExp(offender.username, "i"));
    await item.click();
    await expect(
      theirPage.locator(".notification-detail-dialog"),
    ).toContainText("spoilers sem aviso, segunda vez");
    await theirs.close();
  });

  /**
   * Reviews and sessions are the site's main writing, and nothing on screen
   * could report one. The report reaches the queue with what it is about.
   */
  test("a review can be reported from its page and judged from the queue", async ({
    page,
    context,
    browser,
  }) => {
    const offender = await createAccount("reviewed");
    const reporter = await createAccount("reporter");
    accounts.push(offender, reporter);
    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const marker = `relatada ${Date.now().toString(36)}`;
    const made = await theirs.request.post("/api/v1/reviews", {
      data: {
        igdb_id: 1074,
        game_slug: "super-mario-bros",
        content: `uma avaliação ${marker}`,
        rating: 80,
        rating_mode: "score_100",
        visibility: "PUBLIC",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const review = (await made.json()).data as { public_id: string };
    await theirs.close();

    const reporting = await browser.newContext();
    await signIn(reporting, reporter);
    const reporterPage = await reporting.newPage();
    await reporterPage.goto(`/pt-BR/review/${review.public_id}`);
    await dismissCookies(reporterPage);
    await reporterPage.getByRole("button", { name: /^denunciar$/i }).click();
    const dialog = reporterPage.locator("[data-report-dialog]");
    await expect(dialog).toBeVisible();
    // It says what happens next, and links the rules.
    await expect(dialog).toContainText(/não fica sabendo quem denunciou/i);
    await expect(
      dialog.getByRole("link", { name: /diretrizes da comunidade/i }),
    ).toBeVisible();
    await dialog.getByRole("combobox", { name: /motivo/i }).click();
    await reporterPage.getByRole("option", { name: "Assédio" }).click();
    await dialog.getByRole("button", { name: /enviar denúncia/i }).click();
    await expect(dialog).toContainText(/denúncia enviada/i, {
      timeout: 15_000,
    });
    await reporting.close();

    await staffed(context);
    await page.goto("/pt-BR/moderation?kind=REVIEW&sort=newest");
    const card = reportCard(page, marker);
    await expect(card).toBeVisible();
    await expect(card).toContainText("Avaliação");
    await expect(
      card.getByRole("link", { name: /abrir o conteúdo denunciado/i }),
    ).toHaveAttribute("href", new RegExp(`/review/${review.public_id}`));
    await expect(
      card.getByRole("button", { name: /remover avaliação/i }),
    ).toBeVisible();
    await expect(
      card.getByRole("button", { name: /marcar como spoiler/i }),
    ).toBeVisible();
  });

  /**
   * The database keeps one open report per person and profile. A second one
   * is not an error: the dialog says it was already sent.
   */
  test("reporting a profile twice says it was already reported", async ({
    browser,
  }) => {
    const reporter = await createAccount("twice");
    const target = await createAccount("twicet");
    accounts.push(reporter, target);
    await fileReport(reporter, target, { details: "first" });

    const reporting = await browser.newContext();
    await signIn(reporting, reporter);
    const page = await reporting.newPage();
    await page.goto(`/pt-BR/u/${target.username}`);
    await dismissCookies(page);
    await page.getByRole("button", { name: "Mais ações" }).first().click();
    await page.getByRole("menuitem", { name: /^denunciar$/i }).click();
    const dialog = page.locator("[data-report-dialog]");
    await dialog.getByRole("combobox", { name: /motivo/i }).click();
    await page.getByRole("option", { name: "Spam" }).click();
    await dialog.getByRole("button", { name: /enviar denúncia/i }).click();
    await expect(dialog).toContainText(/você já denunciou isto/i, {
      timeout: 15_000,
    });
    await reporting.close();
  });

  /**
   * Removing somebody else's post, from the post itself, with a reason the
   * author is told.
   */
  test("staff can take a review down from the page it is on", async ({
    page,
    context,
    browser,
  }) => {
    await staffed(context);
    const offender = await createAccount("spammer");
    accounts.push(offender);
    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const made = await theirs.request.post("/api/v1/reviews", {
      data: {
        igdb_id: 1074,
        game_slug: "super-mario-bros",
        content: "spam que ninguém pediu",
        rating: 80,
        rating_mode: "score_100",
        visibility: "PUBLIC",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const review = (await made.json()).data as { public_id: string };

    await page.goto(`/pt-BR/review/${review.public_id}`);
    await dismissCookies(page);
    const remove = page.locator(".staff-remove-action");
    await expect(remove).toBeVisible({ timeout: 20_000 });

    await remove.click();
    await expect(remove).toHaveAttribute("data-armed", "true");
    const popover = page.locator("[data-staff-remove-popover]");
    await popover.getByLabel(/motivo/i).fill("spam repetido");
    await popover.getByRole("button", { name: /^remover$/i }).click();
    await expect(page).toHaveURL(/\/game\/super-mario-bros/, {
      timeout: 20_000,
    });

    // Gone, and the author was told why.
    const gone = await theirs.request.get(
      `/api/v1/reviews/${review.public_id}`,
    );
    expect(gone.status()).toBe(404);
    const inbox = await theirs.request.get("/api/v1/notifications");
    const notices = (await inbox.json()).data as {
      kind: string;
      target_title: string | null;
    }[];
    const notice = notices.find(
      (one) => one.kind === "moderation_review_removed",
    );
    expect(notice?.target_title).toBe("spam repetido");
    await theirs.close();
  });

  /**
   * The same control, wherever the post is drawn, and only for staff.
   */
  test("the removal follows the content, and only for staff", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const moderator = await createAccount("everymod");
    accounts.push(moderator);
    await promote(moderator);
    const offender = await createAccount("everybad");
    accounts.push(offender);

    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const review = (
      await (
        await theirs.request.post("/api/v1/reviews", {
          data: {
            igdb_id: 1074,
            game_slug: "super-mario-bros",
            content: "conteúdo para moderar",
            rating: 80,
            rating_mode: "score_100",
            visibility: "PUBLIC",
          },
        })
      ).json()
    ).data as { public_id: string };
    const list = (
      await (
        await theirs.request.post("/api/v1/lists", {
          data: { name: "lista para moderar", visibility: "PUBLIC" },
        })
      ).json()
    ).data as { public_id: string };

    const places = [
      `/pt-BR/u/${offender.username}`,
      `/pt-BR/review/${review.public_id}`,
      `/pt-BR/lists/${list.public_id}`,
      `/pt-BR/lists/${offender.username}`,
    ];

    const staffContext = await browser.newContext();
    await signIn(staffContext, moderator);
    const staffPage = await staffContext.newPage();
    for (const place of places) {
      await staffPage.goto(place);
      await expect(
        staffPage.locator(".staff-remove-action").first(),
        `no removal on ${place}`,
      ).toBeAttached({ timeout: 20_000 });
    }
    await staffContext.close();

    const readerPage = await theirs.newPage();
    for (const place of places) {
      await readerPage.goto(place);
      await readerPage.waitForTimeout(1500);
      expect(
        await readerPage.locator(".staff-remove-action").count(),
        `a removal leaked on ${place}`,
      ).toBe(0);
    }
    await theirs.close();
  });

  /**
   * Taking content down without waiting for a report about that exact piece.
   */
  test("content can be removed straight from the account", async ({
    page,
    context,
    browser,
  }) => {
    await staffed(context);
    const offender = await createAccount("poster");
    accounts.push(offender);
    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const written = await theirs.request.post("/api/v1/comments", {
      data: {
        on: "profile",
        id: offender.username,
        body: "conteúdo que ninguém denunciou",
      },
    });
    expect(written.status(), await written.text()).toBe(201);

    await page.goto("/pt-BR/moderation");
    const search = await accountSearch(page);
    await search.fill(offender.username);
    await search.press("Enter");
    const card = page.locator("[data-account-card]").first();
    await expect(card).toBeVisible({ timeout: 15_000 });

    await card.getByRole("button", { name: /conteúdo/i }).click();
    const row = card
      .locator("[data-written-row]")
      .filter({ hasText: "conteúdo que ninguém denunciou" });
    await expect(row).toBeVisible({ timeout: 15_000 });

    await row.getByRole("button", { name: /remover/i }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    await expect(dialog).toContainText(/nenhuma denúncia|não há denúncia/i);
    await dialog.getByRole("button", { name: /^remover$/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(row).toHaveAttribute("data-removed", "true");

    const inbox = await theirs.request.get("/api/v1/notifications");
    const notices = (await inbox.json()).data as { kind: string }[];
    expect(
      notices.some((one) => one.kind === "moderation_comment_removed"),
    ).toBe(true);
    await theirs.close();
  });

  /**
   * The term is written into the address bar so a view can be handed over,
   * and changing the queue's filter must not take it out.
   */
  test("a search survives changing the filter", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("urlq");
    accounts.push(offender);
    await fileReport(moderator, offender, { details: `url ${Date.now()}` });

    await page.goto("/pt-BR/moderation");
    const search = await accountSearch(page);
    await search.fill(offender.username);
    await search.press("Enter");
    await expect(page.locator("[data-account-card]")).toHaveCount(1, {
      timeout: 15_000,
    });
    await expect(page).toHaveURL(new RegExp(`q=${offender.username}`));

    await section(page, /^Denúncias/).click();
    await page.getByRole("tab", { name: /todas/i }).click();
    await expect(page).toHaveURL(/status=ALL/);
    await expect(page).toHaveURL(new RegExp(`q=${offender.username}`));
    await section(page, /^Contas/).click();
    await expect(search).toHaveValue(offender.username);
  });

  test("the console fits a phone", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("phone");
    accounts.push(offender);
    await fileReport(moderator, offender, {
      details: `phone ${"x".repeat(120)}`,
    });
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto("/pt-BR/moderation");
    const console = page.locator("main[data-moderation]:not([aria-busy])");
    await expect(console).toHaveCount(1);
    await expect(console).toBeVisible();
    const size = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
    // Every action on a card is at least 40px tall under a finger.
    const card = page.locator("[data-report-id]").first();
    for (const button of await card.getByRole("button").all()) {
      const box = await button.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(39);
    }
  });

  /**
   * A removed post leaves a list that fetched it itself.
   */
  test("a removed review leaves a list that fetched it itself", async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const moderator = await createAccount("livemod");
    accounts.push(moderator);
    await promote(moderator);
    const offender = await createAccount("livebad");
    accounts.push(offender);

    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const marker = `zzmoderar${Date.now().toString(36)}`;
    const made = await theirs.request.post("/api/v1/reviews", {
      data: {
        igdb_id: 1074,
        game_slug: "super-mario-bros",
        content: `uma resenha ${marker} para remover ao vivo`,
        rating: 80,
        rating_mode: "score_100",
        visibility: "PUBLIC",
      },
    });
    expect(made.status(), await made.text()).toBe(201);

    const staffContext = await browser.newContext();
    await signIn(staffContext, moderator);
    const page = await staffContext.newPage();
    await page.goto(
      `/pt-BR/search?scope=reviews&q=${encodeURIComponent(marker)}`,
    );
    const card = page.locator(".entity-search-reviews article").first();
    await expect(card).toBeVisible({ timeout: 30_000 });

    const remove = page.locator(".staff-remove-action").first();
    await expect(remove).toBeVisible({ timeout: 20_000 });
    await remove.click();
    await page
      .locator("[data-staff-remove-popover]")
      .getByRole("button", { name: /^remover$/i })
      .click();

    // No reload anywhere in here: the list has to notice on its own.
    await expect(page.locator(".entity-search-reviews article")).toHaveCount(
      0,
      { timeout: 30_000 },
    );

    await staffContext.close();
    await theirs.close();
  });
});
