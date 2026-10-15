import { expect, test, type Page } from "@playwright/test";
import { randomBytes, randomUUID } from "node:crypto";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  type TestAccount,
} from "./fixtures/account";
import {
  FIXTURE_LISTING,
  createModerator,
  dismissCookies,
  signInVerified,
} from "./fixtures/arcade";

/**
 * "O que mudou" in the staff console (arcade.md 10.1): two checks of a live
 * game side by side, the summary on top, the reviewer free to pick another
 * pair, and every value from the developer's site shown as text. The game
 * is written straight into the test database with its checks, since no
 * route can make a checker see a tracker appear: an approved check, an older
 * submission check, and a newer daily check that adds a tracker, changes the
 * page's hash and answers with a location that is markup.
 *
 * It needs no fixture origin: nothing here plays the game or fetches it.
 */

const LANG = "pt-BR";
const TRACKER = "https://www.google-analytics.com";
const MARKUP = "<b>x</b>";

type DiffGame = { appId: string; releaseId: string };

/** A signals document as the checker records it, with `extra` over it. */
function signals(extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    script_origins: [],
    frame_origins: [],
    form_actions: [],
    connect_hints: [],
    meta_refresh: [],
    password_fields: 0,
    payment_fields: 0,
    clickfix: [],
    tracker_origins: [],
    undeclared_origins: [],
    uloggd_lookalike: false,
    sdk_version: "0.2.0",
    scripts_scanned: 1,
    script_hashes: [],
    ...extra,
  });
}

/**
 * A live game of `owner`'s, approved on a check ten days ago, with a
 * re-review waiting so the same release is also a re-review item. Removed by
 * `removeGames`.
 */
async function seedDiffGame(owner: TestAccount): Promise<DiffGame> {
  const run = randomBytes(3).toString("hex");
  const appId = randomUUID();
  const listingId = randomUUID();
  const releaseId = randomUUID();
  const origin = `http://e2e-diff-${run}.localhost:3205`;
  const mine =
    "(select a.id from public.arcade_apps a where a.id = $2 and a.profile_id = $1)";
  const approvedSha = "1".repeat(64);
  const newSha = "2".repeat(64);
  await fixtureQuery(
    owner,
    "insert into public.arcade_apps(id,profile_id,slug) values($2,$1,$3)",
    [owner.id, appId, `e2e-diff-${run}`],
  );
  await fixtureQuery(
    owner,
    `insert into public.arcade_listings(id,app_id,number,status,name,tagline,description,tags,age_rating,orientation,platforms,
       privacy_url,terms_url,support_url,controller_name,controller_country,privacy_contact,submitted_at,decided_at)
     values($3,${mine},1,'approved',$4,$5,$6::jsonb,$7::text[],$8,$9,$10::text[],$11,$12,$13,$14,$15,$16,
       now()-interval '12 days',now()-interval '10 days')`,
    [
      owner.id,
      appId,
      listingId,
      "Diferença E2E",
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
    ],
  );
  await fixtureQuery(
    owner,
    `insert into public.arcade_releases(id,app_id,number,status,entry_url,entry_origin,entry_path,platforms,
       submitted_at,decided_at,approved_at,went_live_at)
     values($3,${mine},1,'approved',$4::text||'/',$4,'/',$5::text[],
       now()-interval '11 days',now()-interval '10 days',now()-interval '10 days',now()-interval '10 days')`,
    [owner.id, appId, releaseId, origin, ["desktop"]],
  );
  // Three completed checks: the submission's (whose page the newest serves
  // again), the approval's, and the newest, with the tracker and the markup.
  const checks = [
    {
      id: randomUUID(),
      kind: "submit",
      daysAgo: 12,
      sha: newSha,
      location: null,
      signals: signals(),
    },
    {
      id: randomUUID(),
      kind: "approval",
      daysAgo: 10,
      sha: approvedSha,
      location: null,
      signals: signals(),
    },
    {
      id: randomUUID(),
      kind: "scheduled",
      daysAgo: 0,
      sha: newSha,
      location: MARKUP,
      signals: signals({
        script_origins: [TRACKER],
        tracker_origins: [TRACKER],
        undeclared_origins: [TRACKER],
      }),
    },
  ];
  for (const check of checks)
    await fixtureQuery(
      owner,
      `insert into public.arcade_url_checks(id,app_id,release_id,kind,url,origin,created_at,pending_until,completed_at,
         proof_ok,redirect_ok,framing_ok,status_code,location,content_type,entry_sha256,
         addresses,cname_chain,tls_issuer,tls_spki_sha256,provider,signals)
       values($3,${mine},$4,$5,$6::text||'/',$6,
         now()-make_interval(days => $7::int, mins => 5),now()-make_interval(days => $7::int),
         now()-make_interval(days => $7::int, mins => 1),
         true,true,true,200,$8,'text/html',$9,
         $10::inet[],'{}'::text[],'R11',$11,'cloudflare',$12::jsonb)`,
      [
        owner.id,
        appId,
        check.id,
        releaseId,
        check.kind,
        origin,
        check.daysAgo,
        check.location,
        check.sha,
        ["203.0.113.5"],
        "k".repeat(64),
        check.signals,
      ],
    );
  await fixtureQuery(
    owner,
    `update public.arcade_releases set approved_check_id=$3,approved_entry_sha256=$4
      where id=$5 and app_id=${mine}`,
    [owner.id, appId, checks[1].id, approvedSha, releaseId],
  );
  await fixtureQuery(
    owner,
    "insert into private.arcade_origins(origin,app_id,profile_id) values($3,$2,$1)",
    [owner.id, appId, origin],
  );
  await fixtureQuery(
    owner,
    `update public.arcade_apps
        set status='listed',listed_at=now()-interval '10 days',
            approved_listing_id=$3,live_release_id=$4,
            next_check_at=now()+interval '1 day',rereview_requested_at=now()-interval '1 day'
      where id=$2 and profile_id=$1`,
    [owner.id, appId, listingId, releaseId],
  );
  return { appId, releaseId };
}

