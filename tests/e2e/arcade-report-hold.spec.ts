import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import {
  ARCADE_BROWSER_ARGS,
  SITE,
  acceptNoticeAfter,
  createModerator,
  creditWait,
  dismissCookies,
  fixtureApp,
  frameUncovered,
  gameFrame,
  signInVerified,
  withArcadeSettings,
  withLiveLock,
  type ArcadeApp,
} from "./fixtures/arcade";

/**
 * Report holds (0132, arcade.md 10.4) end to end, on the fixture's live
 * game: two reporters the hold trusts (accounts older than a week, with a
 * verified email, each with half a minute of play this week) report it for
 * a scam through the report route, which schedules a hold that the console
 * shows as due; the worker's minute (`settle_arcade_report_holds`, which
 * `npm run e2e:serve` does not run, so the spec runs it) hides the game,
 * and a play in progress closes with CLOSE 4010 within the cached state's
 * 30 s and a beat; the developer is told it is out while moderation looks;
 * staff find it under Escondidos por denúncias, read who reported it and
 * why, and Devolver ao ar, with the box ticked that Publicados leaves
 * empty, puts it back and dismisses the reports.
 *
 * The settings it needs (holds on for volume, a low threshold, caps that
 * an earlier run cannot have used up) are changed under the settings lock
 * (`withArcadeSettings`), so it takes turns with every spec that changes
 * them or relies on their defaults, on both projects, and they are put back
 * after. It hides the game the other Arcade specs play for about a minute,
 * so it also holds the lock the player and staff flows take to make that
 * game live (`withLiveLock`): one that finds it hidden waits, then finds it
 * listed again, instead of sending it through review while it is hidden
 * for reports. A play one of them already started could still see the game
 * go, so the local stack runs this spec on its own. Whatever happens, the
 * game leaves as it came, put back before either lock is let go: listed,
 * with no hold due, no release that would shield it from the next run's
 * reports for 7 days, and none of this run's hold lines on its timeline,
 * which the daily caps count.
 */

test.use({ launchOptions: { args: ARCADE_BROWSER_ARGS } });

const LANG = "pt-BR";

/** The game's state as the database keeps it, read as its owner. */
async function appState(app: ArcadeApp) {
  const [row] = await fixtureQuery<{
    status: string;
    hidden_reason: string | null;
    due: boolean;
  }>(
    app.owner,
    `select status::text as status, hidden_reason,
            report_hold_due_at is not null as due
       from public.arcade_apps where id = $2 and profile_id = $1`,
    [app.owner.id, app.id],
  );
  return row;
}

/**
 * The game as it was before any hold: listed again if a hold hid it, no
 * hold due, none released (which would keep the next run's volume hold
 * off for 7 days), and, after `since`, none of the hold's timeline lines.
 */
async function resetHold(app: ArcadeApp, since: string | null) {
  await fixtureQuery(
    app.owner,
    `update public.arcade_apps
        set status = case when status = 'hidden' and hidden_reason = 'reports'
              then 'listed' else status end,
            hidden_reason = case when status = 'hidden' and hidden_reason = 'reports'
              then null else hidden_reason end,
            report_hold_due_at = null,
            report_hold_kind = null,
            report_hold_released_at = null
      where id = $2 and profile_id = $1`,
    [app.owner.id, app.id],
  );
  if (since)
    await fixtureQuery(
      app.owner,
      `delete from public.arcade_app_events e
        using public.arcade_apps a
        where e.app_id = a.id and a.id = $2 and a.profile_id = $1
          and e.at >= $3::timestamptz
          and (e.kind in ('report_hold_capped', 'report_hold_released')
               or (e.kind = 'auto_hidden' and e.metadata ->> 'reason' = 'reports')
               or (e.kind = 'restored' and e.metadata ->> 'release_hold' = 'true'))`,
      [app.owner.id, app.id, since],
    );
}

/** The worker's minute, now: the due hold falls due and is settled. */
async function settleNow(app: ArcadeApp) {
  await fixtureQuery(
    app.owner,
    `update public.arcade_apps set report_hold_due_at = now()
      where id = $2 and profile_id = $1 and report_hold_due_at is not null`,
    [app.owner.id, app.id],
  );
  return fixtureQuery<{ app_id: string }>(
    app.owner,
    "select app_id from private.settle_arcade_report_holds(10) where $1::uuid is not null",
    [app.owner.id],
  );
}

async function listed(page: Page, app: ArcadeApp) {
  return (
    await page.request.get(`${SITE}/api/v1/arcade/apps/${app.slug}`)
  ).ok();
}

