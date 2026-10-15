import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, withRollback } from "./harness.mts";
import {
  act,
  approve,
  approvedListing,
  arcadeApp,
  asSuperuser,
  check,
  checkResult,
  developerApp,
  draftRelease,
  freshSlug,
  listingFields,
  makeLive,
  refusal,
  refusalDetail,
  releaseFields,
  submitted,
  SHA,
  TERMS,
} from "./arcade-fixtures.mts";

/**
 * Releases, checks, origins and going live (db/migrations/0127_arcade.sql,
 * arcade.md 3.1 to 3.4), as the owner, a stranger and the backend would act.
 */
const skip = { skip: hasDatabase ? false : "DIRECT_URL is not set" };

const SAVE = "select * from public.save_arcade_release($1, $2, $3::jsonb)";
const BEGIN = "select * from public.begin_arcade_url_check($1, $2, $3)";
const SUBMIT = "select * from public.submit_arcade_release($1, $2, $3)";
const LIVE = "select * from public.set_arcade_live_release($1, $2, $3)";
const COMPLETE =
  "select private.complete_arcade_url_check($1, $2, $3::jsonb) as answer";

test(
  "a release URL follows 3.1, and the denylist is the database's",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app } = await arcadeApp(tx);
      const save = (over: Record<string, unknown>) =>
        refusal(tx, SAVE, [app, null, JSON.stringify(releaseFields(over))]);
      for (const url of [
        "http://pixel.example.com/",
        "https://pixel.example.com",
        "https://uloggd.com/",
        "https://games.uloggd.com/",
        "https://my-u1oggd.example.com/",
        "https://pixel.example.com:8443/",
        "https://127.0.0.1/",
        "https://localhost/",
        "https://pixel.local/",
        // An internationalized label that reads as uloggd (ulоggd, with a
        // Cyrillic о) is no host at all (0130).
        "https://xn--ulggd-kye.example.com/",
        "https://pixel.example.com/a/../b",
        "https://pixel.example.com/a%2fb",
        "https://pixel.example.com/?query=1",
        "https://user:pass@pixel.example.com/",
        "https://Pixel.Example.com/",
        "https://x.squareweb.app/",
      ])
        assert.equal(await save({ entry_url: url }), "22023 url_invalid", url);
      for (const url of [
        "https://bit.ly/game/",
        "https://html-classic.itch.zone/html/1/index.html",
        "https://v6p9d9t4.ssl.hwcdn.net/html/",
        // One that decodes is a host since 0130, refused while `allow_idn`
        // is off (DETAIL idn; tests/db/arcade-idn.test.mts).
        "https://xn--pxel-xxa.example.com/",
      ])
        assert.equal(await save({ entry_url: url }), "22023 url_denied", url);
      assert.equal(
        await save({ data_events_url: "https://tinyurl.com/hook" }),
        "22023 url_denied",
      );
      assert.equal(
        await save({ data_events_url: null, scopes: ["identify"] }),
        "22023 data_events_url_required",
      );
      assert.equal(await save({ scopes: ["profile"] }), "22023 fields_invalid");
      assert.equal(
        await save({ capabilities: ["camera"] }),
        "22023 fields_invalid",
      );
      assert.equal(
        await save({
          third_parties: [
            { origin: "https://cdn.example.net/lib.js", purpose: "x" },
          ],
        }),
        "22023 fields_invalid",
      );
      assert.equal(
        await save({ notes: "n".repeat(2001) }),
        "22023 fields_invalid",
      );
      // DETAIL names the input to mark, as the form names it.
      const detailed = (over: Record<string, unknown>) =>
        refusalDetail(tx, SAVE, [
          app,
          null,
          JSON.stringify(releaseFields(over)),
        ]);
      assert.equal(
        await detailed({
          third_parties: [
            { origin: "https://fonts.example.net", purpose: "Fonts" },
            { origin: "https://cdn.example.net", purpose: "Bidi \u202e text" },
          ],
        }),
        "22023 fields_invalid third_parties.1.purpose",
      );
      assert.equal(
        await detailed({
          third_parties: [{ origin: "http://cdn.example.net", purpose: "x" }],
        }),
        "22023 fields_invalid third_parties.0.origin",
      );
      assert.equal(
        await detailed({
          third_parties: [{ origin: "https://cdn.example.net" }],
        }),
        "22023 fields_invalid third_parties.0",
      );
      assert.equal(
        await detailed({ data_events_url: null, scopes: ["identify"] }),
        "22023 data_events_url_required data_events_url",
      );
      assert.equal(
        await detailed({ data_events_url: "https://tinyurl.com/hook" }),
        "22023 url_denied data_events_url",
      );

      // A game without identify needs no data events URL; the end-to-end
      // fixture origins are loopback http.
      const [plain] = await tx.query<{
        entry_origin: string;
        entry_path: string;
        number: number;
      }>(SAVE, [
        app,
        null,
        JSON.stringify(
          releaseFields({
            // Not the E2E fixture's origin, which a browser run may hold.
            entry_url: "http://arcade-dbtest.localhost:3299/game/",
            scopes: [],
            data_events_url: null,
            third_parties: [
              { origin: "https://fonts.example.net", purpose: "Fonts" },
            ],
          }),
        ),
      ]);
      assert.equal(plain.entry_origin, "http://arcade-dbtest.localhost:3299");
      assert.equal(plain.entry_path, "/game/");
      assert.equal(plain.number, 1);
    });
  },
);

