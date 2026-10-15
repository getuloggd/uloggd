import assert from "node:assert/strict";
import test from "node:test";
import type {
  ArcadeCheckRef,
  ArcadeCheckSide,
  ScriptHash,
  Signals,
} from "@/features/arcade/contracts";
import {
  HEADLINE_TONE,
  checkOptionLabel,
  diffChecks,
  diffHeadline,
  type CheckDiffModel,
  type DiffRowKey,
} from "@/features/arcade/components/moderation/check-diff-rules";

/**
 * "O que mudou" as rules, before any markup: what counts as a change
 * between two checks of a game, in which tone, and what the summary at the
 * top says first. The console draws exactly this model, so a rule that
 * drifts here is a reviewer reading the wrong thing there.
 */

const ORIGIN = "https://game.example.com";

function signals(extra: Partial<Signals> = {}): Signals {
  return {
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
  };
}

function side(
  extra: Partial<ArcadeCheckSide> = {},
  signalsExtra: Partial<Signals> = {},
): ArcadeCheckSide {
  return {
    id: "check-head",
    kind: "scheduled",
    checked_at: "2026-10-10T12:00:00Z",
    passed: true,
    proof_ok: true,
    redirect_ok: true,
    framing_ok: true,
    status_code: 200,
    location: null,
    content_type: "text/html",
    entry_sha256: "a".repeat(64),
    changed_since_approval: false,
    provider: "cloudflare",
    network: {
      addresses: ["203.0.113.5"],
      cname_chain: ["game.example.com", "edge.cdn.example"],
      tls_issuer: "R11",
      tls_spki_sha256: "k".repeat(64),
      hsts: "max-age=31536000",
    },
    signals: signals(signalsExtra),
    error: null,
    anchor: null,
    release_id: "release-2",
    release_number: 2,
    url: `${ORIGIN}/`,
    origin: ORIGIN,
    x_frame_options: null,
    frame_ancestors: null,
    data_events: null,
    declared_origins: [],
    is_approval: false,
    ...extra,
  };
}

const base = (
  extra: Partial<ArcadeCheckSide> = {},
  signalsExtra: Partial<Signals> = {},
) => side({ id: "check-base", ...extra }, signalsExtra);

function rowOf(model: CheckDiffModel, key: DiffRowKey) {
  const found = model.rows.find((one) => one.key === key);
  assert.ok(found, `no ${key} row`);
  return found;
}

test("identical checks give zero changes, every row kept for the fold", () => {
  const model = diffChecks(base(), side());
  assert.equal(model.changed, 0);
  assert.deepEqual(diffHeadline(model), []);
  assert.ok(model.rows.every((one) => !one.changed));
  assert.equal(model.pageMissing, false);
  // The page hash says so in words, for the reviewer who opens the fold.
  assert.deepEqual(rowOf(model, "entry_sha256").notes, [
    "unchanged_for_checker",
  ]);
  // Same release: no entry URL or declared third parties row.
  assert.ok(!model.rows.some((one) => one.key === "entry_url"));
});

test("a set says what appeared, what went and how many stayed", () => {
  const model = diffChecks(
    base(
      {},
      {
        script_origins: [
          "https://a.example",
          "https://b.example",
          "https://c.example",
        ],
      },
    ),
    side(
      { declared_origins: ["https://d.example", "https://e.example"] },
      {
        script_origins: [
          "https://b.example",
          "https://c.example",
          "https://d.example",
          "https://e.example",
          "https://d.example",
        ],
      },
    ),
  );
  const scripts = rowOf(model, "script_origins");
  assert.equal(scripts.kind, "set");
  assert.equal(scripts.changed, true);
  assert.deepEqual(scripts.added, ["https://d.example", "https://e.example"]);
  assert.deepEqual(scripts.removed, ["https://a.example"]);
  assert.equal(scripts.same, 2);
  assert.deepEqual(scripts.kept, ["https://b.example", "https://c.example"]);
  // Declared and not trackers: new origins, worth a look, nothing marked.
  assert.equal(scripts.tone, "warning");
  assert.deepEqual(scripts.headline, ["new_origins"]);
  assert.equal(scripts.marks.size, 0);
});

