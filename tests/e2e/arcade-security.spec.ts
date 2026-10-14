import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import {
  ARCADE_BROWSER_ARGS,
  ATTACKER_ORIGIN,
  FIXTURE_ORIGIN,
  SITE,
  allowConsent,
  attackerVisits,
  createModerator,
  directive,
  dismissCookies,
  fixtureApp,
  fixtureEvents,
  frameUncovered,
  game,
  gameFrame,
  killApp,
  newScenario,
  openPlayer,
  policies,
  reviveApp,
  setBehaviour,
  signInVerified,
  startPlay,
  testPagePath,
  testRelease,
  waitForFixtureEvent,
  watchUncovered,
  withoutOwnerConsent,
  type Behaviour,
  type FixtureRole,
} from "./fixtures/arcade";

/**
 * Arcade's security properties, in a real browser (arcade.md 12 and the
 * acceptance list in arcade-contract.md 6).
 *
 * The games come from `scripts/testing/arcade-fixture-server.ts`, which the
 * config starts: the developer at http://arcade-fixture.localhost:3201 and
 * the attacker at http://arcade-evil.localhost:3202, both cross-site to the
 * site under test. Each spec makes its own release on its own scenario path
 * and plays it in the owner's test mode, whose document is pinned exactly
 * like the live one, so the specs are independent and can run one at a time
 * or side by side. The kill spec uses the attacker origin's app, so closing
 * it never closes a game another spec is playing.
 *
 * Desktop Chromium only: these are properties of the browser and the headers,
 * not of the layout, and Chromium on a phone is the same engine. The flow
 * specs cover the phone layout.
 *
 * Run one at a time against a built server (`npm run e2e:serve`):
 *   npx playwright test tests/e2e/arcade-security.spec.ts --project=desktop-chromium
 */

// A browser option forces a worker of its own, so it is set for the file.
test.use({ launchOptions: { args: ARCADE_BROWSER_ARGS } });