test(
  "the entry origin CHECK refuses what no path should ever store",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { app } = await arcadeApp(tx);
      await asSuperuser(tx);
      const insert = (origin: string) =>
        refusal(
          tx,
          `insert into public.arcade_releases (app_id, number, entry_url, entry_origin, entry_path, platforms)
         values ($1, 99, $2 || '/', $2, '/', array['desktop'])`,
          [app, origin],
        );
      for (const origin of [
        "https://uloggd.com",
        "https://evil-uloggd.example",
        "https://*.example.com",
        "https://a;b.example.com",
        "https://a,b.example.com",
        "https://Upper.example.com",
        "https://pixel.example.com:abc",
        "https://pixel.example.com:8443",
        "https://pixel.example.com:",
        "http://pixel.example.com",
        "http://localhost:65536",
        // Loopback is the end-to-end tests' only http, always with a port.
        "http://localhost",
        "http://127.0.0.1",
        "javascript:alert(1)",
      ])
        assert.equal((await insert(origin))?.slice(0, 5), "23514", origin);
      assert.equal(await insert("https://pixel.example.com"), null);
    });
  },
);

test(
  "a draft is editable; from submission on a release never changes",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app);
      const [edited] = await tx.query<{ notes: string; number: number }>(SAVE, [
        app,
        release,
        JSON.stringify(releaseFields({ notes: "Second try" })),
      ]);
      assert.equal(edited.notes, "Second try");
      assert.equal(edited.number, 1);
      await submitted(tx, owner, app, release);
      assert.equal(
        await refusal(tx, SAVE, [
          app,
          release,
          JSON.stringify(releaseFields()),
        ]),
        "55006 release_locked",
      );
      await asSuperuser(tx);
      for (const change of [
        "entry_url = 'https://other.example.com/', entry_origin = 'https://other.example.com'",
        "scopes = '{}', data_events_url = null",
        'third_parties = \'[]\'::jsonb || \'[{"origin":"https://a.example.com","purpose":"x"}]\'::jsonb',
        "notes = 'changed'",
        "status = 'draft'",
      ])
        assert.equal(
          await refusal(
            tx,
            `update public.arcade_releases set ${change} where id = $1`,
            [release],
          ),
          "55006 release_locked",
          change,
        );
      // The status, the decision and the claim still move.
      await tx.query(
        `update public.arcade_releases
          set status = 'in_review', review_claimed_until = now() + interval '2 hours'
        where id = $1`,
        [release],
      );
    });
  },
);

