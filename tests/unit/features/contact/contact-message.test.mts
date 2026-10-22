import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import {
  CONTACT_EMAIL_SHAPE,
  CONTACT_FIELDS,
  CONTACT_MESSAGE_MAX,
  CONTACT_SUBJECTS,
  contactPayload,
  contactProblemText,
  contactProblems,
  contactRateLimitedText,
  contactRefusal,
  contactSubjectLabel,
  contactWaitText,
  firstContactProblem,
  isContactEmail,
  trimContactText,
  type ContactDraft,
} from "@/features/contact/contact-message.ts";

/**
 * The contact form's mirror of the database's rules (migration 0137,
 * `public.submit_contact_message`): it says what is wrong before sending,
 * so it must refuse what the database refuses and let through what it
 * takes. And what it says to a refusal: the field, the wait, or the address.
 */

const EM_DASH = String.fromCharCode(0x2014);
const LANGS = ["pt-BR", "en", "es"] as const;

const valid: ContactDraft = {
  subject: "bug",
  name: "  Ana  ",
  email: " ana@exemplo.com.br\n",
  message: "\n  A página da carteira não abre no celular.  \n",
};

test("a complete draft has no problem and goes trimmed, as the database stores it", () => {
  assert.deepEqual(contactProblems(valid), {});
  assert.deepEqual(contactPayload(valid), {
    subject: "bug",
    name: "Ana",
    email: "ana@exemplo.com.br",
    message: "A página da carteira não abre no celular.",
  });
});

test("an empty name is no name, and is left out of the body", () => {
  const payload = contactPayload({ ...valid, name: " \t " });
  assert.equal(Object.hasOwn(payload, "name"), false);
  assert.deepEqual(contactProblems({ ...valid, name: "" }), {});
});

test("each field is refused for the database's reasons", () => {
  assert.deepEqual(contactProblems({ ...valid, subject: "billing" }), {
    subject: "required",
  });
  assert.deepEqual(contactProblems({ ...valid, name: "a".repeat(81) }), {
    name: "long",
  });
  assert.deepEqual(contactProblems({ ...valid, name: "a".repeat(80) }), {});
  assert.deepEqual(contactProblems({ ...valid, email: "   " }), {
    email: "required",
  });
  for (const email of [
    "ana",
    "ana@exemplo",
    "ana@@exemplo.com",
    "ana silva@exemplo.com",
    "ana@exemplo.com, outro@exemplo.com",
    "<ana@exemplo.com>",
    "ana@-exemplo.com",
    `${"a".repeat(65)}@exemplo.com`,
    `ana@${"a".repeat(250)}.com`,
  ])
    assert.equal(
      contactProblems({ ...valid, email }).email,
      "invalid",
      `${email} should be refused`,
    );
  assert.deepEqual(contactProblems({ ...valid, message: " \n " }), {
    message: "required",
  });
  // Trimmed first: nine letters inside spaces are still nine.
  assert.deepEqual(contactProblems({ ...valid, message: "  123456789  " }), {
    message: "short",
  });
  assert.deepEqual(
    contactProblems({ ...valid, message: "a".repeat(CONTACT_MESSAGE_MAX + 1) }),
    { message: "long" },
  );
  assert.deepEqual(
    contactProblems({ ...valid, message: "uma linha\u0007 com um sino" }),
    { message: "invalid" },
  );
  // Line breaks and tabs are part of a message.
  assert.deepEqual(
    contactProblems({ ...valid, message: "linha um\n\tlinha dois\r\n" }),
    {},
  );
});

test("lengths count characters as PostgreSQL does, not UTF-16 units", () => {
  // Five emoji are five characters to char_length, ten to String.length.
  assert.equal(
    contactProblems({ ...valid, message: "🎮🎮🎮🎮🎮" }).message,
    "short",
  );
  assert.equal(
    contactProblems({ ...valid, message: "🎮".repeat(CONTACT_MESSAGE_MAX) })
      .message,
    undefined,
  );
});

test("the focus goes to the first field with a problem, in the form's order", () => {
  assert.deepEqual(CONTACT_FIELDS, ["subject", "name", "email", "message"]);
  assert.equal(
    firstContactProblem({ message: "short", email: "invalid" }),
    "email",
  );
  assert.equal(firstContactProblem({}), null);
});

test("trimming takes what btrim(value, E' \\t\\n\\r') takes, and nothing else", () => {
  assert.equal(trimContactText("\t\r\n oi \n"), "oi");
  // A no-break space is not one of the four, as in the database.
  assert.equal(trimContactText(" oi"), " oi");
});

