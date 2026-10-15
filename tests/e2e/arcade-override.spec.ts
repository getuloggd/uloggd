import { expect, test, type Page } from "@playwright/test";
import { canSignIn, createAccount, destroyAccount } from "./fixtures/account";
import {
  ARCADE_BROWSER_ARGS,
  FIXTURE_ORIGIN,
  LOCAL_ORIGIN,
  acceptNoticeAfter,
  allowConsent,
  createOverrideApp,
  directive,
  dismissCookies,
  fixtureApp,
  fixtureEvents,
  frameUncovered,
  game,
  gameFrame,
  newScenario,
  openPlayer,
  overridePlayPath,
  overridePortalPath,
  policies,
  removeOverrideApp,
  setLocalApp,
  signInVerified,
  waitForFixtureEvent,
  type OverrideApp,
} from "./fixtures/arcade";

/**
 * The development URL (arcade.md 7) in a real browser: the owner points an
 * app at a game on their own machine, opens it in its own player document,
 * and nobody else can.
 *
 * The game is on the fixture's third origin, http://arcade-dev.localhost:3203
 * (scripts/testing/arcade-fixture-server.ts): the same game and backend as
 * the developer origin, with no proof file and outside ARCADE_E2E_ORIGINS, so
 * no release can name it and only a development URL opens it. The app is
 * this spec's own (`createOverrideApp`), with its own publisher, a draft
 * release to borrow from, and a live release on an https origin of its own,
 * so the live page has an origin of its own to keep pinning.
 *
 * Not testable here: Chrome's Local Network Access prompt and mixed
 * content. The site under test is http://localhost, already on loopback,
 * so the frame reaches no more private an address space than its parent
 * and the browser has nothing to ask; and an http page framing http is not
 * mixed. Both are a manual check after a deploy, from https://uloggd.com to
 * a game on localhost (docs/operations/arcade.md).
 *
 * Desktop Chromium only: the headers and the frame are properties of the
 * browser, and the one layout check sets a phone's width itself. The tests
 * run in order on one app and one saved URL. Before a run, clear port 3100
 * and restart a fixture server started before the third origin existed
 * (Playwright reuses a running one), then:
 *   npx playwright test tests/e2e/arcade-override.spec.ts --project=desktop-chromium
 */

test.use({ launchOptions: { args: ARCADE_BROWSER_ARGS } });

const LANG = "pt-BR";
const LOCAL_HOST = new URL(LOCAL_ORIGIN).host;

