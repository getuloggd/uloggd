import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

/**
 * What `POST /api/v1/contact` answers, what it asks the database and what it
 * emails the team, run for real in a child process (see the probe) with only
 * identity, the rate counter, the transaction and the email provider
 * replaced. What `public.submit_contact_message` does with the values is
 * tested in `tests/db/contact-messages.test.mts`.
 */
const run = promisify(execFile);
const PROBE = path.join(
  process.cwd(),
  "tests/unit/server/api/fixtures/contact-probe.mts",
);

type Call = { sql: string; values: unknown[]; as: string | null };
type Sent = {
  to: string;
  subject: string;
  paragraphs: string[];
  replyTo?: string;
  action?: unknown;
};
type Answer = {
  status: number;
  body: {
    data?: { id: string };
    error?: {
      code: string;
      message: string;
      reason?: string;
      field?: string;
      retry_after?: number;
    };
  } | null;
  calls: Call[];
  mails: Sent[];
  errors: unknown[][];
};
type Probed = {
  viewer: string;
  message: string;
  made: { apiKey: string; from: string }[];
  madeUnderE2e: number;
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
    { env: { ...process.env, NODE_ENV: "test" }, timeout: 90_000 },
  ).then(({ stdout }) => JSON.parse(stdout.trim().split("\n").pop()!));
  return probed;
}
const answer = async (name: string) => {
  const found = (await probe()).answers[name];
  assert.ok(found, `the probe did not run ${name}`);
  return found;
};

const SUBMIT =
  /^select public\.submit_contact_message\(\$1, \$2, \$3, \$4, \$5\) as id$/;
const keyOf = (block: string) =>
  createHmac("sha256", "probe-secret-for-contact-keys")
    .update(`uloggd:contact:${block}`)
    .digest("base64url");

test("a visitor's message is stored as nobody, trimmed, keyed by a hash of the address, and answered 201 with its id", async () => {
  const { message } = await probe();
  const found = await answer("anonymous");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  assert.deepEqual(found.body, { data: { id: message } });
  assert.equal(found.calls.length, 1);
  assert.match(found.calls[0].sql, SUBMIT);
  assert.equal(found.calls[0].as, null);
  assert.deepEqual(found.calls[0].values, [
    "bug",
    "Ada Lovelace",
    "ada@example.com",
    "The calendar skips a day.\nTwice now.",
    keyOf("203.0.113.7"),
  ]);
  // The address itself never reaches the database.
  assert.ok(!JSON.stringify(found.calls).includes("203.0.113.7"));
});

test("the team is emailed after the message is stored, with the visitor as the reply-to", async () => {
  const { message, made } = await probe();
  assert.deepEqual(made, [
    { apiKey: "re_probe", from: "uloggd <no-reply@uloggd.com>" },
  ]);
  const [mail] = (await answer("anonymous")).mails;
  assert.ok(mail, "a mail was sent");
  assert.equal(mail.to, "contact@uloggd.com");
  assert.equal(mail.replyTo, "ada@example.com");
  assert.equal(mail.action, undefined);
  assert.equal(mail.subject, "Contato: Problema ou bug, de Ada Lovelace");
  assert.deepEqual(mail.paragraphs, [
    "De: Ada Lovelace <ada@example.com>",
    "Conta: nenhuma, enviada sem entrar",
    "Assunto: Problema ou bug",
    "The calendar skips a day.",
    "Twice now.",
    `Responder a este e-mail escreve para quem enviou. Mensagem ${message}.`,
  ]);

  // No name: the address stands in for it.
  const [nameless] = (await answer("nameless")).mails;
  assert.equal(nameless.subject, "Contato: Outro, de a@b.co");
  assert.equal(nameless.paragraphs[0], "De: a@b.co");
  assert.equal((await answer("nameless")).calls[0].values[1], null);
});