test("an API refusal becomes the field, the wait, or the address", () => {
  assert.deepEqual(
    contactRefusal("invalid_request", {
      reason: "fields_invalid",
      field: "email",
    }),
    { kind: "field", field: "email" },
  );
  // A field this form does not have is not one it can point at.
  assert.deepEqual(
    contactRefusal("invalid_request", {
      reason: "fields_invalid",
      field: "phone",
    }),
    { kind: "failed" },
  );
  assert.deepEqual(contactRefusal("rate_limited", { retry_after: 412 }), {
    kind: "rate_limited",
    retryAfter: 412,
    busy: false,
  });
  assert.deepEqual(contactRefusal("rate_limited", {}), {
    kind: "rate_limited",
    retryAfter: 60,
    busy: false,
  });
  // The ceiling every signed-out sender shares is not this sender's limit.
  assert.deepEqual(
    contactRefusal("rate_limited", { reason: "busy", retry_after: 1200 }),
    { kind: "rate_limited", retryAfter: 1200, busy: true },
  );
  assert.deepEqual(contactRefusal("internal"), { kind: "failed" });
  assert.deepEqual(contactRefusal(undefined), { kind: "failed" });
});

test("the wait is rounded up, in minutes under an hour and in hours from there", () => {
  assert.equal(contactWaitText("pt-BR", 1), "1 minuto");
  assert.equal(contactWaitText("pt-BR", 61), "2 minutos");
  assert.equal(contactWaitText("en", 600), "10 minutes");
  assert.equal(contactWaitText("es", 3540), "59 minutos");
  // Sixty minutes is said as an hour.
  assert.equal(contactWaitText("es", 3599), "1 hora");
  assert.equal(contactWaitText("en", 3600), "1 hour");
  assert.equal(contactWaitText("en", 3601), "2 hours");
  assert.equal(contactWaitText("pt-BR", 86_000), "24 horas");
  assert.equal(contactWaitText("es", Number.NaN), "1 minuto");
  assert.match(contactRateLimitedText("pt-BR", 300), /daqui a 5 minutos\.$/);
});

test("every subject and every message exists in the three languages, without an em dash", () => {
  const texts: string[] = [];
  for (const lang of LANGS) {
    for (const subject of CONTACT_SUBJECTS)
      texts.push(contactSubjectLabel(lang, subject));
    for (const field of CONTACT_FIELDS)
      for (const problem of ["required", "short", "long", "invalid"] as const)
        texts.push(contactProblemText(lang, field, problem));
    texts.push(contactRateLimitedText(lang, 3600));
  }
  for (const text of texts) {
    assert.ok(text.trim(), "an empty text");
    assert.equal(text.includes(EM_DASH), false, text);
  }
  assert.deepEqual(
    CONTACT_SUBJECTS.map((subject) => contactSubjectLabel("pt-BR", subject)),
    [
      "Suporte geral",
      "Problema ou bug",
      "Sugestão",
      "Conta e privacidade",
      "Imprensa e parcerias",
      "Outro",
    ],
  );
  // Each language says each subject its own way, not pt-BR's words again.
  const en = CONTACT_SUBJECTS.map((s) => contactSubjectLabel("en", s));
  assert.equal(new Set(en).size, CONTACT_SUBJECTS.length);
  assert.notDeepEqual(
    en,
    CONTACT_SUBJECTS.map((s) => contactSubjectLabel("pt-BR", s)),
  );
});

test("the subjects and the address's shape are the migration's", async () => {
  const folder = path.join(process.cwd(), "db/migrations");
  const file = (await readdir(folder)).find((name) =>
    /^\d+_contact_messages\.sql$/.test(name),
  );
  assert.ok(file, "no contact_messages migration");
  const sql = await readFile(path.join(folder, file), "utf8");

  const check = /CHECK \(subject IN \(([^)]+)\)\)/.exec(sql)?.[1];
  assert.ok(check, "the table no longer checks its subjects");
  assert.deepEqual(
    [...check.matchAll(/'([a-z]+)'/g)].map((match) => match[1]),
    [...CONTACT_SUBJECTS],
  );

  const shape = /and value ~ '((?:[^']|'')+)'/.exec(sql)?.[1];
  assert.ok(shape, "valid_contact_email no longer matches a pattern");
  assert.equal(shape.replaceAll("''", "'"), CONTACT_EMAIL_SHAPE.source);
  assert.match(sql, /char_length\(value\) <= 254/);
  assert.match(sql, /char_length\(split_part\(value, '@', 1\)\) <= 64/);
  assert.match(sql, /char_length\(sender_name\) BETWEEN 1 AND 80/);
  assert.match(sql, /char_length\(body\) BETWEEN 10 AND 4000/);
  assert.equal(isContactEmail("ana@exemplo.com"), true);
});
