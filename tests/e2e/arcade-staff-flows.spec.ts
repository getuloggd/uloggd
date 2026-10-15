import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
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
  withArcadeSettings,
  withLiveLock,
  type ArcadeApp,
} from "./fixtures/arcade";

/**
 * Arcade as staff and developers go through it (arcade.md 12, the staff
 * flow specs): the publisher's path in the portal; a named reviewer on a
 * passkey session who claims a release, plays it as the review persona and
 * approves it once three minutes are credited, while the same reviewer on a
 * session signed in with a code alone is refused and told how to sign in
 * with a passkey; a report from the player bar arriving in the console as
 * an Arcade case, with where it was made; and the re-review queue saying why
 * each re-review waits, how the quarter is covered, and that whoever
 * approved a live release leaves its re-review to a colleague. And Acesso
 * (2b): open publishing locked until the terms counsel approved are
 * published, a switch that needs a passkey to go on and none to go off, the
 * report hold caps, publisher blocks, a whole domain on the host denylist
 * and an ASN on the network denylist.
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

/** The Monday of this ISO week, as the weekly draw records its week. */
function thisWeek() {
  const now = new Date();
  return new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() - ((now.getUTCDay() + 6) % 7),
    ),
  )
    .toISOString()
    .slice(0, 10);
}

type SeededGame = { appId: string; releaseId: string };

/**
 * A live game of `owner`'s with a re-review waiting since `requestedAt`,
 * written straight into the test database, since no route can date an
 * approval back: an approved store page, and a release approved
 * `approvedDaysAgo` days ago and live on a loopback origin of its own that
 * nothing serves and no test opens. `removeSeededGames` deletes them.
 */
async function seedRereviewGame(
  owner: TestAccount,
  name: string,
  approvedDaysAgo: number,
  requestedAt: string,
): Promise<SeededGame> {
  const run = randomBytes(3).toString("hex");
  const appId = randomUUID();
  const listingId = randomUUID();
  const releaseId = randomUUID();
  const origin = `http://e2e-rereview-${run}.localhost:3204`;
  const mine =
    "(select a.id from public.arcade_apps a where a.id = $2 and a.profile_id = $1)";
  await fixtureQuery(
    owner,
    "insert into public.arcade_apps(id,profile_id,slug) values($2,$1,$3)",
    [owner.id, appId, `e2e-rereview-${run}`],
  );
  await fixtureQuery(
    owner,
    `insert into public.arcade_listings(id,app_id,number,status,name,tagline,description,tags,age_rating,orientation,platforms,
       privacy_url,terms_url,support_url,controller_name,controller_country,privacy_contact,submitted_at,decided_at)
     values($3,${mine},1,'approved',$4,$5,$6::jsonb,$7::text[],$8,$9,$10::text[],$11,$12,$13,$14,$15,$16,
       now()-make_interval(days => $17::int),now()-make_interval(days => $17::int))`,
    [
      owner.id,
      appId,
      listingId,
      name,
      FIXTURE_LISTING.tagline,
      JSON.stringify(FIXTURE_LISTING.description),
      FIXTURE_LISTING.tags,
      FIXTURE_LISTING.age_rating,
      FIXTURE_LISTING.orientation,
      FIXTURE_LISTING.platforms,
      FIXTURE_LISTING.privacy_url,
      FIXTURE_LISTING.terms_url,
      FIXTURE_LISTING.support_url,
      FIXTURE_LISTING.controller_name,
      FIXTURE_LISTING.controller_country,
      FIXTURE_LISTING.privacy_contact,
      approvedDaysAgo + 1,
    ],
  );
  await fixtureQuery(
    owner,
    `insert into public.arcade_releases(id,app_id,number,status,entry_url,entry_origin,entry_path,platforms,
       submitted_at,decided_at,approved_at,went_live_at)
     values($3,${mine},1,'approved',$4::text||'/',$4,'/',$5::text[],
       now()-make_interval(days => $6::int),now()-make_interval(days => $6::int),
       now()-make_interval(days => $6::int),now()-make_interval(days => $6::int))`,
    [owner.id, appId, releaseId, origin, ["desktop"], approvedDaysAgo],
  );
  // The live release's origin must be the app's for it to be listed.
  await fixtureQuery(
    owner,
    "insert into private.arcade_origins(origin,app_id,profile_id) values($3,$2,$1)",
    [owner.id, appId, origin],
  );
  await fixtureQuery(
    owner,
    `update public.arcade_apps
        set status='listed',listed_at=now()-make_interval(days => $5::int),
            approved_listing_id=$3,live_release_id=$4,
            next_check_at=now()+interval '1 day',rereview_requested_at=$6::timestamptz
      where id=$2 and profile_id=$1`,
    [owner.id, appId, listingId, releaseId, approvedDaysAgo, requestedAt],
  );
  return { appId, releaseId };
}

