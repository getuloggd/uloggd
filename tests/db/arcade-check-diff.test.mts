import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { hasDatabase, withRollback, type Tx } from "./harness.mts";
import {
  SHA,
  act,
  approve,
  asSuperuser,
  check,
  checkResult,
  draftRelease,
  freshSlug,
  liveGame,
  makeLive,
  person,
  refusal,
  refusalDetail,
  submitted,
} from "./arcade-fixtures.mts";
import {
  CHECKLIST,
  PASSKEY,
  ageChecks,
  claim,
  personaPlay,
  staffCheck,
  staffMember,
} from "./arcade-staff-fixtures.mts";

/**
 * What changed between two checks (db/migrations/0129_arcade_phase_1_5.sql):
 * any staff member reads two completed checks of a game side by side, with
 * the defaults the console opens on and the anchors to pick from; and the
 * prune keeps a live game's approved check past 180 days.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const DIFF = "select public.arcade_check_diff($1, $2, $3) as diff";

type Side = Record<string, unknown> & {
  id: string;
  anchor: string | null;
  kind: string;
};
type Diff = {
  release: Record<string, unknown>;
  approval: Record<string, unknown> | null;
  base: Side | null;
  head: Side | null;
  history: (Record<string, unknown> & { id: string; anchor: string | null })[];
};

/** A listed game on a host of its own; the caller is left as the superuser. */
async function game(tx: Tx) {
  return liveGame(tx, {
    url: `https://${freshSlug("diff")}.example.com/play/`,
  });
}

/**
 * A completed check of the release written as the superuser, `ago` in the
 * past (an interval), of `kind`, with the framing headers and data events
 * answer given.
 */
async function completedCheck(
  tx: Tx,
  release: string,
  {
    kind = "approval",
    ago = "0 seconds",
    hash = SHA as string | null,
    xfo = null as string | null,
    ancestors = "https://uloggd.com" as string | null,
    dataEvents = { checked: true, ok: true, error: null } as Record<
      string,
      unknown
    > | null,
  } = {},
) {
  await asSuperuser(tx);
  const [row] = await tx.query<{ id: string }>(
    `insert into public.arcade_url_checks (
       app_id, release_id, kind, url, origin, data_events_url, pending_until, created_at, completed_at,
       proof_ok, redirect_ok, framing_ok, status_code, content_type, entry_sha256,
       x_frame_options, frame_ancestors, provider, tls_spki_sha256, data_events_check
     )
     select r.app_id, r.id, $2, r.entry_url, r.entry_origin, r.data_events_url, now(),
            now() - $3::interval, now() - $3::interval, true, true, true, 200, 'text/html', $4,
            $5, $6, 'pages.dev', 'spki-one', $7::jsonb
       from public.arcade_releases r where r.id = $1
     returning id`,
    [
      release,
      kind,
      ago,
      hash,
      xfo,
      ancestors,
      dataEvents === null ? null : JSON.stringify(dataEvents),
    ],
  );
  return row.id;
}

/** Makes `checkId` the release's approved check, as an approval records it. */
async function approvedCheck(tx: Tx, release: string, checkId: string) {
  await asSuperuser(tx);
  await tx.query(
    "update public.arcade_releases set approved_check_id = $2 where id = $1",
    [release, checkId],
  );
}

async function diff(
  tx: Tx,
  viewer: string,
  release: string,
  base: string | null = null,
  head: string | null = null,
) {
  await act(tx, "authenticated", viewer);
  const [row] = await tx.query<{ diff: Diff | null }>(DIFF, [
    release,
    base,
    head,
  ]);
  return row.diff;
}

