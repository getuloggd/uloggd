import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  act,
  approve,
  asSuperuser,
  check,
  consent,
  developerApp,
  draftGame,
  draftRelease,
  freshSlug,
  launch,
  listingFields,
  liveGame,
  person,
  refusal,
  submitted,
} from "./arcade-fixtures.mts";
import { staffMember } from "./arcade-staff-fixtures.mts";

/**
 * The owner summary (db/migrations/0129_arcade_phase_1_5.sql): one row of
 * the developer portal's apps list, for the owner alone, which never
 * refuses: null for anyone else and for an app without Arcade.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SUMMARY = "select public.arcade_owner_summary($1) as summary";

type Summary = {
  slug: string;
  status: string;
  hidden_reason: string | null;
  notice: string | null;
  live_release_number: number | null;
  listing: {
    approved: boolean;
    pending: string | null;
    draft: boolean;
    rejected: boolean;
  };
  releases: {
    draft: number;
    pending: number;
    ready: number;
    rejected_latest: boolean;
  };
  data_events: { pending: number; failed: number; held: number };
};

async function summary(
  tx: Tx,
  caller: string | null,
  app: string | null,
  mfa = true,
) {
  await act(tx, "authenticated", caller, { mfa });
  const [row] = await tx.query<{ summary: Summary | null }>(SUMMARY, [app]);
  return row.summary;
}

test(
  "the summary is the owner's alone: null for anyone else, for no Arcade app, for no account",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await liveGame(tx, {
        url: `https://${freshSlug("sum")}.example.com/play/`,
      });
      const player = await person(tx, 30);
      const moderator = await staffMember(tx, { role: "ADMIN" });
      assert.equal(await summary(tx, player, game.app), null);
      assert.equal(
        await summary(tx, moderator, game.app),
        null,
        "staff included",
      );
      assert.equal(await summary(tx, null, game.app), null);
      const plain = await developerApp(tx, game.owner, "No Arcade");
      assert.equal(await summary(tx, game.owner, plain), null);
      assert.equal(await summary(tx, game.owner, randomUUID()), null);
      assert.equal(await summary(tx, game.owner, null), null);
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, SUMMARY, [game.app]))?.slice(0, 5),
        "42501",
      );

      // The owner, on a session without a second factor.
      const mine = await summary(tx, game.owner, game.app, false);
      assert.ok(mine);
      assert.deepEqual(Object.keys(mine).sort(), [
        "data_events",
        "hidden_reason",
        "listing",
        "live_release_number",
        "notice",
        "releases",
        "slug",
        "status",
      ]);
      assert.deepEqual(Object.keys(mine.listing).sort(), [
        "approved",
        "draft",
        "pending",
        "rejected",
      ]);
      assert.deepEqual(Object.keys(mine.releases).sort(), [
        "draft",
        "pending",
        "ready",
        "rejected_latest",
      ]);
      assert.deepEqual(Object.keys(mine.data_events).sort(), [
        "failed",
        "held",
        "pending",
      ]);
      assert.deepEqual(mine, {
        slug: game.slug,
        status: "listed",
        hidden_reason: null,
        notice: null,
        live_release_number: 1,
        listing: {
          approved: true,
          pending: null,
          draft: false,
          rejected: false,
        },
        releases: { draft: 0, pending: 0, ready: 0, rejected_latest: false },
        data_events: { pending: 0, failed: 0, held: 0 },
      });
      // Never a re-check or re-review time, a check kind or a reviewer.
      const text = JSON.stringify(mine);
      for (const word of [
        "rereview",
        "report_check",
        "next_check",
        '"kind"',
        "reviewer",
        "note",
      ])
        assert.equal(text.includes(word), false, word);
    });
  },
);

test("the summary counts what waits on the developer", skip, async () => {
  await withRollback(async (tx) => {
    const game = await liveGame(tx, {
      url: `https://${freshSlug("sum")}.example.com/play/`,
    });
    const origin = `https://${freshSlug("sum")}.example.com`;
    const at = (path: string) => ({ entry_url: `${origin}${path}` });
    // Release 2 approved, not live: ready. Release 3 waiting for review.
    // Release 4 a draft. Release 5 the newest, rejected.
    const ready = await draftRelease(tx, game.owner, game.app, at("/2/"));
    await submitted(tx, game.owner, game.app, ready);
    await approve(tx, ready);
    const waiting = await draftRelease(tx, game.owner, game.app, at("/3/"));
    await submitted(tx, game.owner, game.app, waiting);
    await draftRelease(tx, game.owner, game.app, at("/4/"));
    const refused = await draftRelease(tx, game.owner, game.app, at("/5/"));
    await asSuperuser(tx);
    await tx.query(
      "update public.arcade_releases set status = 'rejected' where id = $1",
      [refused],
    );
    // A store page revision waiting for review, and a new draft.
    await act(tx, "authenticated", game.owner);
    await tx.query("select id from public.save_arcade_listing($1, $2::jsonb)", [
      game.app,
      JSON.stringify(listingFields({ tagline: "Outra" })),
    ]);
    await tx.query("select id from public.submit_arcade_listing($1)", [
      game.app,
    ]);

    let mine = await summary(tx, game.owner, game.app);
    assert.deepEqual(mine?.releases, {
      draft: 1,
      pending: 1,
      ready: 1,
      rejected_latest: true,
    });
    assert.deepEqual(mine?.listing, {
      approved: true,
      pending: "submitted",
      draft: false,
      rejected: false,
    });

    // A flagged game says so, by kind only.
    await asSuperuser(tx);
    await tx.query(
      "insert into private.arcade_flags (level, app_id, reason) values ('app', $1, 'a secret staff reason')",
      [game.app],
    );
    mine = await summary(tx, game.owner, game.app);
    assert.equal(mine?.notice, "flagged");
    assert.equal(JSON.stringify(mine).includes("secret"), false);

    // A removed game reads as removed.
    await act(tx, "authenticated", game.owner);
    await tx.query("select * from public.remove_arcade_app($1)", [game.app]);
    mine = await summary(tx, game.owner, game.app);
    assert.equal(mine?.status, "removed");
    // A banned owner still reads their own.
    await asSuperuser(tx);
    await tx.query(
      "insert into public.profile_moderation_state (profile_id, reason) values ($1, 'test ban')",
      [game.owner],
    );
    assert.equal((await summary(tx, game.owner, game.app))?.status, "removed");
  });
});

test(
  "events held for a URL are still pending, and held says how many, in the summary and the owner view",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const game = await draftGame(tx);
      await check(tx, game.owner, game.app, game.release, "manual");
      const record = await launch(tx, game.owner, "test", game.release);
      await consent(tx, record.instance_id);
      await tx.query("select public.revoke_arcade_grant($1)", [game.app]);

      // `pending` keeps the meaning v1 published (every event neither
      // delivered nor failed); `held` is the part of it that waits for an
      // events URL, so what is being delivered is pending - held.
      const mine = await summary(tx, game.owner, game.app);
      assert.deepEqual(mine?.data_events, { pending: 1, failed: 0, held: 1 });
      assert.equal(mine?.releases.draft, 1);
      assert.deepEqual(mine?.listing, {
        approved: false,
        pending: null,
        draft: true,
        rejected: false,
      });
      const [view] = await tx.query<{
        view: {
          data_events: {
            pending: number;
            failed: number;
            oldest_pending_at: string | null;
            held: number;
          };
        };
      }>("select public.arcade_owner_view($1) as view", [game.app]);
      const { oldest_pending_at: oldest, ...counts } = view.view.data_events;
      assert.deepEqual(counts, { pending: 1, failed: 0, held: 1 });
      await asSuperuser(tx);
      const [written] = await tx.query<{ same: boolean | null }>(
        `select $2::timestamptz = (
           select created_at from private.arcade_data_events where app_id = $1
         ) as same`,
        [game.app, oldest],
      );
      assert.equal(
        written.same,
        true,
        "the oldest pending time counts the held event too",
      );
    });
  },
);
