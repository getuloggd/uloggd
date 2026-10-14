import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { ApiError } from "@/shared/api/api-client";
import {
  ARCADE_REFUSAL_REASONS,
  arcadeErrorMessage,
  arcadeFieldRefusal,
  arcadeMediaRefusal,
  arcadeRefusalFrom,
  arcadeRefusalMessage,
  arcadeWaitText,
} from "@/features/arcade/refusal-messages";

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

/**
 * The reasons are read out of the contract, not repeated here: a reason the
 * database learns and the map forgets would reach a player as a generic
 * "could not be done", which is the failure this map exists to prevent.
 */
async function contractReasons() {
  const doc = await readFile(
    path.join(process.cwd(), "docs", "architecture", "arcade-contract.md"),
    "utf8",
  );
  const section = /## 1\. Refusal vocabulary[\s\S]*?(?=\n## 2\.)/.exec(doc);
  assert.ok(section, "the contract no longer has its refusal section");
  const lines = section[0]
    .split("\n")
    .filter((line) => /^- (\d|P0002|Route-only)/.test(line));
  return lines.flatMap((line) =>
    [...line.matchAll(/`([a-z_]+)`/g)].map((match) => match[1]),
  );
}

test("every reason in the contract has its own words", async () => {
  const reasons = await contractReasons();
  assert.ok(reasons.length > 40, `only found ${reasons.length} reasons`);
  for (const reason of reasons)
    assert.ok(
      (ARCADE_REFUSAL_REASONS as readonly string[]).includes(reason),
      `${reason} is in the contract and not in the map`,
    );
  const generic = arcadeRefusalMessage(null, "pt-BR");
  for (const reason of reasons)
    assert.notEqual(
      arcadeRefusalMessage(reason, "pt-BR"),
      generic,
      `${reason} reads as the generic refusal`,
    );
});

test("each reason reads in three languages, without an em dash", () => {
  for (const reason of ARCADE_REFUSAL_REASONS) {
    const said = LANGS.map((lang) => arcadeRefusalMessage(reason, lang, 90));
    for (const text of said) {
      assert.ok(text.trim().length > 8, `${reason} is too short: ${text}`);
      assert.ok(!text.includes(EM_DASH), `${reason} has an em dash`);
      assert.ok(!text.includes(reason), `${reason} prints its own code`);
    }
    assert.equal(new Set(said).size, 3, `${reason} is not translated`);
  }
});

test("a rate limit names the wait", () => {
  assert.match(arcadeRefusalMessage("rate_limited", "pt-BR", 300), /5 minutos/);
  assert.match(arcadeRefusalMessage("rate_limited", "en", 45), /45 seconds/);
  assert.match(arcadeRefusalMessage("rate_limited", "es", 7200), /2 horas/);
  assert.equal(arcadeWaitText(61, "en"), "2 minutes");
  assert.equal(arcadeWaitText(1, "pt-BR"), "1 segundo");
});

test("the reason is found wherever the route put it", () => {
  const thrown = new ApiError("forbidden", "The rules refuse this.", 403, {
    reason: "passkey_required",
  });
  assert.equal(arcadeRefusalFrom(thrown).reason, "passkey_required");
  assert.equal(
    arcadeRefusalFrom({
      error: { code: "conflict", message: "x", reason: "slug_taken" },
    }).reason,
    "slug_taken",
  );
  assert.equal(
    arcadeRefusalFrom({ error: "refused", reason: "own_app" }).reason,
    "own_app",
  );
  const limited = arcadeRefusalFrom(
    new ApiError("rate_limited", "full", 429, { retry_after: 120 }),
  );
  assert.deepEqual(
    { reason: limited.reason, retryAfter: limited.retryAfter },
    { reason: "rate_limited", retryAfter: 120 },
  );
  assert.match(
    arcadeErrorMessage(
      new ApiError("rate_limited", "full", 429, { retry_after: 120 }),
      "pt-BR",
    ),
    /2 minutos/,
  );
});