/** The Acesso tab, where admins change who publishes and what is refused. */
const ACCESS = `/${LANG}/moderation?view=arcade&arcade=access`;

/** The settings the Acesso spec reads back, by column. */
type ReadSetting = "allow_idn" | "report_hold_child_safety_daily_cap";

/** One Arcade setting as the database keeps it. */
async function setting(account: TestAccount, column: ReadSetting) {
  const [row] = await fixtureQuery<{ value: unknown }>(
    account,
    `select ${column} as value from private.arcade_settings where id and $1::uuid is not null`,
    [account.id],
  );
  return row?.value;
}

/** A page of its own for a context, at the phone width on the mobile project. */
async function pageFor(context: BrowserContext) {
  const page = await context.newPage();
  if (test.info().project.name.startsWith("mobile"))
    await page.setViewportSize({ width: 375, height: 760 });
  return page;
}

/** Deletes every game `owner` was seeded, with their origins. */
async function removeSeededGames(owner: TestAccount) {
  await fixtureQuery(
    owner,
    `delete from private.arcade_origins o using public.arcade_apps a
      where o.app_id = a.id and a.profile_id = $1`,
    [owner.id],
  );
  await fixtureQuery(
    owner,
    "delete from public.arcade_apps where profile_id = $1",
    [owner.id],
  );
}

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
      // Open publishing off, the default, held under the settings lock: the
      // overview lists "allowlisted" only while it is off, and a spec that
      // turns it on for its run would take the criterion away mid-test. The
      // lock also keeps the report holds spec, which hides the fixture game,
      // from running while the game's owner sends a release below.
      await withArcadeSettings({ open_publishing: false }, async (waited) => {
        creditWait(waited);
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
          await expect(
            page.locator(`[data-criterion="${key}"]`),
          ).toHaveAttribute("data-ok", "true");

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
        await remove
          .getByRole("button", { name: "Remover para sempre" })
          .click();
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
        await ownerPage
          .getByRole("button", { name: "Novo lançamento" })
          .click();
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
        await expect(release).toHaveAttribute(
          "data-release-status",
          "withdrawn",
        );
      });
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

  test("the re-review queue says where each re-review came from and how the quarter is covered", async ({
    page,
    context,
  }) => {
    test.setTimeout(3 * 60_000);
    const accounts: TestAccount[] = [];
    const seeded: TestAccount[] = [];
    try {
      const owner = await createAccount("arcrrown");
      accounts.push(owner);
      const reviewer = await createModerator();
      accounts.push(reviewer);
      // A second named reviewer: with one, the approver may re-review alone.
      const colleague = await createModerator();
      accounts.push(colleague);
      for (const named of [reviewer, colleague])
        await fixtureQuery(
          named,
          "insert into private.arcade_reviewers(profile_id,note) values($1,'E2E re-review rotation') on conflict do nothing",
          [named.id],
        );

      // Seeded rather than drawn: a game the weekly run sampled, reviewed
      // 80 days ago, and a game the signed-in reviewer approved.
      seeded.push(owner);
      const requestedAt = new Date(Date.now() - 2 * 86_400_000).toISOString();
      const drawn = await seedRereviewGame(
        owner,
        "Rerevisão Sorteada",
        80,
        requestedAt,
      );
      await fixtureQuery(
        owner,
        `insert into public.arcade_app_events(app_id,kind,actor_id,release_id,metadata,at)
         values((select a.id from public.arcade_apps a where a.id = $2 and a.profile_id = $1),
           'rereview_scheduled',null,$3,$4::jsonb,$5::timestamptz)`,
        [
          owner.id,
          drawn.appId,
          drawn.releaseId,
          JSON.stringify({
            source: "sample",
            week: thisWeek(),
            weight: 6.5,
            players_28d: 12,
            hash_changes: 2,
            days_since_review: 78,
          }),
          requestedAt,
        ],
      );
      const approved = await seedRereviewGame(
        owner,
        "Rerevisão Aprovada",
        20,
        requestedAt,
      );
      await fixtureQuery(
        owner,
        `insert into public.arcade_reviews(kind,app_id,release_id,reviewer_id,decision,claimed_at,decided_at)
         values('release',(select a.id from public.arcade_apps a where a.id = $2 and a.profile_id = $1),
           $3,$4,'approved',now()-interval '20 days',now()-interval '20 days')`,
        [owner.id, approved.appId, approved.releaseId, reviewer.id],
      );

      await signInVerified(context, reviewer);
      await page.goto(`/${LANG}/moderation?view=arcade`);
      await dismissCookies(page);
      const queue = page.locator("[data-arcade-queue]");
      await queue
        .getByRole("button", { name: "Re-revisões", exact: true })
        .click();

      // The quarter's coverage above the list: the seeded game is coming
      // due, and both wait.
      const coverage = queue.locator("[data-arcade-coverage]");
      await expect(coverage).toContainText("Cobertura do trimestre");
      const figure = (name: string) =>
        coverage.locator(`[data-coverage-figure="${name}"] dd`);
      await expect(figure("covered")).toHaveText(/^\d+ de \d+$/);
      await expect(figure("overdue")).toHaveText(/^\d+$/);
      expect(
        Number(await figure("coming_due").textContent()),
      ).toBeGreaterThanOrEqual(1);
      expect(
        Number(await figure("waiting").textContent()),
      ).toBeGreaterThanOrEqual(2);
      await expect(coverage.locator("[data-coverage-draw]")).not.toBeEmpty();

      // Each row says why it waits; the approver's says so instead of a claim.
      await expect(
        queue.locator(
          `[data-arcade-row="rereview:${drawn.appId}"] [data-rereview-source="sample"]`,
        ),
      ).toHaveText("Sorteio");
      await expect(
        queue.locator(
          `[data-arcade-row="rereview:${approved.appId}"] [data-approved-by-me]`,
        ),
      ).toHaveText("Você aprovou");

      // The games coming due open their waiting re-review.
      await coverage
        .getByRole("button", { name: /^Ver atrasados e vencendo/ })
        .click();
      const listed = coverage.locator(`[data-coverage-app="${drawn.appId}"]`);
      await expect(listed).toContainText("revisado há 80 dias");
      await listed.click();
      const drawnItem = page.locator(
        `[data-arcade-item="rereview:${drawn.appId}"]`,
      );
      await expect(
        drawnItem.locator('[data-rereview-reason="sample"]'),
      ).toContainText("Sorteada na semana de");
      await expect(drawnItem).toContainText("Re-revisão agendada · sorteio");
      await expect(drawnItem.locator("[data-vpn-hint]")).toBeVisible();

      // Whoever approved the live release leaves its re-review to the
      // colleague: no claim, and the reason why.
      await page.goto(
        `/${LANG}/moderation?view=arcade&item=rereview:${approved.appId}`,
      );
      const approvedItem = page.locator(
        `[data-arcade-item="rereview:${approved.appId}"]`,
      );
      await expect(
        approvedItem.locator('[data-claim-rule="same_reviewer"]'),
      ).toHaveText(
        "Você aprovou este lançamento, então a re-revisão fica com outra pessoa da equipe.",
      );
      await expect(approvedItem.locator("[data-arcade-claim]")).toHaveCount(0);
    } finally {
      for (const owner of seeded) await removeSeededGames(owner);
      for (const account of accounts) await destroyAccount(account);
    }
  });

  test("Acesso: open publishing waits for the approved terms, a switch needs a passkey to go on and not to go off, and the caps save", async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(3 * 60_000);
    const accounts: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    try {
      const admin = await createAccount("arcacc");
      accounts.push(admin);
      await makeStaff(admin, "ADMIN");
      // The settings are one row every spec shares: changed under its lock,
      // and each column this test moves is put back after.
      await withArcadeSettings(
        {
          open_publishing: false,
          open_publishing_min_terms: null,
          allow_idn: false,
          report_hold_child_safety_daily_cap: 5,
        },
        async (waited) => {
          creditWait(waited);
          // A session signed in with a code alone.
          await signInVerified(context, admin);
          await page.goto(ACCESS);
          await dismissCookies(page);

          // Until counsel's terms version is published, open publishing
          // cannot be turned on, and says why.
          const publishing = page.locator(
            '[data-access-card="open-publishing"]',
          );
          await expect(
            publishing.getByRole("switch", { name: "Publicação aberta" }),
          ).toBeDisabled();
          await expect(
            publishing.locator("[data-open-publishing-locked]"),
          ).toHaveText(
            "Bloqueada até a versão dos termos aprovada pela assessoria ser publicada.",
          );

          // Turning a switch on needs a passkey: refused, with the way to
          // sign in with one, and nothing changed.
          const addresses = page.locator('[data-access-card="address-rules"]');
          const idn = addresses.getByRole("switch", {
            name: "Endereços internacionais",
          });
          await idn.click();
          await expect(addresses).toContainText(
            "Esta ação exige uma sessão iniciada com passkey",
          );
          await expect(
            addresses.locator('[data-sign-in-again="passkey"]'),
          ).toBeVisible();
          await expect(idn).toHaveAttribute("aria-checked", "false");
          expect(await setting(admin, "allow_idn")).toBe(false);

          // On a passkey session it goes on, and the child safety cap saves
          // beside the volume one, within its range only.
          const keyed = await browser.newContext({ baseURL: SITE });
          contexts.push(keyed);
          await signInVerified(keyed, admin, { passkey: true });
          const keyedPage = await pageFor(keyed);
          await keyedPage.goto(ACCESS);
          await dismissCookies(keyedPage);
          const keyedIdn = keyedPage
            .locator('[data-access-card="address-rules"]')
            .getByRole("switch", { name: "Endereços internacionais" });
          await keyedIdn.click();
          await expect(keyedIdn).toHaveAttribute("aria-checked", "true");
          expect(await setting(admin, "allow_idn")).toBe(true);
          const cap = keyedPage.locator(
            '[data-setting="report_hold_child_safety_daily_cap"]',
          );
          const save = cap.getByRole("button", { name: "Salvar" });
          await cap.getByRole("spinbutton").fill("51");
          await expect(save).toBeDisabled();
          await cap.getByRole("spinbutton").fill("7");
          await save.click();
          await expect
            .poll(() => setting(admin, "report_hold_child_safety_daily_cap"))
            .toBe(7);

          // Turning it off needs no passkey: the code-only session can.
          await page.reload();
          const idnAgain = page
            .locator('[data-access-card="address-rules"]')
            .getByRole("switch", { name: "Endereços internacionais" });
          await expect(idnAgain).toHaveAttribute("aria-checked", "true");
          await idnAgain.click();
          await expect(idnAgain).toHaveAttribute("aria-checked", "false");
          expect(await setting(admin, "allow_idn")).toBe(false);
        },
      );
    } finally {
      for (const one of contexts) await one.close();
      for (const account of accounts) await destroyAccount(account);
    }
  });

  test("Acesso: a publisher block is added by name with a reason, and lifted only on a passkey session", async ({
    browser,
    page,
    context,
  }) => {
    test.setTimeout(2 * 60_000);
    const accounts: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    const blocked = async (admin: TestAccount, target: TestAccount) =>
      (
        await fixtureQuery<{ value: boolean }>(
          admin,
          "select exists(select 1 from private.arcade_publisher_blocks where profile_id = $2) as value where $1::uuid is not null",
          [admin.id, target.id],
        )
      )[0]?.value;
    try {
      const admin = await createAccount("arcblkadm");
      accounts.push(admin);
      await makeStaff(admin, "ADMIN");
      const target = await createAccount("arcblk");
      accounts.push(target);

      await signInVerified(context, admin, { passkey: true });
      await page.goto(ACCESS);
      await dismissCookies(page);
      const card = page.locator('[data-access-card="publisher-blocks"]');
      await card.getByLabel("Nome de usuário").fill(`@${target.username}`);
      await card
        .getByLabel("Motivo", { exact: true })
        .fill("E2E: contas clonadas");
      await card.getByRole("button", { name: "Bloquear" }).click();
      const entry = card.locator(`[data-publisher-block="${target.username}"]`);
      await expect(entry).toContainText(`@${target.username}`);
      await expect(entry).toContainText("E2E: contas clonadas");
      expect(await blocked(admin, target)).toBe(true);

      // Lifting a block on a session signed in with a code alone is refused.
      const codeOnly = await browser.newContext({ baseURL: SITE });
      contexts.push(codeOnly);
      await signInVerified(codeOnly, admin);
      const codePage = await pageFor(codeOnly);
      await codePage.goto(ACCESS);
      await dismissCookies(codePage);
      const codeCard = codePage.locator(
        '[data-access-card="publisher-blocks"]',
      );
      await codeCard
        .locator(`[data-publisher-block="${target.username}"]`)
        .getByRole("button", { name: "Retirar" })
        .click();
      await expect(codeCard).toContainText(
        "Esta ação exige uma sessão iniciada com passkey",
      );
      expect(await blocked(admin, target)).toBe(true);

      // On the passkey session it goes.
      await entry.getByRole("button", { name: "Retirar" }).click();
      await expect(entry).toHaveCount(0);
      expect(await blocked(admin, target)).toBe(false);
    } finally {
      for (const one of contexts) await one.close();
      for (const account of accounts) await destroyAccount(account);
    }
  });

  test("Acesso: the host denylist refuses a whole domain from its preview, and the network denylist adds and lifts an ASN", async ({
    page,
    context,
  }) => {
    test.setTimeout(2 * 60_000);
    const accounts: TestAccount[] = [];
    const run = randomBytes(3).toString("hex");
    const domain = `e2e-deny-${run}.com`;
    // A private-use ASN (RFC 6996), which no real network announces.
    const asn = String(4_200_000_000 + Math.floor(Math.random() * 90_000_000));
    let admin: TestAccount | null = null;
    try {
      admin = await createAccount("arcdenyadm");
      accounts.push(admin);
      await makeStaff(admin, "ADMIN");
      await signInVerified(context, admin, { passkey: true });
      await page.goto(ACCESS);
      await dismissCookies(page);

      // A whole domain is previewed from the server's Public Suffix List:
      // a public suffix has none and cannot be denied whole.
      const hosts = page.locator('[data-access-card="host-denylist"]');
      await hosts.getByRole("checkbox").click();
      const host = hosts.getByLabel("Host", { exact: true });
      await host.fill("github.io");
      await expect(hosts.getByRole("status")).toContainText(
        "não tem domínio registrável",
      );
      await expect(
        hosts.getByRole("button", { name: "Recusar domínio" }),
      ).toBeDisabled();
      await host.fill(`play.${domain}`);
      await expect(
        hosts.locator(`[data-domain-preview="*.${domain}"]`),
      ).toContainText(`*.${domain}`);
      await hosts
        .getByLabel("Motivo", { exact: true })
        .fill("E2E: domínio inteiro");
      await hosts.getByRole("button", { name: "Recusar domínio" }).click();
      const denied = hosts.locator(`[data-denylist-entry="*.${domain}"]`);
      await expect(denied).toBeVisible();
      await denied.getByRole("button", { name: "Tirar" }).click();
      await expect(denied).toHaveCount(0);

      // An ASN that only marks a review, typed as "AS" and its number.
      const networks = page.locator('[data-access-card="network-denylist"]');
      await networks.getByRole("combobox", { name: "Ação" }).click();
      await page.getByRole("option", { name: "Só marca" }).click();
      await networks.getByLabel("Número do ASN").fill(`AS${asn}`);
      await networks
        .getByLabel("Motivo", { exact: true })
        .fill("E2E: rede de teste");
      await networks.getByRole("button", { name: "Adicionar" }).click();
      const listed = networks.locator(`[data-network-entry="asn:${asn}"]`);
      await expect(listed).toContainText(`AS${asn}`);
      await expect(listed).toContainText("Só marca");
      await listed.getByRole("button", { name: "Tirar" }).click();
      await expect(listed).toHaveCount(0);
    } finally {
      // Whatever a failure left on the lists every release is checked against.
      if (admin) {
        await fixtureQuery(
          admin,
          "delete from private.arcade_host_denylist where pattern = $2 and $1::uuid is not null",
          [admin.id, `*.${domain}`],
        );
        await fixtureQuery(
          admin,
          "delete from private.arcade_network_denylist where kind = 'asn' and value = $2 and $1::uuid is not null",
          [admin.id, asn],
        );
      }
      for (const account of accounts) await destroyAccount(account);
    }
  });
});