test("trackers are marked from either side; undeclared is against the newer release", () => {
  const model = diffChecks(
    base(
      { declared_origins: [] },
      {
        script_origins: ["https://gone-tracker.example"],
        tracker_origins: ["https://old-tracker.example"],
      },
    ),
    side(
      { declared_origins: ["https://cdn.example"] },
      {
        script_origins: [
          "https://old-tracker.example",
          "https://cdn.example",
          "https://new.example",
          ORIGIN,
        ],
        tracker_origins: [
          "https://old-tracker.example",
          "https://gone-tracker.example",
        ],
      },
    ),
  );
  const scripts = rowOf(model, "script_origins");
  // A tracker named by the older check, appearing among the newer's scripts.
  assert.deepEqual(scripts.marks.get("https://old-tracker.example"), [
    "tracker",
    "undeclared",
  ]);
  // Declared by the newer release (the older declared nothing): no mark.
  assert.equal(scripts.marks.get("https://cdn.example"), undefined);
  assert.deepEqual(scripts.marks.get("https://new.example"), ["undeclared"]);
  // The game's own origin never needs declaring.
  assert.equal(scripts.marks.get(ORIGIN), undefined);
  // A gone origin is a tracker by the newer check's list, and is not held
  // to the newer release's declarations.
  assert.deepEqual(scripts.marks.get("https://gone-tracker.example"), [
    "tracker",
  ]);
  assert.equal(scripts.tone, "danger");
  const headline = diffHeadline(model);
  assert.ok(headline.includes("new_tracker"));
  assert.ok(headline.includes("new_undeclared"));
});

test("command instructions make the summary only with a term the older check never saw", () => {
  const reworded = diffChecks(
    base({}, { clickfix: ["powershell: run this"] }),
    side({}, { clickfix: ["powershell: run that instead"] }),
  );
  const row = rowOf(reworded, "clickfix");
  assert.equal(row.changed, true);
  assert.equal(row.tone, "neutral");
  assert.ok(!diffHeadline(reworded).includes("new_clickfix"));

  const newTerm = diffChecks(
    base({}, { clickfix: ["powershell: run this"] }),
    side({}, { clickfix: ["powershell: run this", "win + r: press it"] }),
  );
  assert.equal(rowOf(newTerm, "clickfix").tone, "danger");
  assert.ok(diffHeadline(newTerm).includes("new_clickfix"));
});

test("a gate that stops passing is danger, one passing again is success", () => {
  const stopped = diffChecks(
    base(),
    side({ proof_ok: false, passed: false, error: "proof_status" }),
  );
  const proof = rowOf(stopped, "proof_ok");
  assert.equal(proof.kind, "gate");
  assert.equal(proof.tone, "danger");
  assert.deepEqual([proof.before, proof.after], ["pass", "fail"]);
  assert.equal(rowOf(stopped, "error").tone, "danger");
  assert.deepEqual(diffHeadline(stopped), ["stopped_passing"]);

  const again = diffChecks(base({ framing_ok: false, passed: false }), side());
  assert.equal(rowOf(again, "framing_ok").tone, "success");
  assert.deepEqual(diffHeadline(again), ["passing_again"]);
  assert.equal(HEADLINE_TONE.passing_again, "success");
});

test("provider and TLS key: together danger, the provider alone a warning, the key alone neutral", () => {
  const network = (provider: string, key: string) => ({
    provider,
    network: {
      addresses: ["203.0.113.5"],
      cname_chain: [],
      tls_issuer: "R11",
      tls_spki_sha256: key,
      hsts: null,
    },
  });
  const approval = { anchor: "approved" as const, is_approval: true };

  const both = diffChecks(
    base({ ...network("cloudflare", "k1"), ...approval }),
    side(network("fastly", "k2")),
  );
  const provider = rowOf(both, "provider");
  assert.equal(provider.tone, "danger");
  assert.deepEqual(provider.headline, ["provider_and_key"]);
  assert.deepEqual(provider.notes, ["hides_live"]);
  assert.equal(rowOf(both, "tls_spki_sha256").tone, "danger");
  assert.equal(diffHeadline(both)[0], "provider_and_key");

  const alone = diffChecks(
    base({ ...network("cloudflare", "k1"), ...approval }),
    side(network("fastly", "k1")),
  );
  assert.equal(rowOf(alone, "provider").tone, "warning");
  assert.deepEqual(rowOf(alone, "provider").notes, ["make_live_refuses"]);
  assert.ok(diffHeadline(alone).includes("provider"));

  // Against a check that is not an approval, the make-live note does not apply.
  const notApproval = diffChecks(
    base(network("cloudflare", "k1")),
    side(network("fastly", "k1")),
  );
  assert.deepEqual(rowOf(notApproval, "provider").notes, []);

  const key = diffChecks(
    base(network("cloudflare", "k1")),
    side(network("cloudflare", "k2")),
  );
  const spki = rowOf(key, "tls_spki_sha256");
  assert.equal(spki.tone, "neutral");
  assert.deepEqual(spki.notes, ["renewal"]);
  assert.deepEqual(diffHeadline(key), ["network_changed"]);

  // A check that never reached the site names no provider: not a new one.
  const unknown = diffChecks(
    base({ provider: null }),
    side({ provider: "fastly" }),
  );
  assert.equal(rowOf(unknown, "provider").tone, "neutral");
  assert.ok(!diffHeadline(unknown).includes("provider"));
});