test("an unknown reason never reaches the reader as a code", () => {
  const text = arcadeErrorMessage(
    { error: { reason: "brand_new_rule" } },
    "en",
  );
  assert.ok(!text.includes("brand_new_rule"));
  assert.equal(text, arcadeRefusalMessage(null, "en"));
});

/** Lowercase, without accents: how `arcade_fold` compares words. */
function fold(word: string) {
  return word.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

test("a reserved word in the name or tagline is said as such, naming real reserved words", async () => {
  // The words the database refuses (`arcade_reserved_words`), read from the
  // migration: a sentence that offers a word the database accepts
  // ("soporte") would send the developer after the wrong word.
  const sql = await readFile(
    path.join(process.cwd(), "db", "migrations", "0127_arcade.sql"),
    "utf8",
  );
  const body =
    /FUNCTION private\.arcade_reserved_words[\s\S]*?where word in \(([^)]*)\)/.exec(
      sql,
    );
  assert.ok(body, "arcade_reserved_words was not found");
  const reserved = new Set([
    "uloggd",
    ...[...body[1].matchAll(/'([a-z]+)'/g)].map((one) => one[1]),
  ]);
  for (const field of ["name_reserved", "tagline_reserved"]) {
    const said = LANGS.map((lang) => arcadeFieldRefusal(field, lang));
    for (const text of said) {
      assert.ok(text && text.length > 20, `${field} has no sentence`);
      assert.ok(!text.includes(EM_DASH), `${field} has an em dash`);
      assert.ok(!text.includes(field), `${field} prints its code`);
      const named = /como ([^.]+)\.|such as ([^.]+)\./.exec(text);
      assert.ok(named, `${field} names no word: ${text}`);
      const words = (named[1] ?? named[2])
        .split(/,\s*|\s+(?:ou|or|o)\s+/)
        .map((word) => fold(word.trim()))
        .filter(Boolean);
      assert.ok(words.length >= 5, text);
      for (const word of words)
        assert.ok(reserved.has(word), `"${word}" is not reserved: ${text}`);
    }
    assert.equal(new Set(said).size, 3, `${field} is not translated`);
  }
  assert.equal(arcadeFieldRefusal("name", "pt-BR"), null);
  assert.equal(arcadeFieldRefusal(null, "pt-BR"), null);
});

test("an image refusal says why: the screening, an animation, the size, the format, an outage", () => {
  const sentences = new Map<string, string>();
  for (const detail of [
    "sensitive_image",
    "animated",
    "unsupported_animation",
    "too_large",
    "invalid_format",
  ]) {
    const said = LANGS.map((lang) =>
      arcadeMediaRefusal("media_invalid", detail, lang),
    );
    for (const text of said) {
      assert.ok(text && text.length > 10, `${detail} has no sentence`);
      assert.ok(!text.includes(EM_DASH), `${detail} has an em dash`);
    }
    assert.equal(new Set(said).size, 3, `${detail} is not translated`);
    sentences.set(detail, said[0]!);
  }
  // A screened-out or animated picture is not told to fix its format.
  assert.notEqual(
    sentences.get("sensitive_image"),
    sentences.get("invalid_format"),
  );
  assert.notEqual(sentences.get("animated"), sentences.get("invalid_format"));
  assert.match(sentences.get("animated")!, /estáticas/);
  // An outage reads as "try again shortly", whichever part failed.
  for (const reason of [
    "upload_unavailable",
    "screening_unavailable",
    "upload_failed",
  ])
    assert.match(
      arcadeMediaRefusal(reason, null, "pt-BR") ?? "",
      /daqui a pouco/,
    );
  // Anything else keeps the reason's own sentence.
  assert.equal(arcadeMediaRefusal("media_invalid", "brand_new", "en"), null);
  assert.equal(arcadeMediaRefusal("fields_invalid", "too_large", "en"), null);
});
