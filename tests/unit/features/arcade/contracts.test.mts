import assert from "node:assert/strict";
import test from "node:test";
import {
  ARCADE_REFUSALS,
  LAUNCH_KINDS,
  arcadeModerationActionSchema,
  arcadeModerationReadSchema,
  devOverrideInputSchema,
  framePolicyQuerySchema,
  launchRequestSchema,
  nicknameAllowed,
  nicknameSchema,
  signalsSchema,
} from "@/features/arcade/contracts";
import { ARCADE_REFUSAL_REASONS } from "@/features/arcade/refusal-messages";

const APP = "7b0f4c1e-2d3a-4b5c-8d6e-9f0a1b2c3d4e";
const RELEASE = "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f";
const CHECK = "a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d";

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
  const classOf = (reason: string) =>
    Object.entries(ARCADE_REFUSALS).find(([, reasons]) =>
      (reasons as readonly string[]).includes(reason),
    )?.[0];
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