test(
  "a check is completed only by the backend, with its token, once, in its window",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app, {
        third_parties: [
          { origin: "https://fonts.example.net", purpose: "Fonts" },
        ],
      });
      const [begun] = await tx.query<{
        check_id: string;
        check_token: string;
        url: string;
        origin: string;
        data_events_url: string;
        third_party_origins: string[];
      }>(BEGIN, [app, release, "manual"]);
      assert.equal(begun.url, "https://pixel-quest.example.com/play/");
      assert.equal(begun.origin, "https://pixel-quest.example.com");
      assert.deepEqual(begun.third_party_origins, [
        "https://fonts.example.net",
      ]);
      const result = JSON.stringify(checkResult());

      // The owner, and anybody else outside the backend, cannot call it.
      assert.equal(
        (
          await refusal(tx, COMPLETE, [
            begun.check_id,
            begun.check_token,
            result,
          ])
        )?.slice(0, 5),
        "42501",
      );
      assert.equal(
        (
          await refusal(
            tx,
            "select * from private.arcade_check_target($1, $2)",
            [begun.check_id, begun.check_token],
          )
        )?.slice(0, 5),
        "42501",
      );
      for (const fn of [
        "private.claim_arcade_rechecks(4)",
        "private.claim_arcade_data_events(10)",
        "private.prune_arcade()",
        `private.arcade_owner_contact('${app}')`,
        `private.arcade_app_keys('${app}', null)`,
      ]) {
        assert.equal(
          (await refusal(tx, `select * from ${fn}`))?.slice(0, 5),
          "42501",
          fn,
        );
        await act(tx, "anon");
        assert.equal(
          (await refusal(tx, `select * from ${fn}`))?.slice(0, 5),
          "42501",
          fn,
        );
        await act(tx, "authenticated", owner);
      }

      await act(tx, "backend");
      const [target] = await tx.query<{
        url: string;
        third_party_origins: string[];
      }>("select * from private.arcade_check_target($1, $2)", [
        begun.check_id,
        begun.check_token,
      ]);
      assert.equal(target.url, begun.url);
      assert.deepEqual(target.third_party_origins, [
        "https://fonts.example.net",
      ]);
      const wrongToken = "00000000-0000-4000-8000-000000000000";
      assert.equal(
        (
          await tx.query("select * from private.arcade_check_target($1, $2)", [
            begun.check_id,
            wrongToken,
          ])
        ).length,
        0,
      );
      assert.equal(
        await refusal(tx, COMPLETE, [begun.check_id, wrongToken, result]),
        "P0002 check_not_found",
      );
      const [done] = await tx.query<{ answer: Record<string, unknown> }>(
        COMPLETE,
        [begun.check_id, begun.check_token, result],
      );
      assert.deepEqual(done.answer, {
        passed: true,
        app_id: app,
        slug: done.answer.slug,
        status_before: "draft",
        status_after: "draft",
        hidden_reason: null,
        restored_notified: false,
        origin_claimed: true,
      });
      assert.equal(
        await refusal(tx, COMPLETE, [
          begun.check_id,
          begun.check_token,
          result,
        ]),
        "55006 check_stale",
        "a check was completed twice",
      );

      // Past its window, a check cannot be completed.
      await act(tx, "authenticated", owner);
      const [late] = await tx.query<{ check_id: string; check_token: string }>(
        BEGIN,
        [app, release, "manual"],
      );
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set pending_until = now() - interval '1 second' where id = $1",
        [late.check_id],
      );
      await act(tx, "backend");
      assert.equal(
        await refusal(tx, COMPLETE, [late.check_id, late.check_token, result]),
        "55006 check_stale",
      );

      // What was stored: capped, parsed, and the token never readable by the owner.
      await act(tx, "authenticated", owner);
      const [stored] = await tx.query<{
        proof_ok: boolean;
        redirect_ok: boolean;
        framing_ok: boolean;
        passed: boolean;
        addresses: string[];
        entry_sha256: string;
      }>(
        "select proof_ok, redirect_ok, framing_ok, passed, addresses::text[] as addresses, entry_sha256 from public.arcade_url_checks where id = $1",
        [begun.check_id],
      );
      assert.deepEqual(stored, {
        proof_ok: true,
        redirect_ok: true,
        framing_ok: true,
        passed: true,
        addresses: ["203.0.113.7/32"],
        entry_sha256: SHA,
      });
      assert.equal(
        (
          await refusal(
            tx,
            "select check_token from public.arcade_url_checks where id = $1",
            [begun.check_id],
          )
        )?.slice(0, 5),
        "42501",
      );
    });
  },
);