test(
  "staff read the diff with no claim or passkey; everyone else and bad ids are refused",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      const other = await game(tx);
      const moderator = await staffMember(tx, { reviewer: false });
      const player = await person(tx, 30);
      const approval = await completedCheck(tx, subject.release, {
        ago: "10 minutes",
      });
      await approvedCheck(tx, subject.release, approval);

      for (const who of [player, subject.owner]) {
        await act(tx, "authenticated", who, PASSKEY);
        assert.equal(
          await refusal(tx, DIFF, [subject.release, null, null]),
          "42501 not_reviewer",
        );
      }
      await act(tx, "anon");
      assert.equal(
        (await refusal(tx, DIFF, [subject.release, null, null]))?.slice(0, 5),
        "42501",
      );

      assert.ok(
        await diff(tx, moderator, subject.release),
        "a moderator, no passkey",
      );
      assert.equal(await diff(tx, moderator, randomUUID()), null);

      // A check of another game, or one not completed, is no check here.
      await asSuperuser(tx);
      const [foreign] = await tx.query<{ id: string }>(
        "select id from public.arcade_url_checks where release_id = $1 limit 1",
        [other.release],
      );
      await act(tx, "authenticated", subject.owner);
      const [pending] = await tx.query<{ check_id: string }>(
        "select check_id from public.begin_arcade_url_check($1, $2, 'manual')",
        [subject.app, subject.release],
      );
      await act(tx, "authenticated", moderator);
      for (const id of [foreign.id, pending.check_id, randomUUID()]) {
        assert.equal(
          await refusal(tx, DIFF, [subject.release, id, null]),
          "P0002 check_not_found",
        );
        assert.equal(
          await refusal(tx, DIFF, [subject.release, null, id]),
          "P0002 check_not_found",
        );
      }
      assert.equal(
        await refusalDetail(tx, DIFF, [subject.release, approval, approval]),
        "22023 fields_invalid base_check",
      );
      // Nothing is written or audited.
      await asSuperuser(tx);
      const [audit] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.moderation_actions where moderator_id = $1",
        [moderator],
      );
      assert.equal(audit.n, 0);
    });
  },
);

test(
  "a live release opens on its approved check against the newest",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      const moderator = await staffMember(tx);
      const approval = await completedCheck(tx, subject.release, {
        ago: "20 minutes",
      });
      await approvedCheck(tx, subject.release, approval);
      await ageChecks(tx, subject.release, 10);
      const newest = await check(
        tx,
        subject.owner,
        subject.app,
        subject.release,
        "manual",
      );

      const opened = await diff(tx, moderator, subject.release);
      assert.deepEqual(Object.keys(opened ?? {}).sort(), [
        "approval",
        "base",
        "head",
        "history",
        "release",
      ]);
      assert.deepEqual(Object.keys(opened?.release ?? {}).sort(), [
        "app_id",
        "approved_at",
        "approved_check_id",
        "entry_origin",
        "id",
        "live",
        "number",
        "status",
      ]);
      assert.equal(opened?.release.live, true);
      assert.deepEqual(Object.keys(opened?.approval ?? {}).sort(), [
        "approved_at",
        "check_kept",
        "entry_sha256",
        "fingerprint",
      ]);
      assert.deepEqual(
        [opened?.approval?.check_kept, opened?.approval?.entry_sha256],
        [true, SHA],
      );
      assert.deepEqual(
        [opened?.base?.id, opened?.base?.anchor, opened?.base?.is_approval],
        [approval, "approved", true],
      );
      assert.deepEqual(
        [opened?.head?.id, opened?.head?.anchor, opened?.head?.kind],
        [newest.id, "latest", "manual"],
      );

      // A re-review that answers a provider change makes its check the
      // approved one; the base follows it.
      const reviewer = await staffMember(tx);
      const moved = checkResult({
        provider: "elsewhere.net",
        spki: "spki-two",
      });
      await claim(tx, reviewer, "rereview", subject.app);
      await personaPlay(tx, reviewer, subject.release, 200);
      await ageChecks(tx, subject.release, 5);
      const certified = await staffCheck(
        tx,
        reviewer,
        subject.app,
        subject.release,
        "staff",
        moved,
      );
      await tx.query(
        "select public.decide_arcade_rereview($1, 'passed', '{}'::text[], null, null, $2::jsonb)",
        [subject.app, JSON.stringify(CHECKLIST)],
      );
      await ageChecks(tx, subject.release, 1);
      const later = await check(
        tx,
        subject.owner,
        subject.app,
        subject.release,
        "manual",
        moved,
      );
      const after = await diff(tx, moderator, subject.release);
      assert.deepEqual(
        [after?.base?.id, after?.base?.anchor, after?.base?.kind],
        [certified, "approved", "staff"],
        "the raw kind, which staff read",
      );
      assert.equal(after?.head?.id, later.id);
      assert.equal(after?.release.approved_check_id, certified);
    });
  },
);

