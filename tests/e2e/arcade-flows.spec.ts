import {
  expect,
  test,
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";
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
  acceptNoticeAfter,
  allowConsent,
  FIXTURE_LISTING,
  FIXTURE_ORIGIN,
  SITE,
  createModerator,
  dismissCookies,
  fixtureApp,
  fixtureEvents,
  frameUncovered,
  game,
  gameFrame,
  newScenario,
  openPlayer,
  seedDirectoryGames,
  setBehaviour,
  signInVerified,
  testPagePath,
  testRelease,
  waitForFixtureEvent,
  withLiveLock,
  withoutOwnerConsent,
  type ArcadeApp,
} from "./fixtures/arcade";
import {
  ARCADE_CHECKLIST,
  type LaunchResponse,
} from "../../src/features/arcade/contracts";

/**
 * Arcade as a player goes through it (arcade.md 12, the player flow specs):
 * a listed game's store page, the first-play notice, consent with the
 * generated nickname and a token the developer's server verifies; Revogar
 * and Esquecer reaching the developer as data events; an age refusal,
 * "Entrar para jogar" and the owner's test bar; consent for a game that may
 * lock the pointer, asked through the bar's Responder; the heartbeat running
 * from the launch, through the notice; a game mounted in a hidden tab and
 * closed five minutes later; a report from the player bar; the directory's
 * search and its Mais jogos, on games seeded for the pages; on a phone, the
 * bar's whole host and the host dialogs opening at their title; the day of
 * the review in the reader's own time zone.
 *
 * Every test runs on a phone at 375px (mobile-chromium) and on a desktop,
 * except the checks of the phone's own layout, which run on the phone only.
 * Run it one project at a time, as the local test stack does. The first run
 * on a fresh database makes the fixture app live, under a lock in the test
 * database, so a second project or the staff flows started beside it wait
 * and then find the game live.
 *
 * Making the app live goes the whole way the product does, through its own
 * routes and console actions: a listing and a release submitted by the
 * owner, a named reviewer on a passkey session who claims both, approves
 * the listing, plays the release as the review persona for the three
 * minutes approval needs, and approves it; then the owner makes it live.
 * Later runs find it listed and skip all of that.
 */

test.use({ launchOptions: { args: ARCADE_BROWSER_ARGS } });

const LANG = "pt-BR";
/** The live release's own path on the developer's origin. */
const LIVE_SCENARIO = "flows-live";
const LIVE_NAME = FIXTURE_LISTING.name;
const IP_SENTENCE =
  "Ao jogar, seu navegador se conecta ao servidor do desenvolvedor, que recebe seu endereço IP.";
const FORGET_COPY =
  "Na próxima vez, o jogo receberá um novo identificador. O jogo ainda pode reconhecer este navegador pelos dados que ele mesmo guardou.";
/** Host dialogs ignore their action for the first second (arcade.md 4.6). */
const ARMING_MS = 1_200;
/**
 * The player's heartbeat interval in this run: the config's
 * `ARCADE_E2E_HEARTBEAT_SECONDS`, which the server under test answers the
 * launch with, never under the player's own floor of five seconds.
 */
const HEARTBEAT_MS =
  Math.max(5, Number(process.env.ARCADE_E2E_HEARTBEAT_SECONDS) || 30) * 1000;
/** How late a beat may land past its interval on a loaded machine. */
const HEARTBEAT_MARGIN_MS = 5_000;

const storePath = (slug: string) => `/${LANG}/arcade/${slug}`;
const playPath = (slug: string) => `${storePath(slug)}/play`;
/** The bar shows the pinned origin's host, the port included. */
const fixtureHost = new URL(FIXTURE_ORIGIN).host;
/**
 * The store page and the notice show the host the database keeps, which
 * has no port (`private.arcade_origin_host`). A real game's origin never
 * has one (url-rules.ts), so the two differ only for the fixture.
 */
const fixtureHostname = new URL(FIXTURE_ORIGIN).hostname;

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

/** The fixture's newest event number, so a test reads only what it caused. */
async function lastSeq() {
  return (await fixtureEvents()).at(-1)?.seq ?? 0;
}

/** A POST to one of the player's own routes (`/api/arcade/<name>`). */
const playerPost = (name: "heartbeat" | "end") => (request: Request) =>
  new URL(request.url()).pathname === `/api/arcade/${name}` &&
  request.method() === "POST";

/**
 * The answer to the next launch this page makes, which says whether the
 * notice comes first. Ask before the click that launches.
 */
function nextLaunch(page: Page) {
  const answered = page
    .waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/arcade/launch" &&
        response.request().method() === "POST",
      { timeout: 30_000 },
    )
    .then((response) => response.json() as Promise<LaunchResponse>);
  // A click that fails leaves this wait behind; it must not fail the run.
  answered.catch(() => {});
  return answered;
}

/**
 * Puts the page in the background as far as the player can tell. The
 * browser keeps it shown, so the document's own answers are replaced and
 * the event a tab switch sends is sent.
 */
