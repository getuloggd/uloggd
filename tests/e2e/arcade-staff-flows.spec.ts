import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { randomBytes } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import {
  ARCADE_BROWSER_ARGS,
  FIXTURE_LISTING,
  FIXTURE_ORIGIN,
  SITE,
  acceptNoticeAfter,
  creditWait,
  createModerator,
  createPublisher,
  dismissCookies,
  fixtureApp,
  frameUncovered,
  newScenario,
  setBehaviour,
  signInVerified,
  testRelease,
  withLiveLock,
  type ArcadeApp,
} from "./fixtures/arcade";

/**
 * Arcade as staff and developers go through it (arcade.md 12, the staff
 * flow specs): the publisher's path in the portal; a named reviewer on a
 * passkey session who claims a release, plays it as the review persona and
 * approves it once three minutes are credited, while the same reviewer on a
 * session signed in with a code alone is refused and told how to sign in
 * with a passkey; and a report from the player bar arriving in the console
 * as an Arcade case, with where it was made.
 *
 * The persona's three minutes run on a test clock: the play is dated back on
 * the server, whose clock credits it, and the console's own clock jumps to
 * its next read, so the spec never waits the three minutes out.
 *
 * Run it one project at a time, as the local test stack does. On a fresh
 * database the reviewer test also makes the fixture game live, the way the
 * player flows do (the same store page and the same live path), so the two
 * specs build the same state whichever runs first. Both do it under the same
 * lock in the test database, so whichever comes second, in another project
 * or another spec, waits and then finds the game live.
 */

test.use({ launchOptions: { args: ARCADE_BROWSER_ARGS } });

const LANG = "pt-BR";
/** The live release's own path on the developer's origin, shared with the player flows. */
const LIVE_SCENARIO = "flows-live";
/** Host dialogs ignore their action for the first second (arcade.md 4.6). */
const ARMING_MS = 1_200;

