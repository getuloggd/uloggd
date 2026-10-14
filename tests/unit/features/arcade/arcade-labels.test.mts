import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  ARCADE_CHECKLIST,
  ARCADE_REVIEW_REASONS,
} from "@/features/arcade/contracts";
import {
  arcadeStatusLabel,
  asciiUrl,
  cappedText,
  checkErrorLabel,
  checklistLabel,
  denylistReasonLabel,
  hiddenReasonLabel,
  listingStatusLabel,
  releaseStatusLabel,
  reviewReasonLabel,
  timelineLabel,
} from "@/features/arcade/components/moderation/arcade-labels";

const LANGS = ["pt-BR", "en", "es"] as const;
const EM_DASH = String.fromCharCode(0x2014);

function threeWays(
  say: (lang: (typeof LANGS)[number]) => string,
  what: string,
) {
  const said = LANGS.map(say);
  for (const text of said) {
    assert.ok(text.trim().length > 1, `${what} is empty`);
    assert.ok(!text.includes(EM_DASH), `${what} has an em dash`);
  }
  return said;
}

test("every canned review reason and checklist line is written out", () => {
  for (const reason of ARCADE_REVIEW_REASONS) {
    const said = threeWays((lang) => reviewReasonLabel(reason, lang), reason);
    assert.ok(!said.includes(reason), `${reason} prints its code`);
  }
  for (const key of ARCADE_CHECKLIST) {
    const said = threeWays((lang) => checklistLabel(key, lang), key);
    assert.equal(new Set(said).size, 3, `${key} is not translated`);
  }
});

test("states, hidden reasons and the timeline read as words", () => {
  for (const status of ["draft", "listed", "hidden", "suspended", "removed"])
    threeWays((lang) => arcadeStatusLabel(status, lang), status);
  for (const reason of ["invariant", "provider_change"])
    threeWays((lang) => hiddenReasonLabel(reason, lang) ?? "", reason);
  // A kind this build does not know reads as words, not as a code.
  assert.equal(timelineLabel("brand_new_kind", "en"), "Brand new kind");
  assert.equal(
    timelineLabel("auto-hidden", "pt-BR"),
    "Ocultado automaticamente",
  );
});

test("a developer's URL is shown in ASCII, and their text capped and cleaned", () => {
  assert.equal(
    asciiUrl("https://jogö.example.com/a b"),
    "https://xn--jog-una.example.com/a%20b",
  );
  assert.equal(asciiUrl("not a url"), "not a url");
  // A right-to-left override would reorder what the reviewer reads.
  const override = String.fromCharCode(0x202e);
  assert.equal(cappedText(`safe${override}txt.exe`), "safetxt.exe");
  assert.equal(cappedText("x".repeat(400), 300).length, 300);
  assert.equal(cappedText("two\nlines"), "two\nlines");
});

/** Every file under a folder, for the grep below. */
async function sources(dir: string): Promise<string[]> {
  const found: string[] = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await sources(full)));
    else if (/\.tsx?$/.test(entry.name)) found.push(full);
  }
  return found;
}

test("developer text in the portal and the console is never markup", async () => {
  // Everything a developer wrote (names, notes, signals, purposes) reaches
  // staff and the owner as React text. Markup from a string would be the one
  // way a listing could run inside the console.
  for (const folder of ["portal", "moderation"]) {
    const root = path.join(
      process.cwd(),
      "src/features/arcade/components",
      folder,
    );
    for (const file of await sources(root)) {
      const source = await readFile(file, "utf8");
      assert.doesNotMatch(source, /dangerouslySetInnerHTML/, file);
      assert.doesNotMatch(source, /\bsrcdoc\b|about:blank/, file);
    }
  }
});