async function hideTab(page: Page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      configurable: true,
      get: () => true,
    });
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The phone project; its viewport is set to 375px before each test. */
const onPhone = (projectName: string) => projectName.startsWith("mobile");

/**
 * A host dialog as a phone first shows it: Cancelar focused and the title
 * fully in view. Focusing a button at the foot of a popup taller than the
 * screen once scrolled the popup to its end, the title and the first lines
 * hidden above.
 */
async function opensAtItsTitle(dialog: Locator, title: string) {
  await expect(dialog.getByRole("button", { name: "Cancelar" })).toBeFocused({
    timeout: 15_000,
  });
  const heading = dialog.getByRole("heading", { level: 2 });
  await expect(heading).toHaveText(title);
  await expect(heading).toBeInViewport({ ratio: 1 });
}

/** When the live game's store page and release were approved. */
type Reviewed = {
  listing_id: string;
  release_id: string;
  decided_at: string;
  approved_at: string;
};

/**
 * Read as text, which keeps the microseconds a JavaScript date would drop,
 * so writing them back restores them exactly.
 */
async function readReviewed(app: ArcadeApp): Promise<Reviewed> {
  const [reviewed] = await fixtureQuery<Reviewed>(
    app.owner,
    `select l.id as listing_id, r.id as release_id,
            l.decided_at::text as decided_at, r.approved_at::text as approved_at
       from public.arcade_apps a
       join public.arcade_listings l on l.id = a.approved_listing_id
       join public.arcade_releases r on r.id = a.live_release_id
      where a.profile_id = $1 and a.id = $2`,
    [app.owner.id, app.id],
  );
  if (!reviewed) throw new Error("The fixture game has no live release");
  return reviewed;
}

/**
 * The store page's `reviewed_at` is the later of the two (arcade_app_page),
 * so both move. By their ids, not the app's current ones: a staff flow
 * running beside this one may make another release live meanwhile.
 */
async function writeReviewed(app: ArcadeApp, reviewed: Reviewed) {
  await fixtureQuery(
    app.owner,
    `with owned as (
       select id from public.arcade_apps where profile_id = $1 and id = $2
     ), listing as (
       update public.arcade_listings set decided_at = $5::timestamptz
        where id = $3 and app_id in (select id from owned)
     )
     update public.arcade_releases set approved_at = $6::timestamptz
      where id = $4 and app_id in (select id from owned)`,
    [
      app.owner.id,
      app.id,
      reviewed.listing_id,
      reviewed.release_id,
      reviewed.decided_at,
      reviewed.approved_at,
    ],
  );
}

/**
 * The directory's cards. Each leads to a store page; the search's own clear
 * link is the bare directory, without the slash.
 */
const directoryCards = (page: Page) =>
  page.locator(`main a[href^="/${LANG}/arcade/"]`);

/** A search from the directory's own box, as a reader makes it. */
async function searchDirectory(page: Page, words: string) {
  const search = page.getByRole("searchbox", {
    name: "Buscar jogos do Arcade",
  });
  await search.fill(words);
  await search.press("Enter");
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === `/${LANG}/arcade` && url.searchParams.get("q") === words,
  );
}

/** Every card answers the search, and no game is listed twice. */
async function onlyMatches(page: Page, words: string) {
  const cards = directoryCards(page);
  const names = await cards.locator("strong").allTextContents();
  for (const name of names)
    expect(name.toLowerCase()).toContain(words.toLowerCase());
  const links = await cards.evaluateAll((found) =>
    found.map((link) => link.getAttribute("href")),
  );
  expect(new Set(links).size).toBe(links.length);
}

/**
 * An account under the Arcade age floor (16 during the preview): a
 * 14-year-old, which the site itself admits from 12. Made like the account
 * fixture makes its own, through its guarded query, with the birth date set
 * once (it can never change afterwards).
 */
async function createYoungAccount(): Promise<TestAccount> {
  const suffix =
    Date.now().toString(36).slice(-4) + randomBytes(3).toString("hex");
  const username = `e2earcyoung${suffix}`.toLowerCase();
  const account = {
    id: randomUUID(),
    username,
    email: `${username}@uloggd-e2e.test`,
  };
  const born = new Date();
  born.setUTCFullYear(born.getUTCFullYear() - 14);
  await fixtureQuery(
    account,
    'insert into uloggd_auth."user"(id,name,email,email_verified) values($1,$3,$2,true)',
    [account.id, account.email, ""],
  );
  // The caller can delete only what it was given.
  try {
    await fixtureQuery(
      account,
      "update public.profiles set username=$2,display_name=$3,birth_date=$4,age_assurance_method='self_declared',age_assured_at=now() where id=$1",
      [
        account.id,
        username,
        "E2E young player",
        born.toISOString().slice(0, 10),
      ],
    );
  } catch (error) {
    await destroyAccount(account);
    throw error;
  }
  return account;
}