test.describe("Arcade development URL", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.skip(
    ({ isMobile }) => isMobile,
    "browser properties; the portal check sets a phone's width itself",
  );
  test.describe.configure({ mode: "serial" });

  let ownApp: OverrideApp | undefined;
  let scenario: { id: string; entryUrl: string };

  test.beforeAll(async ({ browserName }, info) => {
    test.skip(
      browserName !== "chromium" || info.project.use.isMobile === true,
      "desktop Chromium only",
    );
    // A fresh database makes the developer fixture's app first, check and
    // all, which is what holds 3201 for the origin_in_use refusal below.
    test.setTimeout(300_000);
    await fixtureApp("developer");
    ownApp = await createOverrideApp();
    // The local game says it is this app, and its backend verifies this
    // app's tokens; it still serves no proof file.
    await setLocalApp(ownApp.id);
    scenario = await newScenario("normal", "local");
  });

  test.afterAll(async () => {
    if (ownApp) await removeOverrideApp(ownApp);
  });

  /** The app, which beforeAll made or the test was skipped. */
  const made = () => {
    if (!ownApp) throw new Error("The development URL app was not made");
    return ownApp;
  };

  test("the owner sets a development URL with a draft base release, and the rules refuse what is not theirs", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const app = made();
    await signInVerified(context, app.owner);
    await page.goto(overridePortalPath(app, LANG));
    await dismissCookies(page);

    await expect(page.locator('[data-arcade-page="override"]')).toBeVisible();
    await expect(
      page.getByRole("heading", {
        name: "URL de desenvolvimento",
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.locator("[data-arcade-override]")).toHaveAttribute(
      "data-arcade-override",
      "none",
    );
    await expect(page.locator('[data-override-line="none"]')).toHaveText(
      "Nenhuma URL de desenvolvimento definida.",
    );
    // Nothing saved, nothing to open.
    await expect(
      page.getByRole("button", { name: "Abrir no uloggd" }),
    ).toBeDisabled();
    // The newest draft is the base the form starts on.
    await expect(
      page.getByRole("combobox", { name: "Lançamento base" }),
    ).toContainText(`Lançamento ${app.draft.number}`);

    const form = page.getByRole("form", { name: "URL de desenvolvimento" });
    const url = form.getByLabel("URL do jogo", { exact: true });

    // The site's own hostname, on another port: cookies do not care about
    // ports, so a game there would be same-site with uloggd.
    const sameHost = await save(page, app, "http://localhost:3203/");
    expect(sameHost.status).toBe(400);
    expect(sameHost.reason).toBe("url_denied");
    await expect(form.locator("[data-field-error]")).toContainText(
      "Este endereço não é aceito.",
    );
    await expect(url).toHaveAttribute("aria-invalid", "true");

    // The developer fixture's origin, held by another publisher's app.
    const taken = await save(page, app, `${FIXTURE_ORIGIN}/s/override-taken/`);
    expect(taken.status).toBe(409);
    expect(taken.reason).toBe("origin_in_use");
    await expect(form.locator("[data-field-error]")).toContainText(
      "Esta origem já pertence a outro aplicativo.",
    );
    await expect(page.locator("[data-arcade-override]")).toHaveAttribute(
      "data-arcade-override",
      "none",
    );

    // The developer's own machine: saved for 24 hours.
    const saved = await save(page, app, scenario.entryUrl);
    expect(saved.status).toBe(200);
    await expect(page.getByText("URL salva.", { exact: true })).toBeVisible();
    await expect(page.locator("[data-arcade-override]")).toHaveAttribute(
      "data-arcade-override",
      "active",
    );
    await expect(page.locator("[data-override-host]")).toHaveText(LOCAL_HOST);
    await expect(
      page.getByText(`Lançamento base ${app.draft.number}`, { exact: true }),
    ).toBeVisible();
    // Neither refusal spent one of the 20 saves a day.
    await expect(page.locator("[data-override-changes]")).toHaveText(
      "Restam 19 alterações hoje.",
    );
    await expect(page.locator("[data-override-notes]")).toBeVisible();
    await expect(page.locator("[data-override-loopback]")).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Abrir no uloggd" }),
    ).toHaveAttribute("href", overridePlayPath(app, LANG));
  });

  test("Abrir no uloggd loads its own player document, and the game hands over a token in test mode", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const app = made();
    await signInVerified(context, app.owner);
    await page.goto(overridePortalPath(app, LANG));
    await dismissCookies(page);
    const since = await lastSeq(scenario.id);

    // A full load, which is what gives the player its own policy.
    const playPath = overridePlayPath(app, LANG);
    const loaded = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === playPath &&
        response.request().resourceType() === "document",
    );
    // The link leaves the play intent, so the player launches by itself.
    await acceptNoticeAfter(page, () =>
      page.getByRole("link", { name: "Abrir no uloggd" }).click(),
    );
    const document = await loaded;
    expect(document.status()).toBe(200);
    const headers = await document.headersArray();
    const found = policies(headers);
    expect(found).toHaveLength(1);
    expect(directive(found[0], "frame-src")).toEqual([LOCAL_ORIGIN]);
    expect(directive(found[0], "frame-ancestors")).toEqual(["'none'"]);
    expect(header(headers, "x-frame-options")).toEqual(["DENY"]);
    expect(header(headers, "cross-origin-opener-policy")).toEqual([
      "same-origin",
    ]);
    expect(header(headers, "cache-control").join(",")).toContain("no-store");
    // The ceiling, except that the owner's loopback game may reach the
    // owner's machine; the LAN never.
    const permissions = features(headers);
    expect(permissions).toContain(`loopback-network=("${LOCAL_ORIGIN}")`);
    expect(permissions).toContain(`local-network-access=("${LOCAL_ORIGIN}")`);
    expect(permissions).toContain("local-network=()");
    expect(permissions).toContain("camera=()");

    // The handshake, in test mode.
    await expect(page.locator('[data-arcade-player="override"]')).toBeVisible();
    const opened = await waitForFixtureEvent(
      { scenario: scenario.id, kind: "loaded" },
      (event) => event.seq > since,
    );
    expect(opened.origin).toBe("local");
    expect(opened.data?.params).toMatchObject({ mode: "test" });
    await expect(gameFrame(page)).toHaveAttribute("src", /[?&]mode=test(&|$)/);
    await waitForFixtureEvent(
      { scenario: scenario.id, kind: "ready" },
      (event) => event.seq > since,
    );
    await expect.poll(() => frameUncovered(page)).toBe(true);
    // The frame's half of Local Network Access: its own origin, by name.
    const allow = ((await gameFrame(page).getAttribute("allow")) ?? "")
      .split(";")
      .map((entry) => entry.trim());
    expect(allow).toContain(`loopback-network ${LOCAL_ORIGIN}`);
    expect(allow).toContain(`local-network-access ${LOCAL_ORIGIN}`);
    expect(allow).not.toContain("local-network-access 'none'");
    expect(allow.some((entry) => entry.startsWith("local-network "))).toBe(
      false,
    );

    // The striped bar, the host with its port, and no report of one's own game.
    await expect(page.locator("[data-arcade-test-bar]")).toHaveText(
      "Modo de teste: URL de desenvolvimento, só você vê isto. Não digite senhas.",
    );
    await expect(page.locator("[data-arcade-bar-host]")).toHaveText(LOCAL_HOST);
    await expect(
      page.getByRole("button", { name: "Denunciar" }),
    ).toBeDisabled();

    // Consent says the version was not reviewed...
    await game(page).locator("#authorize").click();
    await expect(page.locator("[data-arcade-host-dialog]")).toContainText(
      "Versão não revisada.",
    );
    await allowConsent(page);
    await waitForFixtureEvent(
      { scenario: scenario.id, kind: "authorized" },
      (event) => event.seq > since,
    );
    // ...and the game's server verifies the token, test mode allowed, for
    // this app, against the site's JWKS.
    await game(page).locator("#identity").click();
    const verdict = await waitForFixtureEvent(
      { scenario: scenario.id, kind: "identity" },
      (event) => event.seq > since,
    );
    expect(verdict.origin).toBe("local");
    expect(verdict.data).toMatchObject({
      ok: true,
      appId: app.id,
      mode: "test",
    });
    await expect(game(page).locator("#status")).toHaveText(/^verified /);
  });

  test("anyone else opening the player gets a 404 that frames nothing", async ({
    page,
    context,
  }) => {
    const app = made();
    const stranger = await createAccount("arcstranger");
    try {
      // Every factor, so only ownership can be what refuses.
      await signInVerified(context, stranger);
      const response = await page.goto(overridePlayPath(app, LANG));
      expect(response?.status()).toBe(404);
      const headers = await response!.headersArray();
      const found = policies(headers);
      expect(found).toHaveLength(1);
      expect(directive(found[0], "frame-src")).toEqual(["'none'"]);
      expect(features(headers)).toContain("loopback-network=()");
      expect(features(headers).join(", ")).not.toContain(LOCAL_ORIGIN);
      await expect(gameFrame(page)).toHaveCount(0);
    } finally {
      await destroyAccount(stranger);
    }
  });

  test("the app's live page still pins the live origin, and its test page never the development URL", async ({
    page,
    context,
  }) => {
    const app = made();
    await signInVerified(context, app.owner);
    // Still saved and ready, so whatever follows is not for want of one.
    const read = await context.request.get(
      `/api/v1/account/apps/${app.id}/arcade/override`,
    );
    expect(read.ok()).toBe(true);
    expect((await read.json()).data.override).toMatchObject({
      origin: LOCAL_ORIGIN,
      ready: true,
    });

    const live = await page.goto(`/${LANG}/arcade/${app.slug}/play`);
    expect(live?.status()).toBe(200);
    const liveHeaders = await live!.headersArray();
    const livePolicies = policies(liveHeaders);
    expect(livePolicies).toHaveLength(1);
    expect(directive(livePolicies[0], "frame-src")).toEqual([app.liveOrigin]);
    expect(features(liveHeaders)).toContain("loopback-network=()");
    expect(features(liveHeaders)).toContain("local-network-access=()");

    // The base release was never checked, so its own test page frames
    // nothing; borrowing its manifest gave it nothing of the URL's.
    const tested = await page.goto(
      `/${LANG}/developers/applications/${app.id}/arcade/test/${app.draft.id}`,
    );
    const testHeaders = await tested!.headersArray();
    const testPolicies = policies(testHeaders);
    expect(testPolicies).toHaveLength(1);
    expect(directive(testPolicies[0], "frame-src")).toEqual(["'none'"]);
    expect(features(testHeaders)).toContain("loopback-network=()");
  });

  test("the portal page fits a phone at 375 px and a desktop, with no sideways scroll", async ({
    page,
    context,
  }) => {
    const app = made();
    await signInVerified(context, app.owner);
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto(overridePortalPath(app, LANG));
    await dismissCookies(page);
    await expect(page.locator("[data-arcade-override]")).toHaveAttribute(
      "data-arcade-override",
      "active",
    );
    await expect(page.locator("[data-arcade-guide]")).toBeVisible();
    await noSidewaysScroll(page);
    const open = page.getByRole("link", { name: "Abrir no uloggd" });
    await open.scrollIntoViewIfNeeded();
    const box = await open.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.locator("[data-override-host]")).toBeVisible();
    await noSidewaysScroll(page);
  });

  test("Remover closes the running game at its next heartbeat, and the player then frames nothing", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const app = made();
    await signInVerified(context, app.owner);
    const since = await lastSeq(scenario.id);
    // The first-play notice was accepted in the test before; openPlayer
    // accepts it again if this test runs alone.
    await openPlayer(page, overridePlayPath(app, LANG));
    await waitForFixtureEvent(
      { scenario: scenario.id, kind: "ready" },
      (event) => event.seq > since,
    );
    await expect.poll(() => frameUncovered(page)).toBe(true);

    // The owner removes it from the portal in another tab, as they would.
    const portal = await context.newPage();
    try {
      await portal.goto(overridePortalPath(app, LANG));
      await dismissCookies(portal);
      const cleared = portal.waitForResponse(
        (response) =>
          new URL(response.url()).pathname ===
            `/api/v1/account/apps/${app.id}/arcade/override` &&
          response.request().method() === "DELETE",
      );
      await portal
        .getByRole("button", { name: "Remover", exact: true })
        .click();
      expect((await cleared).ok()).toBe(true);
      const clearedAt = Date.now();
      await expect(
        portal.getByText("URL removida.", { exact: true }),
      ).toBeVisible();
      await expect(portal.locator("[data-arcade-override]")).toHaveAttribute(
        "data-arcade-override",
        "none",
      );

      // The E2E heartbeat is 5 s. A beat already in flight may have read the
      // URL before it went, so the beat after it is the one that must close
      // the game: within 12 s, never a third beat.
      await expect(gameFrame(page)).toHaveCount(0, { timeout: 12_000 });
      expect(Date.now() - clearedAt).toBeLessThan(12_000);
      await expect(page.locator("[data-arcade-cover]")).toContainText(
        "O jogo foi encerrado",
      );
    } finally {
      await portal.close();
    }

    // Loaded again, the document pins nothing and says why.
    const again = await page.reload();
    const headers = await again!.headersArray();
    const found = policies(headers);
    expect(found).toHaveLength(1);
    expect(directive(found[0], "frame-src")).toEqual(["'none'"]);
    expect(features(headers)).toContain("loopback-network=()");
    // For a moment after the load, the server's streamed copy of the player
    // (with its own cover) still sits hidden in the page.
    await expect(
      page.locator("[data-arcade-cover]").filter({ visible: true }),
    ).toContainText("Nenhuma URL de desenvolvimento ativa");
    await expect(gameFrame(page)).toHaveCount(0);
  });
});

