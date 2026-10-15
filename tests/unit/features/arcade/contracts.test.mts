import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import {
  type ArcadeAccessOverview,
  type ArcadePublishedPage,
  type ArcadeReportHoldCapStanding,
  type ArcadeReportHoldCaps,
  ARCADE_HIDDEN_REASONS,
  ARCADE_REFUSALS,
  ARCADE_REREVIEW_SOURCES,
  ARCADE_SETTING_RANGES,
  ARCADE_URL_DENIED_DETAILS,
  LAUNCH_KINDS,
  arcadeAsnValid,
  arcadeModerationActionSchema,
  arcadeModerationReadSchema,
  arcadeOpenPublishingReady,
  arcadeSettingsChangesSchema,
  arcadeSettingsRestrictive,
  devOverrideInputSchema,
  framePolicyQuerySchema,
  launchRequestSchema,
  nicknameAllowed,
  nicknameSchema,
  signalsSchema,
  termsAcceptRequestSchema,
  urlCheckSchema,
} from "@/features/arcade/contracts";
import {
  ARCADE_REFUSAL_REASONS,
  arcadeErrorMessage,
  arcadeRefusalFrom,
  arcadeRefusalMessage,
  arcadeUrlRefusal,
} from "@/features/arcade/refusal-messages";
import { ApiError } from "@/shared/api/api-client";

const APP = "7b0f4c1e-2d3a-4b5c-8d6e-9f0a1b2c3d4e";
const RELEASE = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const CHECK = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";
const PROFILE = "0d1e2f3a-4b5c-4d6e-8f7a-9b0c1d2e3f4a";
const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

const classOf = (reason: string) =>
  Object.entries(ARCADE_REFUSALS).find(([, reasons]) =>
    (reasons as readonly string[]).includes(reason),
  )?.[0];
const acts = (action: Record<string, unknown>) =>
  arcadeModerationActionSchema.safeParse(action).success;

/**
 * The dialog's nickname rule answers before the database does, so it has to
 * refuse what `private.arcade_nickname_valid` (0127) refuses: a name that
 * draws nothing would otherwise pass the form and fail at the database, or
 * worse, reach a game and Settings as a blank.
 */

test("a nickname that draws nothing is refused, as the database refuses it", () => {
  // Two Hangul fillers: two characters long, and nothing on the screen.
  assert.equal(nicknameAllowed("\u3164\u3164"), false);
  assert.equal(nicknameSchema.safeParse("\u3164\u3164").success, false);
  // A soft hyphen hides inside a name that otherwise reads as another.
  assert.equal(nicknameAllowed("Ana\u00adBia"), false);
  for (const hidden of [
    "\u034f", // the combining grapheme joiner
    "\u115f", // the Hangul choseong filler
    "\u1160", // the Hangul jungseong filler
    "\u17b4", // a Khmer inherent vowel
    "\u180e", // the Mongolian vowel separator
    "\uffa0", // the halfwidth Hangul filler
    "\ufffa", // an interlinear annotation mark
    "\u{e0041}", // a tag character
    "\u200b", // a zero-width space
    "\u202e", // a right-to-left override
    "\u0007", // a control character
  ])
    assert.equal(
      nicknameAllowed(`Ana${hidden}Bia`),
      false,
      `U+${hidden.codePointAt(0)!.toString(16).toUpperCase()} passed`,
    );
});

test("a nickname in any script, of 2 to 32 characters, is accepted", () => {
  for (const name of ["Ana", "Zoë Lima", "김민수", "Ñandú 42", "ab"])
    assert.equal(nicknameAllowed(name), true, `${name} was refused`);
  assert.equal(nicknameAllowed("a"), false);
  assert.equal(nicknameAllowed("a".repeat(33)), false);
  assert.equal(nicknameAllowed(" Ana"), false);
});

// The development URL launches as a fourth kind, by app id: the launch and
// the frame policy have to accept it before the routes can serve it.
test("the development URL is a launch kind the host routes accept", () => {
  assert.ok((LAUNCH_KINDS as readonly string[]).includes("override"));
  assert.ok(
    launchRequestSchema.safeParse({
      kind: "override",
      target: APP,
      platform: "desktop",
      locale: "pt-BR",
    }).success,
  );
  assert.ok(
    framePolicyQuerySchema.safeParse({ kind: "override", target: APP }).success,
  );
  assert.equal(
    launchRequestSchema.safeParse({
      kind: "preview",
      target: APP,
      platform: "desktop",
      locale: "pt-BR",
    }).success,
    false,
  );
});