test(
  "submitting needs a fresh passing submit check of that release",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      const release = await draftRelease(tx, owner, app);
      const other = await draftRelease(tx, owner, app);
      const manual = await check(tx, owner, app, release, "manual");
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, manual.id]),
        "55006 check_required",
      );
      const otherCheck = await check(tx, owner, app, other, "submit");
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, otherCheck.id]),
        "55006 check_required",
      );
      const failing = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        checkResult({ framing: false }),
      );
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, failing.id]),
        "55006 check_failed",
      );
      const notHtml = await check(
        tx,
        owner,
        app,
        release,
        "submit",
        checkResult({ entry: false, status: 302 }),
      );
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, notHtml.id]),
        "55006 check_failed",
      );
      const passing = await check(tx, owner, app, release, "submit");
      await asSuperuser(tx);
      await tx.query(
        "update public.arcade_url_checks set completed_at = now() - interval '11 minutes' where id = $1",
        [passing.id],
      );
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, passing.id]),
        "55006 check_stale",
      );
      const fresh = await check(tx, owner, app, release, "submit");
      const [sent] = await tx.query<{ status: string }>(SUBMIT, [
        app,
        release,
        fresh.id,
      ]);
      assert.equal(sent.status, "submitted");
      // A submit check is only for drafts.
      assert.equal(
        await refusal(tx, BEGIN, [app, release, "submit"]),
        "55006 release_locked",
      );
      assert.equal(
        await refusal(tx, BEGIN, [app, release, "make_live"]),
        "55006 release_not_approved",
      );
    });
  },
);

test(
  "a check vouches only for the URL it fetched: a draft edited after it needs another",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      await act(tx, "authenticated", owner);
      await tx.query(
        "select id from public.save_arcade_listing($1, $2::jsonb)",
        [app, JSON.stringify(listingFields())],
      );
      const release = await draftRelease(tx, owner, app);
      const passing = await check(tx, owner, app, release, "submit");
      const testLaunch =
        "select public.launch_arcade_app('test', $1, 'desktop', 'pt-BR')";
      assert.equal(await refusal(tx, testLaunch, [release]), null);

      // Another path on the same origin, while (or after) the check ran.
      await tx.query(SAVE, [
        app,
        release,
        JSON.stringify(
          releaseFields({
            entry_url: "https://pixel-quest.example.com/redirect/",
          }),
        ),
      ]);
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, passing.id]),
        "55006 check_required",
      );
      assert.equal(
        await refusal(tx, testLaunch, [release]),
        "55006 check_required",
        "test mode needs a check of the path it opens",
      );
      // A new data events URL is another URL too.
      const again = await check(tx, owner, app, release, "submit");
      await tx.query(SAVE, [
        app,
        release,
        JSON.stringify(
          releaseFields({
            entry_url: "https://pixel-quest.example.com/redirect/",
            data_events_url: "https://api.studio.example.com/other",
          }),
        ),
      ]);
      assert.equal(
        await refusal(tx, SUBMIT, [app, release, again.id]),
        "55006 check_required",
      );

      const fresh = await check(tx, owner, app, release, "submit");
      assert.equal(await refusal(tx, SUBMIT, [app, release, fresh.id]), null);
    });
  },
);

test("URL checks are limited to twenty a day per app", skip, async () => {
  await withRollback(async (tx) => {
    const { owner, app } = await arcadeApp(tx);
    const release = await draftRelease(tx, owner, app);
    for (let i = 0; i < 20; i += 1)
      await tx.query(BEGIN, [app, release, "manual"]);
    assert.equal(
      (await refusal(tx, BEGIN, [app, release, "manual"]))?.slice(0, 5),
      "53400",
    );
  });
});