test("signed in, the account is the sender: no client key, and the email names the account", async () => {
  const { viewer } = await probe();
  const found = await answer("signedIn");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  assert.equal(found.calls[0].as, viewer);
  assert.equal(found.calls[0].values[4], null);
  // The username is read after the commit, for the email only.
  assert.equal(found.calls.length, 2);
  assert.match(
    found.calls[1].sql,
    /^select username from public\.profiles where id = \$1$/,
  );
  assert.deepEqual(found.calls[1].values, [viewer]);
  assert.equal(found.mails[0].paragraphs[1], `Conta: @ada (${viewer})`);
});

test("under an end-to-end server no mailer is made and nothing is sent, whatever key the environment holds", async () => {
  const { madeUnderE2e } = await probe();
  const found = await answer("underE2e");
  assert.equal(found.status, 201);
  assert.equal(madeUnderE2e, 0);
  assert.deepEqual(found.mails, []);
});

test("a mail that fails is logged without the address or the words, and the visitor is still answered 201", async () => {
  const { message } = await probe();
  const found = await answer("mailFails");
  assert.equal(found.status, 201);
  assert.deepEqual(found.body, { data: { id: message } });
  assert.deepEqual(found.errors, [["contact.mail.failed", { id: message }]]);
  const logged = JSON.stringify(found.errors);
  assert.ok(!logged.includes("ada@example.com"));
  assert.ok(!logged.includes("calendar"));
});

test("the client address is Cloudflare's, then the first forwarded one, and an IPv6 sender is its /64", async () => {
  const key = async (name: string) =>
    (await answer(name)).calls[0].values[4] as string | null;
  assert.equal(await key("forwarded"), keyOf("198.51.100.4"));
  assert.equal(await key("v6"), keyOf("2001:db8:aa:bb::/64"));
  assert.equal(await key("v6SameBlock"), await key("v6"));
  assert.notEqual(await key("v6OtherBlock"), await key("v6"));
  assert.equal(await key("v4Mapped"), keyOf("203.0.113.7"));
  // No address, or something that is not one: no key, so the database
  // counts the visitor with everybody else who has none.
  assert.equal(await key("noAddress"), null);
  assert.equal(await key("notAnAddress"), null);
});

test("a message is counted in characters, not UTF-16 units, as the database counts it", async () => {
  const found = await answer("emoji");
  assert.equal(found.status, 201, JSON.stringify(found.body));
  const long = await answer("messageLong");
  assert.equal(long.status, 400);
  assert.equal(long.body?.error?.field, "message");
});

test("a key, and a browser on another site, are refused before anything is read or written", async () => {
  for (const name of ["withKey", "crossSite", "crossSiteNoOrigin"]) {
    const found = await answer(name);
    assert.equal(found.status, 403, `${name}: ${JSON.stringify(found.body)}`);
    assert.equal(found.body?.error?.code, "forbidden");
    assert.deepEqual(found.calls, [], `${name} reached the database`);
    assert.deepEqual(found.mails, [], `${name} sent a mail`);
  }
});

test("an input that cannot be text, or is longer than it may ever be, is refused naming its field", async () => {
  const expected: Record<string, string> = {
    subjectMissing: "subject",
    subjectCase: "subject",
    subjectUnknown: "subject",
    nameNumber: "name",
    nameLong: "name",
    emailMissing: "email",
    emailList: "email",
    emailLong: "email",
    messageMissing: "message",
    messageLong: "message",
  };
  for (const [name, field] of Object.entries(expected)) {
    const found = await answer(name);
    assert.equal(found.status, 400, `${name}: ${JSON.stringify(found.body)}`);
    assert.equal(found.body?.error?.code, "invalid_request");
    assert.equal(found.body?.error?.reason, "fields_invalid", name);
    assert.equal(found.body?.error?.field, field, name);
    assert.deepEqual(found.calls, [], `${name} reached the database`);
  }
  const notJson = await answer("notJson");
  assert.equal(notJson.status, 400);
  assert.equal(notJson.body?.error?.code, "invalid_request");
  assert.deepEqual(notJson.calls, []);
});