test("the new refusal reasons answer with their contract class, and have words", () => {
  assert.equal(classOf("same_reviewer"), "forbidden");
  assert.equal(classOf("override_not_found"), "not_found");
  assert.equal(classOf("override_expired"), "conflict");
  for (const reason of Object.values(ARCADE_REFUSALS).flat())
    assert.ok(
      (ARCADE_REFUSAL_REASONS as readonly string[]).includes(reason),
      `${reason} has no words`,
    );
});

test("the console reads coverage and a check diff, and refuses a diff on anything but ids", () => {
  assert.deepEqual(arcadeModerationReadSchema.parse({ arcade: "coverage" }), {
    arcade: "coverage",
  });
  assert.deepEqual(
    arcadeModerationReadSchema.parse({ arcade: "diff", release: RELEASE }),
    { arcade: "diff", release: RELEASE },
  );
  assert.deepEqual(
    arcadeModerationReadSchema.parse({
      arcade: "diff",
      release: RELEASE,
      base: CHECK,
      head: APP,
    }),
    { arcade: "diff", release: RELEASE, base: CHECK, head: APP },
  );
  for (const bad of [
    { arcade: "diff" },
    { arcade: "diff", release: "not-a-uuid" },
    { arcade: "diff", release: RELEASE, base: "1" },
    { arcade: "diff", release: RELEASE, head: `${CHECK}x` },
    { arcade: "diff", release: "'; select 1; --" },
  ])
    assert.equal(
      arcadeModerationReadSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad),
    );
  // A query string is not strict: a cache-buster never turns a read into a refusal.
  assert.ok(
    arcadeModerationReadSchema.safeParse({ arcade: "coverage", t: "1" })
      .success,
  );
});

test("a development URL body is the URL and a base release, nothing more", () => {
  const body = { url: "http://localhost:5173/", release_id: RELEASE };
  assert.deepEqual(devOverrideInputSchema.parse(body), body);
  // At the 512-character cap it is still taken; one past it is not.
  const base = "https://game.example.com/";
  const atCap = `${base}${"a".repeat(512 - base.length)}`;
  assert.ok(devOverrideInputSchema.safeParse({ ...body, url: atCap }).success);
  for (const bad of [
    { ...body, origin: "http://localhost:5173" },
    { ...body, url: `${atCap}a` },
    { ...body, url: "" },
    { ...body, release_id: "release-1" },
    { ...body, release_id: null },
    { url: body.url },
  ])
    assert.equal(
      devOverrideInputSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad).slice(0, 80),
    );
});

test("the weekly sample size is a whole number from 0 to 10", () => {
  const settings = (changes: Record<string, unknown>) =>
    arcadeModerationActionSchema.safeParse({ do: "arcade_settings", changes })
      .success;
  assert.ok(settings({ rereview_sample_size: 0 }));
  assert.ok(settings({ rereview_sample_size: 10 }));
  assert.ok(settings({ rereview_sample_size: 3, min_player_age: 14 }));
  for (const bad of [11, -1, 2.5, "3", null])
    assert.equal(
      settings({ rereview_sample_size: bad }),
      false,
      `${JSON.stringify(bad)} passed`,
    );
  // Still strict: a misspelt key is refused, never silently dropped.
  assert.equal(settings({ rereview_sample: 3 }), false);
});

test("signals read with or without script hashes, as old checks lack them", () => {
  const signals = {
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
    sdk_version: null,
    scripts_scanned: 0,
  };
  assert.ok(signalsSchema.safeParse(signals).success);
  const hashes = [
    {
      url: "https://game.example.com/assets/index.js",
      status: 200,
      sha256: "a".repeat(64),
      bytes: 48_213,
      truncated: false,
    },
    {
      url: "https://game.example.com/assets/gone.js",
      status: null,
      sha256: null,
      bytes: 0,
      truncated: false,
    },
  ];
  assert.deepEqual(
    signalsSchema.parse({ ...signals, script_hashes: hashes }).script_hashes,
    hashes,
  );
  for (const bad of [
    [{ ...hashes[0], bytes: "48213" }],
    [{ ...hashes[0], truncated: undefined }],
    { url: hashes[0].url },
  ])
    assert.equal(
      signalsSchema.safeParse({ ...signals, script_hashes: bad }).success,
      false,
    );
});