test(
  "one app per origin: claimed on proof, refused to others, handed over within one owner",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const first = await arcadeApp(tx);
      const url = "https://shared-origin.example.com/";
      const releaseA = await draftRelease(tx, first.owner, first.app, {
        entry_url: url,
      });
      // A failing proof claims nothing.
      const noProof = await check(
        tx,
        first.owner,
        first.app,
        releaseA,
        "manual",
        checkResult({ proof: false }),
      );
      assert.equal(noProof.answer.origin_claimed, false);
      const proven = await check(
        tx,
        first.owner,
        first.app,
        releaseA,
        "manual",
      );
      assert.equal(proven.answer.origin_claimed, true);

      // Another developer cannot even draft a release on it.
      const second = await arcadeApp(tx);
      await act(tx, "authenticated", second.owner);
      assert.equal(
        await refusal(tx, SAVE, [
          second.app,
          null,
          JSON.stringify(releaseFields({ entry_url: url + "x/" })),
        ]),
        "55006 origin_in_use",
      );

      // The same owner's second app may take it while the first has nothing
      // submitted, approved or live there.
      const sibling = await developerApp(tx, first.owner, "Sibling");
      await act(tx, "authenticated", first.owner);
      await tx.query("select * from public.enable_arcade_app($1, $2, $3, $4)", [
        sibling,
        freshSlug("sibling"),
        TERMS,
        SHA,
      ]);
      const releaseB = await draftRelease(tx, first.owner, sibling, {
        entry_url: url + "b/",
      });
      const handed = await check(tx, first.owner, sibling, releaseB, "manual");
      assert.equal(handed.answer.origin_claimed, true);
      await asSuperuser(tx);
      const [holder] = await tx.query<{ app_id: string }>(
        "select app_id from private.arcade_origins where origin = 'https://shared-origin.example.com'",
      );
      assert.equal(holder.app_id, sibling);

      // Now the sibling submits; the first app cannot take it back, nor
      // check, nor submit its own release there.
      await submitted(tx, first.owner, sibling, releaseB);
      await act(tx, "authenticated", first.owner);
      assert.equal(
        await refusal(tx, BEGIN, [first.app, releaseA, "manual"]),
        "55006 origin_in_use",
      );
      assert.equal(
        await refusal(tx, BEGIN, [first.app, releaseA, "submit"]),
        "55006 origin_in_use",
      );
      assert.equal(
        await refusal(tx, SUBMIT, [first.app, releaseA, proven.id]),
        "55006 check_required",
      );

      // A removed app's origin stays its owner's: the sibling may take it back
      // from a removed app, a stranger never.
      await act(tx, "authenticated", first.owner);
      await tx.query("select * from public.withdraw_arcade_release($1, $2)", [
        sibling,
        releaseB,
      ]);
      await tx.query("select * from public.remove_arcade_app($1)", [sibling]);
      const reclaimed = await check(
        tx,
        first.owner,
        first.app,
        releaseA,
        "manual",
      );
      assert.equal(reclaimed.answer.origin_claimed, true);
      await act(tx, "authenticated", second.owner);
      assert.equal(
        await refusal(tx, SAVE, [
          second.app,
          null,
          JSON.stringify(releaseFields({ entry_url: url })),
        ]),
        "55006 origin_in_use",
      );
    });
  },
);

