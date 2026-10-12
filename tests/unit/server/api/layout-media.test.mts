import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What the layout media routes answer, and what they ask the database, the
 * image host and the decoder.
 *
 * The handlers run for real in a child process (see the probe), with only
 * identity, the second-factor state, the rate counter, the transaction, the
 * media queue, the image host and the decoder replaced, so the refusals, the
 * envelopes and the statements here are the ones a request meets. What the
 * statements then do with real rows is tests/db's.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/fixtures/layout-media-probe.mts",
);

type Answer = {
  status: number;
  body: {
    data?: unknown;
    quota?: unknown;
    error?: { code: string; message: string } & Record<string, unknown>;
    [key: string]: unknown;
  };
  calls: { sql: string; values: unknown[] }[];
  rolledBack: string[];
};

let probed: Promise<{
  viewer: string;
  owner: string;
  key: string;
  named: string;
  answers: Record<string, Answer>;
}>;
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
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

function refused(found: Answer, status: number, code: string, reason?: string) {
  assert.equal(found.status, status, JSON.stringify(found.body));
  assert.equal(found.body.error?.code, code);
  if (reason !== undefined) assert.equal(found.body.error?.reason, reason);
}

const QUOTA = { limit: 15, bytes_limit: 10_485_760 };

test("the list answers the owner's images newest first, with in_use and the quota beside data", async () => {
  const empty = await answer("listEmpty");
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.body, {
    data: [],
    quota: { ...QUOTA, count: 0, bytes: 0 },
  });
  // Nothing to ask about when there is nothing.
  assert.ok(!empty.calls.some((call) => call.sql.includes("in_use")));

  const list = await answer("listInUse");
  const items = list.body.data as {
    id: string;
    in_use: boolean;
    url: string;
  }[];
  assert.deepEqual(
    items.map((item) => [item.id, item.in_use]),
    [
      ["newer00001", true],
      ["older00002", false],
    ],
  );
  assert.match(items[0].url, /^https:\/\/.+\/layout\//);
  assert.deepEqual(list.body.quota, { ...QUOTA, count: 2, bytes: 1334 });
  const usage = list.calls.find((call) => call.sql.includes("in_use"));
  assert.deepEqual(usage?.values, [["newer00001", "older00002"]]);
});

test("the media routes are the session's alone: a key is refused whatever it holds", async () => {
  for (const name of ["listWithKey", "uploadWithKey", "deleteWithKey"]) {
    const found = await answer(name);
    refused(found, 403, "forbidden");
    assert.equal(found.calls.length, 0, `${name} reached the database`);
  }
});

test("an upload needs the form, the file and a picture's type before anything is charged", async () => {
  refused(await answer("uploadNotForm"), 400, "invalid_request");
  refused(await answer("uploadNoImage"), 400, "invalid_request");
  const wrong = await answer("uploadWrongType");
  refused(wrong, 400, "invalid_request", "invalid_format");
  for (const name of ["uploadNotForm", "uploadNoImage", "uploadWrongType"])
    assert.equal(
      (await answer(name)).calls.length,
      0,
      `${name} reached the database`,
    );
});

test("a session that still owes its second factor is turned away before the form is read", async () => {
  const owed = await answer("uploadOwed");
  refused(owed, 403, "forbidden", "mfa_required");
  assert.equal(owed.calls.length, 0);
});

test("a removal by a session that still owes its second factor says so before the database is asked", async () => {
  // The table's trigger refuses it too, but as a bare 42501 the editor could
  // not tell from any other refusal.
  const owed = await answer("deleteOwed");
  refused(owed, 403, "forbidden", "mfa_required");
  assert.equal(owed.calls.length, 0);
});

test("the quota is a 409 that says what the account holds, from the count and from the bytes", async () => {
  const full = await answer("uploadQuota");
  refused(full, 409, "conflict", "quota_exceeded");
  assert.equal(full.body.error?.limit, 15);
  assert.equal(full.body.error?.count, 15);
  assert.match(full.body.error?.message ?? "", /15 layout images and 10 MB/);
  assert.equal(full.rolledBack.length, 0);

  const bytes = await answer("uploadBytesFull");
  refused(bytes, 409, "conflict", "quota_exceeded");
  assert.equal(bytes.body.error?.bytes, 10_485_760);
  // Refused on the read alone: the allowance was not charged.
  assert.ok(
    !bytes.calls.some((call) => call.sql.includes("claim_layout_media_slot")),
  );
});

test("the account's upload allowance comes back as a 429 with the wait", async () => {
  const limited = await answer("uploadRate");
  refused(limited, 429, "rate_limited");
  assert.equal(limited.body.error?.retry_after, 120);
  assert.equal(limited.rolledBack.length, 0);
});