/**
 * Types a URL into the form and presses Salvar; the route's answer, with the
 * refusal's reason when it refused.
 */
async function save(page: Page, app: OverrideApp, url: string) {
  const form = page.getByRole("form", { name: "URL de desenvolvimento" });
  await form.getByLabel("URL do jogo", { exact: true }).fill(url);
  const answered = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname ===
        `/api/v1/account/apps/${app.id}/arcade/override` &&
      response.request().method() === "PUT",
  );
  await form.getByRole("button", { name: "Salvar", exact: true }).click();
  const response = await answered;
  const body = (await response.json().catch(() => null)) as {
    error?: { reason?: string };
  } | null;
  return { status: response.status(), reason: body?.error?.reason ?? null };
}

/** The newest event the fixture holds for a scenario, so a wait reads only what follows. */
async function lastSeq(scenario: string) {
  return Math.max(0, ...(await fixtureEvents({ scenario })).map((e) => e.seq));
}

/** Every value of one response header. */
function header(headers: { name: string; value: string }[], name: string) {
  return headers
    .filter((entry) => entry.name.toLowerCase() === name)
    .map((entry) => entry.value);
}

/** The Permissions-Policy entries of a response, one header expected. */
function features(headers: { name: string; value: string }[]) {
  const found = header(headers, "permissions-policy");
  expect(found).toHaveLength(1);
  return found[0].split(",").map((entry) => entry.trim());
}

async function noSidewaysScroll(page: Page) {
  const overflow = await page.evaluate(
    () =>
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
}