test("a changed page reads as changed since review only against an approval", () => {
  const other = { entry_sha256: "b".repeat(64) };
  for (const anchor of ["approved", "live_approved"] as const) {
    const model = diffChecks(base({ anchor }), side(other));
    assert.deepEqual(rowOf(model, "entry_sha256").headline, [
      "changed_since_review",
    ]);
    assert.equal(model.approvalBase, true);
  }
  const submitted = diffChecks(base({ anchor: "submitted" }), side(other));
  assert.deepEqual(rowOf(submitted, "entry_sha256").headline, ["page_changed"]);
  assert.equal(rowOf(submitted, "entry_sha256").tone, "warning");
});

test("a side that never received the page skips signals and hashes, and says so", () => {
  const redirected = diffChecks(
    base({}, { script_origins: ["https://a.example"] }),
    side(
      {
        redirect_ok: false,
        passed: false,
        status_code: 302,
        location: "https://elsewhere.example/",
        entry_sha256: null,
      },
      { script_origins: [] },
    ),
  );
  assert.equal(redirected.pageMissing, true);
  for (const key of [
    "entry_sha256",
    "script_hashes",
    "script_origins",
    "clickfix",
  ] as const)
    assert.ok(
      !redirected.rows.some((one) => one.key === key),
      `${key} was compared`,
    );
  // The answer itself still is.
  assert.equal(rowOf(redirected, "status_code").tone, "warning");
  assert.equal(rowOf(redirected, "location").tone, "warning");

  const failed = diffChecks(
    base(),
    side({ entry_sha256: null, error: "timeout", passed: false }),
  );
  assert.equal(failed.pageMissing, true);
});

test("script hashes: added, removed, changed, not read, and not recorded", () => {
  const hash = (url: string, sha: string | null): ScriptHash => ({
    url,
    status: sha ? 200 : 404,
    sha256: sha,
    bytes: sha ? 100 : 0,
    truncated: false,
  });
  const model = diffChecks(
    base(
      {},
      {
        script_hashes: [
          hash(`${ORIGIN}/a.js`, "1".repeat(64)),
          hash(`${ORIGIN}/b.js`, "2".repeat(64)),
          hash(`${ORIGIN}/c.js`, "3".repeat(64)),
          hash(`${ORIGIN}/e.js`, "5".repeat(64)),
        ],
      },
    ),
    side(
      {},
      {
        script_hashes: [
          hash(`${ORIGIN}/a.js`, "9".repeat(64)),
          hash(`${ORIGIN}/c.js`, null),
          hash(`${ORIGIN}/d.js`, "4".repeat(64)),
          hash(`${ORIGIN}/e.js`, "5".repeat(64)),
        ],
      },
    ),
  );
  const row = rowOf(model, "script_hashes");
  assert.equal(row.kind, "scripts");
  assert.deepEqual(
    row.scripts.map((one) => [one.url.slice(ORIGIN.length), one.change]),
    [
      ["/a.js", "changed"],
      ["/b.js", "removed"],
      ["/c.js", "unread"],
      ["/d.js", "added"],
      ["/e.js", "same"],
    ],
  );
  assert.equal(row.same, 1);
  assert.equal(row.tone, "warning");
  assert.deepEqual(row.headline, ["scripts_changed"]);
  assert.deepEqual(row.notes, ["not_read"]);

  // A script the newer check could not read is not a change by itself.
  const unread = diffChecks(
    base({}, { script_hashes: [hash(`${ORIGIN}/a.js`, "1".repeat(64))] }),
    side({}, { script_hashes: [hash(`${ORIGIN}/a.js`, null)] }),
  );
  assert.equal(rowOf(unread, "script_hashes").changed, false);

  // A check from before the checker hashed scripts: not recorded, never a
  // change, whatever the other side lists.
  const old = base();
  delete (old.signals as Partial<Signals>).script_hashes;
  const absent = diffChecks(
    old,
    side({}, { script_hashes: [hash(`${ORIGIN}/a.js`, "1".repeat(64))] }),
  );
  const missing = rowOf(absent, "script_hashes");
  assert.equal(missing.changed, false);
  assert.equal(missing.missing, "before");
  assert.deepEqual(missing.notes, ["not_recorded"]);
  assert.equal(absent.changed, 0);
});