/**
 * Makes the fixture app a listed game with a live release, unless an earlier
 * run already did. See the comment at the top for the path it takes.
 */
async function ensureLive(
  browser: Browser,
  request: APIRequestContext,
  app: ArcadeApp,
) {
  const listed = async () =>
    (await request.get(`${SITE}/api/v1/arcade/apps/${app.slug}`)).ok();
  if (await listed()) return;
  await withLiveLock(async () => {
    // Whoever held the lock before this worker may have made it live.
    if (!(await listed())) await makeLive(browser, request, app);
  });
}

async function makeLive(
  browser: Browser,
  request: APIRequestContext,
  app: ArcadeApp,
) {
  const contexts: BrowserContext[] = [];
  const staff: TestAccount[] = [];
  const open = async () => {
    const context = await browser.newContext({ baseURL: SITE });
    contexts.push(context);
    return context;
  };
  try {
    const owner = await open();
    await signInVerified(owner, app.owner);

    // The store page's snapshot: a listing, submitted.
    await v1(
      owner,
      "PUT",
      `/account/apps/${app.id}/arcade/listing`,
      FIXTURE_LISTING,
    );
    const { listing } = await v1<{ listing: { id: string } }>(
      owner,
      "POST",
      `/account/apps/${app.id}/arcade/listing/submit`,
    );

    // The release, on a path of its own that always behaves normally.
    await setBehaviour(LIVE_SCENARIO, "normal");
    const release = await testRelease(app, {
      id: LIVE_SCENARIO,
      entryUrl: `${FIXTURE_ORIGIN}/s/${LIVE_SCENARIO}/`,
    });
    await v1(
      owner,
      "POST",
      `/account/apps/${app.id}/arcade/releases/${release.id}/submit`,
    );

    // A named reviewer, put on the list by an admin, both on passkey
    // sessions (arcade.md 10.2).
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
      note: "E2E Arcade flows",
    });
    const review = await open();
    await signInVerified(review, reviewer, { passkey: true });

    await moderate(review, {
      do: "arcade_claim",
      item_kind: "listing",
      target: listing.id,
    });
    await moderate(review, {
      do: "arcade_decide_listing",
      listing_id: listing.id,
      decision: "approved",
      reasons: [],
      note_to_developer: null,
      staff_note: null,
    });

    // Approval needs three minutes of the reviewer's persona play in this
    // claim, credited by heartbeats against the server's clock. A real wait
    // falls short of it (each beat is credited in whole seconds), so the
    // play is dated back on the test clock, as the staff flows do.
    await moderate(review, {
      do: "arcade_claim",
      item_kind: "release",
      target: release.id,
    });
    const reviewPage = await review.newPage();
    await openPlayer(
      reviewPage,
      `/${LANG}/moderation/arcade/play/${release.id}`,
    );
    await expect
      .poll(() => frameUncovered(reviewPage), { timeout: 30_000 })
      .toBe(true);
    await fixtureQuery(
      reviewer,
      `update public.arcade_plays
          set started_at = now() - interval '4 minutes',
              last_seen_at = now(),
              active_seconds = greatest(active_seconds, 200)
        where profile_id = $1 and release_id = $2 and role = 'reviewer'`,
      [reviewer.id, release.id],
    );
    await reviewPage.close();
    const { check } = await moderate<{
      check: { id: string; passed: boolean };
    }>(review, {
      do: "arcade_check",
      app_id: app.id,
      release_id: release.id,
      kind: "approval",
    });
    expect(check.passed).toBe(true);
    await moderate(review, {
      do: "arcade_decide_release",
      release_id: release.id,
      decision: "approved",
      reasons: [],
      note_to_developer: null,
      staff_note: null,
      checklist: Object.fromEntries(ARCADE_CHECKLIST.map((key) => [key, true])),
      check_id: check.id,
    });

    await v1(
      owner,
      "POST",
      `/account/apps/${app.id}/arcade/releases/${release.id}/live`,
    );
    const now = await request.get(`${SITE}/api/v1/arcade/apps/${app.slug}`);
    expect(now.ok()).toBe(true);
  } finally {
    for (const context of contexts) await context.close();
    for (const account of staff) await destroyAccount(account);
  }
}

/**
 * Plays the live game from its store page: Jogar, the notice when it shows,
 * consent with the generated nickname, then the game's server verifying the
 * identity token. Returns the nickname and the subject the server saw.
 */