async function removeGames(owner: TestAccount) {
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

/** Whether anything on the page reaches past the viewport's right edge. */
function scrollsSideways(page: Page) {
  return page.evaluate(
    () =>
      document.documentElement.scrollWidth >
      document.documentElement.clientWidth + 1,
  );
}

test.describe("arcade check diff", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("Publicados says what changed since the approval, and the reviewer can pick another pair", async ({
    page,
    context,
  }) => {
    test.setTimeout(2 * 60_000);
    const accounts: TestAccount[] = [];
    const seeded: TestAccount[] = [];
    try {
      const owner = await createAccount("arcdiff");
      accounts.push(owner);
      const moderator = await createModerator();
      accounts.push(moderator);
      seeded.push(owner);
      const game = await seedDiffGame(owner);

      await signInVerified(context, moderator);
      await page.goto(
        `/${LANG}/moderation?view=arcade&arcade=published&app=${game.appId}`,
      );
      await dismissCookies(page);
      const shown = page.locator(
        `[data-arcade-published-game="${game.appId}"]`,
      );
      const diff = shown.locator("[data-check-diff]");

      // The newest check against the approval's: a new tracker, the page
      // changed since review, the origin listed as appeared, and the
      // location shown as the characters it is.
      await expect(
        diff.locator('[data-diff-headline="new_tracker"]'),
      ).toHaveText("Rastreador novo");
      await expect(
        diff.locator('[data-diff-headline="changed_since_review"]'),
      ).toHaveText("Alterado desde a revisão");
      await expect(
        diff
          .locator('[data-diff-row="script_origins"] [data-diff-item="added"]')
          .first(),
      ).toContainText("Apareceu");
      const location = diff.locator('[data-diff-row="location"]');
      await expect(location).toContainText(MARKUP);
      await expect(location.locator("b")).toHaveCount(0);

      // Against the submission's check, whose page the newest serves again,
      // the page did not change since review; the tracker is still new.
      await diff.getByRole("combobox", { name: "Antes" }).click();
      await page.getByRole("option", { name: /^No envio · / }).click();
      await expect(
        diff.locator('[data-diff-headline="changed_since_review"]'),
      ).toHaveCount(0);
      await expect(
        diff.locator('[data-diff-headline="new_tracker"]'),
      ).toBeVisible();
      await expect(diff).not.toHaveAttribute("aria-busy", "true");

      // On a phone: nothing scrolls sideways, and the unchanged rows open.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(
        `/${LANG}/moderation?view=arcade&arcade=published&app=${game.appId}`,
      );
      const phoneDiff = page
        .locator(`[data-arcade-published-game="${game.appId}"]`)
        .locator("[data-check-diff]");
      await expect(
        phoneDiff.locator('[data-diff-headline="new_tracker"]'),
      ).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      const fold = phoneDiff.locator("details");
      await fold.locator("summary").click();
      await expect(fold).toHaveJSProperty("open", true);
      await expect(fold.locator('[data-diff-row="proof_ok"]')).toBeVisible();
      expect(await scrollsSideways(page)).toBe(false);
      // Polled: while the fold's chevron turns (--motion-quick), its rotated
      // box pokes a few pixels past the panel's edge for a frame or two.
      await expect
        .poll(() =>
          phoneDiff.evaluate(
            (node) => node.scrollWidth <= node.clientWidth + 1,
          ),
        )
        .toBe(true);
    } finally {
      for (const owner of seeded) await removeGames(owner);
      for (const account of accounts) await destroyAccount(account);
    }
  });

  test("a re-review shows what changed before the check itself", async ({
    page,
    context,
  }) => {
    test.setTimeout(2 * 60_000);
    const accounts: TestAccount[] = [];
    const seeded: TestAccount[] = [];
    try {
      const owner = await createAccount("arcdiff");
      accounts.push(owner);
      const moderator = await createModerator();
      accounts.push(moderator);
      seeded.push(owner);
      const game = await seedDiffGame(owner);

      await signInVerified(context, moderator);
      await page.goto(
        `/${LANG}/moderation?view=arcade&item=rereview:${game.appId}`,
      );
      await dismissCookies(page);
      const item = page.locator(`[data-arcade-item="rereview:${game.appId}"]`);
      await expect(
        item.locator('[data-check-diff] [data-diff-headline="new_tracker"]'),
      ).toBeVisible();
      // In the order of the review: the release, what changed, the check.
      const order = await item.evaluate((root) => {
        const heading = (text: string) =>
          [...root.querySelectorAll("h3")].find(
            (one) => one.textContent?.trim() === text,
          );
        const release = heading("O lançamento");
        const diff = root.querySelector("[data-check-diff]");
        const check = heading("Verificação");
        if (!release || !diff || !check) return null;
        const after = (a: Node, b: Node) =>
          Boolean(
            a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING,
          );
        return after(release, diff) && after(diff, check);
      });
      expect(order).toBe(true);
    } finally {
      for (const owner of seeded) await removeGames(owner);
      for (const account of accounts) await destroyAccount(account);
    }
  });
});