// --- 2b: publishing controls, network hardening, report holds --------------

test("the publishing refusals answer with their class and the words the team chose", () => {
  assert.equal(classOf("publisher_blocked"), "forbidden");
  assert.equal(classOf("arcade_app_limit"), "conflict");
  assert.equal(classOf("domain_too_new"), "conflict");
  assert.equal(classOf("terms_not_ready"), "conflict");
  assert.deepEqual(
    LANGS.map((lang) => arcadeRefusalMessage("publisher_blocked", lang)),
    [
      "Sua conta não pode publicar no Arcade. Fale com a equipe pelo contato da página Sobre.",
      "Your account cannot publish on Arcade. Contact the team through the About page.",
      "Tu cuenta no puede publicar en Arcade. Habla con el equipo por el contacto de la página Acerca de.",
    ],
  );
  assert.deepEqual(
    LANGS.map((lang) => arcadeRefusalMessage("arcade_app_limit", lang)),
    [
      "Você chegou ao limite de jogos no Arcade.",
      "You reached the limit of Arcade games.",
      "Llegaste al límite de juegos en Arcade.",
    ],
  );
  const generic = arcadeRefusalMessage(null, "pt-BR");
  for (const reason of ["domain_too_new", "terms_not_ready"]) {
    const said = LANGS.map((lang) => arcadeRefusalMessage(reason, lang));
    assert.notEqual(said[0], generic, `${reason} reads as the generic refusal`);
    assert.equal(new Set(said).size, 3, `${reason} is not translated`);
  }
});

test("a refused address says why in three languages, and an unknown why keeps the reason's words", () => {
  assert.deepEqual(
    LANGS.map((lang) => arcadeUrlRefusal("url_denied", "idn", lang)),
    [
      "Endereços internacionais ainda não são aceitos.",
      "International addresses are not accepted yet.",
      "Las direcciones internacionales aún no se aceptan.",
    ],
  );
  const sentences = new Set<string>();
  for (const detail of ARCADE_URL_DENIED_DETAILS) {
    const said = LANGS.map((lang) =>
      arcadeUrlRefusal("url_denied", detail, lang),
    );
    for (const text of said) {
      assert.ok(text && text.length > 20, `${detail} has no sentence`);
      assert.ok(!text.includes(EM_DASH), `${detail} has an em dash`);
      // No code reaches the reader ("network" is also an English word).
      assert.doesNotMatch(text, /_|\bidn\b/i, `${detail} prints a code`);
    }
    assert.equal(new Set(said).size, 3, `${detail} is not translated`);
    sentences.add(said[0]!);
  }
  assert.equal(sentences.size, ARCADE_URL_DENIED_DETAILS.length);
  // Only a url_denied says it; a detail it does not know says nothing more.
  assert.equal(arcadeUrlRefusal("url_invalid", "idn", "en"), null);
  assert.equal(arcadeUrlRefusal("url_denied", "brand_new", "en"), null);
  assert.equal(arcadeUrlRefusal("url_denied", null, "en"), null);

  // However the refusal arrived, the reader gets the why.
  const thrown = new ApiError("invalid_request", "x", 400, {
    reason: "url_denied",
    field: "entry_url",
    detail: "network",
  });
  assert.equal(arcadeRefusalFrom(thrown).detail, "network");
  assert.equal(
    arcadeErrorMessage(thrown, "en"),
    arcadeUrlRefusal("url_denied", "network", "en"),
  );
  assert.equal(
    arcadeErrorMessage(
      {
        error: { code: "invalid_request", reason: "url_denied", detail: "idn" },
      },
      "es",
    ),
    "Las direcciones internacionales aún no se aceptan.",
  );
  assert.equal(
    arcadeErrorMessage(
      new ApiError("invalid_request", "x", 400, {
        reason: "url_denied",
        detail: "brand_new",
      }),
      "pt-BR",
    ),
    arcadeRefusalMessage("url_denied", "pt-BR"),
  );
  assert.equal(
    arcadeRefusalFrom(new ApiError("forbidden", "x", 403, {})).detail,
    null,
  );
});