/** The words a kind falls back to when it has no label: its code, spaced. */
function fallback(kind: string) {
  const words = kind.replaceAll("_", " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

test("every timeline kind the database writes has its own words", async () => {
  // Read from the CHECK on `arcade_app_events.kind`, so a kind added there
  // and forgotten here fails: it would reach a pt-BR or es developer as an
  // English phrase made from its code ("Origin claimed").
  const sql = await readFile(
    path.join(process.cwd(), "db", "migrations", "0127_arcade.sql"),
    "utf8",
  );
  const check =
    /CONSTRAINT arcade_app_events_kind CHECK \(kind IN \(([^)]*)\)\)/.exec(sql);
  assert.ok(check, "the timeline's CHECK was not found");
  const kinds = [...check[1].matchAll(/'([a-z_]+)'/g)].map((one) => one[1]);
  assert.ok(kinds.length >= 20, `only ${kinds.length} kinds`);
  for (const kind of kinds) {
    threeWays((lang) => timelineLabel(kind, lang), kind);
    assert.notEqual(
      timelineLabel(kind, "pt-BR"),
      fallback(kind),
      `${kind} has no label`,
    );
  }
});

test("a release and a store page revision say their states in their own gender", async () => {
  // Read from each table's CHECK, so a state added there and forgotten here
  // fails. A release ("lançamento", "lanzamiento") is masculine and a page
  // feminine: the page's pill sat beside "Enviada há 2 minutos" saying
  // "Enviado para revisão".
  const sql = await readFile(
    path.join(process.cwd(), "db", "migrations", "0127_arcade.sql"),
    "utf8",
  );
  for (const [table, say] of [
    ["arcade_releases", releaseStatusLabel],
    ["arcade_listings", listingStatusLabel],
  ] as const) {
    const check = new RegExp(
      `CONSTRAINT ${table}_status_known CHECK \\(\\s*status IN \\(([^)]*)\\)`,
    ).exec(sql);
    assert.ok(check, `${table}'s states were not found`);
    const states = [...check[1].matchAll(/'([a-z_]+)'/g)].map((one) => one[1]);
    assert.ok(states.length >= 6, `${table}: only ${states.length} states`);
    for (const status of states) {
      const said = threeWays((lang) => say(status, lang), status);
      assert.ok(!said.includes(status), `${table}: ${status} prints its code`);
    }
  }
  for (const status of ["submitted", "approved", "rejected"])
    for (const lang of ["pt-BR", "es"] as const) {
      assert.match(releaseStatusLabel(status, lang), /^\S+o\b/u);
      assert.match(listingStatusLabel(status, lang), /^\S+a\b/u);
    }
});

test("the reasons the database gives for a refused host are said in words", async () => {
  // Every reason the migrations write themselves, in English: the seeded
  // list, the default for a host refused without one and a banned
  // developer's hosts. They reached the pt-BR console as stored.
  const migrations = path.join(process.cwd(), "db", "migrations");
  const seeded = await readFile(
    path.join(migrations, "0127_arcade.sql"),
    "utf8",
  );
  const moderation = await readFile(
    path.join(migrations, "0128_arcade_moderation.sql"),
    "utf8",
  );
  const seed =
    /INSERT INTO private\.arcade_host_denylist \(pattern, reason\) VALUES([\s\S]*?)ON CONFLICT/.exec(
      seeded,
    );
  assert.ok(seed, "the denylist's seed was not found");
  // 0128's own inserts: the literal on the line after each one is the
  // reason it writes ("coalesce(clean_reason, '...')", "select h.host, '...'").
  const written = [
    ...moderation.matchAll(
      /insert into private\.arcade_host_denylist \(pattern, reason, added_by\)\s*\n[^\n']*'([^']+)'/gi,
    ),
  ].map((one) => one[1]);
  assert.equal(written.length, 2, "0128's denylist inserts were not found");
  const reasons = new Set([
    ...[...seed[1].matchAll(/\('[^']+', '([^']+)'\)/g)].map((one) => one[1]),
    ...written,
  ]);
  assert.ok(reasons.size >= 5, `only ${reasons.size} reasons`);
  for (const reason of reasons) {
    const said = threeWays((lang) => denylistReasonLabel(reason, lang), reason);
    assert.ok(!said.includes(reason), `${reason} reads as stored`);
    assert.equal(new Set(said).size, 3, `${reason} is not translated`);
  }
  // What someone on staff wrote stays as written, whatever it says.
  for (const own of ["Golpe conhecido", "constructor", "toString"])
    assert.equal(denylistReasonLabel(own, "pt-BR"), own);
});

test("a check's error code is said in words, the unknown one too", async () => {
  // The fetcher's codes, read from its type, plus the proof's, the URL
  // rules' and the checker's own: the closed list a check can store.
  const fetcher = await readFile(
    path.join(process.cwd(), "src", "server", "net", "public-fetch.ts"),
    "utf8",
  );
  const type = /export type PublicFetchErrorCode =([^;]*);/.exec(fetcher);
  assert.ok(type, "PublicFetchErrorCode was not found");
  const codes = [
    ...[...type[1].matchAll(/"([a-z_]+)"/g)].map((one) => one[1]),
    "proof_status",
    "proof_invalid",
    "proof_too_large",
    "proof_app_missing",
    "url_invalid",
    "url_denied",
    "checker_failed",
  ];
  const unknown = checkErrorLabel("brand_new_code", "pt-BR");
  for (const code of codes) {
    const said = threeWays((lang) => checkErrorLabel(code, lang), code);
    for (const text of said)
      assert.ok(!text.includes(code), `${code} prints its code`);
    assert.notEqual(said[0], unknown, `${code} reads as the unknown error`);
    assert.equal(new Set(said).size, 3, `${code} is not translated`);
  }
  threeWays((lang) => checkErrorLabel("brand_new_code", lang), "unknown");
  assert.doesNotMatch(unknown, /brand_new_code/);
});