test.describe("arcade report holds", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });

  let app: ArcadeApp;

  test.beforeAll(async () => {
    test.setTimeout(4 * 60_000);
    app = await fixtureApp("developer");
  });

  test("trusted reporters hide a live game, its play closes with 4010, and Devolver ao ar puts it back", async ({
    browser,
    page,
    context,
  }, testInfo) => {
    test.setTimeout(5 * 60_000);
    test.skip(
      !(await listed(page, app)),
      "the fixture game is not live; the staff and player flows make it live on a fresh database",
    );
    const mobile = testInfo.project.name.startsWith("mobile");
    if (mobile) await page.setViewportSize({ width: 375, height: 760 });
    const accounts: TestAccount[] = [];
    const contexts: BrowserContext[] = [];
    const plays: string[] = [];
    const open = async () => {
      const one = await browser.newContext({ baseURL: SITE });
      contexts.push(one);
      return one;
    };
    try {
      await withArcadeSettings(
        {
          report_hold_mode: "all",
          report_hold_threshold: 2,
          report_hold_window_hours: 24,
          report_hold_daily_cap: 50,
          report_hold_child_safety_daily_cap: 50,
        },
        async (waited) => {
          creditWait(waited);
          // The hold hides the game the player and staff flows play: their
          // way to make it live waits on this lock, and then finds it listed
          // again rather than sending a game hidden for reports to review.
          await withLiveLock(async (waitedLive) => {
            creditWait(waitedLive);
            let since: string | null = null;
            try {
              // The database's clock, which the timeline lines are dated by.
              [{ at: since }] = await fixtureQuery<{ at: string }>(
                app.owner,
                "select now()::text as at where $1::uuid is not null",
                [app.owner.id],
              );
              // Nothing an interrupted run left holds or shields the game.
              await resetHold(app, null);

              // A player in the game, whose play the hold will close.
              const player = await createAccount("archoldp");
              accounts.push(player);
              await signIn(context, player);
              await page.goto(`/${LANG}/arcade/${app.slug}`);
              await dismissCookies(page);
              await acceptNoticeAfter(page, () =>
                page.locator("[data-arcade-play]").click(),
              );
              await expect
                .poll(() => frameUncovered(page), { timeout: 30_000 })
                .toBe(true);

              // Two reporters the hold trusts, each with a play of this week,
              // report it for a scam: 1.5 each, past the threshold of 2.
              const reporters: TestAccount[] = [];
              for (const label of ["archolda", "archoldb"]) {
                const reporter = await createAccount(label);
                accounts.push(reporter);
                reporters.push(reporter);
                await fixtureQuery(
                  reporter,
                  "update public.profiles set created_at = now() - interval '30 days' where id = $1",
                  [reporter.id],
                );
                const playId = randomUUID();
                await fixtureQuery(
                  reporter,
                  `insert into public.arcade_plays(id, app_id, release_id, profile_id, role, mode,
                       origin, frame_id, started_at, last_seen_at, active_seconds)
                     select $2::uuid, a.id, a.live_release_id, $1, 'player', 'live',
                       r.entry_origin, $4, now() - interval '1 hour', now() - interval '50 minutes', 120
                       from public.arcade_apps a
                       join public.arcade_releases r on r.id = a.live_release_id
                      where a.id = $3`,
                  [
                    reporter.id,
                    playId,
                    app.id,
                    randomBytes(16).toString("base64url").slice(0, 22),
                  ],
                );
                plays.push(playId);
                const reporterContext = await open();
                await signIn(reporterContext, reporter);
                const filed = await reporterContext.request.post(
                  `${SITE}/api/v1/reports`,
                  {
                    data: {
                      on: "ARCADE_APP",
                      id: app.id,
                      reason: "SCAM",
                      details: "O jogo pediu a senha do banco.",
                    },
                  },
                );
                expect(filed.status(), await filed.text()).toBe(201);
              }
              expect((await appState(app)).due).toBe(true);

              // Staff on a passkey session see the hold coming, which the
              // developer is never told of.
              const staff = await createModerator();
              accounts.push(staff);
              const staffContext = await open();
              await signInVerified(staffContext, staff, { passkey: true });
              const consolePage = await staffContext.newPage();
              if (mobile)
                await consolePage.setViewportSize({ width: 375, height: 760 });
              await consolePage.goto(
                `/${LANG}/moderation?view=arcade&arcade=published&app=${app.id}`,
              );
              await dismissCookies(consolePage);
              const opened = consolePage.locator(
                `[data-arcade-published-game="${app.id}"]`,
              );
              await expect(
                opened.locator('[data-report-hold="due"]'),
              ).toHaveText("Ocultação pendente");
              await expect(
                opened.locator('[data-release-hold="due"]'),
              ).toBeVisible();

              // The worker's minute: the game is hidden for the reports, and
              // the play in progress is closed with 4010 once the cached state
              // (30 s at most) runs out.
              const closed = page.waitForResponse(
                async (response) =>
                  response.url().includes("/api/arcade/heartbeat") &&
                  (
                    (await response.json().catch(() => null)) as {
                      close_code?: unknown;
                    } | null
                  )?.close_code === 4010,
                { timeout: 75_000 },
              );
              expect((await settleNow(app)).map((row) => row.app_id)).toContain(
                app.id,
              );
              expect(await appState(app)).toMatchObject({
                status: "hidden",
                hidden_reason: "reports",
                due: false,
              });
              await closed;
              await expect(gameFrame(page)).toHaveCount(0, { timeout: 15_000 });
              await expect(
                page.getByText("O jogo foi encerrado"),
              ).toBeVisible();

              // The developer reads that the game is out while moderation looks.
              const ownerContext = await open();
              await signInVerified(ownerContext, app.owner);
              const ownerPage = await ownerContext.newPage();
              await ownerPage.goto(
                `/${LANG}/developers/applications/${app.id}/arcade`,
              );
              await dismissCookies(ownerPage);
              await expect(
                ownerPage.getByText(
                  "O jogo saiu do ar enquanto a moderação analisa denúncias.",
                  { exact: false },
                ),
              ).toBeVisible();

              // Staff find it under its state, with who reported it and why.
              // The list first, without a game open: on a phone the open game
              // is a sheet over the list.
              await consolePage.goto(
                `/${LANG}/moderation?view=arcade&arcade=published`,
              );
              await consolePage
                .locator("[data-arcade-published]")
                .getByRole("combobox", { name: "Estado" })
                .click();
              await consolePage
                .getByRole("option", { name: "Escondidos por denúncias" })
                .click();
              const row = consolePage.locator(`[data-arcade-app="${app.id}"]`);
              await expect(
                row.locator('[data-report-hold="applied"]'),
              ).toHaveText("Escondido por denúncias");
              await row.click();
              await expect(
                opened.locator('[data-hidden-reason="reports"]'),
              ).toHaveText(
                "Escondido automaticamente por denúncias de 2 pessoas em 24 horas, a maioria por golpe ou phishing. Volta ao ar só por decisão da moderação.",
              );

              // Devolver ao ar, dismissing the game's open reports. Named,
              // since on a phone the sheet the game is in is a dialog too.
              // Publicados shows none of those reports, and a dismissal
              // weighs against its reporter, so the box starts empty.
              await opened.locator('[data-release-hold="applied"]').click();
              const dialog = consolePage.getByRole("dialog", {
                name: "Devolver o jogo ao ar?",
              });
              const dismiss = dialog.getByRole("checkbox", {
                name: "Descartar todas as denúncias abertas do jogo",
              });
              await expect(dismiss).not.toBeChecked();
              await dismiss.click();
              await expect(dismiss).toBeChecked();
              await dialog
                .getByLabel("Motivo, que o desenvolvedor lê")
                .fill("As denúncias não se confirmaram.");
              await dialog
                .getByRole("button", { name: "Devolver ao ar" })
                .click();
              await expect(dialog).toBeHidden({ timeout: 15_000 });
              expect(await appState(app)).toMatchObject({
                status: "listed",
                hidden_reason: null,
              });
              await expect.poll(() => listed(page, app)).toBe(true);
              const reports = await fixtureQuery<{ status: string }>(
                app.owner,
                `select r.status::text as status
                     from public.reports r
                     join public.arcade_apps a on a.id = r.content_id
                    where a.profile_id = $1 and a.id = $2
                      and r.content_type = 'ARCADE_APP'
                      and r.reporter_id = any($3::uuid[])`,
                [app.owner.id, app.id, reporters.map((one) => one.id)],
              );
              expect(reports.map((one) => one.status)).toEqual([
                "DISMISSED",
                "DISMISSED",
              ]);
            } finally {
              // Put back while both locks are held: the other project's run
              // of this test, and any flow that finds the game hidden, wait
              // for them.
              await resetHold(app, since);
            }
          });
        },
      );
    } finally {
      if (plays.length)
        await fixtureQuery(
          app.owner,
          `delete from public.arcade_plays p
            using public.arcade_apps a
            where p.app_id = a.id and a.profile_id = $1 and p.id = any($2::uuid[])`,
          [app.owner.id, plays],
        );
      for (const one of contexts) await one.close();
      for (const account of accounts) await destroyAccount(account);
    }
  });
});