test("the database's refusals reach the API with their class, and a url_denied why as detail", async () => {
  // `server/refusals.ts` is server-only: the marker resolves only under the
  // react-server condition, so the mapping runs in a child process, as the
  // route probes run.
  const script = `
    const { arcadeRefusal } = await import("./src/features/arcade/server/refusals.ts");
    const raised = JSON.parse(process.env.RAISED);
    const answers = raised.map((error) => {
      const failure = arcadeRefusal(error);
      return failure && { code: failure.code, extra: failure.extra };
    });
    console.log(JSON.stringify(answers));
  `;
  const raised = [
    { code: "22023", message: "url_denied", detail: "idn" },
    { code: "22023", message: "url_denied", detail: "network" },
    {
      code: "22023",
      message: "save_arcade_release: url_denied",
      detail: "idn_confusable",
    },
    { code: "22023", message: "url_denied", detail: "entry_url" },
    { code: "22023", message: "url_invalid", detail: "idn" },
    { code: "42501", message: "publisher_blocked" },
    { code: "55006", message: "arcade_app_limit" },
    { code: "55006", message: "domain_too_new" },
    { code: "55006", message: "terms_not_ready" },
  ];
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "-e",
      script,
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, RAISED: JSON.stringify(raised) },
      timeout: 120_000,
    },
  );
  const answers = JSON.parse(stdout.trim().split("\n").pop()!);
  assert.deepEqual(answers, [
    { code: "invalid_request", extra: { reason: "url_denied", detail: "idn" } },
    {
      code: "invalid_request",
      extra: { reason: "url_denied", detail: "network" },
    },
    {
      code: "invalid_request",
      extra: { reason: "url_denied", detail: "idn_confusable" },
    },
    // A DETAIL that names the input stays the field, as since 0127.
    {
      code: "invalid_request",
      extra: { reason: "url_denied", field: "entry_url" },
    },
    // Only url_denied carries a why; elsewhere the DETAIL is a field.
    { code: "invalid_request", extra: { reason: "url_invalid", field: "idn" } },
    { code: "forbidden", extra: { reason: "publisher_blocked" } },
    { code: "conflict", extra: { reason: "arcade_app_limit" } },
    { code: "conflict", extra: { reason: "domain_too_new" } },
    { code: "conflict", extra: { reason: "terms_not_ready" } },
  ]);
});

test("each new setting takes its whole range and nothing past either end", () => {
  const settings = (changes: Record<string, unknown>) =>
    acts({ do: "arcade_settings", changes });
  for (const [key, [low, high]] of Object.entries(ARCADE_SETTING_RANGES)) {
    assert.ok(settings({ [key]: low }), `${key} refused ${low}`);
    assert.ok(settings({ [key]: high }), `${key} refused ${high}`);
    assert.equal(settings({ [key]: low - 1 }), false, `${key} took ${low - 1}`);
    assert.equal(
      settings({ [key]: high + 1 }),
      false,
      `${key} took ${high + 1}`,
    );
    assert.equal(settings({ [key]: String(low) }), false, `${key} took text`);
    assert.equal(settings({ [key]: null }), false, `${key} took null`);
  }
  assert.deepEqual(ARCADE_SETTING_RANGES.open_publisher_app_limit, [1, 10]);
  assert.deepEqual(ARCADE_SETTING_RANGES.min_domain_age_days, [0, 90]);
  assert.deepEqual(ARCADE_SETTING_RANGES.report_hold_threshold, [2, 20]);
  assert.deepEqual(ARCADE_SETTING_RANGES.report_hold_window_hours, [1, 168]);
  assert.deepEqual(ARCADE_SETTING_RANGES.report_hold_daily_cap, [0, 50]);
  assert.deepEqual(
    ARCADE_SETTING_RANGES.report_hold_child_safety_daily_cap,
    [0, 50],
  );

  // Whole numbers, except the threshold, which keeps one decimal place.
  assert.equal(settings({ open_publisher_app_limit: 2.5 }), false);
  assert.equal(settings({ report_hold_window_hours: 23.5 }), false);
  for (const threshold of [2.5, 3.7, 12.3, 19.9])
    assert.ok(settings({ report_hold_threshold: threshold }), `${threshold}`);
  for (const threshold of [2.35, 3.01, 1.9, 20.1])
    assert.equal(
      settings({ report_hold_threshold: threshold }),
      false,
      `${threshold} passed`,
    );

  for (const key of ["open_publishing", "allow_idn", "network_lookups"]) {
    assert.ok(settings({ [key]: true }));
    assert.ok(settings({ [key]: false }));
    assert.equal(settings({ [key]: "true" }), false, `${key} took text`);
  }
  for (const mode of ["off", "child_safety", "all"])
    assert.ok(settings({ report_hold_mode: mode }));
  assert.equal(settings({ report_hold_mode: "volume" }), false);

  // What only a migration sets is never a change the console may send.
  assert.equal(settings({ open_publishing_min_terms: "2026-12-01" }), false);
  assert.equal(settings({ terms_version: "2026-12-01" }), false);
  assert.equal(settings({ report_hold_cap: 3 }), false);
});