test("script hashes: a read cut short on either side is not read, never same or changed", () => {
  const whole = (url: string, sha: string): ScriptHash => ({
    url,
    status: 200,
    sha256: sha,
    bytes: 600 * 1024,
    truncated: false,
  });
  const cut = (url: string, sha: string, bytes: number): ScriptHash => ({
    url,
    status: 200,
    sha256: sha,
    bytes,
    truncated: true,
  });
  // What the checker lists when its 4 MiB left nothing to request with.
  const leftOut = (url: string): ScriptHash => ({
    url,
    status: null,
    sha256: null,
    bytes: 0,
    truncated: true,
  });
  const model = diffChecks(
    base(
      {},
      {
        script_hashes: [
          whole(`${ORIGIN}/a.js`, "1".repeat(64)),
          cut(`${ORIGIN}/b.js`, "2".repeat(64), 1024 * 1024),
          cut(`${ORIGIN}/c.js`, "3".repeat(64), 1024 * 1024),
          whole(`${ORIGIN}/d.js`, "4".repeat(64)),
          leftOut(`${ORIGIN}/e.js`),
        ],
      },
    ),
    side(
      {},
      {
        script_hashes: [
          // Cut where the first was whole: the start alone says nothing.
          cut(`${ORIGIN}/a.js`, "8".repeat(64), 124 * 1024),
          // Cut at the same point with the same start: still not "same".
          cut(`${ORIGIN}/b.js`, "2".repeat(64), 1024 * 1024),
          // Cut at the same point with another start: not "changed" either.
          cut(`${ORIGIN}/c.js`, "9".repeat(64), 1024 * 1024),
          // Left out by the budget this time, read whole the time before.
          leftOut(`${ORIGIN}/d.js`),
          // Read this time, left out the time before: not "added".
          whole(`${ORIGIN}/e.js`, "5".repeat(64)),
        ],
      },
    ),
  );
  const row = rowOf(model, "script_hashes");
  assert.deepEqual(
    row.scripts.map((one) => [one.url.slice(ORIGIN.length), one.change]),
    [
      ["/a.js", "unread"],
      ["/b.js", "unread"],
      ["/c.js", "unread"],
      ["/d.js", "unread"],
      ["/e.js", "unread"],
    ],
  );
  assert.equal(row.changed, false);
  assert.equal(row.tone, "neutral");
  assert.equal(row.same, 0);
  assert.deepEqual(row.headline, []);
  assert.deepEqual(row.notes, ["not_read"]);
  assert.ok(!diffHeadline(model).includes("scripts_changed"));
});

test("checks of two releases add the entry URL and the declared third parties", () => {
  const moved = diffChecks(
    base({
      release_id: "release-1",
      release_number: 1,
      url: "https://old.example.com/",
      origin: "https://old.example.com",
      declared_origins: ["https://cdn.example"],
    }),
    side({
      declared_origins: ["https://cdn.example", "https://fonts.example"],
    }),
  );
  assert.equal(moved.crossRelease, true);
  const entry = rowOf(moved, "entry_url");
  assert.equal(entry.tone, "warning");
  assert.deepEqual(entry.headline, ["other_origin"]);
  const declared = rowOf(moved, "declared_origins");
  assert.equal(declared.kind, "set");
  assert.deepEqual(declared.added, ["https://fonts.example"]);
  assert.equal(declared.same, 1);

  // Another path on the same origin is a change, not another origin.
  const samePlace = diffChecks(
    base({ release_id: "release-1", url: `${ORIGIN}/v1/` }),
    side({ url: `${ORIGIN}/v2/` }),
  );
  assert.equal(rowOf(samePlace, "entry_url").tone, "neutral");
  assert.ok(!diffHeadline(samePlace).includes("other_origin"));
});