async function playAndIdentify(page: Page, app: ArcadeApp) {
  const since = await lastSeq();
  await page.goto(storePath(app.slug));
  await dismissCookies(page);
  // The click leaves the 15-second intent: the player launches by itself,
  // and the notice comes first for a game this player never opened.
  await acceptNoticeAfter(page, async () => {
    await page.locator("[data-arcade-play]").click();
    await expect(page).toHaveURL(new RegExp(`${playPath(app.slug)}$`));
  });
  const dialog = page.locator("[data-arcade-host-dialog]");
  await expect.poll(() => frameUncovered(page), { timeout: 30_000 }).toBe(true);

  await game(page).locator("#authorize").click();
  await expect(dialog).toContainText("quer saber quem você é");
  const nickname = await dialog
    .getByLabel("Seu apelido neste jogo")
    .inputValue();
  await allowConsent(page);
  await expect(dialog).toBeHidden();
  await waitForFixtureEvent(
    { scenario: LIVE_SCENARIO, kind: "authorized" },
    (event) => event.seq > since,
  );

  await game(page).locator("#identity").click();
  await expect(game(page).locator("#status")).toHaveText(
    `verified ${nickname}`,
  );
  const identity = await waitForFixtureEvent(
    { scenario: LIVE_SCENARIO, kind: "identity" },
    (event) => event.seq > since && event.data?.ok === true,
  );
  return { nickname, subject: String(identity.data?.subject), identity };
}

