import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { arcadeConsentText } from "@/features/arcade/consent";
import { arcadeModerationActionSchema } from "@/features/arcade/contracts";
import {
  ARCADE_DEVELOPER_TERMS_VERSION,
  getLegalContent,
  legalLocales,
} from "@/features/legal/legal-content";

/**
 * What Arcade's routes answer, and what they ask the database.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the sign-in time, the transaction, the backend pool, Redis, the
 * signing keys and the network replaced, so the refusals, the envelopes and
 * the statements here are the ones a request meets. What the definer
 * functions then do with real rows is tested in tests/db.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/arcade-route-probe.mts",
);

type Answer = {
  status: number;
  cache: string | null;
  body: {
    data?: unknown;
    error?: {
      code: string;
      message: string;
      reason?: string;
      retry_after?: number;
      field?: string;
      detail?: string;
    };
    [key: string]: unknown;
  } | null;
  calls: { sql: string; values: unknown[]; backend: boolean }[];
  /** The names the address check was asked to resolve. */
  lookups: string[];
};
type Section = Record<string, Answer>;
type Mail = { subject: string; paragraphs: string[] };
type Probed = {
  ids: {
    viewer: string;
    app: string;
    release: string;
    instance: string;
    foreign: string;
  };
  staff: Section;
  staffMails: Record<string, Mail[]>;
  cacheState: {
    rememberedAtLaunch: Record<string, unknown>;
    rememberedAfterEnd: boolean;
    stateAfterEndedBeat: unknown;
    stateAfterReviewer: unknown;
    stateAfterReviewerOpen: unknown;
    roleAfterNoRole: unknown;
    scopesAfterConsentRace: unknown;
    rememberedAfterRevoke: boolean;
    stateAfterGlobalFlag: unknown;
    stateAfterReleaseHold: unknown;
    stateAfterDenyDomain: unknown;
  };
  signals: { afterForeign: number; logged: Record<string, unknown>[] };
  claimIdentity: { passkeyVerified?: boolean } | null;
  withKey: Section;
  recent: Section;
  reasons: Section;
  overrides: Section;
  terms: Section;
  workers: Section;
  player: Section;
  other: Section;
};

let probed: Promise<Probed>;
function probe() {
  probed ??= run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--experimental-test-module-mocks",
      "--no-warnings",
      PROBE,
    ],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeout: 120_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}

async function section(
  name: Exclude<
    keyof Probed,
    "ids" | "claimIdentity" | "staffMails" | "cacheState" | "signals"
  >,
) {
  return (await probe())[name];
}

function refused(found: Answer, status: number, code: string, reason?: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body?.error?.code, code);
  if (reason !== undefined) assert.equal(found.body?.error?.reason, reason);
}

/** The Arcade routes anyone may read, with or without a key. */
const PUBLIC = new Set([
  "GET /api/v1/arcade/apps",
  "GET /api/v1/arcade/apps/good-game",
  "GET /api/v1/arcade/jwks",
]);
/** The worker's routes, which take its secret and never a session or a key. */
const WORKER = new Set([
  "POST /api/arcade/recheck",
  "POST /api/arcade/deliver-event",
]);

