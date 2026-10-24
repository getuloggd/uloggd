import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { dialectLimit, measureText } from "@/shared/text/markdown/dialects";

/**
 * The caption fields of phase 3 (docs/architecture/rich-text.md, section 7)
 * on the routes that write them, and the plain words answered beside a rich
 * field.
 *
 * Each route counts a caption as its database does, in code points once the
 * whitespace around is trimmed, refuses past it with its own words before
 * anything is written, and hands the database the trimmed text. They used
 * not to: a list's description was let through to 1000 UTF-16 units and an
 * item's note to 500, which the database then refused past 500 and 300 code
 * points; an item note of 300 emoji (600 units) was refused although the
 * database takes it; a review aspect's note was cut at 500 units, silently,
 * and refused by the database past 240. And a shot's description, once
 * written, could never be taken away. The handlers run for real in a child
 * process (see the probe); what the database does with the texts is the
 * request-level spec's (tests/e2e/api-caption-fields.spec.ts).
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/caption-fields-probe.mts",
);

type Answer = {
  status: number;
  body: {
    data?: unknown;
    error?: { code: string; message: string };
  } | null;
  calls: { sql: string; values: unknown[] }[];
};
type Probed = {
  texts: Record<"at500" | "at300" | "at240" | "at2200", string>;
  answers: Record<string, Answer>;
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
      timeout: 90_000,
      maxBuffer: 16 * 1024 * 1024,
    },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
async function found(name: string) {
  const answer = (await probe()).answers[name];
  assert.ok(answer, `the probe did not run ${name}`);
  return answer;
}
const writes = (answer: Answer, statement: string) =>
  answer.calls.filter((call) => call.sql.includes(statement));

/** Each field, the route's statement, its success and the probe's text. */
const FIELDS = [
  {
    name: "listPost",
    field: "listDescription",
    write: "public.create_game_list(",
    ok: 201,
    text: "at500",
  },
  {
    name: "listPatch",
    field: "listDescription",
    write: "public.update_game_list(",
    ok: 200,
    text: "at500",
  },
  {
    name: "item",
    field: "listItem",
    write: "public.set_list_item_note(",
    ok: 200,
    text: "at300",
  },
  {
    name: "aspect",
    field: "aspect",
    write: "public.create_review(",
    ok: 201,
    text: "at240",
  },
  {
    name: "shot",
    field: "shot",
    write: "update public.screenshots",
    ok: 200,
    text: "at2200",
  },
] as const;

test("a caption at its limit in code points reaches the database whole and trimmed", async () => {
  const { texts } = await probe();
  for (const { name, field, write, ok, text } of FIELDS) {
    const sent = texts[text];
    const max = dialectLimit("caption", field)!;
    // At the limit as the dialect counts it, and past it in UTF-16 units:
    // every character is an emoji, two units each.
    assert.equal(measureText("caption", sent), max, name);
    assert.ok(sent.trim().length > max, name);
    const answer = await found(`${name}At`);
    assert.equal(answer.status, ok, JSON.stringify(answer.body));
    const [call] = writes(answer, write);
    assert.ok(call, `${name} did not write`);
    const values = JSON.stringify(call.values);
    // Whole, not cut: the emoji are all there, and none is split.
    assert.ok(values.includes(JSON.stringify(sent.trim()).slice(1, -1)), name);
    assert.ok(!values.includes(JSON.stringify(sent).slice(1, -1)), name);
  }
});

test("a caption one code point past its limit is the field's error, and nothing is written", async () => {
  for (const { name, field, write } of FIELDS) {
    const answer = await found(`${name}Past`);
    assert.equal(answer.status, 400, name);
    assert.equal(answer.body?.error?.code, "invalid_request", name);
    const max = dialectLimit("caption", field);
    assert.match(
      answer.body?.error?.message ?? "",
      new RegExp(`\\bat most ${max} characters\\.$`),
      name,
    );
    assert.equal(writes(answer, write).length, 0, name);
  }
  // The field the message names.
  assert.match((await found("aspectPast")).body?.error?.message ?? "", /note/);
  assert.match((await found("itemPast")).body?.error?.message ?? "", /^note /);
});

test("an empty caption takes the text away rather than storing blanks", async () => {
  const [description] = writes(
    await found("listPatchEmpty"),
    "public.update_game_list(",
  );
  // update_game_list stores nullif(trim(...), '').
  assert.equal(description.values[2], "");
  const [review] = writes(await found("aspectBlank"), "public.create_review(");
  const aspects = JSON.parse(
    review.values.find(
      (value) => typeof value === "string" && value.startsWith("["),
    ) as string,
  );
  assert.equal(aspects[0].note, null);
});

test("a list's new name is counted as update_game_list counts it", async () => {
  // 100 code points once trimmed reach the database whole, although they
  // are 200 UTF-16 units: the route used to refuse past 120 units.
  const at = await found("listNameAt");
  assert.equal(at.status, 200, JSON.stringify(at.body));
  const [call] = writes(at, "public.update_game_list(");
  assert.ok(call, "listNameAt did not write");
  assert.equal(call.values[1], "\u{1F3AE}".repeat(100));
  // One past, which it used to let through for the database to refuse.
  const past = await found("listNamePast");
  assert.equal(past.status, 400);
  assert.equal(past.body?.error?.code, "invalid_request");
  assert.equal(
    past.body?.error?.message,
    "name must be text of at most 100 characters.",
  );
  assert.equal(writes(past, "public.update_game_list(").length, 0);
});

test("a shot's description is taken away by an empty text; left out or null, it stays", async () => {
  const update = async (name: string) => {
    const answer = await found(name);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    const [call] = writes(answer, "update public.screenshots");
    assert.ok(call, name);
    assert.match(
      call.sql,
      /set description = case when \$6::boolean then null else coalesce\(\$2, description\) end/,
    );
    return call.values;
  };
  // An empty text, which is what the edit dialog sends for one emptied.
  const emptied = await update("shotEmpty");
  assert.equal(emptied[1], null);
  assert.equal(emptied[5], true);
  // Left out, or null, as everywhere in this API: what is there stays.
  const kept = await update("shotLeftOut");
  assert.equal(kept[1], null);
  assert.equal(kept[5], false);
  assert.equal(kept[4], "FOLLOWERS");
  const nulled = await update("shotNull");
  assert.equal(nulled[1], null);
  assert.equal(nulled[5], false);
  const written = await update("shotAt");
  assert.equal(written[5], false);
});

test("a rich field's plain words come beside it, for what draws no Markdown", async () => {
  type Row = Record<string, unknown>;
  const gallery = (await found("gallery")).body?.data as Row[];
  assert.deepEqual(
    gallery.map((row) => row.description_text),
    // Words without their markers; nothing for no description, or for one
    // that is only code.
    ["O chefe final, de novo", null, null],
  );
  const one = (await found("shotRead")).body?.data as Row;
  assert.equal(one.description_text, "O chefe final, de novo");
  const [entry] = (await found("feed")).body?.data as Row[];
  assert.equal(entry.content, "**O chefe** final, `de novo`");
  assert.equal(entry.contentText, "O chefe final, de novo");

  const bio = "Ana joga RPG com @bia";
  const [person, quiet] = (await found("people")).body?.data as Row[];
  assert.equal(person.bio_text, bio);
  assert.equal(quiet.bio_text, null);
  const [follower] = (await found("connections")).body?.data as {
    person: Row;
  }[];
  assert.equal(follower.person.bio_text, bio);
  const discovery = (await found("discovery")).body?.data as {
    neighbours: { person: Row }[];
  };
  assert.equal(discovery.neighbours[0].person.bio_text, bio);
});