test(
  "an unapproved release opens on the live approved check, else its submission, else nothing",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      const moderator = await staffMember(tx);
      const approval = await completedCheck(tx, subject.release, {
        ago: "20 minutes",
      });
      await approvedCheck(tx, subject.release, approval);
      const origin = (
        await tx.query<{ entry_origin: string }>(
          "select entry_origin from public.arcade_releases where id = $1",
          [subject.release],
        )
      )[0].entry_origin;

      // On the live origin: against the live release's approved check.
      const sameOrigin = await draftRelease(tx, subject.owner, subject.app, {
        entry_url: `${origin}/v2/`,
      });
      await check(tx, subject.owner, subject.app, sameOrigin, "manual");
      await ageChecks(tx, sameOrigin, 5);
      await submitted(tx, subject.owner, subject.app, sameOrigin);
      const near = await diff(tx, moderator, sameOrigin);
      assert.deepEqual(
        [near?.base?.id, near?.base?.anchor],
        [approval, "live_approved"],
      );
      assert.equal(
        near?.head?.anchor,
        "submitted",
        "its newest is the submission's",
      );
      assert.equal(near?.approval, null);
      assert.equal(near?.release.live, false);
      assert.ok(
        near?.history.some(
          (ref) => ref.id === approval && ref.anchor === "live_approved",
        ),
      );

      // On another origin: against its submission.
      const elsewhere = await draftRelease(tx, subject.owner, subject.app, {
        entry_url: `https://${freshSlug("diff")}.example.com/play/`,
      });
      await check(tx, subject.owner, subject.app, elsewhere, "manual");
      await ageChecks(tx, elsewhere, 10);
      const submission = await submitted(
        tx,
        subject.owner,
        subject.app,
        elsewhere,
      );
      await ageChecks(tx, elsewhere, 5);
      const newest = await check(
        tx,
        subject.owner,
        subject.app,
        elsewhere,
        "manual",
      );
      const far = await diff(tx, moderator, elsewhere);
      assert.deepEqual(
        [far?.base?.id, far?.base?.anchor],
        [submission, "submitted"],
      );
      assert.deepEqual(
        [far?.head?.id, far?.head?.anchor],
        [newest.id, "latest"],
      );

      // One check alone: nothing to compare it with.
      const lone = await draftRelease(tx, subject.owner, subject.app, {
        entry_url: `https://${freshSlug("diff")}.example.com/play/`,
      });
      const only = await check(tx, subject.owner, subject.app, lone, "manual");
      const single = await diff(tx, moderator, lone);
      assert.equal(single?.head?.id, only.id);
      assert.equal(single?.base, null);

      // Staff may pick any completed check of the game, as either side.
      const picked = await diff(tx, moderator, lone, approval, only.id);
      assert.deepEqual(
        [picked?.base?.id, picked?.base?.release_number, picked?.head?.id],
        [approval, 1, only.id],
      );
    });
  },
);

test("a side carries what the comparison needs, raw", skip, async () => {
  await withRollback(async (tx) => {
    const subject = await game(tx);
    const moderator = await staffMember(tx);
    const framed = await completedCheck(tx, subject.release, {
      kind: "staff",
      ago: "30 minutes",
      hash: "c".repeat(64),
      xfo: "DENY",
      ancestors: "'self'",
      dataEvents: { checked: true, ok: false, error: "timeout" },
    });
    const opened = await diff(tx, moderator, subject.release, framed, null);
    const side = opened?.base;
    assert.deepEqual(Object.keys(side ?? {}).sort(), [
      "anchor",
      "changed_since_approval",
      "checked_at",
      "content_type",
      "data_events",
      "declared_origins",
      "entry_sha256",
      "error",
      "frame_ancestors",
      "framing_ok",
      "id",
      "is_approval",
      "kind",
      "location",
      "network",
      "origin",
      "passed",
      "proof_ok",
      "provider",
      "redirect_ok",
      "release_id",
      "release_number",
      "signals",
      "status_code",
      "url",
      "x_frame_options",
    ]);
    await asSuperuser(tx);
    const [release] = await tx.query<{
      entry_url: string;
      entry_origin: string;
    }>(
      "select entry_url, entry_origin from public.arcade_releases where id = $1",
      [subject.release],
    );
    assert.deepEqual(
      [
        side?.kind,
        side?.x_frame_options,
        side?.frame_ancestors,
        side?.url,
        side?.origin,
        side?.release_number,
      ],
      ["staff", "DENY", "'self'", release.entry_url, release.entry_origin, 1],
    );
    assert.deepEqual(side?.data_events, {
      checked: true,
      ok: false,
      error: "timeout",
    });
    assert.deepEqual(side?.declared_origins, []);
    assert.equal(
      side?.changed_since_approval,
      true,
      "a hash unlike the approved one",
    );
    assert.equal(side?.anchor, null);
    assert.equal(side?.is_approval, false);
  });
});

