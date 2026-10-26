import { expect, test, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fileReport,
  fixtureQuery,
  giveScreenshot,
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
 * The queue is a list of cases (every report about the same thing is one),
 * and a case opens beside the list on a desktop and over it on a phone. The
 * specs find its parts by role and by the data attributes the markup carries
 * (`data-moderation`, `data-case-key`, `data-case-row`, `data-case-detail`,
 * `data-case-report`, `data-account-card`, `data-moderation-dialog`,
 * `data-written-row`, `data-metric`) rather than by class names. Most narrow
 * the queue to the account they made (`?find=`), so whatever else the test
 * database holds cannot push their case off the first page.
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

  /** A case's row in the list, by something it shows (the author's handle). */
  function caseRow(page: Page, text: string) {
    return page.locator("[data-case-key]:visible").filter({ hasText: text });
  }

  /** The open case: beside the list on a desktop, in its sheet on a phone. */
  function caseView(page: Page) {
    return page.locator("[data-case-detail]:visible");
  }

  async function openCase(page: Page, text: string) {
    await caseRow(page, text).locator("[data-case-row]").click();
    await expect(caseView(page)).toBeVisible({ timeout: 15_000 });
    return caseView(page);
  }

  function wide(page: Page) {
    return (page.viewportSize()?.width ?? 1440) >= 1024;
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
    // Nor can the route read a case for them.
    const read = await context.request.get(
      `/api/moderation?case=PROFILE:${plain.id}`,
    );
    expect(read.status()).toBe(404);
  });

  test("a case can be read, noted and decided", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("offender");
    accounts.push(offender);
    const details = `evidence ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await expect(page).toHaveTitle(/Moderação/);
    await expect(caseRow(page, offender.username)).toHaveCount(1);
    const view = await openCase(page, offender.username);
    await expect(page).toHaveURL(
      new RegExp(`case=PROFILE(%3A|:)${offender.id}`),
    );

    // The account, the report and its reporter's words, with who sent it.
    await expect(view).toContainText(offender.username);
    await expect(view).toContainText(moderator.username);
    await expect(view).toContainText(details);
    await expect(view.locator("[data-case-report]")).toHaveCount(1);

    await view.getByRole("button", { name: /nota interna/i }).click();
    await view.locator("textarea").fill("checado contra o perfil");
    await view.getByRole("button", { name: /^resolver$/i }).click();
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });

    // Decided on the server, not only on screen, and drawn as decided: who
    // decided, and the note as text rather than an input.
    await page.goto(
      `/pt-BR/moderation?status=RESOLVED&find=${offender.username}`,
    );
    const decided = await openCase(page, offender.username);
    await expect(decided).toContainText(/resolvido por/i);
    await expect(decided).toContainText("checado contra o perfil");
    await expect(decided.locator("textarea")).toHaveCount(0);
  });

  /**
   * "Assumir análise" failed on every report: the route only accepted
   * RESOLVED and DISMISSED, so the take came back refused. A case taken
   * stays among the open ones, with who has it.
   */
  test("a case can be taken, and waits under Em análise", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("taken");
    accounts.push(offender);
    const details = `take ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    const view = await openCase(page, offender.username);
    await view.getByRole("button", { name: /assumir análise/i }).click();
    await expect(view).toContainText(/em análise com você/i, {
      timeout: 15_000,
    });
    await expect(
      view.getByRole("button", { name: /devolver à fila/i }),
    ).toBeVisible();

    await page.goto(
      `/pt-BR/moderation?status=REVIEWING&find=${offender.username}`,
    );
    await expect(caseRow(page, offender.username)).toBeVisible();

    // "Meus" holds what this moderator took, read by the database.
    await page.getByRole("tab", { name: /^meus/i }).click();
    await expect(page).toHaveURL(/[?&]mine=1/);
    await expect(caseRow(page, offender.username)).toBeVisible();

    // The audit line of the take opens its case.
    await page.goto(`/pt-BR/moderation?view=audit&who=${offender.username}`);
    await page
      .getByRole("button", { name: /ver o caso/i })
      .first()
      .click();
    await expect(page).toHaveURL(/[?&]case=PROFILE/, { timeout: 15_000 });
    await expect(caseView(page)).toContainText(details);
  });

  /**
   * Two moderators on a stale queue could overwrite each other's decision.
   * The decision names the status each report was seen in, and the database
   * refuses when one has moved on.
   */
  test("a decision on a case somebody else decided says so", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("stale");
    accounts.push(offender);
    const details = `stale ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    const view = await openCase(page, offender.username);
    // The case as read before anybody else touched it: its report, open.
    await expect(view.locator("[data-case-report]")).toHaveCount(1, {
      timeout: 15_000,
    });

    // Somebody else resolves it while this page still shows it open.
    await fixtureQuery(
      moderator,
      "update public.reports set status='RESOLVED' where reporter_id=$1 and details=$2",
      [moderator.id, details],
    );

    await view.getByRole("button", { name: /^descartar$/i }).click();
    // Said at the foot of the window, which outlives the refresh that takes
    // the case away and is in view wherever it was.
    const alert = page.locator("main[data-moderation]").getByRole("alert");
    await expect(alert).toContainText(/outra pessoa já decidiu/i, {
      timeout: 15_000,
    });
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
    await expect(alert).toContainText(/outra pessoa já decidiu/i);
    await expect(alert).toBeInViewport();
    // Focus goes to the queue (the next case, or the list), not the page.
    await expect
      .poll(() => page.evaluate(() => document.activeElement?.tagName))
      .not.toBe("BODY");
  });

  test("a closed case can be reopened for eight seconds", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("undo");
    accounts.push(offender);
    const details = `undo ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await dismissCookies(page);
    const view = await openCase(page, offender.username);
    await view.getByRole("button", { name: /^descartar$/i }).click();
    // The undo is a request of its own: leaving the page before it answers
    // cancels it, and the case stayed dismissed on a loaded machine. Waited
    // for once the button is there (the dismissal's own answer comes
    // first), and told apart by the status it sends the case back to.
    const undo = page.getByRole("button", { name: /^desfazer$/i });
    await undo.waitFor();
    const undone = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/moderation") &&
        response.request().method() !== "GET" &&
        (response.request().postData() ?? "").includes('"status":"REVIEWING"'),
    );
    await undo.click();
    expect((await undone).ok()).toBe(true);

    await page.goto(
      `/pt-BR/moderation?status=REVIEWING&find=${offender.username}`,
    );
    await expect(caseRow(page, offender.username)).toBeVisible({
      timeout: 15_000,
    });
  });

  test("the keyboard works the queue", async ({ page, context }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("keys");
    accounts.push(offender);
    const details = `keys ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await expect(caseRow(page, offender.username)).toBeVisible();
    // The server draws the list before the key handlers exist; a "?" pressed
    // then did nothing. The console says when they are in.
    await expect(
      page.locator('main[data-moderation][data-hydrated="true"]'),
    ).toHaveCount(1);
    await page.keyboard.press("?");
    await expect(
      page.getByRole("dialog", { name: /atalhos do teclado/i }),
    ).toBeVisible();
    await page.keyboard.press("Escape");

    // The only case on the list is the first: j marks it (and opens it
    // beside the list), Enter opens it over the list on a phone.
    await page.keyboard.press("j");
    await expect(
      page.locator("[data-case-key] [data-case-row]").first(),
    ).toBeFocused();
    if (!wide(page)) await page.keyboard.press("Enter");
    await expect(caseView(page)).toContainText(details);
    await page.keyboard.press("r");
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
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
    // The page opened on the audit log, so the queue is read now.
    await expect(page.locator("[data-queue-toolbar]")).toBeVisible({
      timeout: 15_000,
    });
    const reason = page.getByRole("combobox", { name: /^motivo/i });
    // On a phone the filters wait in their sheet, behind one button.
    if (!(await reason.isVisible()))
      await page.getByRole("button", { name: /^filtros/i }).click();
    await reason.click();
    await page.getByRole("option", { name: "Spam" }).click();
    await expect(page).toHaveURL(/reason=SPAM/);
  });

  /**
   * Deciding one case used to throw away everything else on the page: the
   * console was keyed on its data, so every refresh remounted it.
   */
  test("deciding one case keeps the rest of the page", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("keeps");
    const other = await createAccount("keeps2");
    accounts.push(offender, other);
    await fileReport(moderator, offender, { details: `first ${Date.now()}` });
    await fileReport(moderator, other, { details: `second ${Date.now()}` });

    // Both cases were reported by this moderator, so a search for them lists
    // the two.
    await page.goto(`/pt-BR/moderation?find=${moderator.username}`);
    await dismissCookies(page);

    // A note in progress on the case that is not being decided.
    const kept = await openCase(page, other.username);
    await kept.getByRole("button", { name: /nota interna/i }).click();
    await kept.locator("textarea").fill("halfway through writing this");
    if (!wide(page)) await page.getByRole("button", { name: "Fechar" }).click();

    // And a search in another view: both stay mounted, so leaving one and
    // coming back must not be the same as reloading it.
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
    const decided = await openCase(page, offender.username);
    await decided.getByRole("button", { name: /^descartar$/i }).click();
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
    await refresh;
    await page.waitForTimeout(1200);

    const back = await openCase(page, other.username);
    await back.getByRole("button", { name: /nota interna/i }).click();
    await expect(back.locator("textarea")).toHaveValue(
      "halfway through writing this",
    );
    if (!wide(page)) await page.getByRole("button", { name: "Fechar" }).click();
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
    // The bell's dropdown, a non-modal popover named by its title.
    await expect(
      theirPage.getByRole("dialog", { name: "Notificações" }),
    ).toBeVisible({ timeout: 15_000 });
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
    await page.goto(`/pt-BR/moderation?kind=REVIEW&find=${offender.username}`);
    const view = await openCase(page, offender.username);
    // The whole text, at reading size, and what it is.
    await expect(view).toContainText(marker);
    await expect(view).toContainText("Avaliação");
    await expect(
      view.getByRole("link", { name: /abrir o conteúdo denunciado/i }),
    ).toHaveAttribute("href", new RegExp(`/review/${review.public_id}`));
    await expect(
      view.getByRole("button", { name: /remover avaliação/i }),
    ).toBeVisible();
    // A harassment report is no spoiler question: the mark is offered only
    // where a spoiler was reported (the cases spec below has that one).
    await expect(
      view.getByRole("button", { name: /marcar como spoiler/i }),
    ).toHaveCount(0);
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
   * A comment's actions are rows of its more menu, staff's removal among
   * them: "Moderar" opens the same confirmation, as a dialog, for staff
   * only.
   */
  test("staff takes a comment down from its more menu, and nobody else is offered it", async ({
    page,
    context,
    browser,
  }) => {
    await staffed(context);
    const offender = await createAccount("cmtspam");
    accounts.push(offender);
    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const written = await theirs.request.post("/api/v1/comments", {
      data: {
        on: "profile",
        id: offender.username,
        body: "comentário para moderar",
      },
    });
    expect(written.status(), await written.text()).toBe(201);
    const { public_id } = (await written.json()).data as {
      public_id: string;
    };
    const moreMenu = (where: Page) =>
      where.getByRole("menu").filter({
        has: where.getByRole("menuitem", {
          name: "Copiar link do comentário",
          exact: true,
        }),
      });

    // Its author is not staff: their menu has no "Moderar".
    const theirPage = await theirs.newPage();
    await theirPage.goto(`/pt-BR/u/${offender.username}`);
    await dismissCookies(theirPage);
    await theirPage
      .locator(`article#comment-${public_id}`)
      .filter({ visible: true })
      .getByRole("button", { name: "Mais ações do comentário" })
      .click();
    await expect(
      moreMenu(theirPage).getByRole("menuitem", { name: "Editar" }),
    ).toBeVisible();
    await expect(
      moreMenu(theirPage).getByRole("menuitem", { name: "Moderar" }),
    ).toHaveCount(0);
    await theirPage.keyboard.press("Escape");

    await page.goto(`/pt-BR/u/${offender.username}`);
    await dismissCookies(page);
    const comment = page
      .locator(`article#comment-${public_id}`)
      .filter({ visible: true });
    await expect(comment).toContainText("comentário para moderar");
    // Staff is known once the page asks (`StaffProvider`), so the row may
    // join the open menu a moment after it opens.
    await comment
      .getByRole("button", { name: "Mais ações do comentário" })
      .click();
    const moderate = moreMenu(page).getByRole("menuitem", {
      name: "Moderar",
      exact: true,
    });
    await expect(moderate).toBeVisible({ timeout: 20_000 });
    await moderate.click();
    const dialog = page.locator("[data-staff-remove-dialog]");
    await expect(dialog).toBeVisible();
    await dialog.getByLabel(/motivo/i).fill("spam no mural");
    await dialog.getByRole("button", { name: /^remover$/i }).click();
    await expect(dialog).toBeHidden({ timeout: 20_000 });
    await expect(page.getByText("comentário para moderar")).toHaveCount(0, {
      timeout: 20_000,
    });

    const inbox = await theirs.request.get("/api/v1/notifications");
    const notices = (await inbox.json()).data as { kind: string }[];
    expect(
      notices.some((one) => one.kind === "moderation_comment_removed"),
    ).toBe(true);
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
      // A page still settling (its own refresh after hydration) aborted the
      // next goto with net::ERR_ABORTED on a loaded machine.
      await staffPage.waitForLoadState("networkidle").catch(() => {});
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
    // Where it sits, in words: the wall's handle, not a raw context.
    await expect(row).toContainText(`no perfil de @${offender.username}`);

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
    await page.getByRole("tab", { name: /^todos$/i }).click();
    await expect(page).toHaveURL(/status=ALL/);
    await expect(page).toHaveURL(new RegExp(`q=${offender.username}`));
    await section(page, /^Contas/).click();
    await expect(search).toHaveValue(offender.username);
  });

  test("the console fits a phone, and every control takes a finger", async ({
    browser,
  }) => {
    const moderator = await createAccount("phonemod");
    accounts.push(moderator);
    await promote(moderator);
    const offender = await createAccount("phone");
    accounts.push(offender);
    await fileReport(moderator, offender, {
      details: `phone ${"x".repeat(120)}`,
    });
    // A phone, touch and all: the 40px targets are for a coarse pointer.
    const phone = await browser.newContext({
      viewport: { width: 360, height: 780 },
      hasTouch: true,
      isMobile: true,
    });
    await signIn(phone, moderator);
    const page = await phone.newPage();
    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    // The sizes below are the ones a finger gets.
    expect(
      await page.evaluate(() => window.matchMedia("(pointer: coarse)").matches),
    ).toBe(true);
    const console = page.locator("main[data-moderation]:not([aria-busy])");
    await expect(console).toHaveCount(1);
    await expect(console).toBeVisible();
    const size = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      client: document.documentElement.clientWidth,
    }));
    expect(size.scroll).toBeLessThanOrEqual(size.client + 1);
    // Every action on the case is at least 40px tall under a finger.
    await caseRow(page, offender.username).locator("[data-case-row]").tap();
    const sheet = page.locator("[data-case-sheet]");
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    for (const control of await sheet.getByRole("button").all()) {
      const box = await control.boundingBox();
      if (box) expect(box.height).toBeGreaterThanOrEqual(39);
    }
    await phone.close();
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

  // --- cases ------------------------------------------------------------------

  /**
   * Three people reporting one account were three cards, decided three
   * times. They are one case now, decided at once, and the undo reopens all
   * three.
   */
  test("three reports about one account are one case, decided at once and undone", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("crowd");
    const first = await createAccount("crowd1");
    const second = await createAccount("crowd2");
    accounts.push(offender, first, second);
    const stamp = Date.now().toString(36);
    await fileReport(moderator, offender, { details: `um ${stamp}` });
    await fileReport(first, offender, {
      details: `dois ${stamp}`,
      reason: "SPAM",
    });
    await fileReport(second, offender, { details: `três ${stamp}` });
    const statuses = () =>
      fixtureQuery<{ status: string; n: number }>(
        offender,
        "select status::text as status, count(*)::int as n from public.reports where target_profile_id=$1 group by status",
        [offender.id],
      );

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await dismissCookies(page);
    const row = caseRow(page, offender.username);
    await expect(row).toHaveCount(1);
    await expect(row).toContainText("3 denúncias");
    const view = await openCase(page, offender.username);
    await expect(view.locator("[data-case-report]")).toHaveCount(3);
    for (const words of [`um ${stamp}`, `dois ${stamp}`, `três ${stamp}`])
      await expect(view).toContainText(words);
    // Its reasons, worst first, and how many named each.
    await expect(view).toContainText("Assédio");
    await expect(view).toContainText("Spam");

    await view.getByRole("button", { name: /^resolver$/i }).click();
    await expect(row).toBeHidden({ timeout: 15_000 });
    await expect.poll(statuses).toEqual([{ status: "RESOLVED", n: 3 }]);

    // One undo reopens the three, under review with this moderator.
    await page.getByRole("button", { name: /^desfazer$/i }).click();
    await expect.poll(statuses).toEqual([{ status: "REVIEWING", n: 3 }]);
    await page.goto(`/pt-BR/moderation?mine=1&find=${offender.username}`);
    await expect(caseRow(page, offender.username)).toHaveCount(1);
  });

  /**
   * A warning from a case used to leave its reports open, with no report on
   * the audit line. It resolves them in the same transaction now.
   */
  test("a warning from a case resolves the case with it", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("warncase");
    const other = await createAccount("warncas2");
    accounts.push(offender, other);
    await fileReport(moderator, offender, { details: `aviso ${Date.now()}` });
    await fileReport(other, offender, { details: `aviso dois ${Date.now()}` });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    const view = await openCase(page, offender.username);
    await view.getByRole("button", { name: /^avisar$/i }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    // It says the case's reports go with it.
    await expect(dialog).toContainText(/as 2 denúncias abertas do caso/i);
    await dialog.locator("textarea").fill("assédio, primeiro aviso");
    await dialog.getByRole("button", { name: /confirmar/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
    await expect
      .poll(() =>
        fixtureQuery<{ n: number }>(
          offender,
          "select count(*)::int as n from public.reports where target_profile_id=$1 and status='RESOLVED'",
          [offender.id],
        ),
      )
      .toEqual([{ n: 2 }]);
    // The audit line of the warning leads to its case.
    await page.goto(
      `/pt-BR/moderation?view=audit&who=${offender.username}&action=USER_WARNED`,
    );
    await expect(
      page.getByRole("button", { name: /ver o caso/i }).first(),
    ).toBeVisible();
  });

  test("cases are decided in bulk, every report of each", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const one = await createAccount("bulk1");
    const two = await createAccount("bulk2");
    accounts.push(one, two);
    await fileReport(moderator, one, { details: `lote ${Date.now()}` });
    await fileReport(moderator, two, { details: `lote ${Date.now()}` });

    // Both were reported by this moderator: a search for the reporter lists
    // exactly the two.
    await page.goto(`/pt-BR/moderation?find=${moderator.username}`);
    await dismissCookies(page);
    await expect(page.locator("[data-case-key]:visible")).toHaveCount(2);
    await page
      .getByRole("checkbox", { name: /selecionar os casos desta página/i })
      .click();
    const bar = page.getByRole("region", { name: "Decisão em lote" });
    await expect(bar).toBeVisible();
    await expect(bar).toContainText("2 casos · 2 denúncias");
    await bar.getByRole("button", { name: /^resolver$/i }).click();
    await expect(page.locator("[data-case-key]:visible")).toHaveCount(0, {
      timeout: 15_000,
    });
    await expect
      .poll(() =>
        fixtureQuery<{ n: number }>(
          moderator,
          "select count(*)::int as n from public.reports where reporter_id=$1 and status='RESOLVED'",
          [moderator.id],
        ),
      )
      .toEqual([{ n: 2 }]);
  });

  test("on a phone a case opens over the list and closes back to it", async ({
    browser,
  }) => {
    const moderator = await createAccount("sheetmod");
    accounts.push(moderator);
    await promote(moderator);
    const offender = await createAccount("sheet");
    accounts.push(offender);
    const details = `sheet ${Date.now().toString(36)}`;
    await fileReport(moderator, offender, { details });
    const phone = await browser.newContext({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
    });
    await signIn(phone, moderator);
    const page = await phone.newPage();
    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    await dismissCookies(page);
    const scrolled = await page.evaluate(() => window.scrollY);

    await caseRow(page, offender.username).locator("[data-case-row]").tap();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible({ timeout: 15_000 });
    await expect(sheet).toContainText(details);
    await expect(page).toHaveURL(/[?&]case=PROFILE/);
    // It closes with its X; there is no "Voltar" anywhere in it.
    await expect(sheet.getByRole("button", { name: /voltar/i })).toHaveCount(0);
    await sheet.getByRole("button", { name: "Fechar" }).tap();
    await expect(sheet).toBeHidden();
    await expect(page).not.toHaveURL(/[?&]case=/);
    // Back on the list where it was, on the row it was opened from.
    expect(await page.evaluate(() => window.scrollY)).toBe(scrolled);
    await expect(
      caseRow(page, offender.username).locator("[data-case-row]"),
    ).toBeFocused();
    await phone.close();
  });

  test("the overview counts the open cases the database holds", async ({
    page,
    context,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("count");
    accounts.push(offender);
    await fileReport(moderator, offender, { details: `conta ${Date.now()}` });
    // Every open report, grouped by the database's own case rule
    // (private.moderation_case_key), counted once per case.
    const openCases = async () =>
      (
        await fixtureQuery<{ n: number }>(
          moderator,
          `select count(distinct case
              when coalesce(content_type::text, 'PROFILE') <> 'PROFILE' and content_id is not null
                then content_type::text || ':' || content_id
              when target_profile_id is not null then 'PROFILE:' || target_profile_id
              else 'REPORT:' || id end)::int as n
             from public.reports
            where status in ('OPEN', 'REVIEWING') and $1::uuid is not null`,
          [moderator.id],
        )
      )[0].n;
    // Other specs may file or decide reports meanwhile: read, load, compare,
    // and read again until the two agree.
    await expect(async () => {
      const expected = await openCases();
      await page.goto("/pt-BR/moderation");
      const shown = await page
        .locator('[data-metric="open"] dd > span')
        .first()
        .innerText();
      expect(Number(shown.replace(/\D/g, ""))).toBe(expected);
    }).toPass({ timeout: 30_000 });
    // The tab carries the same number.
    const tab = await page.getByRole("tab", { name: /^abertos/i }).innerText();
    expect(Number(tab.replace(/\D/g, ""))).toBeGreaterThan(0);
  });

  test("a spoiler mark is offered where a spoiler was reported", async ({
    page,
    context,
    browser,
  }) => {
    const moderator = await staffed(context);
    const offender = await createAccount("spoil");
    accounts.push(offender);
    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const made = await theirs.request.post("/api/v1/reviews", {
      data: {
        igdb_id: 1074,
        game_slug: "super-mario-bros",
        content: "o final é que a princesa estava em outro castelo",
        rating: 80,
        rating_mode: "score_100",
        visibility: "PUBLIC",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    await theirs.close();
    const [review] = await fixtureQuery<{ id: string }>(
      offender,
      "select id from public.reviews where profile_id=$1",
      [offender.id],
    );
    await fileReport(moderator, offender, {
      reason: "SPOILER",
      details: "conta o final",
      contentType: "REVIEW",
      contentId: review.id,
    });

    await page.goto(`/pt-BR/moderation?find=${offender.username}`);
    const view = await openCase(page, offender.username);
    await expect(
      view.getByRole("button", { name: /marcar como spoiler/i }),
    ).toBeVisible();
    await view.getByRole("button", { name: /marcar como spoiler/i }).click();
    const dialog = page.locator("[data-moderation-dialog]");
    // The confirmation shows what is being marked and why it was reported.
    await expect(dialog).toContainText("outro castelo");
    await expect(dialog).toContainText("Spoiler sem aviso");
    await dialog.getByRole("button", { name: /^marcar$/i }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
  });

  /**
   * A bio, a list's description and a shot's caption are quoted as their
   * pages draw them (phase 3 of docs/architecture/rich-text.md): a moderator
   * read `**` where the reader saw bold. A moderator's own note stays as it
   * was typed.
   */
  test("a reported bio, list and shot are quoted as their pages draw them", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(120_000);
    const moderator = await staffed(context);
    const offender = await createAccount("quoted");
    accounts.push(offender);
    await fixtureQuery(
      offender,
      "update public.profiles set bio=$2 where id=$1",
      [offender.id, "Gosto de **RPG** e de _luta_"],
    );
    await fileReport(moderator, offender, { details: "bio" });

    const theirs = await browser.newContext();
    await signIn(theirs, offender);
    const made = await theirs.request.post("/api/v1/lists", {
      data: {
        name: "Lista citada",
        description: "Os **melhores** do ano",
        visibility: "PUBLIC",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data as { id: string };
    await theirs.close();
    await fileReport(moderator, offender, {
      details: "lista",
      contentType: "LIST",
      contentId: list.id,
    });
    const shot = await giveScreenshot(offender, {
      game: 1,
      description: "Olha esse _chefe_ aqui",
    });
    await fileReport(moderator, offender, {
      details: "shot",
      contentType: "SCREENSHOT",
      contentId: shot.id,
    });

    const quoted = [
      { kind: "PROFILE", tag: "strong", words: "RPG", raw: "**RPG**" },
      { kind: "LIST", tag: "strong", words: "melhores", raw: "**melhores**" },
      { kind: "SCREENSHOT", tag: "em", words: "chefe", raw: "_chefe_" },
    ];
    for (const { kind, tag, words, raw } of quoted) {
      await page.goto(
        `/pt-BR/moderation?kind=${kind}&find=${offender.username}`,
      );
      const view = await openCase(page, offender.username);
      await expect(
        view.locator(`blockquote [data-rich-text] ${tag}`, { hasText: words }),
        kind,
      ).toBeVisible({ timeout: 15_000 });
      await expect(view.locator("blockquote"), kind).not.toContainText(raw);
    }

    // The removal's confirmation quotes the shot the same way.
    await caseView(page)
      .getByRole("button", { name: /^remover shot$/i })
      .click();
    const dialog = page.locator("[data-moderation-dialog]");
    await expect(
      dialog.locator("blockquote [data-rich-text] em", { hasText: "chefe" }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();

    // And so does the account's content.
    await page.goto(`/pt-BR/moderation?view=accounts&q=${offender.username}`);
    const card = page.locator("[data-account-card]").first();
    await expect(card).toBeVisible({ timeout: 15_000 });
    await card.getByRole("button", { name: /conteúdo/i }).click();
    const row = card
      .locator("[data-written-row]")
      .filter({ hasText: "Olha esse" });
    await expect(
      row.locator("[data-rich-text] em", { hasText: "chefe" }),
    ).toBeVisible({ timeout: 15_000 });

    // A moderator's note is text for another moderator: as typed.
    await page.goto(`/pt-BR/moderation?kind=PROFILE&find=${offender.username}`);
    const profile = await openCase(page, offender.username);
    await profile.getByRole("button", { name: /nota interna/i }).click();
    await profile.locator("textarea").fill("**nota** interna");
    await profile.getByRole("button", { name: /^resolver$/i }).click();
    await expect(caseRow(page, offender.username)).toBeHidden({
      timeout: 15_000,
    });
    await page.goto(
      `/pt-BR/moderation?status=RESOLVED&kind=PROFILE&find=${offender.username}`,
    );
    const decided = await openCase(page, offender.username);
    await expect(decided).toContainText("**nota** interna");
  });
});