test("a sensitive picture is refused, an unreadable or too heavy one says why, and a full decoder asks to retry", async () => {
  const sensitive = await answer("uploadSensitive");
  refused(sensitive, 400, "invalid_request", "sensitive_image");
  assert.ok(
    !sensitive.calls.some((call) => call.sql.includes("record_layout_media")),
  );
  assert.equal(sensitive.rolledBack.length, 0);

  refused(
    await answer("uploadUnreadable"),
    400,
    "invalid_request",
    "too_many_pixels",
  );

  // Readable, but over the hard limit even at the last quality step: its own
  // reason, and words that say what to change rather than "could not be read".
  const heavy = await answer("uploadTooHeavy");
  refused(heavy, 400, "invalid_request", "too_heavy");
  assert.match(heavy.body.error?.message ?? "", /too heavy/);
  assert.ok(
    !heavy.calls.some((call) => call.sql.includes("record_layout_media")),
  );

  const busy = await answer("uploadBusy");
  refused(busy, 429, "rate_limited", "busy");
  assert.equal(busy.body.error?.retry_after, 5);
});

test("an upload that goes through is a 201 with the record, after the claim and before the row", async () => {
  const { key } = await probe();
  const ok = await answer("uploadOk");
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  assert.deepEqual(ok.body, {
    data: {
      id: "k3Jd8Qp2Lm",
      url: `https://media.uloggd.com/${key}`,
      width: 1600,
      height: 900,
      bytes: 1234,
      animated: false,
      created_at: "2026-10-11T19:02:00.000Z",
    },
  });
  const statements = ok.calls.map((call) => call.sql);
  const claim = statements.findIndex((sql) =>
    sql.includes("claim_layout_media_slot"),
  );
  const record = statements.findIndex((sql) =>
    sql.includes("record_layout_media"),
  );
  assert.ok(claim >= 0 && record > claim, statements.join("\n"));
  assert.deepEqual(ok.calls[record].values, [key, 1600, 900, 1234, false]);
  assert.equal(ok.rolledBack.length, 0);
});

test("a refusal after the file is stored takes the file down again", async () => {
  const { key } = await probe();
  const refusedLate = await answer("uploadRecordRefused");
  refused(refusedLate, 409, "conflict", "quota_exceeded");
  assert.deepEqual(refusedLate.rolledBack, [key]);
});

test("deleting an image a layout still names is a 409 in_use, force removes it, and nothing else is 404", async () => {
  refused(await answer("deleteInUse"), 409, "conflict", "in_use");

  const forced = await answer("deleteForce");
  assert.equal(forced.status, 200);
  assert.deepEqual(forced.body, { data: { id: "k3Jd8Qp2Lm", deleted: true } });
  assert.deepEqual(forced.calls[0].values, ["k3Jd8Qp2Lm", true]);

  refused(await answer("deleteMissing"), 404, "not_found");
  const bad = await answer("deleteBadId");
  refused(bad, 400, "invalid_request");
  assert.equal(bad.calls.length, 0);
});

test("the owner's layout resolves every image of theirs; a visitor's only what the published document names", async () => {
  const { named, key } = await probe();
  const own = await answer("ownLayout");
  assert.equal(own.status, 200);
  const ownMedia = (own.body.data as { media: Record<string, unknown> }).media;
  assert.deepEqual(Object.keys(ownMedia).sort(), [named, "zzzzzzzz99"]);
  assert.deepEqual(ownMedia[named], {
    url: `https://media.uloggd.com/${key}`,
    width: 1600,
    height: 900,
    animated: false,
  });

  const seen = await answer("publicLayout");
  assert.equal(seen.status, 200);
  const data = seen.body.data as {
    customized: boolean;
    media: Record<string, unknown>;
  };
  assert.equal(data.customized, true);
  // The resolver was handed two ids and the document names one: the other
  // never leaves the server, whatever the function answered.
  assert.deepEqual(Object.keys(data.media), [named]);
  // The name is resolved once, under the reader's policies, by the layout
  // read; the media read asks by the id that read found.
  const { owner } = await probe();
  assert.equal(seen.calls.length, 2, JSON.stringify(seen.calls));
  const media = seen.calls.find((call) =>
    call.sql.includes("profile_layout_media_for"),
  );
  assert.match(
    media?.sql ?? "",
    /profile_layout_media_for\(target => \$1::uuid\)/,
  );
  assert.deepEqual(media?.values, [owner]);

  // Nothing published: an empty map, and the resolver is not even asked.
  const plain = await answer("publicDefault");
  assert.deepEqual((plain.body.data as { media: unknown }).media, {});
  assert.ok(
    !plain.calls.some((call) => call.sql.includes("profile_layout_media_for")),
  );
});