test(
  "going live: fresh check, 90 days, same provider, and only the previous release back",
  skip,
  async () => {
    await withRollback(async (tx) => {
      const { owner, app } = await arcadeApp(tx);
      await approvedListing(tx, owner, app);
      const one = await draftRelease(tx, owner, app);
      await submitted(tx, owner, app, one);
      await act(tx, "authenticated", owner);
      assert.equal(
        await refusal(tx, BEGIN, [app, one, "make_live"]),
        "55006 release_not_approved",
      );
      await approve(tx, one);

      // Without a make_live check, or with a stale or failing one.
      await act(tx, "authenticated", owner);
      const manual = await check(tx, owner, app, one, "manual");
      assert.equal(
        await refusal(tx, LIVE, [app, one, manual.id]),
        "55006 check_required",
      );
      const failing = await check(
        tx,
        owner,
        app,
        one,
        "make_live",
        checkResult({ proof: false }),
      );
      assert.equal(
        await refusal(tx, LIVE, [app, one, failing.id]),
        "55006 check_failed",
      );
      // A different provider than at approval.
      const moved = await check(
        tx,
        owner,
        app,
        one,
        "make_live",
        checkResult({ provider: "otherhost.net" }),
      );
      assert.equal(
        await refusal(tx, LIVE, [app, one, moved.id]),
        "55006 provider_changed",
      );

      await makeLive(tx, owner, app, one);
      await asSuperuser(tx);
      const [listed] = await tx.query<{
        status: string;
        live_release_id: string;
        listed_at: string | null;
        next_check_at: string;
      }>(
        "select status, live_release_id, listed_at, next_check_at from public.arcade_apps where id = $1",
        [app],
      );
      assert.equal(listed.status, "listed");
      assert.equal(listed.live_release_id, one);
      assert.ok(listed.listed_at);
      assert.ok(listed.next_check_at);

      // Release two replaces it; one becomes the previous live release.
      const two = await draftRelease(tx, owner, app, { notes: "two" });
      await submitted(tx, owner, app, two);
      await approve(tx, two);
      await makeLive(tx, owner, app, two);
      // Release three: an approval too old to go live.
      const three = await draftRelease(tx, owner, app, { notes: "three" });
      await submitted(tx, owner, app, three);
      await approve(tx, three, { daysAgo: 91 });
      const old = await check(tx, owner, app, three, "make_live");
      assert.equal(
        await refusal(tx, LIVE, [app, three, old.id]),
        "55006 approval_too_old",
      );

      // Back to one (the previous live release) is allowed...
      await makeLive(tx, owner, app, one);
      await asSuperuser(tx);
      const [rolled] = await tx.query<{
        live_release_id: string;
        previous_live_release_id: string;
      }>(
        "select live_release_id, previous_live_release_id from public.arcade_apps where id = $1",
        [app],
      );
      assert.deepEqual(rolled, {
        live_release_id: one,
        previous_live_release_id: two,
      });
      // ...and two is now the previous one; a release live before that is not.
      const four = await draftRelease(tx, owner, app, { notes: "four" });
      await submitted(tx, owner, app, four);
      await approve(tx, four);
      await makeLive(tx, owner, app, four);
      const tooFar = await check(tx, owner, app, two, "make_live");
      assert.equal(
        await refusal(tx, LIVE, [app, two, tooFar.id]),
        "55006 rollback_too_far",
      );

      // The live release cannot be withdrawn; an approved one that is not live can.
      assert.equal(
        await refusal(
          tx,
          "select * from public.withdraw_arcade_release($1, $2)",
          [app, four],
        ),
        "55006 release_locked",
      );
      const [withdrawn] = await tx.query<{ status: string }>(
        "select * from public.withdraw_arcade_release($1, $2)",
        [app, three],
      );
      assert.equal(withdrawn.status, "withdrawn");

      // The owner's view says the same.
      const [view] = await tx.query<{
        view: {
          releases: {
            number: number;
            live: boolean;
            previous_live: boolean;
            can_make_live: boolean;
            last_check: { passed: boolean } | null;
          }[];
        };
      }>("select public.arcade_owner_view($1) as view", [app]);
      const byNumber = Object.fromEntries(
        view.view.releases.map((r) => [r.number, r]),
      );
      assert.equal(byNumber[4].live, true);
      assert.equal(byNumber[1].previous_live, true);
      assert.equal(byNumber[1].can_make_live, true);
      assert.equal(byNumber[2].can_make_live, false);
      assert.equal(byNumber[4].last_check?.passed, true);
      const events = (
        await tx.query<{ view: { events: { kind: string }[] } }>(
          "select public.arcade_owner_view($1) as view",
          [app],
        )
      )[0].view.events.map((event) => event.kind);
      assert.ok(events.includes("rolled_back"));
      assert.ok(events.includes("live"));
    });
  },
);