test("a body declared over 64 KiB is refused as too_large before it is read", async () => {
  for (const name of ["tooLarge", "notALength"]) {
    const found = await answer(name);
    assert.equal(found.status, 400, `${name}: ${JSON.stringify(found.body)}`);
    assert.equal(found.body?.error?.code, "invalid_request");
    assert.equal(found.body?.error?.reason, "too_large", name);
    assert.deepEqual(found.calls, [], `${name} reached the database`);
    assert.deepEqual(found.mails, [], `${name} sent a mail`);
  }
  const atTheLimit = await answer("atTheLimit");
  assert.equal(atTheLimit.status, 201, JSON.stringify(atTheLimit.body));
});

test("the database's refusal of an input comes back as fields_invalid with the field it named", async () => {
  for (const [name, field] of [
    ["dbEmail", "email"],
    ["dbMessage", "message"],
  ]) {
    const found = await answer(name);
    assert.equal(found.status, 400);
    assert.equal(found.body?.error?.code, "invalid_request");
    assert.equal(found.body?.error?.reason, "fields_invalid");
    assert.equal(found.body?.error?.field, field);
    assert.deepEqual(found.mails, [], `${name} sent a mail`);
  }
  // A DETAIL that is not one of the form's fields is not passed on.
  const unknown = await answer("dbUnknownField");
  assert.equal(unknown.status, 400);
  assert.equal(unknown.body?.error?.field, undefined);
  assert.ok(!JSON.stringify(unknown.body).includes("drop table"));
});

test("a limit comes back as 429 rate_limited with the wait, and its own words", async () => {
  // The sender's own limit carries no reason.
  const limited = await answer("dbLimited");
  assert.equal(limited.status, 429);
  assert.deepEqual(limited.body, {
    error: {
      code: "rate_limited",
      message: "At most 3 messages in 10 minutes.",
      retry_after: 590,
    },
  });
  assert.deepEqual(limited.mails, []);
  // The ceiling for everybody signed out says busy: it is not the sender's.
  const crowd = await answer("dbCrowd");
  assert.equal(crowd.status, 429);
  assert.deepEqual(crowd.body, {
    error: {
      code: "rate_limited",
      message:
        "At most 30 messages an hour from senders who are not signed in.",
      reason: "busy",
      retry_after: 1200,
    },
  });
  // A DETAIL it does not know is not repeated, and a missing wait is a minute.
  const oddly = await answer("dbLimitedOddly");
  assert.equal(oddly.status, 429);
  assert.equal(oddly.body?.error?.retry_after, 60);
  assert.equal(oddly.body?.error?.reason, undefined);
  assert.notEqual(oddly.body?.error?.message, "x");
});

test("the limits the route repeats are the migration's sentences, and busy is the signed-out ceiling's", async () => {
  // The route knows which limit was reached only by the DETAIL's words, so a
  // sentence reworded in SQL alone would lose its message, and the ceiling's
  // would lose `reason: busy`, without any other test failing.
  const folder = path.join(process.cwd(), "db/migrations");
  const file = (await readdir(folder)).find((name) =>
    /^\d+_contact_messages\.sql$/.test(name),
  );
  assert.ok(file, "no contact_messages migration");
  const sql = await readFile(path.join(folder, file), "utf8");
  const source = await readFile(
    path.join(process.cwd(), "src/features/contact/server/contact-message.ts"),
    "utf8",
  );

  const said = [...sql.matchAll(/wait_said := '([^']+)'/g)]
    .map((match) => match[1])
    .sort();
  const repeated = [...source.matchAll(/"(At most [^"]+)"/g)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(repeated, said);

  const ceiling = /const SHARED_CEILING =\s*"([^"]+)"/.exec(source)?.[1];
  const crowd = /where e\.anonymous[\s\S]*?wait_said := '([^']+)'/.exec(
    sql,
  )?.[1];
  assert.ok(
    crowd,
    "the migration no longer counts signed-out senders together",
  );
  assert.equal(ceiling, crowd);
});

test("a client key the database calls malformed is the route's bug, answered internal", async () => {
  const found = await answer("dbKeyMalformed");
  assert.equal(found.status, 500);
  assert.equal(found.body?.error?.code, "internal");
  assert.ok(!JSON.stringify(found.body).includes("client key"));
});