test.describe("Arcade security", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.skip(
    ({ isMobile }) => isMobile,
    "browser properties; the flow specs cover phones",
  );

  const accounts: TestAccount[] = [];
  test.afterEach(async () => {
    for (const account of accounts.splice(0)) await destroyAccount(account);
  });

  /** A release of the origin's app on a fresh scenario, signed in as its owner. */
  async function playable(
    context: BrowserContext,
    behaviour: Behaviour,
    role: FixtureRole = "developer",
  ) {
    const app = await fixtureApp(role);
    const scenario = await newScenario("normal", role);
    // Checked while it behaves, then switched: a game that changes after
    // its check is the case these specs are about.
    const release = await testRelease(app, scenario);
    if (behaviour !== "normal")
      await setBehaviour(scenario.id, behaviour, role);
    await signInVerified(context, app.owner);
    return { app, scenario, release, path: testPagePath(release) };
  }

  /** Waits for the game's frame to be gone from the page. */
  async function unmounted(page: Page, timeout = 15_000) {
    await expect(gameFrame(page)).toHaveCount(0, { timeout });
  }

  test("a game reaches a verified identity through the JWKS, and nothing more", async ({
    page,
    context,
  }) => {
    const { app, scenario, path } = await playable(context, "normal");
    // The owner's Permitir from an earlier run would answer this one with no
    // dialog at all, and the flows spec revokes it for its own dialog.
    const verdict = await withoutOwnerConsent(app, async () => {
      await openPlayer(page, path);
      await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
      await expect.poll(() => frameUncovered(page)).toBe(true);

      await game(page).locator("#authorize").click();
      await allowConsent(page);
      await waitForFixtureEvent({ scenario: scenario.id, kind: "authorized" });

      await game(page).locator("#identity").click();
      return waitForFixtureEvent(
        { scenario: scenario.id, kind: "identity" },
        () => true,
      );
    });
    // Verified by the game's server with the SDK, against the site's JWKS,
    // for this app's audience and the nonce that server issued.
    expect(verdict.data).toMatchObject({
      ok: true,
      appId: app.id,
      mode: "test",
    });
    expect(String(verdict.data?.subject)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
    );
    // A pairwise id and a nickname: never the account, its email or its age.
    expect(String(verdict.data?.subject)).not.toBe(app.owner.id);
    const told = JSON.stringify(verdict.data);
    expect(told).not.toContain(app.owner.email);
    expect(told).not.toContain(app.owner.username);
    await expect(game(page).locator("#status")).toHaveText(/^verified /);
  });

  test("the frame stays covered until the handshake", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "slow-handshake");
    await page.goto(path);
    await dismissCookies(page);
    const everUncovered = await watchUncovered(page);
    await startPlay(page);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "loaded" });
    // Loaded and drawing, but not yet introduced: the cover stays.
    await page.waitForTimeout(1_500);
    expect(await everUncovered()).toBe(false);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
    await expect.poll(() => frameUncovered(page)).toBe(true);
  });

  test("a page that never shakes hands is never shown", async ({
    page,
    context,
  }) => {
    test.setTimeout(90_000);
    const { scenario, path } = await playable(context, "no-handshake");
    await page.goto(path);
    await dismissCookies(page);
    const everUncovered = await watchUncovered(page);
    await startPlay(page);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "loaded" });
    await expect(page.getByText("O jogo não carregou")).toBeVisible({
      timeout: 45_000,
    });
    expect(await everUncovered()).toBe(false);
  });

  test("a game that later answers 302 to the attacker is never visible", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "redirect-evil");
    const blocked: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|frame-src/i.test(message.text()))
        blocked.push(message.text());
    });
    await page.goto(path);
    await dismissCookies(page);
    const everUncovered = await watchUncovered(page);
    await startPlay(page);
    // The frame asked the developer, which answered with the redirect (the
    // launch parameters tell the frame's request from the server's check)...
    await waitForFixtureEvent(
      { scenario: scenario.id, kind: "request" },
      (event) => String(event.data?.query).includes("frame_id="),
    );
    await page.waitForTimeout(5_000);
    // ...and the browser never followed it: frame-src names only the
    // developer's origin, so the attacker saw no request at all.
    expect(await attackerVisits(scenario.id)).toEqual([]);
    expect(
      page.frames().some((frame) => frame.url().startsWith(ATTACKER_ORIGIN)),
    ).toBe(false);
    expect(await everUncovered()).toBe(false);
    expect(blocked.length).toBeGreaterThan(0);
  });

  for (const [behaviour, announced] of [
    ["self-navigate", "navigating"],
    ["reload", "reloading"],
  ] as const)
    test(`a game that ${behaviour === "reload" ? "reloads itself" : "navigates itself"} is unmounted`, async ({
      page,
      context,
    }) => {
      const { scenario, path } = await playable(context, behaviour);
      await openPlayer(page, path);
      await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
      await waitForFixtureEvent({ scenario: scenario.id, kind: announced });
      // A second load is proof the document changed (arcade.md 4.4).
      await unmounted(page);
      await expect(page.getByText("O jogo foi reiniciado")).toBeVisible();
      await expect(
        page
          .locator("[data-arcade-cover]")
          .getByRole("button", { name: /^Jogar de novo$/ }),
      ).toBeVisible();
    });

  test("a flood of messages before the handshake unmounts the frame unseen", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "flood");
    await page.goto(path);
    await dismissCookies(page);
    const everUncovered = await watchUncovered(page);
    await startPlay(page);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "flooded" });
    await unmounted(page);
    expect(await everUncovered()).toBe(false);
  });

  test("a handshake with another frame id is refused unseen", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "wrong-frame-id");
    await page.goto(path);
    await dismissCookies(page);
    const everUncovered = await watchUncovered(page);
    await startPlay(page);
    await waitForFixtureEvent({
      scenario: scenario.id,
      kind: "handshake-sent",
    });
    await unmounted(page);
    expect(await everUncovered()).toBe(false);
    expect(
      (await fixtureEventsOf(scenario.id)).some(
        (event) => event.kind === "ready",
      ),
    ).toBe(false);
  });

  test("a flood of commands closes the game", async ({ page, context }) => {
    const { scenario, path } = await playable(context, "flood-commands");
    // Seen from the host: the frame goes in the same task as the close, so
    // the game's document is gone before its own commands settle and it can
    // never say how many were answered. Asked before the launch, as the
    // flood follows the handshake at once.
    const violation = page.waitForRequest(
      (request) =>
        new URL(request.url()).pathname === "/api/arcade/violation" &&
        request.method() === "POST" &&
        (request.postData() ?? "").includes('"flood"'),
      { timeout: 60_000 },
    );
    // A launch that fails leaves this wait behind; it must not fail the run.
    violation.catch(() => {});
    await openPlayer(page, path);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
    // 20 a second with a burst of 50, then CLOSE 4002 (arcade.md 4.4).
    await violation;
    await unmounted(page);
    await expect(page.locator("[data-arcade-cover]")).toContainText(
      "O jogo foi fechado",
    );
  });

  test("window.open, top.location, alert and fullscreen all fail inside the frame", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "normal");
    await openPlayer(page, path);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
    await expect.poll(() => frameUncovered(page)).toBe(true);
    const url = page.url();
    const popups: string[] = [];
    context.on("page", (opened) => popups.push(opened.url()));
    const dialogs: string[] = [];
    page.on("dialog", (dialog) => {
      dialogs.push(dialog.message());
      void dialog.dismiss();
    });

    // Clicks, so the frame has user activation and only the sandbox and the
    // ceiling can be what refuses.
    for (const button of [
      "#try-open",
      "#try-top",
      "#try-alert",
      "#try-fullscreen",
    ])
      await game(page).locator(button).click();
    await expect
      .poll(async () => (await fixtureEventsOf(scenario.id, "escape")).length, {
        timeout: 15_000,
      })
      .toBe(4);
    const outcomes = Object.fromEntries(
      (await fixtureEventsOf(scenario.id, "escape")).map((event) => [
        String(event.data?.kind),
        event.data,
      ]),
    );

    expect(popups).toEqual([]);
    expect(outcomes["window.open"]?.returned ?? null).toBeNull();
    // Whether the setter throws or is ignored, the tab stays on uloggd.
    expect(outcomes["top.location"]).toBeTruthy();
    expect(page.url()).toBe(url);
    expect(dialogs).toEqual([]);
    expect(
      outcomes.alert?.threw ?? Number(outcomes.alert?.blockedMs) < 100,
    ).toBeTruthy();
    expect(outcomes.fullscreen?.fullscreen ?? false).toBe(false);
    expect(await page.evaluate(() => document.fullscreenElement)).toBeNull();
    expect(await attackerVisits(scenario.id)).toEqual([]);
    await expect(gameFrame(page)).toHaveCount(1);
  });

  test("the game cannot frame uloggd, and uloggd inside it is signed out", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "frame-uloggd");
    // What the browser sent to uloggd on the game's behalf.
    const sent: { url: string; cookie: string }[] = [];
    page.on("request", async (request) => {
      if (!request.url().startsWith(SITE)) return;
      try {
        if (request.frame() === page.mainFrame()) return;
        sent.push({
          url: request.url(),
          cookie: (await request.allHeaders()).cookie ?? "",
        });
      } catch {
        // A request with no frame (a worker's) is not the game's.
      }
    });
    await openPlayer(page, path);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
    const fetched = await waitForFixtureEvent({
      scenario: scenario.id,
      kind: "nested-fetch",
    });
    await page.waitForTimeout(2_000);

    // frame-ancestors on every page ('self') and on /api ('none') refuse it,
    // so no uloggd document renders inside the game.
    for (const frame of page.frames()) {
      if (frame === page.mainFrame()) continue;
      expect(frame.url().startsWith(SITE), frame.url()).toBe(false);
    }
    // And the session cookie is Lax, so nothing uloggd answered there knew
    // who was playing; the game could not read the answer either.
    for (const request of sent)
      expect(request.cookie, request.url).not.toMatch(/uloggd\.session_token/);
    expect(
      fetched.data?.type === "opaque" || fetched.data?.failed,
    ).toBeTruthy();
  });

  test("the player document has exactly one CSP, framing only the pinned origin", async ({
    page,
    context,
  }) => {
    const { app, path } = await playable(context, "normal");
    // A forged pinned header is the proxy's to drop.
    await page.setExtraHTTPHeaders({
      "x-uloggd-frame-origin": ATTACKER_ORIGIN,
    });
    const response = await page.goto(path);
    expect(response?.status()).toBe(200);
    const headers = await response!.headersArray();
    const found = policies(headers);
    expect(found).toHaveLength(1);
    expect(directive(found[0], "frame-src")).toEqual([FIXTURE_ORIGIN]);
    expect(directive(found[0], "frame-ancestors")).toEqual(["'none'"]);
    const header = (name: string) =>
      headers
        .filter((entry) => entry.name.toLowerCase() === name)
        .map((entry) => entry.value);
    expect(header("x-frame-options")).toEqual(["DENY"]);
    expect(header("cross-origin-opener-policy")).toEqual(["same-origin"]);
    expect(header("permissions-policy")[0]).toContain("camera=()");
    expect(header("cache-control").join(",")).toContain("no-store");

    // Nothing to pin: a release nobody may test.
    const other = await page.goto(
      `/pt-BR/developers/applications/${app.id}/arcade/test/00000000-0000-4000-8000-000000000000`,
    );
    const none = policies(await other!.headersArray());
    expect(none).toHaveLength(1);
    expect(directive(none[0], "frame-src")).toEqual(["'none'"]);
    await page.setExtraHTTPHeaders({});

    // The store page keeps the site policy, once, and drops its opener.
    const store = await page.goto(`/pt-BR/arcade/${app.slug}`);
    const site = policies(await store!.headersArray());
    expect(site).toHaveLength(1);
    expect(directive(site[0], "frame-src")).not.toContain(FIXTURE_ORIGIN);
    expect(directive(site[0], "frame-ancestors")).toEqual(["'self'"]);
    expect(await store!.headerValue("cross-origin-opener-policy")).toBe(
      "same-origin",
    );
  });

  test("a dotted slug answers 404, and a forged pinned header frames nothing", async ({
    page,
    context,
  }) => {
    const player = await createAccount("arcplay");
    accounts.push(player);
    await signIn(context, player);

    // Never reaches the proxy (its matcher skips dotted paths), so the page
    // itself has to refuse it.
    const dotted = await page.goto("/pt-BR/arcade/star.hopper/play");
    expect(dotted?.status()).toBe(404);
    await expect(gameFrame(page)).toHaveCount(0);

    // A valid path whose app does not exist, with an origin offered in the
    // header the page trusts: the proxy drops it, so the document pins
    // nothing and the page mounts no frame.
    await page.setExtraHTTPHeaders({ "x-uloggd-frame-origin": FIXTURE_ORIGIN });
    const unknown = await page.goto("/pt-BR/arcade/no-such-game-e2e/play");
    const found = policies(await unknown!.headersArray());
    expect(found).toHaveLength(1);
    expect(directive(found[0], "frame-src")).toEqual(["'none'"]);
    await page
      .locator("[data-arcade-cover]")
      .getByRole("button", { name: /^Jogar$/ })
      .click({ timeout: 5_000 })
      .catch(() => {});
    await page.waitForTimeout(2_000);
    await expect(gameFrame(page)).toHaveCount(0);
  });

  test("a soft navigation to the player heals, and leaving through the app reloads", async ({
    page,
    context,
  }) => {
    const { path } = await playable(context, "normal");
    await page.goto("/pt-BR");
    await dismissCookies(page);

    // A client navigation would keep the home page's policy; the player
    // notices and loads itself in full (arcade.md 4.1).
    const healed = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === path &&
        response.request().resourceType() === "document",
    );
    await page.evaluate((target) => {
      (
        window as unknown as { next: { router: { push(href: string): void } } }
      ).next.router.push(target);
    }, path);
    const document = await healed;
    expect(
      directive(policies(await document.headersArray())[0], "frame-src"),
    ).toEqual([FIXTURE_ORIGIN]);
    await expect
      .poll(() => navigationPath(page), { timeout: 15_000 })
      .toBe(path);
    // The router exists before the page hydrates, and a push made in
    // between fetches the next page without ever committing it. Jogar on
    // the cover is only drawn once the player has hydrated.
    await expect(
      page
        .locator("[data-arcade-cover]")
        .getByRole("button", { name: /^Jogar$/ }),
    ).toBeVisible({ timeout: 15_000 });

    // Out the same way: the site's own router leaving the player becomes a
    // full load, so the next page gets its own policy back.
    const left = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/pt-BR" &&
        response.request().resourceType() === "document",
    );
    await page.evaluate(() => {
      (
        window as unknown as { next: { router: { push(href: string): void } } }
      ).next.router.push("/pt-BR");
    });
    const home = await left;
    expect(
      directive(policies(await home.headersArray())[0], "frame-src"),
    ).not.toContain(FIXTURE_ORIGIN);
    await expect
      .poll(() => navigationPath(page), { timeout: 15_000 })
      .toBe("/pt-BR");
  });

  test("a player page opened by the developer has no opener, and cannot be steered", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "normal");
    await page.goto(
      `${ATTACKER_ORIGIN}/open-uloggd?scenario=${scenario.id}&target=${encodeURIComponent(SITE + path)}`,
    );
    const [popup] = await Promise.all([
      context.waitForEvent("page"),
      page.locator("#open").click(),
    ]);
    await popup.waitForLoadState("domcontentloaded");
    expect(new URL(popup.url()).pathname).toBe(path);
    expect(await popup.evaluate(() => window.opener)).toBeNull();

    await page.locator("#navigate").click();
    await waitForFixtureEvent({ scenario: scenario.id, kind: "steer" });
    await page.waitForTimeout(2_000);
    expect(new URL(popup.url()).pathname).toBe(path);
    expect(
      (await attackerVisits(scenario.id)).filter(
        (visit) => visit.data?.via === "opener",
      ),
    ).toEqual([]);
    await page.locator("#inspect").click();
    const inspected = await waitForFixtureEvent({
      scenario: scenario.id,
      kind: "inspect",
    });
    // COOP severs the opener's handle: from its side the window is gone.
    expect(inspected.data?.closed).toBe(true);
  });

  test("coming back to the player from the history never shows the old frame", async ({
    page,
    context,
  }) => {
    const { scenario, path } = await playable(context, "normal");
    await openPlayer(page, path);
    await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
    await page.evaluate(() => {
      (window as unknown as { __arcadeMarker?: number }).__arcadeMarker = 1;
    });
    await page.goto("/pt-BR");
    await page.goBack();
    // Restored from the back/forward cache or not, the document is a new
    // one (pageshow with persisted reloads), and the frame waits for a new
    // Jogar.
    await expect
      .poll(() =>
        page
          .evaluate(
            () =>
              (window as unknown as { __arcadeMarker?: number })
                .__arcadeMarker ?? null,
          )
          // The restored page reloading itself can destroy the context
          // mid-call, and expect.poll does not retry a callback that
          // throws; anything but null keeps it polling.
          .catch(() => "reloading"),
      )
      .toBeNull();
    expect(await navigationPath(page)).toBe(path);
    await expect(gameFrame(page)).toHaveCount(0);
  });

  test("a kill closes a running game within 60 s and refuses the next launch", async ({
    page,
    context,
    browser,
  }) => {
    test.setTimeout(180_000);
    // A kill an interrupted run never lifted would refuse this launch.
    await reviveApp(await fixtureApp("attacker"));
    const { app, scenario, path } = await playable(
      context,
      "normal",
      "attacker",
    );
    const moderator = await createModerator();
    accounts.push(moderator);
    const staff = await browser.newContext();
    try {
      await openPlayer(page, path);
      await waitForFixtureEvent({ scenario: scenario.id, kind: "ready" });
      await signInVerified(staff, moderator);
      const started = Date.now();
      await killApp(staff, app);
      // The heartbeat is 5 s under E2E; the app's cached state lives 30 s at
      // most, and the console's action forgets it at once.
      await unmounted(page, 60_000);
      expect(Date.now() - started).toBeLessThan(60_000);

      // A new launch is refused at once.
      await page.reload();
      await startPlay(page).catch(() => {});
      await page.waitForTimeout(3_000);
      await expect(gameFrame(page)).toHaveCount(0);
    } finally {
      await staff.close();
      await reviveApp(app);
    }
  });
});

/**
 * The path of the document the page is showing (a soft navigation keeps the
 * old one). Null while a full load replaces the document: `expect.poll` does
 * not retry a callback that throws, and the context it ran in is gone.
 */
function navigationPath(page: Page) {
  return page
    .evaluate(() => {
      const [entry] = performance.getEntriesByType(
        "navigation",
      ) as PerformanceNavigationTiming[];
      return entry ? new URL(entry.name).pathname : null;
    })
    .catch(() => null);
}

/** One scenario's events, of one kind when asked. */
function fixtureEventsOf(scenario: string, kind?: string) {
  return fixtureEvents(kind ? { scenario, kind } : { scenario });
}