test("only switching off is restrictive, so only that skips the passkey", () => {
  const parse = (changes: Record<string, unknown>) =>
    arcadeSettingsChangesSchema.parse(changes);
  for (const off of [
    { open_publishing: false },
    { allow_idn: false },
    { network_lookups: false },
    { report_hold_mode: "off" },
    {
      open_publishing: false,
      allow_idn: false,
      network_lookups: false,
      report_hold_mode: "off",
    },
  ])
    assert.equal(
      arcadeSettingsRestrictive(parse(off)),
      true,
      JSON.stringify(off),
    );
  for (const other of [
    {},
    { open_publishing: true },
    { allow_idn: true },
    { report_hold_mode: "child_safety" },
    { open_publishing: false, allow_idn: true },
    // Lowering a cap is not a safe move: it stops hides.
    { report_hold_daily_cap: 0 },
    { report_hold_child_safety_daily_cap: 0 },
    { open_publishing: false, min_domain_age_days: 0 },
    { require_staff_passkey: true },
  ])
    assert.equal(
      arcadeSettingsRestrictive(parse(other)),
      false,
      JSON.stringify(other),
    );
});

test("open publishing is ready once the terms counsel approved are published", () => {
  const ready = (min: string | null, current = "2026-10-01") =>
    arcadeOpenPublishingReady({
      terms_version: current,
      open_publishing_min_terms: min,
    });
  assert.equal(ready(null), false);
  assert.equal(ready("2026-12-01"), false);
  assert.equal(ready("2026-10-01"), true);
  assert.equal(ready("2026-09-15"), true);
});

test("a publisher block names an account, and blocking needs a reason", () => {
  const block = {
    do: "arcade_publisher_block",
    profile_id: PROFILE,
    blocked: true,
    reason: "Ban evasion through a second account.",
  };
  assert.ok(acts(block));
  assert.ok(acts({ ...block, blocked: false, reason: null }));
  assert.ok(acts({ ...block, blocked: false, reason: "Appeal accepted." }));
  for (const bad of [
    { ...block, reason: null },
    { ...block, reason: "   " },
    { ...block, reason: "x".repeat(1001) },
    { ...block, profile_id: "someone" },
    { ...block, blocked: "yes" },
    { ...block, note: "strict" },
  ])
    assert.equal(acts(bad), false, JSON.stringify(bad).slice(0, 80));
});