test("every Arcade route refuses an API key before it reaches the database, except the public reads", async () => {
  const withKey = await section("withKey");
  const names = Object.keys(withKey);
  assert.ok(names.length >= 30, `the probe found ${names.length} handlers`);
  for (const name of names) {
    const found = withKey[name];
    if (PUBLIC.has(name)) {
      assert.notEqual(found.status, 403, `${name} refused a key`);
      continue;
    }
    if (WORKER.has(name)) {
      assert.ok([401, 503].includes(found.status), `${name}: ${found.status}`);
      assert.equal(found.calls.length, 0, `${name} reached the database`);
      continue;
    }
    refused(found, 403, "forbidden");
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
  for (const name of PUBLIC)
    assert.ok(names.includes(name), `${name} was not probed`);
});

test("a game reported with a key is refused; the website's session files it", async () => {
  const other = await section("other");
  refused(other.reportGameWithKey, 403, "forbidden");
  assert.equal(other.reportGameWithKey.calls.length, 0);
  assert.equal(other.reportGame.status, 201);
  assert.deepEqual(other.reportGame.body, {
    data: { id: "report-1", received: true },
  });
  assert.match(other.reportGame.calls[0].sql, /public\.report_arcade_app\(/);
  const { app, instance } = (await probe()).ids;
  assert.deepEqual(other.reportGame.calls[0].values, [
    app,
    "SCAM",
    null,
    instance,
  ]);
  refused(other.reportOwnGame, 403, "forbidden", "own_app");
  refused(other.scamOnProfile, 400, "invalid_request");
  assert.equal(other.scamOnProfile.calls.length, 0);
});

test("the sensitive developer writes refuse a session that did not sign in recently", async () => {
  const recent = await section("recent");
  const old = Object.keys(recent).filter((name) => name.startsWith("old "));
  assert.equal(old.length, 4);
  for (const name of old) {
    refused(recent[name], 403, "forbidden", "reauthentication_required");
    assert.equal(recent[name].calls.length, 0, `${name} reached the database`);
    const fresh = recent[name.replace(/^old /, "new ")];
    assert.ok(fresh.calls.length > 0, `${name} with a fresh sign-in`);
    assert.notEqual(fresh.body?.error?.reason, "reauthentication_required");
  }
});

test("a definer's refusal is answered with its class and its reason", async () => {
  const reasons = await section("reasons");
  refused(reasons.locked, 409, "conflict", "release_locked");
  refused(reasons.missing, 404, "not_found", "release_not_found");
  refused(reasons.owner, 403, "forbidden", "not_owner");
  refused(reasons.prefixed, 403, "forbidden", "not_owner");
  refused(reasons.invalid, 400, "invalid_request", "url_denied");
  assert.equal(reasons.invalid.body?.error?.field, "entry_url");
  refused(reasons.limited, 429, "rate_limited", "rate_limited");
  assert.equal(reasons.limited.body?.error?.retry_after, 120);
});

test("a refusal nobody planned says its class and nothing about the schema", async () => {
  const reasons = await section("reasons");
  refused(reasons.unplanned, 403, "forbidden");
  assert.equal(reasons.unplanned.body?.error?.reason, undefined);
  assert.doesNotMatch(reasons.unplanned.body!.error!.message, /arcade_/);
  refused(reasons.unplannedConflict, 409, "conflict");
  assert.equal(reasons.unplannedConflict.body?.error?.reason, undefined);
  assert.doesNotMatch(
    reasons.unplannedConflict.body!.error!.message,
    /internal state/,
  );
});

test("deleting an app still on Arcade is a conflict that says why; other refusals keep their old answer", async () => {
  const reasons = await section("reasons");
  refused(reasons.deleteFirst, 409, "conflict", "remove_from_arcade_first");
  refused(reasons.deleteOther, 403, "forbidden");
  assert.equal(reasons.deleteOther.body?.error?.message, "not the owner");
});

test("a release's URLs go through the rules before the database sees them", async () => {
  const reasons = await section("reasons");
  refused(reasons.badRelease, 400, "invalid_request", "url_denied");
  assert.equal(reasons.badRelease.calls.length, 0);
  refused(
    reasons.identifyWithoutEvents,
    400,
    "invalid_request",
    "data_events_url_required",
  );
  assert.equal(reasons.identifyWithoutEvents.calls.length, 0);
  refused(reasons.extraField, 400, "invalid_request", "fields_invalid");
  refused(reasons.badNickname, 400, "invalid_request", "nickname_invalid");
});

test("a refused field is named once, as field, whether the route or the database refused it", async () => {
  const reasons = await section("reasons");
  const player = await section("player");
  assert.equal(reasons.badRelease.body?.error?.field, "entry_url");
  assert.equal(
    reasons.identifyWithoutEvents.body?.error?.field,
    "data_events_url",
  );
  assert.equal(typeof reasons.extraField.body?.error?.field, "string");
  assert.equal(reasons.badNickname.body?.error?.field, "nickname");
  assert.equal(player.consentOldVersion.body?.error?.field, "consent_version");
  assert.equal(player.framePolicyBadTarget.body?.error?.field, "target");
  for (const found of [
    reasons.badRelease,
    reasons.identifyWithoutEvents,
    reasons.extraField,
    reasons.badNickname,
    reasons.invalid,
    player.consentOldVersion,
    player.framePolicyBadTarget,
  ])
    assert.equal(
      (found.body?.error as Record<string, unknown> | undefined)?.fields,
      undefined,
    );
});

test("the worker routes refuse a missing or wrong secret, an oversized body and any extra field", async () => {
  const workers = await section("workers");
  assert.equal(workers.unset.status, 503);
  for (const name of ["noSecret", "wrongSecret", "shortSecret"])
    assert.equal(workers[name].status, 401, name);
  assert.equal(workers.oversized.status, 413);
  assert.equal(workers.eventOversized.status, 413);
  assert.equal(workers.extraField.status, 400);
  assert.equal(workers.eventExtraField.status, 400);
  assert.equal(workers.notJson.status, 400);
  for (const name of [
    "unset",
    "noSecret",
    "wrongSecret",
    "shortSecret",
    "oversized",
    "eventOversized",
    "extraField",
    "eventExtraField",
    "notJson",
  ])
    assert.equal(workers[name].calls.length, 0, `${name} reached the database`);
  for (const name of Object.keys(workers).filter(
    (one) => one !== "identity" && one !== "jwks",
  ))
    assert.equal(workers[name].cache, "no-store", name);
});

test("the worker routes act only on a live lease, through the backend role", async () => {
  const workers = await section("workers");
  assert.equal(workers.leaseLost.status, 409);
  assert.ok(workers.leaseLost.calls.every((call) => call.backend));
  assert.match(
    workers.leaseLost.calls[0].sql,
    /private\.arcade_check_target\(/,
  );
  assert.equal(workers.eventLeaseLost.status, 409);
  assert.equal(workers.eventDelivered.status, 204);
  assert.ok(workers.eventDelivered.calls.every((call) => call.backend));
  assert.deepEqual(workers.eventDelivered.calls[1].values.slice(2), [
    true,
    null,
  ]);
  // No key on this replica: nothing is claimed or completed.
  assert.equal(workers.eventNoKeys.status, 503);
  assert.equal(workers.eventNoKeys.calls.length, 0);
});

test("the JWKS is cached by shared caches for five minutes, and a missing key set never is", async () => {
  const workers = await section("workers");
  assert.equal(workers.jwks.status, 200);
  assert.equal(
    workers.jwks.cache,
    "public, max-age=300, stale-while-revalidate=60",
  );
  assert.ok(Array.isArray((workers.jwks.body as { keys?: unknown }).keys));
  refused(workers.jwksNoKeys, 503, "unavailable", "identity_unavailable");
  assert.equal(workers.jwksNoKeys.cache, "no-store");
});

test("identity tokens are signed from the database's claims, or 503 without a key", async () => {
  const workers = await section("workers");
  refused(workers.identityNoKeys, 503, "unavailable", "identity_unavailable");
  assert.equal(workers.identityNoKeys.calls.length, 0);
  assert.equal(workers.identity.status, 200);
  const body = workers.identity.body as { token: string; expires_at: string };
  const claims = JSON.parse(
    Buffer.from(body.token.split(".")[1], "base64url").toString(),
  );
  assert.equal(claims.scope, "identify");
  assert.equal(claims.nonce, "n".repeat(20));
  assert.equal(claims.exp - claims.iat, 300);
  assert.equal(new Date(body.expires_at).getTime(), claims.exp * 1000);
});

test("a launch adds the frame's ceiling, and a URL the rules now refuse rolls it back", async () => {
  const player = await section("player");
  assert.equal(player.launch.status, 200);
  const launch = player.launch.body as unknown as {
    sandbox: string[];
    allow: string[];
    heartbeat_seconds: number;
    entry_url: string;
    platform: string;
    locale: string;
  };
  assert.deepEqual(launch.sandbox, [
    "allow-scripts",
    "allow-same-origin",
    "allow-forms",
    "allow-pointer-lock",
  ]);
  assert.deepEqual(launch.allow.slice(0, 2), ["autoplay", "gamepad"]);
  assert.ok(launch.allow.slice(2).every((entry) => entry.endsWith(" 'none'")));
  assert.equal(launch.heartbeat_seconds, 30);
  assert.equal(launch.platform, "desktop");
  assert.equal(launch.locale, "pt-BR");
  assert.equal(player.launch.cache, "no-store");
  refused(player.launchDenied, 403, "forbidden", "not_playable");
});

test("consent stores the hash of exactly the text the dialog renders", async () => {
  const player = await section("player");
  assert.equal(player.consent.status, 200);
  const grant = player.consent.calls.find((call) =>
    call.sql.includes("grant_arcade_scopes"),
  )!;
  const text = arcadeConsentText("en", {
    game_name: "Bom Jogo",
    controller_name: "Acme",
    controller_country: "US",
    mode: "test",
  });
  assert.equal(grant.values[3], "2026-10-13");
  assert.equal(
    grant.values[4],
    createHash("sha256").update(text, "utf8").digest("hex"),
  );
  refused(player.consentOldVersion, 400, "invalid_request", "fields_invalid");
  assert.equal(player.consentOldVersion.calls.length, 0);
});

test("the host routes answer no-store, with real 204s and the kill as CLOSE 4010", async () => {
  const player = await section("player");
  const { cacheState } = await probe();
  assert.equal(player.end.status, 204);
  assert.equal(player.end.cache, "no-store");
  assert.deepEqual(player.end.calls[0].values.slice(2), [30]);
  // Fechar forgets the play: a beat after it is the database's to answer,
  // and its closed state is not written as the game's.
  assert.equal(cacheState.rememberedAfterEnd, false);
  assert.deepEqual(player.heartbeatClosed.body, {
    state: "closed",
    close_code: 4010,
    scopes: [],
  });
  assert.ok(
    player.heartbeatClosed.calls.some((call) =>
      call.sql.includes("touch_arcade_play"),
    ),
  );
  assert.equal(cacheState.stateAfterEndedBeat, null);
  refused(
    player.framePolicyBadTarget,
    400,
    "invalid_request",
    "fields_invalid",
  );
  assert.equal(player.framePolicyBadTarget.calls.length, 0);
  assert.deepEqual(player.framePolicyNone.body, {
    origin: null,
    app_id: null,
    release_id: null,
  });
});

test("a notice from moderation or Arcade never names or pictures who decided it", async () => {
  const { notifications } = await section("other");
  const rows = (
    notifications.body as { data: { kind: string; actor: unknown }[] }
  ).data;
  const actor = Object.fromEntries(rows.map((row) => [row.kind, row.actor]));
  assert.deepEqual(actor.review_like, {
    username: "somebody",
    display_name: "Somebody",
    avatar_url: null,
  });
  for (const kind of [
    "moderation_warning",
    "moderation_suspended",
    "arcade_release_decided",
    "arcade_app_hidden",
  ])
    assert.equal(actor[kind], null, kind);
  const { app } = (await probe()).ids;
  const paths = Object.fromEntries(
    (
      notifications.body as { data: { kind: string; path: unknown }[] }
    ).data.map((row) => [row.kind, row.path]),
  );
  for (const kind of [
    "arcade_release_decided",
    "arcade_listing_decided",
    "arcade_app_suspended",
    "arcade_app_restored",
    "arcade_app_hidden",
  ])
    assert.equal(paths[kind], `developers/applications/${app}/arcade`, kind);
});

test("the console's Arcade actions carry the passkey sign-in and say why they were refused", async () => {
  const staff = await section("staff");
  assert.equal(staff.claimWithoutPasskey.status, 403);
  assert.deepEqual(staff.claimWithoutPasskey.body, {
    error: "refused",
    reason: "passkey_required",
  });
  assert.equal((await probe()).claimIdentity?.passkeyVerified, true);
  assert.equal(staff.claimExtraField.status, 400);
  assert.equal(staff.claimExtraField.calls.length, 0);
});

test("a suspension never sends the staff note to the developer, and answers the app's new state", async () => {
  const staff = await section("staff");
  assert.equal(staff.suspend.status, 200);
  assert.deepEqual((staff.suspend.body as { data: unknown }).data, {
    id: (await probe()).ids.app,
    slug: "good-game",
    status: "suspended",
  });
  const call = staff.suspend.calls.find((one) =>
    one.sql.includes("moderate_arcade_app"),
  )!;
  assert.deepEqual(call.values.slice(1, 4), [
    "suspend",
    "Fake login form on level 2",
    "seen in review",
  ]);
  const [mail, ...more] = (await probe()).staffMails.suspend;
  assert.equal(more.length, 0);
  assert.match(mail.subject, /was suspended on Arcade/);
  const words = mail.paragraphs.join("\n");
  assert.match(words, /Fake login form on level 2/);
  assert.doesNotMatch(words, /seen in review/);
});

test("a suspension, a restore or a flag that changed nothing mails nothing", async () => {
  const { staffMails, staff } = await probe();
  assert.equal(staff.suspendAgain.status, 200);
  assert.deepEqual(staffMails.suspendAgain, []);
  // An app flag is a suspension to the developer, mailed once with its reason.
  assert.equal(staffMails.flagApp.length, 1);
  assert.match(staffMails.flagApp[0].subject, /was suspended on Arcade/);
  assert.match(staffMails.flagApp[0].paragraphs.join(" "), /Phishing reported/);
  // Clearing the flag of a game still suspended does not say it is back.
  assert.deepEqual(staffMails.unflagSuspended, []);
  // A global kill tells nobody, and forgets every live game's state at once.
  assert.deepEqual(staffMails.flagGlobal, []);
  assert.equal((await probe()).cacheState.stateAfterGlobalFlag, null);
});

test("two staff actions on one game at once take turns before reading where it stands", async () => {
  const { staff, ids } = await probe();
  // The action's own row lock comes after the first read, so two at once
  // would both read the old state and both mail; the game's lock comes first.
  for (const name of [
    "suspend",
    "suspendAgain",
    "flagApp",
    "unflagSuspended",
    "rereview_passed",
    "rereview_suspended",
    "rereview_suspendedAgain",
  ]) {
    const sqls = staff[name].calls.map((call) => call.sql);
    const lock = sqls.findIndex((sql) => sql.includes("pg_advisory_xact_lock"));
    const read = sqls.findIndex((sql) =>
      sql.includes("arcade_app_moderation_state"),
    );
    const act = sqls.findIndex((sql) =>
      /moderate_arcade_app|set_arcade_flag|decide_arcade_rereview/.test(sql),
    );
    assert.ok(lock >= 0, `${name} took no lock`);
    assert.ok(lock < read && read < act, `${name} read before the lock`);
    assert.deepEqual(staff[name].calls[lock].values, [ids.app]);
  }
});

test("a re-review that passes says nothing to the developer; one that suspends is mailed as a suspension", async () => {
  const { staffMails, staff } = await probe();
  assert.equal(staff.rereview_passed.status, 200);
  assert.deepEqual(staffMails.rereview_passed, []);
  assert.equal(staffMails.rereview_suspended.length, 1);
  const [mail] = staffMails.rereview_suspended;
  assert.match(mail.subject, /was suspended on Arcade/);
  assert.doesNotMatch(mail.subject + mail.paragraphs.join(" "), /re-review/i);
  assert.match(mail.paragraphs.join(" "), /Asks for a password/);
  // One that suspends a game already suspended moved nothing, and says so
  // by saying nothing.
  assert.equal(staff.rereview_suspendedAgain.status, 200);
  assert.deepEqual(staffMails.rereview_suspendedAgain, []);
});

test("a check that hides a game mails why, under the game's approved name", async () => {
  const { staffMails, staff } = await probe();
  assert.equal(staff.hiddenByCheck.status, 204);
  assert.equal(staffMails.hiddenByCheck.length, 1);
  const [mail] = staffMails.hiddenByCheck;
  assert.equal(mail.subject, "Bom Jogo was hidden from Arcade");
  assert.match(
    mail.paragraphs.join(" "),
    /hosting and the certificate changed at once/,
  );
});

test("a check that lists a hidden game again mails that it is back, without naming moderation", async () => {
  const { staffMails, staff } = await probe();
  assert.equal(staff.relistedByCheck.status, 204);
  assert.equal(staffMails.relistedByCheck.length, 1);
  const [mail] = staffMails.relistedByCheck;
  assert.equal(mail.subject, "Bom Jogo is back on Arcade");
  assert.match(mail.paragraphs.join(" "), /automatic checks of Bom Jogo pass/);
  assert.doesNotMatch(mail.paragraphs.join(" "), /Moderation/);
});

test("a game listed again while a flag still holds it gets no back-on-Arcade email", async () => {
  const { staffMails, staff } = await probe();
  assert.equal(staff.relistedUnderFlag.status, 204);
  assert.equal(staffMails.relistedUnderFlag.length, 0);
});

test("a release decision's email names the release", async () => {
  const { staffMails } = await probe();
  assert.equal(staffMails.releaseDecided.length, 1);
  assert.match(staffMails.releaseDecided[0].subject, /Release #4 approved/);
});

test("the console's Arcade reads answer the definer's JSON, no-store, and a refusal says why", async () => {
  const staff = await section("staff");
  assert.equal(staff.queue.status, 200);
  assert.deepEqual(staff.queue.body, { data: [], next: null });
  assert.equal(staff.queue.cache, "private, no-store");
  assert.deepEqual(staff.queue.calls[0].values, ["pending", null, 50]);
  refused(staff.itemWithoutTarget, 400, "invalid_request", "fields_invalid");
  assert.equal(staff.itemWithoutTarget.calls.length, 0);
  refused(staff.itemMissing, 404, "not_found", "app_not_found");
});

test("a heartbeat between writes touches nothing, and the next write credits every second", async () => {
  const player = await section("player");
  const touched = (found: Answer) =>
    found.calls.filter((call) => call.sql.includes("touch_arcade_play"));
  for (const name of ["heartbeatHit", "heartbeatHit2"]) {
    assert.deepEqual(player[name].body, {
      state: "ok",
      close_code: null,
      scopes: ["identify"],
    });
    assert.equal(touched(player[name]).length, 0, name);
  }
  // The first read of the game's state fills the shared key; after it, a
  // beat between writes asks the database nothing.
  assert.equal(player.heartbeatHit2.calls.length, 0);
  // 30 + 30 kept, plus this beat's 30.
  const write = touched(player.heartbeatDue);
  assert.equal(write.length, 1);
  assert.equal(write[0].values[2], 90);
  // Another frame's beat is not this play's: the database decides.
  assert.equal(touched(player.heartbeatOtherFrame).length, 1);
});

test("a launch remembers the play's role and its game's slug", async () => {
  const { rememberedAtLaunch } = (await probe()).cacheState;
  assert.equal(rememberedAtLaunch.role, "player");
  assert.equal(rememberedAtLaunch.slug, "good-game");
});

test("one play's own state never becomes the game's, either way", async () => {
  const player = await section("player");
  const { cacheState } = await probe();
  const touched = (found: Answer) =>
    found.calls.some((call) => call.sql.includes("touch_arcade_play"));
  // A reviewer whose claim lapsed is closed, by the database, alone.
  assert.equal(player.heartbeatReviewerLapsed.body?.state, "closed");
  assert.ok(touched(player.heartbeatReviewerLapsed));
  assert.equal(cacheState.stateAfterReviewer, null);
  assert.deepEqual(player.heartbeatPlayerAfterReviewer.body, {
    state: "ok",
    close_code: null,
    scopes: ["identify"],
  });
  // A reviewer may still open a suspended game; players are closed all the same.
  assert.equal(player.heartbeatReviewerOpen.body?.state, "ok");
  assert.ok(touched(player.heartbeatReviewerOpen));
  assert.equal(cacheState.stateAfterReviewerOpen, null);
  assert.deepEqual(player.heartbeatPlayerSuspended.body, {
    state: "closed",
    close_code: 4010,
    scopes: [],
  });
  assert.ok(!touched(player.heartbeatPlayerSuspended));
  // A memory without a role is answered by the database, which gives it back.
  assert.ok(touched(player.heartbeatNoRole));
  assert.equal(cacheState.roleAfterNoRole, "player");
});

test("a beat never writes back scopes a consent changed under it", async () => {
  const player = await section("player");
  assert.deepEqual(player.heartbeatDuringConsent.body?.scopes, ["identify"]);
  assert.deepEqual((await probe()).cacheState.scopesAfterConsentRace, [
    "identify",
  ]);
});

test("Revogar reaches a running game at its next heartbeat", async () => {
  const player = await section("player");
  assert.equal(player.revoke.status, 200);
  assert.ok(
    player.revoke.calls.some((call) =>
      call.sql.includes("revoke_arcade_grant"),
    ),
  );
  assert.equal((await probe()).cacheState.rememberedAfterRevoke, false);
  assert.deepEqual(player.heartbeatAfterRevoke.body, {
    state: "ok",
    close_code: null,
    scopes: [],
  });
});

test("a violation is logged only about the caller's own play, and names the caller", async () => {
  const player = await section("player");
  const { signals, ids } = await probe();
  assert.equal(player.violationForeign.status, 204);
  assert.equal(signals.afterForeign, 0);
  assert.equal(player.violationOwn.status, 204);
  assert.equal(signals.logged[0].profile_id, ids.viewer);
  assert.equal(signals.logged[0].instance_id, ids.instance);
  // The refused report was not remembered: the same one, found to be the
  // caller's, is logged rather than taken for a repeat.
  assert.equal(player.violationLater.status, 204);
  assert.equal(signals.logged.length, 2);
  assert.equal(signals.logged[1].instance_id, ids.foreign);
});

test("the kill switch body the browser specs post is the console's action, exactly", () => {
  const app = "00000000-0000-4000-8000-000000000002";
  const body = {
    do: "arcade_flag",
    level: "app",
    app_id: app,
    active: true,
    reason: "E2E kill switch",
  };
  assert.ok(arcadeModerationActionSchema.safeParse(body).success);
  assert.ok(
    !arcadeModerationActionSchema.safeParse({ ...body, extra: 1 }).success,
  );
  assert.ok(
    !arcadeModerationActionSchema.safeParse({ ...body, level: "everything" })
      .success,
  );
});

// --- The development URL (0129) ---------------------------------------------

test("the development URL routes refuse a key, in all three methods, before the database", async () => {
  const withKey = await section("withKey");
  const { app } = (await probe()).ids;
  for (const method of ["GET", "PUT", "DELETE"]) {
    const found =
      withKey[`${method} /api/v1/account/apps/${app}/arcade/override`];
    assert.ok(found, `${method} /arcade/override was not probed`);
    refused(found, 403, "forbidden");
    assert.equal(found.calls.length, 0);
  }
});

test("the development URL is read, saved and cleared as the owner's, never cached", async () => {
  const overrides = await section("overrides");
  const { app, release } = (await probe()).ids;
  assert.equal(overrides.read.status, 200);
  const read = overrides.read.body?.data as { override: { url: string } };
  assert.equal(read.override.url, "https://dev.example-host.com:8443/play/");
  assert.deepEqual(overrides.readNone.body, { data: { override: null } });
  assert.match(overrides.read.calls[0].sql, /public\.arcade_dev_override\(/);
  assert.deepEqual(overrides.read.calls[0].values, [app]);
  refused(overrides.readNotOwner, 403, "forbidden", "not_owner");
  refused(overrides.readMissing, 404, "not_found", "app_not_found");

  assert.equal(overrides.save.status, 200);
  const save = overrides.save.calls.find((call) =>
    call.sql.includes("set_arcade_dev_override"),
  )!;
  assert.deepEqual(save.values, [
    app,
    release,
    "https://dev.example-host.com:8443/play/",
  ]);
  // A loopback URL is stored as the rules write it, with its path.
  const loopback = overrides.saveLoopback.calls.find((call) =>
    call.sql.includes("set_arcade_dev_override"),
  )!;
  assert.equal(loopback.values[2], "http://localhost:5173/");

  assert.deepEqual(overrides.clear.body, { data: { override: null } });
  assert.match(
    overrides.clear.calls[0].sql,
    /public\.clear_arcade_dev_override\(/,
  );
  refused(overrides.clearMfaOwed, 403, "forbidden", "mfa_required");
  for (const [name, found] of Object.entries(overrides))
    assert.equal(found.cache, "no-store", name);
});

test("a development URL on a public host is looked up, and only public addresses pass", async () => {
  const overrides = await section("overrides");
  assert.deepEqual(overrides.save.lookups, ["dev.example-host.com"]);
  // The owner's machine is not looked up at all.
  assert.deepEqual(overrides.saveLoopback.lookups, []);
  refused(overrides.savePrivateAddress, 400, "invalid_request", "url_denied");
  assert.equal(overrides.savePrivateAddress.body?.error?.field, "url");
  refused(overrides.saveNoAddress, 400, "invalid_request", "url_invalid");
  assert.equal(overrides.saveNoAddress.body?.error?.field, "url");
  for (const name of ["savePrivateAddress", "saveNoAddress"])
    assert.ok(
      !overrides[name].calls.some((call) =>
        call.sql.includes("set_arcade_dev_override"),
      ),
      `${name} reached the save`,
    );
});

test("nobody but the owner, past the second factor, makes a replica look a name up", async () => {
  const overrides = await section("overrides");
  refused(overrides.saveNotOwner, 403, "forbidden", "not_owner");
  refused(overrides.saveMfaOwed, 403, "forbidden", "mfa_required");
  for (const name of ["saveNotOwner", "saveMfaOwed"]) {
    assert.deepEqual(overrides[name].lookups, [], `${name} looked a name up`);
    assert.ok(
      !overrides[name].calls.some((call) =>
        call.sql.includes("set_arcade_dev_override"),
      ),
      `${name} reached the save`,
    );
  }
  // The ownership read comes first, then the lookup's claim, the lookup
  // (between the two statements), then the save.
  const sqls = overrides.save.calls.map((call) => call.sql);
  assert.equal(sqls.length, 3);
  assert.match(sqls[0], /public\.arcade_dev_override\(/);
  assert.match(sqls[1], /public\.claim_arcade_override_lookup\(/);
  assert.match(sqls[2], /public\.set_arcade_dev_override\(/);
});

test("every lookup is claimed against its own hourly ceiling before the name is resolved", async () => {
  const overrides = await section("overrides");
  const { app } = (await probe()).ids;
  const claims = (name: string) =>
    overrides[name].calls.filter((call) =>
      call.sql.includes("claim_arcade_override_lookup"),
    );
  // Claimed with the app, once, and counted even when the lookup then fails.
  for (const name of ["save", "savePrivateAddress", "saveNoAddress"]) {
    assert.equal(claims(name).length, 1, name);
    assert.deepEqual(claims(name)[0].values, [app], name);
    assert.equal(overrides[name].lookups.length, 1, name);
  }
  // The owner's machine is not looked up, so nothing is claimed for it.
  assert.equal(claims("saveLoopback").length, 0);
  // A refused claim resolves nothing and saves nothing.
  refused(overrides.saveLookupLimited, 429, "rate_limited", "rate_limited");
  assert.equal(overrides.saveLookupLimited.body?.error?.retry_after, 1800);
  refused(overrides.saveLookupBlocked, 403, "forbidden", "publisher_blocked");
  for (const name of ["saveLookupLimited", "saveLookupBlocked"]) {
    assert.deepEqual(overrides[name].lookups, [], `${name} looked a name up`);
    assert.ok(
      !overrides[name].calls.some((call) =>
        call.sql.includes("set_arcade_dev_override"),
      ),
      `${name} reached the save`,
    );
  }
});

test("a development URL the rules refuse never reaches a lookup or the save", async () => {
  const overrides = await section("overrides");
  // Plain http is only for the owner's machine, and a game on the host the
  // site was asked on would be same-site with it, whatever the port.
  for (const name of ["saveHttpPublic", "saveSiteHost"]) {
    refused(overrides[name], 400, "invalid_request", "url_denied");
    assert.equal(overrides[name].body?.error?.field, "url");
    assert.deepEqual(overrides[name].lookups, []);
  }
  refused(overrides.saveExtraField, 400, "invalid_request", "fields_invalid");
  assert.equal(overrides.saveExtraField.calls.length, 0);
});

test("the save's own refusals keep their reason, and the day's limit says how long to wait", async () => {
  const overrides = await section("overrides");
  refused(overrides.saveLimited, 429, "rate_limited", "rate_limited");
  assert.equal(overrides.saveLimited.body?.error?.retry_after, 3600);
  refused(overrides.saveOriginInUse, 409, "conflict", "origin_in_use");
  refused(overrides.saveReleaseMissing, 404, "not_found", "release_not_found");
});

test("an override launch checks its entry under the development URL's rules, and opens loopback to it alone", async () => {
  const player = await section("player");
  assert.equal(player.launchOverride.status, 200);
  const launch = player.launchOverride.body as unknown as {
    kind: string;
    mode: string;
    role: string;
    allow: string[];
  };
  assert.equal(launch.kind, "override");
  assert.equal(launch.mode, "test");
  assert.equal(launch.role, "owner");
  assert.deepEqual(launch.allow.slice(0, 4), [
    "autoplay",
    "gamepad",
    "local-network-access http://localhost:5173",
    "loopback-network http://localhost:5173",
  ]);
  assert.ok(!launch.allow.includes("local-network-access 'none'"));
  const { app } = (await probe()).ids;
  assert.deepEqual(player.launchOverride.calls[0].values, [
    "override",
    app,
    "desktop",
    "en",
  ]);
  // A public development URL gets the ceiling every game gets.
  const publicAllow = (player.launchOverridePublic.body as { allow: string[] })
    .allow;
  assert.ok(publicAllow.includes("local-network-access 'none'"));
  assert.ok(!publicAllow.some((entry) => entry.startsWith("loopback-network")));
  // The same loopback entry under a live launch is refused by the release rules.
  refused(player.launchLiveLoopback, 403, "forbidden", "not_playable");
});

test("an override launch whose entry fails its rules or names another origin is rolled back as not_playable", async () => {
  const player = await section("player");
  refused(player.launchOverrideMismatch, 403, "forbidden", "not_playable");
  assert.equal(
    (player.launchOverrideMismatch.body?.error as { detail?: string }).detail,
    "origin_mismatch",
  );
  refused(player.launchOverrideSameSite, 403, "forbidden", "not_playable");
  assert.equal(
    (player.launchOverrideSameSite.body?.error as { detail?: string }).detail,
    "url_denied",
  );
  refused(player.launchOverrideSlug, 400, "invalid_request", "fields_invalid");
  assert.equal(player.launchOverrideSlug.calls.length, 0);
});

test("an override launch's refusals carry the development URL's reasons", async () => {
  const player = await section("player");
  refused(player.launchOverrideMissing, 404, "not_found", "override_not_found");
  refused(player.launchOverrideExpired, 409, "conflict", "override_expired");
  refused(player.launchOverrideOriginInUse, 409, "conflict", "origin_in_use");
  refused(player.launchOverrideDenied, 400, "invalid_request", "url_denied");
});

test("the override frame policy is read by app id, never cached, and nulls nothing it was given", async () => {
  const player = await section("player");
  const { app, release } = (await probe()).ids;
  assert.equal(player.framePolicyOverride.status, 200);
  assert.deepEqual(player.framePolicyOverride.body, {
    origin: "http://localhost:5173",
    app_id: app,
    release_id: release,
  });
  assert.deepEqual(player.framePolicyOverride.calls[0].values, [
    "override",
    app,
  ]);
  assert.equal(player.framePolicyOverride.cache, "no-store");
  refused(
    player.framePolicyOverrideSlug,
    400,
    "invalid_request",
    "fields_invalid",
  );
  assert.equal(player.framePolicyOverrideSlug.calls.length, 0);
});

// --- Re-review coverage and the check diff (0129) ---------------------------

test("the coverage read answers the reader's JSON, private and no-store, with icons resolved", async () => {
  const staff = await section("staff");
  assert.equal(staff.coverage.status, 200);
  assert.equal(staff.coverage.cache, "private, no-store");
  assert.match(
    staff.coverage.calls[0].sql,
    /public\.arcade_rereview_coverage\(\)/,
  );
  const body = staff.coverage.body as {
    eligible: number;
    apps: { icon_url: string }[];
  };
  assert.equal(body.eligible, 4);
  assert.match(body.apps[0].icon_url, /^https:\/\/.+\/layout\//);
  refused(staff.coverageNotReviewer, 403, "forbidden", "not_reviewer");
});

test("the check diff names its checks, and says which one was not found", async () => {
  const staff = await section("staff");
  const { release, instance } = (await probe()).ids;
  assert.equal(staff.diff.status, 200);
  assert.equal(staff.diff.cache, "private, no-store");
  assert.match(staff.diff.calls[0].sql, /public\.arcade_check_diff\(/);
  assert.deepEqual(staff.diff.calls[0].values, [release, instance, null]);
  // The reader's JSON as it is, as the console's other reads.
  assert.equal(staff.diff.body?.data, undefined);
  refused(staff.diffMissing, 404, "not_found", "release_not_found");
  refused(staff.diffCheckMissing, 404, "not_found", "check_not_found");
  refused(staff.diffSameCheck, 400, "invalid_request", "fields_invalid");
  assert.equal(staff.diffSameCheck.body?.error?.field, "base_check");
  refused(staff.diffBadRelease, 400, "invalid_request", "fields_invalid");
  assert.equal(staff.diffBadRelease.calls.length, 0);
});

test("a re-review claim the approver may not take says same_reviewer", async () => {
  const staff = await section("staff");
  assert.equal(staff.claimSameReviewer.status, 403);
  assert.deepEqual(staff.claimSameReviewer.body, {
    error: "refused",
    reason: "same_reviewer",
  });
});

test("the weekly sample size is a whole number from 0 to 10", async () => {
  const staff = await section("staff");
  for (const [name, size] of [
    ["sampleNone", 0],
    ["sampleMost", 10],
  ] as const) {
    assert.equal(staff[name].status, 200, name);
    assert.deepEqual(JSON.parse(String(staff[name].calls[0].values[0])), {
      rereview_sample_size: size,
    });
  }
  for (const name of ["sampleTooMany", "sampleHalf"]) {
    assert.equal(staff[name].status, 400, name);
    assert.equal(staff[name].calls.length, 0, name);
  }
});

// --- 2b: publishing controls, network hardening, report holds ------------

test("the developer routes answer 2b's refusals with their class, and a url_denied that says why names its input", async () => {
  const reasons = await section("reasons");
  refused(reasons.blocked, 403, "forbidden", "publisher_blocked");
  refused(reasons.termsChanged, 403, "forbidden", "terms_required");
  refused(reasons.appLimit, 409, "conflict", "arcade_app_limit");
  refused(reasons.domainTooNew, 409, "conflict", "domain_too_new");
  refused(reasons.idnDenied, 400, "invalid_request", "url_denied");
  assert.equal(reasons.idnDenied.body?.error?.detail, "idn");
  assert.equal(reasons.idnDenied.body?.error?.field, "third_parties.1.origin");
  refused(reasons.networkDenied, 400, "invalid_request", "url_denied");
  assert.equal(reasons.networkDenied.body?.error?.detail, "network");
  assert.equal(reasons.networkDenied.body?.error?.field, "entry_url");
  // A HINT that is not an input's name is not passed on as one.
  assert.equal(reasons.deniedOddHint.body?.error?.detail, "idn");
  assert.equal(reasons.deniedOddHint.body?.error?.field, undefined);
});

test("an international name the label rules refuse says why and where, before the database", async () => {
  const reasons = await section("reasons");
  refused(reasons.idnEntry, 400, "invalid_request", "url_denied");
  assert.equal(reasons.idnEntry.body?.error?.detail, "idn_confusable");
  assert.equal(reasons.idnEntry.body?.error?.field, "entry_url");
  refused(reasons.idnThirdParty, 400, "invalid_request", "url_denied");
  assert.equal(reasons.idnThirdParty.body?.error?.detail, "idn_script");
  assert.equal(
    reasons.idnThirdParty.body?.error?.field,
    "third_parties.1.origin",
  );
  for (const name of ["idnEntry", "idnThirdParty"])
    assert.equal(reasons[name].calls.length, 0, `${name} reached the database`);
});

test("accepting the terms again records this build's text under the version named", async () => {
  const terms = await section("terms");
  assert.equal(terms.accept.status, 200, JSON.stringify(terms.accept.body));
  assert.deepEqual(terms.accept.body, {
    data: {
      terms: {
        current: ARCADE_DEVELOPER_TERMS_VERSION,
        accepted: ARCADE_DEVELOPER_TERMS_VERSION,
      },
    },
  });
  assert.equal(terms.accept.calls.length, 1);
  const [call] = terms.accept.calls;
  assert.match(call.sql, /public\.accept_arcade_terms\(/);
  assert.equal(call.backend, false);
  // The hash covers every binding language of the text, as enabling's does.
  // The text names the site, so it is read with the probe's address.
  process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";
  const texts = legalLocales.map((lang) =>
    getLegalContent(lang, "arcade-developer-terms"),
  );
  assert.deepEqual(call.values, [
    ARCADE_DEVELOPER_TERMS_VERSION,
    createHash("sha256").update(JSON.stringify(texts)).digest("hex"),
  ]);
});

test("the terms route takes no hash from the client and names the version when it refuses", async () => {
  const terms = await section("terms");
  refused(terms.clientHash, 400, "invalid_request", "fields_invalid");
  assert.equal(terms.clientHash.calls.length, 0);
  for (const name of ["otherVersion", "notCurrent"]) {
    refused(terms[name], 403, "forbidden", "terms_required");
    assert.equal(terms[name].body?.error?.field, "terms_version", name);
  }
  assert.equal(terms.otherVersion.calls.length, 0);
  refused(terms.mfaOwed, 403, "forbidden", "mfa_required");
  refused(terms.banned, 403, "forbidden", "banned");
  refused(terms.limited, 429, "rate_limited", "rate_limited");
  assert.equal(terms.limited.body?.error?.retry_after, 40000);
  // A key is refused before the database, as on every Arcade write.
  const withKey = await section("withKey");
  const keyed = withKey["POST /api/v1/account/arcade/terms"];
  refused(keyed, 403, "forbidden");
  assert.equal(keyed.calls.length, 0);
});

test("enabling records this build's text only under this build's version", async () => {
  const { terms, ids } = await probe();
  assert.equal(terms.enable.status, 201, JSON.stringify(terms.enable.body));
  assert.deepEqual(terms.enable.body, { data: { app: { slug: "good-game" } } });
  const call = terms.enable.calls.find((one) =>
    one.sql.includes("enable_arcade_app"),
  )!;
  assert.equal(call.backend, false);
  process.env.NEXT_PUBLIC_SITE_URL ??= "https://uloggd.com";
  const texts = legalLocales.map((lang) =>
    getLegalContent(lang, "arcade-developer-terms"),
  );
  assert.deepEqual(call.values, [
    ids.app,
    "good-game",
    ARCADE_DEVELOPER_TERMS_VERSION,
    createHash("sha256").update(JSON.stringify(texts)).digest("hex"),
  ]);
  // Another version, even one the database calls current while a deploy
  // rolls, never reaches it with this build's hash.
  refused(terms.enableOtherVersion, 403, "forbidden", "terms_required");
  assert.equal(terms.enableOtherVersion.body?.error?.field, "terms_version");
  assert.equal(terms.enableOtherVersion.calls.length, 0);
  // The database's own terms_required is about the same input.
  refused(terms.enableNotCurrent, 403, "forbidden", "terms_required");
  assert.equal(terms.enableNotCurrent.body?.error?.field, "terms_version");
  // Its other refusals pass through as they were.
  refused(terms.enableNotInvited, 403, "forbidden", "not_allowlisted");
  assert.equal(terms.enableNotInvited.body?.error?.field, undefined);
});

test("releasing a report hold puts the game back, forgets its state and says so once", async () => {
  const { staff, staffMails, cacheState, ids } = await probe();
  assert.equal(staff.releaseHold.status, 200);
  const call = staff.releaseHold.calls.find((one) =>
    one.sql.includes("moderate_arcade_app"),
  )!;
  assert.deepEqual(call.values, [
    ids.app,
    "release_hold",
    "The reports did not hold up",
    "played it through",
    [ids.instance],
  ]);
  assert.equal(cacheState.stateAfterReleaseHold, null);
  const [mail, ...more] = staffMails.releaseHold;
  assert.equal(more.length, 0);
  assert.match(mail.subject, /is back on Arcade/);
  assert.doesNotMatch(mail.paragraphs.join("\n"), /played it through/);
  // A hold that was only due never took the game away: nothing to say.
  assert.equal(staff.releaseDueHold.status, 200);
  assert.deepEqual(staffMails.releaseDueHold, []);
  // A report that is not this game's open one is named as the field.
  assert.equal(staff.releaseHoldForeignReport.status, 400);
  assert.deepEqual(staff.releaseHoldForeignReport.body, {
    error: "invalid_request",
    reason: "fields_invalid",
    field: "report_ids",
  });
});

test("a whole-domain denylist entry keeps the registrable domain, and the games under it are forgotten", async () => {
  const { staff, cacheState } = await probe();
  assert.equal(staff.denyDomain.status, 200);
  assert.deepEqual((staff.denyDomain.body as { data: unknown }).data, {
    pattern: "*.example.co.uk",
  });
  const [write, under] = staff.denyDomain.calls;
  assert.match(write.sql, /public\.set_arcade_host_denylist\(/);
  assert.deepEqual(write.values, ["*.example.co.uk", true, "Phishing kit"]);
  assert.match(under.sql, /from public\.arcade_apps a/);
  assert.deepEqual(under.values, ["example.co.uk", true]);
  assert.equal(cacheState.stateAfterDenyDomain, null);
  // Without a scope the pattern is the host as typed, matched exactly.
  assert.deepEqual((staff.denyHost.body as { data: unknown }).data, {
    pattern: "play.example-host.com",
  });
  assert.deepEqual(staff.denyHost.calls[0].values, [
    "play.example-host.com",
    true,
    "Phishing kit",
  ]);
  assert.deepEqual(staff.denyHost.calls[1].values, [
    "play.example-host.com",
    false,
  ]);
});

test("a host with no registrable domain is refused as the pattern, never denied whole", async () => {
  const { staff } = await probe();
  for (const name of ["denyDomainSuffix", "denyDomainAddress"]) {
    assert.equal(staff[name].status, 400, name);
    assert.deepEqual(staff[name].body, {
      error: "invalid_request",
      reason: "fields_invalid",
      field: "pattern",
    });
    assert.equal(staff[name].calls.length, 0, `${name} reached the database`);
  }
  // A domain is read from a host; a wildcard is not one.
  assert.equal(staff.denyDomainWildcard.status, 400);
  assert.equal(staff.denyDomainWildcard.calls.length, 0);
});

test("the console previews the whole-domain pattern from the vendored list, never the database", async () => {
  const { staff } = await probe();
  assert.equal(staff.domainPreview.status, 200);
  assert.equal(staff.domainPreview.cache, "private, no-store");
  assert.deepEqual(staff.domainPreview.body, {
    host: "play.games.example.co.uk",
    registrable_domain: "example.co.uk",
    pattern: "*.example.co.uk",
  });
  assert.deepEqual(staff.domainPreviewSuffix.body, {
    host: "github.io",
    registrable_domain: null,
    pattern: null,
  });
  refused(staff.domainPreviewBad, 400, "invalid_request", "fields_invalid");
  for (const name of [
    "domainPreview",
    "domainPreviewSuffix",
    "domainPreviewBad",
  ])
    assert.equal(staff[name].calls.length, 0, name);
});

test("publisher blocks and the network denylist reach their definers, and their refusals say why", async () => {
  const { staff, ids } = await probe();
  assert.equal(staff.block.status, 200);
  assert.match(
    staff.block.calls[0].sql,
    /public\.set_arcade_publisher_block\(/,
  );
  assert.deepEqual(staff.block.calls[0].values, [
    ids.viewer,
    true,
    "Spam games",
  ]);
  // A block needs a reason; the schema says so before the database.
  assert.equal(staff.blockWithoutReason.status, 400);
  assert.equal(staff.blockWithoutReason.calls.length, 0);
  assert.deepEqual(staff.unblockNotAdmin.body, {
    error: "refused",
    reason: "admin_required",
  });
  assert.deepEqual(staff.blockReasonRefused.body, {
    error: "invalid_request",
    reason: "fields_invalid",
    field: "reason",
  });
  assert.equal(staff.network.status, 200);
  assert.match(
    staff.network.calls[0].sql,
    /public\.set_arcade_network_denylist\(/,
  );
  assert.deepEqual(staff.network.calls[0].values, [
    "asn",
    "64500",
    "deny",
    true,
    "Bulletproof host",
  ]);
  assert.equal(staff.networkAsText.status, 400);
  assert.equal(staff.networkAsText.calls.length, 0);
  assert.deepEqual(staff.networkLiftWithoutPasskey.body, {
    error: "refused",
    reason: "passkey_required",
  });
  // Neither changes what a player reaches, so neither reads apps to forget.
  for (const name of ["block", "network"])
    assert.equal(staff[name].calls.length, 1, name);
});

test("an approval the network verdict refuses says why and where to the console", async () => {
  const { staff } = await probe();
  assert.equal(staff.decideNetworkDenied.status, 400);
  assert.deepEqual(staff.decideNetworkDenied.body, {
    error: "invalid_request",
    reason: "url_denied",
    field: "entry_url",
    detail: "network",
  });
});

test("the published list filters by state, all by default, and a state it does not know is refused", async () => {
  const { staff } = await probe();
  assert.equal(staff.published.status, 200);
  assert.match(staff.published.calls[0].sql, /state_filter => \$4::text/);
  assert.deepEqual(staff.published.calls[0].values, [null, null, 50, "all"]);
  assert.deepEqual(staff.publishedHidden.calls[0].values, [
    "orbit",
    null,
    50,
    "report_hidden",
  ]);
  refused(staff.publishedBadState, 400, "invalid_request", "fields_invalid");
  assert.equal(staff.publishedBadState.calls.length, 0);
});

test("the settings 2b added pass to the database as asked, within their range", async () => {
  const { staff } = await probe();
  assert.equal(staff.settings2b.status, 200);
  assert.deepEqual(JSON.parse(String(staff.settings2b.calls[0].values[0])), {
    report_hold_child_safety_daily_cap: 7,
    open_publishing: false,
  });
  assert.equal(staff.settings2bTooHigh.status, 400);
  assert.equal(staff.settings2bTooHigh.calls.length, 0);
});