test("fields, look-alikes and data events rise in their own tones", () => {
  const model = diffChecks(
    base(
      {
        data_events: { checked: true, ok: true, error: null },
      },
      { password_fields: 0, payment_fields: 2 },
    ),
    side(
      {
        data_events: { checked: true, ok: false, error: "dns_failed" },
      },
      { password_fields: 1, payment_fields: 1, uloggd_lookalike: true },
    ),
  );
  assert.equal(rowOf(model, "password_fields").tone, "danger");
  // Fewer payment fields is a change, not an alarm.
  assert.equal(rowOf(model, "payment_fields").tone, "neutral");
  assert.equal(rowOf(model, "uloggd_lookalike").tone, "danger");
  assert.equal(rowOf(model, "data_events").tone, "warning");
  const headline = diffHeadline(model);
  assert.ok(headline.includes("more_sensitive_fields"));
  assert.ok(headline.includes("lookalike"));
});

test("the summary puts danger first, then warnings, then good news, then the merely different", () => {
  const model = diffChecks(
    base({ framing_ok: false, anchor: "approved" }, { form_actions: [] }),
    side(
      {
        entry_sha256: "c".repeat(64),
        network: {
          addresses: ["198.51.100.7"],
          cname_chain: [],
          tls_issuer: "R11",
          tls_spki_sha256: "k".repeat(64),
          hsts: null,
        },
      },
      {
        tracker_origins: ["https://tracker.example"],
        form_actions: ["https://forms.example"],
      },
    ),
  );
  const headline = diffHeadline(model);
  const tones = headline.map((code) => HEADLINE_TONE[code]);
  const rank = { danger: 0, warning: 1, success: 2, neutral: 3 };
  assert.deepEqual(
    tones,
    [...tones].sort((a, b) => rank[a] - rank[b]),
    headline.join(", "),
  );
  assert.equal(headline[0], "new_tracker");
  assert.ok(headline.includes("passing_again"));
  assert.equal(headline.at(-1), "network_changed");
  assert.equal(new Set(headline).size, headline.length);
});

test("an option names the check in uloggd's words: release, anchor or kind, date, verdict", () => {
  const ref = (extra: Partial<ArcadeCheckRef>): ArcadeCheckRef => ({
    id: "check",
    kind: "scheduled",
    checked_at: "2026-03-02T12:00:00Z",
    passed: true,
    release_id: "release-2",
    release_number: 2,
    entry_sha256: null,
    provider: null,
    anchor: null,
    ...extra,
  });
  const now = Date.parse("2026-10-14T12:00:00Z");
  const approval = checkOptionLabel(
    ref({
      release_id: "release-1",
      release_number: 1,
      anchor: "live_approved",
      checked_at: "2025-03-02T12:00:00Z",
      passed: true,
    }),
    "release-2",
    "pt-BR",
    now,
  );
  assert.ok(
    approval.startsWith("Lançamento 1 · Aprovação do lançamento no ar · "),
    approval,
  );
  assert.match(approval, /2025/);
  assert.ok(approval.endsWith(" · Passou"), approval);

  const daily = checkOptionLabel(
    ref({ passed: false }),
    "release-2",
    "en",
    now,
  );
  assert.ok(daily.startsWith("Daily · "), daily);
  // This year's date leaves the year out.
  assert.doesNotMatch(daily, /2026/);
  assert.ok(daily.endsWith(" · Failed"), daily);

  assert.ok(
    checkOptionLabel(
      ref({ anchor: "latest" }),
      "release-2",
      "es",
      now,
    ).startsWith("Última · "),
  );
  assert.ok(
    checkOptionLabel(
      ref({ anchor: "submitted", kind: "submit" }),
      "release-2",
      "en",
      now,
    ).startsWith("At submission · "),
  );
});