test(
  "the history holds the 30 newest checks and the anchors, at most 32",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      const moderator = await staffMember(tx);
      // The submission and make-live checks go back five hours, so the
      // newest are the ones written below, a minute apart.
      await ageChecks(tx, subject.release, 300);
      const approval = await completedCheck(tx, subject.release, {
        ago: "2 hours",
      });
      await approvedCheck(tx, subject.release, approval);
      for (let i = 0; i < 35; i += 1)
        await completedCheck(tx, subject.release, {
          kind: "scheduled",
          ago: `${i + 1} minutes`,
        });
      const opened = await diff(tx, moderator, subject.release);
      assert.ok(opened);
      assert.equal(opened.history.length, 31);
      assert.ok(opened.history.length <= 32);
      assert.deepEqual(Object.keys(opened.history[0]).sort(), [
        "anchor",
        "checked_at",
        "entry_sha256",
        "id",
        "kind",
        "passed",
        "provider",
        "release_id",
        "release_number",
      ]);
      assert.equal(opened.history[0].anchor, "latest");
      assert.equal(
        opened.history.at(-1)?.id,
        approval,
        "the approved check, older than the rest",
      );
      assert.equal(opened.history.at(-1)?.anchor, "approved");
      const times = opened.history.map((ref) =>
        Date.parse(String(ref.checked_at)),
      );
      assert.deepEqual(
        [...times].sort((a, b) => b - a),
        times,
        "newest first",
      );
    });
  },
);

test(
  "the prune keeps a live or previous live release's approved check past 180 days",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const subject = await game(tx);
      const firstApproval = await completedCheck(tx, subject.release, {
        ago: "1 hour",
      });
      await approvedCheck(tx, subject.release, firstApproval);
      const unapproved = await completedCheck(tx, subject.release, {
        kind: "manual",
        ago: "1 hour",
      });
      // A second release goes live; the first becomes the previous one.
      const origin = (
        await tx.query<{ entry_origin: string }>(
          "select entry_origin from public.arcade_releases where id = $1",
          [subject.release],
        )
      )[0].entry_origin;
      const next = await draftRelease(tx, subject.owner, subject.app, {
        entry_url: `${origin}/v2/`,
      });
      await submitted(tx, subject.owner, subject.app, next);
      await approve(tx, next);
      const nextApproval = await completedCheck(tx, next, { ago: "1 hour" });
      await approvedCheck(tx, next, nextApproval);
      await makeLive(tx, subject.owner, subject.app, next);
      // A removed game keeps nothing past 180 days.
      const removed = await game(tx);
      const removedApproval = await completedCheck(tx, removed.release, {
        ago: "1 hour",
      });
      await approvedCheck(tx, removed.release, removedApproval);
      await act(tx, "authenticated", removed.owner);
      await tx.query("select * from public.remove_arcade_app($1)", [
        removed.app,
      ]);

      const aged = [firstApproval, unapproved, nextApproval, removedApproval];
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set created_at = now() - interval '200 days' where id = any($1::uuid[])",
        [aged],
      );
      await act(tx, "backend");
      await tx.query("select private.prune_arcade()");
      await asSuperuser(tx);
      const left = await tx.query<{ id: string }>(
        "select id from public.arcade_url_checks where id = any($1::uuid[])",
        [aged],
      );
      assert.deepEqual(
        left.map((row) => row.id).sort(),
        [firstApproval, nextApproval].sort(),
      );
      const [app] = await tx.query<{ live: string; previous: string }>(
        "select live_release_id as live, previous_live_release_id as previous from public.arcade_apps where id = $1",
        [subject.app],
      );
      assert.deepEqual([app.live, app.previous], [next, subject.release]);
    });
  },
);