test.describe("arcade player flows", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  let app: ArcadeApp;

  test.beforeAll(async ({ browser, playwright }) => {
    test.setTimeout(8 * 60_000);
    const request = await playwright.request.newContext({ baseURL: SITE });
    try {
      app = await fixtureApp();
      await ensureLive(browser, request, app);
    } finally {
      await request.dispose();
    }
  });

  test.beforeEach(async ({ page }, testInfo) => {
    if (testInfo.project.name.startsWith("mobile"))
      await page.setViewportSize({ width: 375, height: 760 });
  });

  test("a listed game: its store page, the notice, consent with a generated nickname and a verified token", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const player = await createAccount("arcplay");
    try {
      await signIn(context, player);
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      await expect(
        page.getByRole("heading", { level: 1, name: LIVE_NAME }),
      ).toBeVisible();
      await expect(page.locator("[data-arcade-store-host]")).toHaveText(
        fixtureHostname,
      );
      await expect(page.getByText(IP_SENTENCE)).toBeVisible();
      await expect(
        page.getByRole("heading", { name: "O que este jogo pode pedir" }),
      ).toBeVisible();
      // Links to the developer: https only, no opener, no ranking credit.
      // The page's own: the site's footer, outside <main>, keeps its own rel.
      for (const link of await page.locator('main a[target="_blank"]').all())
        await expect(link).toHaveAttribute(
          "rel",
          "noopener noreferrer nofollow ugc",
        );
      // Jogar is a plain link to the player: it arrives by a full load.
      await expect(page.locator("[data-arcade-play]")).toHaveAttribute(
        "href",
        playPath(app.slug),
      );
      await noSidewaysScroll(page);

      const since = await lastSeq();
      await page.locator("[data-arcade-play]").click();
      await expect(page).toHaveURL(new RegExp(`${playPath(app.slug)}$`));
      // For a moment after the load, the server's streamed copy of the player
      // (with its own bar) still sits hidden in the page.
      const bar = page.locator("[data-arcade-bar]").filter({ visible: true });
      await expect(bar).toContainText(LIVE_NAME);
      await expect(bar).toContainText("Jogo da comunidade");
      await expect(bar.locator("[data-arcade-bar-host]")).toHaveText(
        fixtureHost,
      );
      await expect(bar).toContainText(
        "O uloggd nunca pede sua senha dentro de um jogo.",
      );

      // The notice, before anything of the game loads. It opens once the
      // launch has answered, as acceptNoticeAfter waits for it.
      const dialog = page.locator("[data-arcade-host-dialog]");
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await expect(dialog).toContainText(
        `Este jogo é hospedado por ${fixtureHostname}, fora do uloggd.`,
      );
      await expect(gameFrame(page)).toHaveCount(0);
      await expect(
        dialog.getByRole("button", { name: "Cancelar" }),
      ).toBeFocused();
      await expect(bar).toHaveAttribute("data-asking", "true");
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: /^Jogar$/ }).click();
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);
      await noSidewaysScroll(page);

      // Consent, prefilled with a generated nickname (an adjective, a noun
      // and two digits), the game inert while it is open.
      await game(page).locator("#authorize").click();
      await expect(dialog).toContainText(`${LIVE_NAME} quer saber quem você é`);
      await expect(dialog).toContainText(
        "receberá um identificador exclusivo deste jogo e o apelido que você escolher",
      );
      await expect(page.locator("[data-arcade-frame-host]")).toHaveAttribute(
        "inert",
        "",
      );
      const nickname = await dialog
        .getByLabel("Seu apelido neste jogo")
        .inputValue();
      expect(nickname).toMatch(/^\S.{0,28}\d{2}$/);
      await expect(
        dialog.getByRole("button", { name: "Cancelar" }),
      ).toBeFocused();
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: "Permitir" }).click();
      await expect(dialog).toBeHidden();
      await waitForFixtureEvent(
        { scenario: LIVE_SCENARIO, kind: "authorized" },
        (event) => event.seq > since,
      );

      // The developer's server verifies the token against uloggd's keys.
      await game(page).locator("#identity").click();
      await expect(game(page).locator("#status")).toHaveText(
        `verified ${nickname}`,
      );
      const identity = await waitForFixtureEvent(
        { scenario: LIVE_SCENARIO, kind: "identity" },
        (event) => event.seq > since && event.data?.ok === true,
      );
      expect(identity.data?.nickname).toBe(nickname);
      expect(identity.data?.mode).toBe("live");

      // Fechar gives the game its second, then returns to the store page.
      await bar.getByRole("button", { name: "Fechar" }).click();
      await expect(page).toHaveURL(new RegExp(`${storePath(app.slug)}$`));
    } finally {
      await destroyAccount(player);
    }
  });

  test("Revogar keeps the identifier and tells the developer; Esquecer gives a new one", async ({
    page,
    context,
  }) => {
    test.setTimeout(240_000);
    const player = await createAccount("arcgrant");
    try {
      await signIn(context, player);
      const first = await playAndIdentify(page, app);

      await page.goto(`/${LANG}/settings?tab=arcade`);
      await dismissCookies(page);
      const row = page.locator(`[data-arcade-grant="${app.slug}"]`);
      await expect(row).toContainText(LIVE_NAME);
      await expect(row).toContainText(first.nickname);
      await noSidewaysScroll(page);

      const beforeRevoke = await lastSeq();
      await row.getByRole("button", { name: "Revogar" }).click();
      await row.getByRole("button", { name: "Confirmar revogação" }).click();
      await expect(row).toContainText("Revogado");
      await waitForFixtureEvent(
        { kind: "data_event" },
        (event) =>
          event.seq > beforeRevoke &&
          event.data?.ok === true &&
          event.data?.event === "grant_revoked" &&
          event.data?.subject === first.subject,
        90_000,
      );

      const beforeForget = await lastSeq();
      await row.getByRole("button", { name: "Esquecer este jogo" }).click();
      await expect(row).toContainText(FORGET_COPY);
      await row.getByRole("button", { name: "Esquecer este jogo" }).click();
      await expect(row).toHaveCount(0);
      await waitForFixtureEvent(
        { kind: "data_event" },
        (event) =>
          event.seq > beforeForget &&
          event.data?.ok === true &&
          event.data?.event === "grant_forgotten" &&
          event.data?.subject === first.subject,
        90_000,
      );

      // Asked again, the game learns a different identifier.
      const second = await playAndIdentify(page, app);
      expect(second.subject).not.toBe(first.subject);
    } finally {
      await destroyAccount(player);
    }
  });

  test("a player under the Arcade age floor is refused, in words", async ({
    page,
    context,
  }) => {
    const young = await createYoungAccount();
    try {
      await signIn(context, young);
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      await page.locator("[data-arcade-play]").click();
      // The refusal answers in milliseconds, while the server's streamed
      // copy of the player (with its own cover) can still sit hidden in
      // the page.
      const cover = page.locator("[data-arcade-cover]").filter({
        visible: true,
      });
      await expect(cover).toContainText("Não deu para abrir o jogo");
      await expect(cover).toContainText(
        "Este jogo não está liberado para a sua idade.",
      );
      await expect(gameFrame(page)).toHaveCount(0);
      await noSidewaysScroll(page);
    } finally {
      await destroyAccount(young);
    }
  });

  test("signed out, the store page asks for an account to play", async ({
    page,
  }) => {
    await page.goto(storePath(app.slug));
    await dismissCookies(page);
    const enter = page.getByRole("link", { name: "Entrar para jogar" });
    await expect(enter).toBeVisible();
    await expect(enter).toHaveAttribute(
      "href",
      `/${LANG}/login?next=${encodeURIComponent(storePath(app.slug))}`,
    );
    await expect(page.locator("[data-arcade-play]")).toHaveCount(0);
    // Reporting needs an account too; the page offers the contact address
    // (the site's footer has one as well, outside <main>).
    const reportLine = page.locator("main p").filter({
      hasText: "Para denunciar este jogo, entre na sua conta ou escreva para",
    });
    await expect(reportLine.locator('a[href^="mailto:"]')).toBeVisible();
    await noSidewaysScroll(page);
    // The player itself sends a signed-out visitor to sign in first.
    await page.goto(playPath(app.slug));
    await expect(page).toHaveURL(/\/pt-BR\/login\?next=/);
  });

  test("the directory finds the game by name, and each new search lists only its matches", async ({
    page,
  }) => {
    await page.goto(`/${LANG}/arcade`);
    await dismissCookies(page);
    const cards = directoryCards(page);
    const ours = page.locator(`main a[href="${storePath(app.slug)}"]`);

    await searchDirectory(page, "fixture");
    await expect(ours).toBeVisible();
    await expect(ours).toContainText(LIVE_NAME);
    await onlyMatches(page, "fixture");
    await noSidewaysScroll(page);

    // A search with no match replaces the list instead of adding to it.
    const nothing = `zz${randomBytes(4).toString("hex")}`;
    await searchDirectory(page, nothing);
    await expect(
      page.getByRole("heading", {
        name: `Nenhum jogo com "${nothing}" no nome`,
      }),
    ).toBeVisible();
    await expect(cards).toHaveCount(0);

    await searchDirectory(page, LIVE_NAME);
    await expect(ours).toBeVisible();
    await onlyMatches(page, LIVE_NAME);
    await noSidewaysScroll(page);
  });

  test("the owner's test of a release plays under the striped test bar", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const scenario = await newScenario("normal");
    const release = await testRelease(app, scenario);
    await signInVerified(context, app.owner);
    // The owner's Permitir from an earlier run, or from the security spec
    // beside this one, would answer authorize with no dialog at all.
    const dialog = page.locator("[data-arcade-host-dialog]");
    await withoutOwnerConsent(app, async () => {
      await openPlayer(page, testPagePath(release));
      await expect(page.locator("[data-arcade-test-bar]")).toHaveText(
        "Modo de teste: versão não revisada, só você vê isto. Não digite senhas.",
      );
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);
      await game(page).locator("#authorize").click();
      await expect(dialog).toContainText("Versão não revisada.");
    });
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    await waitForFixtureEvent(
      { scenario: scenario.id, kind: "authorize-failed" },
      (event) => JSON.stringify(event.data).includes("user_cancelled"),
    );
    await noSidewaysScroll(page);
  });

  // A game's pointer lock belongs to its own document, which the player
  // cannot see, so a release that may lock the pointer never has the
  // consent dialog opened for it: the bar says a request is waiting, and
  // Responder, which only a free pointer can click, opens it
  // (`player/consent-wait.ts`). Any other game has it opened at once.
  for (const pointerLock of [true, false])
    test(
      pointerLock
        ? "a game that may lock the pointer asks for consent through the bar's Responder"
        : "a game that cannot lock the pointer has its consent dialog opened at once",
      async ({ page, context }) => {
        test.setTimeout(120_000);
        const scenario = await newScenario("normal");
        const release = await testRelease(
          app,
          scenario,
          pointerLock ? { capabilities: ["pointer-lock"] } : {},
        );
        await signInVerified(context, app.owner);
        const dialog = page.locator("[data-arcade-host-dialog]");
        const answer = page.locator("[data-arcade-bar-answer]");
        await withoutOwnerConsent(app, async () => {
          // The notice first, when the owner never accepted it here.
          await openPlayer(page, testPagePath(release));
          await expect
            .poll(() => frameUncovered(page), { timeout: 30_000 })
            .toBe(true);
          await game(page).locator("#authorize").click();
          if (pointerLock) {
            await expect(answer).toBeVisible();
            await expect(answer).toHaveText("Responder");
            await expect(page.locator("[data-arcade-bar]")).toContainText(
              "aperte Esc para soltá-lo e depois escolha Responder",
            );
            // A shown tab with a free pointer would open any other game's
            // dialog by now; this one is still waiting for the click.
            expect(await page.evaluate(() => document.visibilityState)).toBe(
              "visible",
            );
            await page.waitForTimeout(ARMING_MS);
            await expect(dialog).toBeHidden();
            await answer.click();
          }
          await expect(dialog).toContainText("quer saber quem você é");
          await expect(answer).toHaveCount(0);
        });
        await dialog.getByRole("button", { name: "Cancelar" }).click();
        await expect(dialog).toBeHidden();
        await waitForFixtureEvent(
          { scenario: scenario.id, kind: "authorize-failed" },
          (event) => JSON.stringify(event.data).includes("user_cancelled"),
        );
      },
    );

  test("the heartbeat starts with the launch, while the first-play notice is still open", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const player = await createAccount("arcbeat");
    try {
      await signIn(context, player);
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      const launched = nextLaunch(page);
      await page.locator("[data-arcade-play]").click();
      const launch = await launched;
      // A player new to the game: the notice comes before the game.
      expect(launch.notice_required).toBe(true);
      // Timed from the launch's answer: the play's row must stay fresh
      // however long the notice is read, or consent and identity would
      // refuse the play as inactive (arcade.md 4.5).
      const beat = page.waitForRequest(playerPost("heartbeat"), {
        timeout: HEARTBEAT_MS + HEARTBEAT_MARGIN_MS,
      });
      beat.catch(() => {});
      const dialog = page.locator("[data-arcade-host-dialog]");
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      expect((await beat).postDataJSON()).toMatchObject({
        instance_id: launch.instance_id,
        frame_id: launch.frame_id,
      });
      // Still the notice, and nothing of the game loaded behind it.
      await expect(dialog).toBeVisible();
      await expect(gameFrame(page)).toHaveCount(0);
    } finally {
      await destroyAccount(player);
    }
  });

  test("a game mounted in a hidden tab is closed five minutes later, and the play ends", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const player = await createAccount("archide");
    try {
      await signIn(context, player);
      // The page's own clock, so five minutes pass in one step. Installed
      // before the first load, as the player's timers start with the page.
      await page.clock.install();
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      const launched = nextLaunch(page);
      await page.locator("[data-arcade-play]").click();
      const launch = await launched;
      expect(launch.notice_required).toBe(true);
      const dialog = page.locator("[data-arcade-host-dialog]");
      await expect(dialog).toBeVisible({ timeout: 15_000 });

      // The tab goes to the background while the notice is open, and Jogar
      // is pressed from there, once the arming second that hiding the tab
      // started again is over.
      await hideTab(page);
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: /^Jogar$/ }).click();
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);

      // No visibility change is coming for a game mounted hidden, so the
      // mount started the five-minute limit itself. The jump follows a beat
      // that has settled: a beat still in flight after five silent minutes
      // would end the play as lost instead.
      const beat = await page.waitForResponse(
        (response) => playerPost("heartbeat")(response.request()),
        { timeout: HEARTBEAT_MS + HEARTBEAT_MARGIN_MS },
      );
      await beat.finished();
      // The page reads the answer a moment after the network has it; the
      // next beat is seconds away.
      await page.waitForTimeout(500);
      const ended = page.waitForRequest(playerPost("end"), {
        timeout: 30_000,
      });
      ended.catch(() => {});
      await page.clock.fastForward("05:01");

      const cover = page.locator("[data-arcade-cover]");
      await expect(cover).toContainText("O jogo foi fechado");
      await expect(cover).toContainText(
        "A aba ficou em segundo plano por muito tempo",
      );
      await expect(gameFrame(page)).toHaveCount(0);
      // The end goes as a beacon, and the server closes the play.
      await ended;
      await expect
        .poll(
          async () =>
            (
              await fixtureQuery<{ ended: boolean }>(
                player,
                "select ended_at is not null as ended from public.arcade_plays where profile_id=$1 and id=$2",
                [player.id, launch.instance_id],
              )
            )[0]?.ended ?? false,
          { timeout: 15_000 },
        )
        .toBe(true);
    } finally {
      await destroyAccount(player);
    }
  });

  test("a report from the player bar reaches moderation as an Arcade case", async ({
    page,
    context,
  }) => {
    test.setTimeout(120_000);
    const player = await createAccount("arcreport");
    try {
      await signIn(context, player);
      await page.goto(storePath(app.slug));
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
      await expect(dialog).toContainText(`Denunciar ${LIVE_NAME}`);
      await expect(
        dialog.getByRole("button", { name: "Cancelar" }),
      ).toBeFocused();
      await expect(page.locator("[data-arcade-frame-host]")).toHaveAttribute(
        "inert",
        "",
      );
      await dialog.getByRole("combobox").click();
      await page.getByRole("option", { name: "Golpe ou phishing" }).click();
      await dialog
        .getByLabel(/^Detalhes/)
        .fill("O jogo pediu a senha da minha conta.");
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: "Enviar denúncia" }).click();
      await expect(dialog).toContainText("Denúncia enviada");

      const reports = await fixtureQuery<{
        content_type: string;
        reason: string;
        content_id: string | null;
      }>(
        player,
        "select content_type, reason::text as reason, content_id::text as content_id from public.reports where reporter_id=$1",
        [player.id],
      );
      expect(reports).toHaveLength(1);
      expect(reports[0].content_type).toBe("ARCADE_APP");
      expect(reports[0].reason).toBe("SCAM");
      expect(reports[0].content_id).toBe(app.id);
    } finally {
      await destroyAccount(player);
    }
  });

  test("on a phone, the bar shows the game's whole host, cut by nothing", async ({
    page,
    context,
  }, testInfo) => {
    test.skip(!onPhone(testInfo.project.name), "the phone's own bar layout");
    test.setTimeout(90_000);
    const player = await createAccount("archost");
    try {
      await signIn(context, player);
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      await page.locator("[data-arcade-play]").click();
      await expect(page).toHaveURL(new RegExp(`${playPath(app.slug)}$`));
      const bar = page.locator("[data-arcade-bar]");
      const host = bar.locator("[data-arcade-bar-host]");
      await expect(host).toHaveText(fixtureHost);
      await expect(host).toBeVisible();

      // The host is what a player checks before trusting the game. Cut, it
      // would run past the bar's edge, or leave a box on its way up to the
      // bar wider inside than it shows (a truncate, a row that cannot wrap).
      const hostBox = (await host.boundingBox())!;
      const barBox = (await bar.boundingBox())!;
      expect(hostBox.x).toBeGreaterThanOrEqual(barBox.x);
      expect(hostBox.y).toBeGreaterThanOrEqual(barBox.y);
      expect(hostBox.x + hostBox.width).toBeLessThanOrEqual(
        barBox.x + barBox.width,
      );
      expect(hostBox.y + hostBox.height).toBeLessThanOrEqual(
        barBox.y + barBox.height,
      );
      const cut = await host.evaluate((element) => {
        const found: string[] = [];
        for (let box = element.parentElement; box; box = box.parentElement) {
          if (box.scrollWidth > box.clientWidth)
            found.push(
              `<${box.tagName.toLowerCase()} class="${box.className}"> ${box.scrollWidth} > ${box.clientWidth}`,
            );
          if (box.hasAttribute("data-arcade-bar")) break;
        }
        return found;
      });
      expect(cut).toEqual([]);
      await noSidewaysScroll(page);
    } finally {
      await destroyAccount(player);
    }
  });

  test("on a short phone, the notice, consent and report dialogs open at their title, on Cancelar", async ({
    page,
    context,
  }, testInfo) => {
    test.skip(!onPhone(testInfo.project.name), "the phone's own dialog layout");
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 667 });
    const player = await createAccount("arcshort");
    try {
      await signIn(context, player);
      await page.goto(storePath(app.slug));
      await dismissCookies(page);
      const dialog = page.locator("[data-arcade-host-dialog]");
      const launched = nextLaunch(page);
      await page.locator("[data-arcade-play]").click();
      // A player new to the game: the notice comes first.
      expect((await launched).notice_required).toBe(true);
      await expect(dialog).toBeVisible({ timeout: 15_000 });
      await opensAtItsTitle(dialog, "Antes de jogar");
      await page.waitForTimeout(ARMING_MS);
      await dialog.getByRole("button", { name: /^Jogar$/ }).click();
      await expect
        .poll(() => frameUncovered(page), { timeout: 30_000 })
        .toBe(true);

      await game(page).locator("#authorize").click();
      await opensAtItsTitle(dialog, `${LIVE_NAME} quer saber quem você é`);
      await dialog.getByRole("button", { name: "Cancelar" }).click();
      await expect(dialog).toBeHidden();

      await page
        .locator("[data-arcade-bar]")
        .getByRole("button", { name: "Denunciar" })
        .click();
      const report = page.locator("[data-arcade-report-dialog]");
      await opensAtItsTitle(report, `Denunciar ${LIVE_NAME}`);
      await report.getByRole("button", { name: "Cancelar" }).click();
      await expect(report).toBeHidden();
    } finally {
      await destroyAccount(player);
    }
  });

  // A review is a moment, so the store page gives its day in the reader's
  // zone: the server's HTML has the UTC day, and the browser writes its own
  // in once it has hydrated (store-reviewed.tsx).
  test.describe("read from São Paulo", () => {
    test.use({ timezoneId: "America/Sao_Paulo" });

    test("the store page gives the day of the review in the reader's time zone", async ({
      page,
    }) => {
      const before = await readReviewed(app);
      // 22:30 on 9 March in São Paulo, already the 10th in UTC.
      const lateEvening = "2026-03-10T01:30:00.000Z";
      try {
        await writeReviewed(app, {
          ...before,
          decided_at: lateEvening,
          approved_at: lateEvening,
        });
        await page.goto(storePath(app.slug));
        await dismissCookies(page);
        await expect(page.getByText(/^Revisado pelo uloggd em /)).toHaveText(
          "Revisado pelo uloggd em 9 de março de 2026.",
          { timeout: 15_000 },
        );
      } finally {
        await writeReviewed(app, before);
      }
    });
  });
});