async function v1<T>(
  context: BrowserContext,
  method: "GET" | "POST" | "PUT",
  path: string,
  data?: unknown,
): Promise<T> {
  const response = await context.request.fetch(`${SITE}/api/v1${path}`, {
    method,
    ...(data === undefined ? {} : { data }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok())
    throw new Error(
      `${method} ${path} was refused: ${response.status()} ${JSON.stringify(payload)}`,
    );
  return payload?.data as T;
}

async function moderate<T>(
  context: BrowserContext,
  body: Record<string, unknown>,
): Promise<T> {
  const response = await context.request.post(`${SITE}/api/moderation`, {
    data: body,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok())
    throw new Error(
      `${String(body.do)} was refused: ${response.status()} ${JSON.stringify(payload)}`,
    );
  return payload?.data as T;
}

async function listed(page: Page, app: ArcadeApp) {
  return (
    await page.request.get(`${SITE}/api/v1/arcade/apps/${app.slug}`)
  ).ok();
}

/** The open review, wherever the width puts it: the pane, or the sheet. */
const reviewOf = (page: Page, releaseId: string) =>
  page.locator(`[data-arcade-item="release:${releaseId}"]`);

test.describe("arcade staff flows", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  let app: ArcadeApp;

  test.beforeAll(async () => {
    test.setTimeout(4 * 60_000);
    app = await fixtureApp("developer");
  });

  test.beforeEach(async ({ page }, testInfo) => {
    if (testInfo.project.name.startsWith("mobile"))
      await page.setViewportSize({ width: 375, height: 760 });
  });

  test("the publisher's path in the portal", async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(4 * 60_000);
    const accounts: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    try {
      const publisher = await createPublisher("arcpub");
      accounts.push(publisher);
      const [{ id: appId }] = await fixtureQuery<{ id: string }>(
        publisher,
        "insert into public.developer_apps(profile_id,name,description) values($1,$2,$3) returning id",
        [publisher.id, "Gato Espacial", "E2E Arcade portal"],
      );
      await signInVerified(context, publisher);
      const base = `/${LANG}/developers/applications/${appId}/arcade`;

      // Every requirement holds but the terms, which enabling accepts.
      await page.goto(base);
      await dismissCookies(page);
      await expect(
        page.getByRole("heading", { name: "Requisitos" }),
      ).toBeVisible();
      for (const key of [
        "allowlisted",
        "two_factor",
        "mfa_session",
        "email",
        "age",
        "adult",
        "banned",
      ])
        await expect(page.locator(`[data-criterion="${key}"]`)).toHaveAttribute(
          "data-ok",
          "true",
        );

      // An address and the developer terms, then Arcade is on.
      const slug = `e2e-pub-${randomBytes(3).toString("hex")}`;
      const enable = page.getByRole("button", { name: "Ativar o Arcade" });
      await page.getByLabel("Endereço na loja").fill(slug);
      await expect(enable).toBeDisabled();
      await expect(
        page.getByRole("link", {
          name: /Termos do Arcade para desenvolvedores/,
        }),
      ).toHaveAttribute("href", `/${LANG}/legal/arcade-developer-terms`);
      await page.getByRole("checkbox").click();
      await enable.click();
      await expect(page.locator("[data-arcade-status]")).toHaveAttribute(
        "data-arcade-status",
        "draft",
      );
      await expect(page.getByText(`uloggd.com/arcade/${slug}`)).toBeVisible();

      // The store page: a draft, saved, then sent for review, with nothing
      // approved beside it yet.
      await page
        .getByRole("navigation", { name: "Aplicativo" })
        .getByRole("link", { name: "Página da loja" })
        .click();
      await expect(page).toHaveURL(new RegExp(`${base}/listing$`));
      await page.getByLabel("Nome", { exact: true }).fill("Gato Espacial");
      await page
        .getByLabel("Frase de apresentação")
        .fill("Um gato que pilota uma nave");
      await page
        .getByLabel("Português", { exact: true })
        .fill("Desvie dos asteroides e salve a frota.\nTrês fases.");
      await page
        .getByLabel("Responsável (pessoa ou empresa)")
        .fill("Estúdio Gato");
      await page
        .getByLabel("Contato de privacidade")
        .fill("privacidade@gato-espacial.dev");
      await page
        .getByLabel("Política de privacidade")
        .fill("https://gato-espacial.dev/privacidade");
      await page
        .getByLabel("Suporte", { exact: true })
        .fill("https://gato-espacial.dev/suporte");
      await page.getByRole("button", { name: "Salvar rascunho" }).click();
      await expect(page.getByText("Rascunho salvo.")).toBeVisible();
      await expect(
        page.getByText("Nada aprovado ainda.", { exact: false }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Enviar para revisão" }).click();
      await expect(
        page.getByText("Enviada para revisão.", { exact: false }),
      ).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "Em revisão" }),
      ).toBeVisible();

      // A release whose URL the rules refuse says so in the reader's words.
      await page
        .getByRole("navigation", { name: "Aplicativo" })
        .getByRole("link", { name: "Lançamentos" })
        .click();
      await page.getByRole("button", { name: "Novo lançamento" }).click();
      await page.getByLabel("URL de entrada").fill("https://localhost/jogo/");
      await page.getByRole("button", { name: "Criar rascunho" }).click();
      // The page's own line, not the router's announcer, which is an alert too.
      await expect(
        page.getByText("Esta URL não segue as regras", { exact: false }),
      ).toBeVisible();
      await page.getByRole("button", { name: "Cancelar" }).click();

      // Removing from Arcade asks for the address, then the game is gone.
      await page
        .getByRole("navigation", { name: "Aplicativo" })
        .getByRole("link", { name: "Visão geral" })
        .last()
        .click();
      await page.getByRole("button", { name: "Remover do Arcade" }).click();
      const remove = page.getByRole("dialog");
      await remove.getByLabel("Endereço do jogo").fill(slug);
      await remove.getByRole("button", { name: "Remover para sempre" }).click();
      await expect(page.locator("[data-arcade-status]")).toHaveAttribute(
        "data-arcade-status",
        "removed",
      );

      // The fixture's owner, on the origin their app holds: a release made
      // in the portal, checked, offered to test, sent and withdrawn.
      const owner = await browser.newContext({ baseURL: SITE });
      contexts.push(owner);
      await signInVerified(owner, app.owner);
      // Testing needs a saved store page, which the fixture app has had
      // since it was made (fixtures/arcade.ts).
      const ownerPage = await owner.newPage();
      const scenario = await newScenario("normal");
      await ownerPage.goto(
        `/${LANG}/developers/applications/${app.id}/arcade/releases`,
      );
      await dismissCookies(ownerPage);
      await ownerPage.getByRole("button", { name: "Novo lançamento" }).click();
      // The newest draft opens with its own form and the same labels, and
      // the fixture app always has drafts, so the fields are the new form's.
      const newForm = ownerPage.getByRole("form", {
        name: "Novo lançamento",
        exact: true,
      });
      await newForm.getByLabel("URL de entrada").fill(scenario.entryUrl);
      await newForm
        .getByRole("checkbox", { name: /Saber quem você é neste jogo/ })
        .click();
      await newForm
        .getByLabel("URL de eventos de dados")
        .fill(`${FIXTURE_ORIGIN}/uloggd-events`);
      await newForm
        .getByLabel("Notas para a revisão")
        .fill("Um jogo de teste: identify para o placar.");
      await newForm.getByRole("button", { name: "Criar rascunho" }).click();
      const release = ownerPage
        .locator("[data-release]")
        .filter({ hasText: scenario.id });
      await expect(release).toHaveAttribute("data-release-status", "draft");
      await release.locator("[data-arcade-check]").click();
      await expect(release.locator("[data-check]")).toContainText("Passou", {
        timeout: 30_000,
      });
      const testLink = release.locator("[data-arcade-test]");
      await expect(testLink).toHaveAttribute(
        "href",
        new RegExp(
          `/${LANG}/developers/applications/${app.id}/arcade/test/[0-9a-f-]{36}$`,
        ),
      );
      await release.locator("[data-arcade-submit]").click();
      await expect(release).toHaveAttribute(
        "data-release-status",
        "submitted",
        {
          timeout: 30_000,
        },
      );
      await release.getByRole("button", { name: "Retirar" }).click();
      await expect(release).toHaveAttribute("data-release-status", "withdrawn");
    } finally {
      for (const one of contexts) await one.close();
      for (const account of accounts) await destroyAccount(account);
    }
  });

  test("a reviewer on a passkey session approves after three minutes of persona play; a code-only session is refused", async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(5 * 60_000);
    const staff: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    const open = async () => {
      const one = await browser.newContext({ baseURL: SITE });
      contexts.push(one);
      return one;
    };
    // A release to review, submitted by the owner. On a fresh database it
    // is the shared live path, with the store page beside it, so the game
    // can go live afterwards as the player flows make it; otherwise a path
    // of its own, which never goes live.
    const reviewRelease = async (fresh: boolean) => {
      const owner = await open();
      await signInVerified(owner, app.owner);
      let listingId: string | null = null;
      if (fresh) {
        await v1(
          owner,
          "PUT",
          `/account/apps/${app.id}/arcade/listing`,
          FIXTURE_LISTING,
        );
        listingId = (
          await v1<{ listing: { id: string } }>(
            owner,
            "POST",
            `/account/apps/${app.id}/arcade/listing/submit`,
          )
        ).listing.id;
        await setBehaviour(LIVE_SCENARIO, "normal");
      }
      const scenario = fresh
        ? {
            id: LIVE_SCENARIO,
            entryUrl: `${FIXTURE_ORIGIN}/s/${LIVE_SCENARIO}/`,
          }
        : await newScenario("normal");
      const release = await testRelease(app, {
        id: scenario.id,
        entryUrl: scenario.entryUrl,
      });
      await v1(
        owner,
        "POST",
        `/account/apps/${app.id}/arcade/releases/${release.id}/submit`,
      );

      // A named reviewer, put on the list by an admin on a passkey session.
      const reviewer = await createModerator();
      staff.push(reviewer);
      const admin = await createAccount("arcadmin");
      staff.push(admin);
      await makeStaff(admin, "ADMIN");
      const adminContext = await open();
      await signInVerified(adminContext, admin, { passkey: true });
      await moderate(adminContext, {
        do: "arcade_access",
        kind: "reviewer",
        profile_id: reviewer.id,
        allowed: true,
        note: "E2E staff flows",
      });
      const address = `/${LANG}/moderation?view=arcade&item=release:${release.id}`;

      // The same reviewer on a session signed in with a code alone: the
      // claim is refused, and the console says how to sign in with a passkey.
      const codeOnly = await open();
      await signInVerified(codeOnly, reviewer);
      const codePage = await codeOnly.newPage();
      await codePage.goto(address);
      await dismissCookies(codePage);
      const refused = reviewOf(codePage, release.id);
      await refused.locator("[data-arcade-claim]").click();
      await expect(refused).toContainText(
        "Esta ação exige uma sessão iniciada com passkey",
      );
      await expect(
        refused.locator('[data-sign-in-again="passkey"]'),
      ).toBeVisible();
      await codePage.close();

      // On a passkey session: the claim, with a persona, and the way into
      // the review page, which is a full load of its own document.
      await signInVerified(context, reviewer, { passkey: true });
      await page.goto(address);
      await dismissCookies(page);
      let review = reviewOf(page, release.id);
      await review.locator("[data-arcade-claim]").click();
      // The review page, by its path: the query after it names this review,
      // for the way back to the console.
      const reviewPath = `/${LANG}/moderation/arcade/play/${release.id}`;
      const play = review.locator("[data-arcade-play-review]");
      await expect(play).toHaveAttribute(
        "href",
        new RegExp(`^${reviewPath}(\\?|$)`),
      );
      await expect(review.locator("[data-arcade-approve]")).toBeDisabled();
      await expect(review.locator("[data-arcade-played]")).toContainText(
        "Faltam",
      );
      // The click leaves the play intent: the review page mounts the game by
      // itself, after the notice when the launch asks for it.
      await acceptNoticeAfter(page, async () => {
        await play.click();
        await expect(page).toHaveURL((url) => url.pathname === reviewPath);
      });
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);

      // The test clock. The server credits persona play against its own
      // clock, so the play is dated four minutes back there; the console's
      // clock then jumps past its next read instead of waiting for it.
      await page.clock.install();
      await page.goto(address);
      review = reviewOf(page, release.id);
      await expect(review.locator("[data-arcade-played]")).toBeVisible();
      await fixtureQuery(
        reviewer,
        `update public.arcade_plays
            set started_at = now() - interval '4 minutes',
                last_seen_at = now(),
                active_seconds = greatest(active_seconds, 200)
          where profile_id = $1 and release_id = $2 and role = 'reviewer'`,
        [reviewer.id, release.id],
      );
      await page.clock.fastForward("00:20");
      await expect(review.locator("[data-arcade-played]")).toContainText(
        "já dá para aprovar",
        { timeout: 15_000 },
      );

      // The checklist, then Aprovar: a fresh check first, and the decision.
      const approve = review.locator("[data-arcade-approve]");
      await expect(approve).toBeDisabled();
      for (const box of await review.getByRole("checkbox").all())
        await box.click();
      await expect(approve).toBeEnabled();
      await approve.click();
      await expect(review).toBeHidden({ timeout: 30_000 });
      const [decided] = await fixtureQuery<{ status: string }>(
        app.owner,
        `select r.status::text as status
           from public.arcade_releases r
           join public.arcade_apps a on a.id = r.app_id
          where a.profile_id = $1 and r.id = $2`,
        [app.owner.id, release.id],
      );
      expect(decided.status).toBe("approved");

      // On a fresh database: the store page approved too, and the release
      // made live by its owner, as the player flows expect to find it.
      if (fresh && listingId) {
        const reviewContext = await open();
        await signInVerified(reviewContext, reviewer, { passkey: true });
        await moderate(reviewContext, {
          do: "arcade_claim",
          item_kind: "listing",
          target: listingId,
        });
        await moderate(reviewContext, {
          do: "arcade_decide_listing",
          listing_id: listingId,
          decision: "approved",
          reasons: [],
          note_to_developer: null,
          staff_note: null,
        });
        await v1(
          owner,
          "POST",
          `/account/apps/${app.id}/arcade/releases/${release.id}/live`,
        );
        expect(await listed(page, app)).toBe(true);
      }
    };
    try {
      // Making it live takes the lock the player flows take for the same
      // thing; whoever waited for it looks again, and usually finds it live.
      // The wait, another worker making it live (the player flows take about
      // four minutes), is not this test's time: its budget is given back.
      if (await listed(page, app)) await reviewRelease(false);
      else
        await withLiveLock(async (waited) => {
          creditWait(waited);
          await reviewRelease(!(await listed(page, app)));
        });
    } finally {
      for (const one of contexts) await one.close();
      for (const account of staff) await destroyAccount(account);
    }
  });

  test("a report from the player bar becomes an Arcade case, with where it was made", async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(3 * 60_000);
    test.skip(
      !(await listed(page, app)),
      "the fixture game is not live; the reviewer test makes it live on a fresh database",
    );
    const accounts: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    try {
      const player = await createAccount("arcrep");
      accounts.push(player);
      const moderator = await createModerator();
      accounts.push(moderator);
      // A player plays the game and reports it from the bar.
      await signIn(context, player);
      await page.goto(`/${LANG}/arcade/${app.slug}`);
      await dismissCookies(page);
      await acceptNoticeAfter(page, () =>
        page.locator("[data-arcade-play]").click(),
      );
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);
      await page
        .locator("[data-arcade-bar]")
        .getByRole("button", { name: "Denunciar" })
        .click();
      // The Arcade report dialog's own mark, on the bar as on the store page.
      const dialog = page.locator("[data-arcade-report-dialog]");
      await dialog.getByRole("combobox").click();
      await page.getByRole("option", { name: "Golpe ou phishing" }).click();
      await dialog
        .getByLabel(/^Detalhes/)
        .fill("O jogo pediu a senha da minha conta.");
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: "Enviar denúncia" }).click();
      await expect(dialog).toContainText("Denúncia enviada");

      // Staff find it as an Arcade case: the game as evidence, the reason,
      // and the play the report was made from.
      const staff = await browser.newContext({ baseURL: SITE });
      contexts.push(staff);
      await signIn(staff, moderator);
      const consolePage = await staff.newPage();
      if (test.info().project.name.startsWith("mobile"))
        await consolePage.setViewportSize({ width: 375, height: 760 });
      await consolePage.goto(
        `/${LANG}/moderation?kind=ARCADE_APP&case=ARCADE_APP:${app.id}`,
      );
      await dismissCookies(consolePage);
      const opened = consolePage.locator(
        `[data-case-detail="ARCADE_APP:${app.id}"]`,
      );
      await expect(opened).toBeVisible({ timeout: 20_000 });
      await expect(opened).toContainText("Jogo do Arcade");
      await expect(opened).toContainText("Golpe ou phishing");
      const evidence = opened.locator("[data-arcade-evidence]");
      await expect(evidence).toContainText(`arcade/${app.slug}`);
      await expect(evidence).toContainText("Onde a denúncia foi feita");
      await expect(evidence).toContainText("Durante uma partida");
      await expect(
        opened.getByRole("link", { name: "Ver no Arcade" }),
      ).toHaveAttribute(
        "href",
        `/${LANG}/moderation?view=arcade&arcade=published&app=${app.id}`,
      );
    } finally {
      for (const one of contexts) await one.close();
      for (const account of accounts) await destroyAccount(account);
    }
  });
});
