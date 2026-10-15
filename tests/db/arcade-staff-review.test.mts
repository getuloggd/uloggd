import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  asSuperuser,
  checkResult,
  launch,
  listingFields,
  OTHER_SHA,
  person,
  refusal,
  SHA,
} from "./arcade-fixtures.mts";
import {
  auditLines,
  CHECKLIST,
  claim,
  DECIDE_RELEASE,
  notices,
  PASSKEY,
  pendingRelease,
  personaPlay,
  staffCheck,
  staffMember,
  timeline,
} from "./arcade-staff-fixtures.mts";
import type { ArcadeReviewItem } from "../../src/features/arcade/contracts";

/**
 * Reviewing a release (db/migrations/0128_arcade_moderation.sql, arcade.md
 * 10.2 and 12): only named reviewers claim, never their own game, on a
 * passkey session; approval needs the claim, 180 seconds of the persona's
 * play under it and a fresh passing approval check, and records what that
 * check saw. Each decision writes the audit line, the timeline and a notice
 * from nobody.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

test(
  "a claim is a named reviewer's, on a passkey session, never on their own game",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, release } = await pendingRelease(tx);
      const unnamed = await staffMember(tx, { reviewer: false });
      const player = await person(tx);
      const reviewer = await staffMember(tx);

      const claimSql = "select public.claim_arcade_review('release', $1)";
      await act(tx, "authenticated", player, PASSKEY);
      assert.equal(
        await refusal(tx, claimSql, [release]),
        "42501 not_reviewer",
      );
      await act(tx, "authenticated", unnamed, PASSKEY);
      assert.equal(
        await refusal(tx, claimSql, [release]),
        "42501 not_reviewer",
      );
      await act(tx, "anon");
      assert.match(
        (await refusal(tx, claimSql, [release])) ?? "",
        /^42501/,
        "a visitor cannot even call it",
      );
      // A session that signed in with a code, not a passkey.
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, claimSql, [release]),
        "42501 passkey_required",
      );

      // The developer, staff and a named reviewer too, still cannot.
      await asSuperuser(tx);
      await tx.query(
        "update public.profiles set role = 'MODERATOR' where id = $1",
        [owner],
      );
      await tx.query(
        "insert into private.arcade_reviewers (profile_id) values ($1)",
        [owner],
      );
      await act(tx, "authenticated", owner, PASSKEY);
      assert.equal(await refusal(tx, claimSql, [release]), "42501 own_app");

      // The reviewer: two hours, and a persona of its own.
      const held = await claim(tx, reviewer, "release", release);
      assert.ok(held.persona, "a release claim has a persona");
      assert.match(held.persona.subject, /^[0-9a-f-]{36}$/);
      assert.ok(held.persona.subject !== reviewer);
      assert.ok(held.persona.nickname.length >= 2);
      assert.equal(held.played_seconds, 0);
      const [{ hours }] = await tx.query<{ hours: number }>(
        "select round(extract(epoch from ($1::timestamptz - now())) / 3600) as hours",
        [held.claimed_until],
      );
      assert.equal(Number(hours), 2);
      await asSuperuser(tx);
      const [row] = await tx.query<{
        status: string;
        review_claimed_by: string;
      }>(
        "select status, review_claimed_by from public.arcade_releases where id = $1",
        [release],
      );
      assert.deepEqual(row, {
        status: "in_review",
        review_claimed_by: reviewer,
      });

      // Somebody else's open claim is in the way; claiming again extends it,
      // persona kept.
      const second = await staffMember(tx);
      await act(tx, "authenticated", second, PASSKEY);
      assert.equal(
        await refusal(tx, claimSql, [release]),
        "55006 review_claimed",
      );
      const again = await claim(tx, reviewer, "release", release);
      assert.deepEqual(again.persona, held.persona);

      // The review launch plays as the persona.
      const record = await personaPlay(tx, reviewer, release, 30);
      assert.equal(record.role, "reviewer");
      assert.equal(record.suggested_nickname, held.persona.nickname);

      // Giving it back ends the claim; the second reviewer may take it.
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query("select public.release_arcade_review('release', $1)", [
        release,
      ]);
      const theirs = await claim(tx, second, "release", release);
      assert.notDeepEqual(
        theirs.persona,
        held.persona,
        "a new claim, a new persona",
      );
    });
  },
);

test(
  "approval is refused without a passkey, the claim, the play time or a fresh passing check",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app, release } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      const other = await staffMember(tx);
      const outsider = await staffMember(tx, { reviewer: false });
      const approve = (check: string | null) => [
        release,
        "approved",
        [],
        null,
        null,
        JSON.stringify(CHECKLIST),
        check,
      ];

      // Without the claim, nothing: not even an approval check.
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(
          tx,
          "select * from public.begin_arcade_staff_check($1, $2, 'approval')",
          [app, release],
        ),
        "42501 claim_required",
      );
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(null)),
        "42501 claim_required",
      );
      await claim(tx, reviewer, "release", release);

      // Outside the named reviewers, and a reviewer who does not hold it.
      await act(tx, "authenticated", outsider, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(null)),
        "42501 not_reviewer",
      );
      await act(tx, "authenticated", other, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(null)),
        "42501 claim_required",
      );

      // A passkey session, even for the one holding the claim.
      const check = await staffCheck(tx, reviewer, app, release);
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(check)),
        "42501 passkey_required",
      );

      // 180 seconds of the persona's play under this claim.
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(check)),
        "42501 play_time_required",
      );
      const record = await personaPlay(tx, reviewer, release, 179);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(check)),
        "42501 play_time_required",
      );
      // Another reviewer's persona play of the release counts for nothing:
      // only the claimer's does.
      await asSuperuser(tx);
      await tx.query(
        `insert into public.arcade_plays (id, app_id, release_id, profile_id, role, mode, origin, frame_id, active_seconds)
       select gen_random_uuid(), app_id, release_id, $2, 'reviewer', 'live', origin, frame_id, 600
         from public.arcade_plays where id = $1`,
        [record.instance_id, other],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(check)),
        "42501 play_time_required",
      );

      // Played enough now; the check is what remains.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set active_seconds = 180, started_at = now() - interval '180 seconds' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      // Every checklist line is needed to approve.
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, [
          release,
          "approved",
          [],
          null,
          null,
          JSON.stringify({ ...CHECKLIST, no_clickfix: false }),
          check,
        ]),
        "22023 fields_invalid",
      );
      // A check that is not a passing approval check of the last ten minutes.
      const staffKind = await staffCheck(tx, reviewer, app, release, "staff");
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(staffKind)),
        "55006 check_required",
      );
      const failing = await staffCheck(
        tx,
        reviewer,
        app,
        release,
        "approval",
        checkResult({ proof: false }),
      );
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(failing)),
        "55006 check_failed",
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set completed_at = now() - interval '11 minutes' where id = $1",
        [check],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, approve(check)),
        "55006 check_stale",
      );

      // A fresh passing one: approved.
      const fresh = await staffCheck(
        tx,
        reviewer,
        app,
        release,
        "approval",
        checkResult({ sha: OTHER_SHA, spki: "spki-two" }),
      );
      assert.equal(await refusal(tx, DECIDE_RELEASE, approve(fresh)), null);
    });
  },
);

test(
  "an approval records what its check saw, and tells the developer from nobody",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, slug, release } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      await claim(tx, reviewer, "release", release);
      const record = await personaPlay(tx, reviewer, release, 0);
      // The heartbeats' own path: credited against the server's clock, for
      // a play launched four minutes ago.
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set started_at = now() - interval '4 minutes', last_seen_at = now() - interval '2 minutes' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query("select public.touch_arcade_play($1, $2, 120)", [
        record.instance_id,
        record.frame_id,
      ]);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set last_seen_at = now() - interval '2 minutes' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query("select public.touch_arcade_play($1, $2, 120)", [
        record.instance_id,
        record.frame_id,
      ]);
      const [item] = await tx.query<{
        item: { claim: { played_seconds: number; mine: boolean } };
      }>("select public.arcade_review_item('release', $1) as item", [release]);
      assert.equal(item.item.claim.played_seconds, 240);
      assert.equal(item.item.claim.mine, true);

      const check = await staffCheck(
        tx,
        reviewer,
        app,
        release,
        "approval",
        checkResult({ provider: "vercel.app" }),
      );
      const [decided] = await tx.query<{
        id: string;
        kind: string;
        decision: string;
        checklist: unknown;
        check_id: string;
      }>(DECIDE_RELEASE.replace("select public.", "select * from public."), [
        release,
        "approved",
        ["other"],
        "  Bem feito.  ",
        "staff only",
        JSON.stringify(CHECKLIST),
        check,
      ]);
      assert.equal(decided.kind, "release");
      assert.equal(decided.decision, "approved");
      assert.equal(decided.check_id, check);
      assert.deepEqual(decided.checklist, CHECKLIST);

      await asSuperuser(tx);
      const [approved] = await tx.query<{
        status: string;
        approved_check_id: string;
        approved_entry_sha256: string;
        provider: string;
        spki: string;
        review_claimed_by: string | null;
      }>(
        `select status, approved_check_id, approved_entry_sha256,
              approved_fingerprint ->> 'provider' as provider,
              approved_fingerprint ->> 'tls_spki_sha256' as spki, review_claimed_by
         from public.arcade_releases where id = $1`,
        [release],
      );
      assert.deepEqual(approved, {
        status: "approved",
        approved_check_id: check,
        approved_entry_sha256: SHA,
        provider: "vercel.app",
        spki: "spki-one",
        review_claimed_by: null,
      });
      const [review] = await tx.query<{
        reasons: string[];
        note_to_developer: string;
        staff_note: string;
      }>(
        "select reasons, note_to_developer, staff_note from public.arcade_reviews where id = $1",
        [decided.id],
      );
      assert.deepEqual(review, {
        reasons: [],
        note_to_developer: "Bem feito.",
        staff_note: "staff only",
      });

      const lines = await auditLines(tx, app);
      assert.equal(lines.length, 1);
      assert.equal(lines[0].action, "ARCADE_RELEASE_APPROVED");
      assert.equal(lines[0].moderator_id, reviewer);
      assert.equal(lines[0].target_profile_id, owner);
      assert.equal(lines[0].metadata.kind, "ARCADE_APP");
      const events = await timeline(tx, app);
      assert.deepEqual(events.at(-1), { kind: "approved", actor_id: reviewer });
      assert.deepEqual(await notices(tx, owner, app), [
        { kind: "arcade_release_decided", actor_id: null, target_title: slug },
      ]);

      // The developer reads the decision, and never who took it.
      await act(tx, "authenticated", owner);
      const [inbox] = await tx.query<{ n: number }>(
        "select count(*)::int as n from public.notifications where target_id = $1 and actor_id is null",
        [app],
      );
      assert.equal(inbox.n, 1);
      const [view] = await tx.query<{
        view: { releases: { review: Record<string, unknown> }[] };
      }>("select public.arcade_owner_view($1) as view", [app]);
      assert.deepEqual(Object.keys(view.view.releases[0].review).sort(), [
        "decision",
        "note_to_developer",
        "reasons",
      ]);
      // The push goes out through the outbox like any notice.
      await asSuperuser(tx);
      const [pushed] = await tx.query<{ n: number }>(
        `select count(*)::int as n from private.push_outbox o
         join public.notifications n on n.id = o.notification_id
        where n.target_id = $1`,
        [app],
      );
      assert.equal(pushed.n, 1);
    });
  },
);

test(
  "a rejection needs a canned reason and no passkey, and replaces the earlier notice",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app, release } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      await claim(tx, reviewer, "release", release);
      await act(tx, "authenticated", reviewer, { passkey: false });
      const reject = (reasons: string[]) => [
        release,
        "rejected",
        reasons,
        "Há um formulário de login.",
        null,
        JSON.stringify({ no_credential_forms: false }),
        null,
      ];
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, reject([])),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, reject(["made_up"])),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, [
          release,
          "maybe",
          [],
          null,
          null,
          "{}",
          null,
        ]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(
          tx,
          DECIDE_RELEASE,
          reject([
            "credential_or_payment_form",
            "other",
            "credential_or_payment_form",
          ]),
        ),
        null,
      );
      await asSuperuser(tx);
      const [row] = await tx.query<{ status: string; reasons: string[] }>(
        `select r.status, v.reasons from public.arcade_releases r
         join public.arcade_reviews v on v.release_id = r.id
        where r.id = $1`,
        [release],
      );
      assert.deepEqual(row, {
        status: "rejected",
        reasons: ["credential_or_payment_form", "other"],
      });
      assert.equal(
        (await auditLines(tx, app))[0].action,
        "ARCADE_RELEASE_REJECTED",
      );

      // A decided release cannot be decided again.
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.equal(
        await refusal(tx, DECIDE_RELEASE, reject(["other"])),
        "55006 release_locked",
      );

      // A second decision on the game replaces the first notice, so one
      // notice per kind and game, the newest.
      await asSuperuser(tx);
      await tx.query(
        "update public.notifications set created_at = now() - interval '1 day', read_at = now() where target_id = $1",
        [app],
      );
      await tx.query(
        "select private.arcade_notify($1, 'arcade_release_decided')",
        [app],
      );
      const all = await notices(tx, owner, app);
      assert.equal(all.length, 1);
      const [fresh] = await tx.query<{ unread: boolean }>(
        "select read_at is null as unread from public.notifications where target_id = $1",
        [app],
      );
      assert.equal(fresh.unread, true);
    });
  },
);

test(
  "a listing revision is approved with only the claim and a passkey",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      await act(tx, "authenticated", owner);
      const [listing] = await tx.query<{ id: string }>(
        "select id from public.submit_arcade_listing($1)",
        [app],
      );
      const held = await claim(tx, reviewer, "listing", listing.id);
      assert.equal(held.persona, null, "nothing to play, no persona");

      const decide =
        "select (public.decide_arcade_listing($1, $2, $3::text[], $4, $5)).decision";
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, decide, [listing.id, "approved", [], null, null]),
        "42501 passkey_required",
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query(decide, [listing.id, "approved", [], null, null]);

      await asSuperuser(tx);
      const [state] = await tx.query<{
        approved_listing_id: string;
        status: string;
        listing_status: string;
      }>(
        `select a.approved_listing_id, a.status, l.status as listing_status
         from public.arcade_apps a join public.arcade_listings l on l.id = $2
        where a.id = $1`,
        [app, listing.id],
      );
      assert.deepEqual(state, {
        approved_listing_id: listing.id,
        status: "draft",
        listing_status: "approved",
      });
      assert.deepEqual(await notices(tx, owner, app), [
        {
          kind: "arcade_listing_decided",
          actor_id: null,
          target_title: "Pixel Quest",
        },
      ]);
      assert.equal(
        (await auditLines(tx, app))[0].action,
        "ARCADE_LISTING_APPROVED",
      );
    });
  },
);

test("the queue and the item read as staff see them", skip, async () => {
  await withRollback(async (tx) => {
    const { owner, app, release } = await pendingRelease(tx);
    const reviewer = await staffMember(tx);
    const other = await staffMember(tx);
    const player = await person(tx);
    await act(tx, "authenticated", owner);
    const [listing] = await tx.query<{ id: string }>(
      "select id from public.submit_arcade_listing($1)",
      [app],
    );

    type Page = {
      data: {
        item_kind: string;
        id: string;
        app_id: string;
        claimed_by_me: boolean;
        number: number;
        entry_url: string | null;
        last_check: unknown;
      }[];
      next: string | null;
    };
    const queue = async (
      who: string,
      kind: string,
      cursor: string | null = null,
      size = 100,
    ) => {
      await act(tx, "authenticated", who, PASSKEY);
      const [row] = await tx.query<{ page: Page }>(
        "select public.arcade_review_queue($1, $2, $3) as page",
        [kind, cursor, size],
      );
      return row.page;
    };
    const mine = (page: Page) =>
      page.data.filter((item) => item.app_id === app);

    const pending = mine(await queue(reviewer, "pending"));
    assert.deepEqual(
      pending.map((item) => [item.item_kind, item.id]).sort(),
      [
        ["listing", listing.id],
        ["release", release],
      ].sort(),
    );
    const releaseRow = pending.find((item) => item.item_kind === "release")!;
    assert.equal(releaseRow.number, 1);
    assert.equal(releaseRow.entry_url, "https://pixel-quest.example.com/play/");
    assert.ok(releaseRow.last_check, "the submit check is the last one");

    // Paging walks every item once.
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: Page = await queue(reviewer, "pending", cursor, 1);
      seen.push(...page.data.map((item) => item.id));
      cursor = page.next;
    } while (cursor);
    assert.equal(new Set(seen).size, seen.length);
    assert.ok(seen.includes(release) && seen.includes(listing.id));

    await claim(tx, reviewer, "release", release);
    assert.deepEqual(
      mine(await queue(reviewer, "mine")).map((item) => item.id),
      [release],
    );
    assert.equal(mine(await queue(other, "mine")).length, 0);
    const forOther = mine(await queue(other, "pending")).find(
      (item) => item.id === release,
    )!;
    assert.equal(forOther.claimed_by_me, false);

    // The developer never sees their own game in the queue.
    await asSuperuser(tx);
    await tx.query(
      "update public.profiles set role = 'MODERATOR' where id = $1",
      [owner],
    );
    assert.equal(mine(await queue(owner, "pending")).length, 0);

    // The item: another reviewer sees the claim, never its persona.
    await act(tx, "authenticated", other);
    const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
      "select public.arcade_review_item('release', $1) as item",
      [release],
    );
    assert.deepEqual(Object.keys(item).sort(), [
      "app_id",
      "approved_by_me",
      "checks",
      "claim",
      "claim_rule",
      "declared_origins",
      "detected_origins",
      "developer",
      "id",
      "item_kind",
      "listing",
      "network",
      "previous_listing",
      "publisher",
      "release",
      "rereview",
      "slug",
      "status",
      "timeline",
    ]);
    assert.equal(item.claim?.mine, false);
    assert.equal(item.claim?.persona, null);
    assert.equal(item.developer.profile_id, owner);
    assert.equal(item.release?.id, release);
    assert.equal(item.checks.length, 1);
    assert.equal(item.checks[0].kind, "submit");
    assert.deepEqual(item.detected_origins, []);
    // What the newest check said of the data events URL, which the review
    // covers (arcade.md 5.5).
    const dataEvents = (
      item.release as unknown as {
        data_events_check: Record<string, unknown> | null;
      }
    ).data_events_check;
    assert.deepEqual(
      [dataEvents?.checked, dataEvents?.ok, dataEvents?.error],
      [true, true, null],
    );
    assert.ok(dataEvents?.checked_at);
    assert.ok(
      item.timeline.some(
        (entry: { kind: string; actor: string | null }) =>
          entry.kind === "submitted",
      ),
    );
    const [{ unknown }] = await tx.query<{ unknown: unknown }>(
      "select public.arcade_review_item('release', gen_random_uuid()) as unknown",
    );
    assert.equal(unknown, null);
    const [{ revision }] = await tx.query<{ revision: ArcadeReviewItem }>(
      "select public.arcade_review_item('listing', $1) as revision",
      [listing.id],
    );
    assert.equal(revision.listing?.id, listing.id);
    assert.equal(revision.release, null);

    // Nobody but staff reads any of it.
    await act(tx, "authenticated", player);
    assert.equal(
      await refusal(
        tx,
        "select public.arcade_review_queue('pending', null, 10)",
      ),
      "42501 not_reviewer",
    );
    assert.equal(
      await refusal(tx, "select public.arcade_review_item('release', $1)", [
        release,
      ]),
      "42501 not_reviewer",
    );
    assert.equal(
      await refusal(
        tx,
        "select public.arcade_review_queue('everything', null, 10)",
      ),
      "42501 not_reviewer",
    );
    await act(tx, "authenticated", other);
    assert.equal(
      await refusal(
        tx,
        "select public.arcade_review_queue('everything', null, 10)",
      ),
      "22023 fields_invalid",
    );
  });
});

test(
  "staff read decisions but cannot write the review tables directly",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { release } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      await claim(tx, reviewer, "release", release);
      await act(tx, "authenticated", reviewer, PASSKEY);
      assert.match(
        (await refusal(
          tx,
          "update public.arcade_reviews set decision = 'approved' where release_id = $1",
          [release],
        )) ?? "",
        /^42501/,
      );
      assert.match(
        (await refusal(
          tx,
          "update public.arcade_releases set status = 'approved' where id = $1",
          [release],
        )) ?? "",
        /^42501/,
      );
      assert.match(
        (await refusal(
          tx,
          "insert into public.moderation_actions (moderator_id, action) values ($1, 'ARCADE_FLAG_SET')",
          [reviewer],
        )) ?? "",
        /^42501/,
      );
    });
  },
);

test("persona plays open at once count the wall clock once", skip, async () => {
  await withRollback(async (tx) => {
    const { app, release } = await pendingRelease(tx);
    const reviewer = await staffMember(tx);
    await claim(tx, reviewer, "release", release);
    // Three tabs, each a minute old, each crediting its minute.
    for (let i = 0; i < 3; i += 1) {
      const record = await launch(tx, reviewer, "review", release, PASSKEY);
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_plays set started_at = now() - interval '61 seconds', last_seen_at = now() - interval '61 seconds' where id = $1",
        [record.instance_id],
      );
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query("select public.touch_arcade_play($1, $2, 60)", [
        record.instance_id,
        record.frame_id,
      ]);
    }
    await asSuperuser(tx);
    const [{ credited }] = await tx.query<{ credited: number }>(
      "select sum(active_seconds)::int as credited from public.arcade_plays where release_id = $1",
      [release],
    );
    assert.equal(credited, 180, "each play credited its own minute");
    await act(tx, "authenticated", reviewer, PASSKEY);
    const [{ item }] = await tx.query<{ item: ArcadeReviewItem }>(
      "select public.arcade_review_item('release', $1) as item",
      [release],
    );
    assert.equal(item.claim?.played_seconds, 61);
    const check = await staffCheck(tx, reviewer, app, release, "approval");
    assert.equal(
      await refusal(tx, DECIDE_RELEASE, [
        release,
        "approved",
        [],
        null,
        null,
        JSON.stringify(CHECKLIST),
        check,
      ]),
      "42501 play_time_required",
    );
  });
});

test(
  "a listing is rejected without a passkey, and a later approval supersedes the approved one",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      const decide =
        "select (public.decide_arcade_listing($1, $2, $3::text[], $4, $5)).decision";
      const revision = async (name: string) => {
        await act(tx, "authenticated", owner);
        await tx.query(
          `select id from public.save_arcade_listing($1, (
             select to_jsonb(l) - 'id' - 'app_id' - 'number' - 'status' - 'created_at'
                    - 'updated_at' - 'submitted_at' - 'decided_at'
               from public.arcade_listings l where l.app_id = $1 order by l.number desc limit 1
           ) || jsonb_build_object('name', $2::text))`,
          [app, name],
        );
        const [listing] = await tx.query<{ id: string }>(
          "select id from public.submit_arcade_listing($1)",
          [app],
        );
        await claim(tx, reviewer, "listing", listing.id);
        return listing.id;
      };

      const first = await revision("Pixel Quest");
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query(decide, [first, "approved", [], null, null]);

      // A rejection: a canned reason, no passkey.
      const second = await revision("Pixel Quest Deluxe");
      await act(tx, "authenticated", reviewer, { passkey: false });
      assert.equal(
        await refusal(tx, decide, [second, "rejected", [], null, null]),
        "22023 fields_invalid",
      );
      assert.equal(
        await refusal(tx, decide, [
          second,
          "rejected",
          ["rating_mismatch"],
          "A classificação não confere.",
          null,
        ]),
        null,
      );
      await asSuperuser(tx);
      const [rejected] = await tx.query<{ status: string }>(
        "select status from public.arcade_listings where id = $1",
        [second],
      );
      assert.equal(rejected.status, "rejected");
      assert.equal(
        (await auditLines(tx, app)).at(-1)?.action,
        "ARCADE_LISTING_REJECTED",
      );
      assert.equal(
        (await notices(tx, owner, app))[0].kind,
        "arcade_listing_decided",
      );

      // A third revision approved: the first is superseded, the store page
      // moves.
      const third = await revision("Pixel Quest 2");
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query(decide, [third, "approved", [], null, null]);
      await asSuperuser(tx);
      const states = await tx.query<{ id: string; status: string }>(
        "select id::text, status from public.arcade_listings where id = any($1::uuid[]) order by number",
        [[first, second, third]],
      );
      assert.deepEqual(
        states.map((row) => row.status),
        ["superseded", "rejected", "approved"],
      );
      const [{ approved }] = await tx.query<{ approved: string }>(
        "select approved_listing_id::text as approved from public.arcade_apps where id = $1",
        [app],
      );
      assert.equal(approved, third);
    });
  },
);

test(
  "a rejected store page stays with its developer, reasons included, and the next draft starts from it",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await pendingRelease(tx);
      const reviewer = await staffMember(tx);
      const decide =
        "select (public.decide_arcade_listing($1, $2, $3::text[], $4, $5)).decision";
      const media =
        "select public.set_arcade_listing_media($1, $2, $3::smallint, $4)";
      type Revision = {
        id: string;
        number: number;
        status: string;
        name: string;
        media: { kind: string; position: number; image_url: string }[];
        review: {
          decision: string;
          reasons: string[];
          note_to_developer: string | null;
        } | null;
      };
      const pages = async () => {
        await act(tx, "authenticated", owner);
        const [{ view }] = await tx.query<{
          view: {
            listing: Record<
              "approved" | "pending" | "draft" | "rejected",
              Revision | null
            >;
          };
        }>("select public.arcade_owner_view($1) as view", [app]);
        return view.listing;
      };
      const images = (revision: Revision | null | undefined) =>
        revision?.media.map((one) => [one.kind, one.image_url]);
      const submitForReview = async () => {
        await act(tx, "authenticated", owner);
        const [listing] = await tx.query<{ id: string }>(
          "select id from public.submit_arcade_listing($1)",
          [app],
        );
        await claim(tx, reviewer, "listing", listing.id);
        return listing.id;
      };

      // The first page is approved: nothing is rejected.
      const first = await submitForReview();
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query(decide, [first, "approved", [], null, null]);
      assert.equal((await pages()).rejected, null);

      // The next revision, renamed and with an icon, is rejected.
      const icon = `avatars/${owner}/${randomUUID()}.webp`;
      await act(tx, "authenticated", owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [app, JSON.stringify(listingFields({ name: "Pixel Quest Deluxe" }))],
      );
      await tx.query(media, [app, "icon", 0, icon]);
      const second = await submitForReview();
      await act(tx, "authenticated", reviewer, { passkey: false });
      await tx.query(decide, [
        second,
        "rejected",
        ["rating_mismatch"],
        "A classificação não confere.",
        "Só para a equipe.",
      ]);

      // The developer still sees it beside the approved page, with the
      // reviewer's reasons and note, never the staff note.
      const rejected = await pages();
      assert.equal(rejected.approved?.id, first);
      assert.equal(rejected.pending, null);
      assert.equal(rejected.draft, null);
      assert.equal(rejected.rejected?.id, second);
      assert.equal(rejected.rejected?.number, 2);
      assert.equal(rejected.rejected?.status, "rejected");
      assert.equal(rejected.rejected?.name, "Pixel Quest Deluxe");
      assert.deepEqual(rejected.rejected?.review, {
        decision: "rejected",
        reasons: ["rating_mismatch"],
        note_to_developer: "A classificação não confere.",
      });
      assert.deepEqual(images(rejected.rejected), [["icon", icon]]);
      // Nobody else reads it through the owner view.
      const stranger = await person(tx, 30);
      await act(tx, "authenticated", stranger);
      assert.equal(
        await refusal(tx, "select public.arcade_owner_view($1)", [app]),
        "42501 not_owner",
      );
      await act(tx, "anon");
      assert.equal(
        (
          await refusal(tx, "select public.arcade_owner_view($1)", [app])
        )?.slice(0, 5),
        "42501",
      );

      // The next edit starts from the rejected page, its image included, not
      // from the older approved one, and the rejection stays in view.
      const shot = `layout/${owner}/${randomUUID()}.avif`;
      await act(tx, "authenticated", owner);
      await tx.query(media, [app, "screenshot", 0, shot]);
      const editing = await pages();
      assert.equal(editing.draft?.number, 3);
      assert.equal(editing.draft?.name, "Pixel Quest Deluxe");
      assert.deepEqual(images(editing.draft), [
        ["icon", icon],
        ["screenshot", shot],
      ]);
      assert.equal(editing.rejected?.id, second);

      // Once a newer page is approved, the rejection is behind it.
      const third = await submitForReview();
      await act(tx, "authenticated", reviewer, PASSKEY);
      await tx.query(decide, [third, "approved", [], null, null]);
      const approved = await pages();
      assert.equal(approved.approved?.id, third);
      assert.equal(approved.rejected, null);
    });
  },
);