test.describe("arcade directory pages", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test.beforeEach(async ({ page }, testInfo) => {
    if (testInfo.project.name.startsWith("mobile"))
      await page.setViewportSize({ width: 375, height: 760 });
  });

  test("Mais jogos continues the search it was opened from, and a new search starts it over", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    // A page holds 24 games. Under one search (`run`) go 26: 25 under a
    // narrower one (`${run}b`), newest first, and one older that only the
    // wide search finds, so it lands on the wide search's second page. A
    // list of more games that outlived its search would show it under the
    // narrow one.
    const run = `q${randomBytes(3).toString("hex")}`;
    const narrow = `${run}b`;
    const seeded = await seedDirectoryGames([
      ...Array.from(
        { length: 25 },
        (_, index) => `Fila ${narrow} ${String(index + 1).padStart(2, "0")}`,
      ),
      `Fila ${run}a 26`,
    ]);
    try {
      const cards = directoryCards(page);
      const more = page.getByRole("button", { name: "Mais jogos" });
      await page.goto(`/${LANG}/arcade`);
      await dismissCookies(page);

      await searchDirectory(page, run);
      await expect(cards).toHaveCount(24);
      await more.click();
      await expect(cards).toHaveCount(26);
      await expect(more).toHaveCount(0);
      await expect(cards.filter({ hasText: `Fila ${run}a 26` })).toHaveCount(1);
      await onlyMatches(page, run);
      await noSidewaysScroll(page);

      // The narrow search's own first page, and its own Mais jogos.
      await searchDirectory(page, narrow);
      await expect(cards).toHaveCount(24);
      await onlyMatches(page, narrow);
      await more.click();
      await expect(cards).toHaveCount(25);
      await expect(more).toHaveCount(0);
      await onlyMatches(page, narrow);
      await noSidewaysScroll(page);
    } finally {
      await seeded.remove();
    }
  });
});