test("a network denylist entry is an autonomous system by number or a registrar", () => {
  const entry = {
    do: "arcade_network_denylist",
    kind: "asn",
    value: "13335",
    action: "flag",
    active: true,
    reason: null,
  };
  assert.ok(acts(entry));
  assert.ok(acts({ ...entry, value: "4294967295", action: "deny" }));
  assert.ok(acts({ ...entry, active: false }));
  assert.ok(
    acts({ ...entry, kind: "registrar", value: "Example Registrar, Inc." }),
  );
  // Trimmed, as every typed value is.
  assert.ok(acts({ ...entry, value: " 13335 " }));
  for (const value of ["AS13335", "0", "013335", "4294967296", "1.5", ""])
    assert.equal(
      acts({ ...entry, value }),
      false,
      `asn ${JSON.stringify(value)}`,
    );
  for (const bad of [
    { ...entry, kind: "ip" },
    { ...entry, action: "block" },
    { ...entry, kind: "registrar", value: "Evil\u0000Registrar" },
    { ...entry, kind: "registrar", value: "x".repeat(201) },
    { ...entry, extra: true },
  ])
    assert.equal(acts(bad), false, JSON.stringify(bad).slice(0, 80));
  assert.equal(arcadeAsnValid("64512"), true);
  assert.equal(arcadeAsnValid("99999999999"), false);
});

test("the console lifts a listed network entry with an action the schema accepts", async () => {
  // A listed entry carries reason and added_at as well; spreading it into the
  // strict action refused every removal until the fields were named.
  const { networkDenylistAction } =
    await import("@/features/arcade/components/moderation/arcade-access");
  const listed = {
    kind: "asn" as const,
    value: "4238558381",
    action: "flag" as const,
    reason: "E2E: rede de teste",
    added_at: "2026-10-15T20:50:00Z",
  };
  assert.ok(acts(networkDenylistAction(listed, false, null)));
  assert.ok(acts(networkDenylistAction(listed, true, "Moved to deny.")));
  assert.equal(
    acts({
      ...networkDenylistAction(listed, false, null),
      added_at: listed.added_at,
    }),
    false,
  );
});

test("a host denylist entry may cover the host's whole registrable domain", () => {
  const entry = {
    do: "arcade_denylist",
    pattern: "games.example.com",
    active: true,
    reason: null,
  };
  // Without a scope it is the pattern as typed, as every earlier console sends it.
  assert.ok(acts(entry));
  assert.ok(acts({ ...entry, pattern: "*.example.com" }));
  assert.ok(acts({ ...entry, scope: "host" }));
  assert.ok(acts({ ...entry, scope: "domain" }));
  assert.ok(acts({ ...entry, scope: "domain", active: false }));
  // The domain is read from a host; a wildcard already names one.
  assert.equal(
    acts({ ...entry, scope: "domain", pattern: "*.example.com" }),
    false,
  );
  assert.equal(acts({ ...entry, scope: "registrable" }), false);
});

test("staff relist a game a report hold hid, dismissing the reports or not", () => {
  const relist = {
    do: "arcade_app",
    app_id: APP,
    action: "release_hold",
    reason: null,
    note: null,
    report_ids: [CHECK, RELEASE],
  };
  assert.ok(acts(relist));
  assert.ok(acts({ ...relist, report_ids: [] }));
  assert.equal(acts({ ...relist, action: "release" }), false);
  assert.equal(acts({ ...relist, report_ids: ["report-1"] }), false);
  assert.equal(
    acts({
      do: "arcade_app",
      app_id: APP,
      action: "release_hold",
      reason: null,
      note: null,
    }),
    false,
  );
});

test("accepting the terms again names the version and nothing else", () => {
  assert.deepEqual(
    termsAcceptRequestSchema.parse({ terms_version: "2026-10-01" }),
    {
      terms_version: "2026-10-01",
    },
  );
  for (const bad of [
    {},
    { terms_version: "" },
    { terms_version: "x".repeat(33) },
    { terms_version: 20261001 },
    // The route hashes the text it serves; a client never sends a hash.
    { terms_version: "2026-10-01", terms_sha256: "a".repeat(64) },
  ])
    assert.equal(
      termsAcceptRequestSchema.safeParse(bad).success,
      false,
      JSON.stringify(bad).slice(0, 80),
    );
});

test("the published list filters by state, all by default, and refuses another", () => {
  assert.equal(
    arcadeModerationReadSchema.parse({ arcade: "published" }).arcade,
    "published",
  );
  assert.deepEqual(arcadeModerationReadSchema.parse({ arcade: "published" }), {
    arcade: "published",
    state: "all",
  });
  for (const state of ["all", "report_hidden", "reported", "suspended"])
    assert.ok(
      arcadeModerationReadSchema.safeParse({ arcade: "published", state })
        .success,
      state,
    );
  assert.equal(
    arcadeModerationReadSchema.safeParse({
      arcade: "published",
      state: "hidden",
    }).success,
    false,
  );
});

test("a check reads with or without its registrable domain, as old checks lack it", () => {
  const check = {
    id: CHECK,
    kind: "submit",
    checked_at: "2026-10-15T12:00:00Z",
    passed: true,
    proof_ok: true,
    redirect_ok: true,
    framing_ok: true,
    status_code: 200,
    location: null,
    content_type: "text/html",
    entry_sha256: null,
    changed_since_approval: false,
    provider: null,
    network: {
      addresses: ["203.0.113.7"],
      cname_chain: [],
      tls_issuer: null,
      tls_spki_sha256: null,
      hsts: null,
    },
    signals: {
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
      sdk_version: null,
      scripts_scanned: 0,
    },
    error: null,
  };
  assert.ok(urlCheckSchema.safeParse(check).success);
  for (const registrable_domain of ["example.com", null])
    assert.ok(
      urlCheckSchema.safeParse({
        ...check,
        network: { ...check.network, registrable_domain },
      }).success,
    );
  assert.equal(
    urlCheckSchema.safeParse({
      ...check,
      network: { ...check.network, registrable_domain: 42 },
    }).success,
    false,
  );
});

/**
 * The console reads the caps' standing straight from the database's answer,
 * with no parsing on the way, so the types must hold the keys 0132 writes:
 * the literals below are typed, so a key either side lacks fails the
 * typecheck or the comparison.
 */
test("the report hold caps read as 0132 writes them, on the published games and the access view", async () => {
  // As LF: the slices below look for "\n$$;", which a core.autocrlf
  // checkout never has.
  const sql = (
    await readFile(
      path.join(
        process.cwd(),
        "db",
        "migrations",
        "0132_arcade_report_holds.sql",
      ),
      "utf8",
    )
  ).replace(/\r\n/g, "\n");
  const body = (name: string) => {
    const start = sql.indexOf(`CREATE OR REPLACE FUNCTION ${name}(`);
    assert.ok(start >= 0, `${name} was not found in 0132`);
    return sql.slice(start, sql.indexOf("\n$$;", start));
  };
  // The keys jsonb_build_object writes, one per line.
  const keys = (source: string) =>
    [...source.matchAll(/^\s+'([a-z_]+)', /gm)].map((m) => m[1]).sort();

  const full: ArcadeReportHoldCapStanding = {
    used: 5,
    cap: 5,
    full: true,
    room_at: "2026-10-16T09:00:00Z",
    stopped: 2,
    stopped_at: "2026-10-15T21:00:00Z",
  };
  const caps: ArcadeReportHoldCaps = {
    mode: "child_safety",
    volume: { ...full, used: 0, full: false, room_at: null, stopped: 0 },
    child_safety: full,
  };
  assert.deepEqual(
    keys(body("private.arcade_report_hold_cap_json")),
    Object.keys(full).sort(),
  );
  assert.deepEqual(
    keys(body("private.arcade_report_hold_caps")),
    Object.keys(caps).sort(),
  );

  // Both views carry them under the key their types name, the published
  // page whatever its filter.
  const page: Pick<ArcadePublishedPage, "report_holds"> = {
    report_holds: caps,
  };
  const overview: Pick<ArcadeAccessOverview, "report_holds"> = {
    report_holds: caps,
  };
  for (const [name, view] of [
    ["public.arcade_published", page],
    ["public.arcade_access_overview", overview],
  ] as const)
    for (const key of Object.keys(view))
      assert.ok(
        body(name).includes(`'${key}', private.arcade_report_hold_caps()`),
        `${name} ${key}`,
      );
});

test("reports hide a game for a reason of its own, and a withheld domain asks for a re-review", () => {
  assert.ok((ARCADE_HIDDEN_REASONS as readonly string[]).includes("reports"));
  assert.ok(
    (ARCADE_REREVIEW_SOURCES as readonly string[]).includes("domain_withheld"),
  );
});
