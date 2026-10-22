import { mock } from "node:test";

/**
 * Runs `POST /api/v1/contact` against a database and a mailer that only
 * record what they are asked, and prints each answer beside what was asked.
 * Run in a child process by `tests/unit/server/api/contact-route.test.mts`:
 * module mocks have to be in place before the route is imported, and the
 * route's `server-only` marker needs the react-server condition.
 *
 * Only the edges are replaced: who is asking (`x-probe-identity: none` is
 * nobody, `Bearer key:` a key, anything else the signed-in VIEWER), the rate
 * counter, the transaction and the email provider. `apiRoute`, the
 * same-origin check, the body reader, the refusal mapping, the client key
 * and the email's words are the real ones.
 */

process.env.NEXT_PUBLIC_SITE_URL = "https://uloggd.com";
process.env.BETTER_AUTH_SECRET = "probe-secret-for-contact-keys";
delete process.env.CONTACT_EMAIL;
delete process.env.ULOGGD_E2E;
delete process.env.RESEND_API_KEY;
delete process.env.AUTH_FROM_EMAIL;

const VIEWER = "00000000-0000-4000-8000-000000000001";
const MESSAGE = "00000000-0000-4000-8000-0000000000c0";

type Call = { sql: string; values: unknown[]; as: string | null };
type Responder = (sql: string, values: unknown[]) => unknown[];

let calls: Call[] = [];
const answerSubmit: Responder = (sql) =>
  sql.includes("submit_contact_message")
    ? [{ id: MESSAGE }]
    : sql.includes("from public.profiles")
      ? [{ username: "ada" }]
      : [];
let respond: Responder = answerSubmit;

mock.module("@/server/auth/api-identity", {
  namedExports: {
    identifyRequest: async (request: Request) => {
      if (request.headers.get("x-probe-identity") === "none") return null;
      const token = /^Bearer key:(.*)$/.exec(
        request.headers.get("authorization") ?? "",
      )?.[1];
      if (token !== undefined)
        return {
          kind: "key",
          keyId: "key",
          profileId: VIEWER,
          scopes: token ? token.split(",") : [],
        };
      return {
        kind: "session",
        profileId: VIEWER,
        sessionId: "session",
        mfaVerified: true,
      };
    },
  },
});
mock.module("@/server/api/limit", {
  namedExports: {
    claimRate: async () => ({
      allowed: true,
      limit: 60,
      remaining: 59,
      reset: new Date(0),
    }),
    rateHeaders: () => ({}),
    retryAfterSeconds: () => 0,
  },
});
mock.module("@/server/api/owner", {
  namedExports: {
    asOwner: async (
      profileId: string | null,
      run: (client: unknown) => Promise<unknown>,
    ) =>
      run({
        query: async (sql: string, values: unknown[] = []) => {
          const clean = sql.replace(/\s+/g, " ").trim();
          calls.push({ sql: clean, values, as: profileId });
          return { rows: respond(clean, values) };
        },
      }),
  },
});
mock.module("@/server/media/media-cleanup", {
  namedExports: {
    scheduleMediaCleanup: () => {},
    drainMediaCleanup: async () => {},
    rollbackMedia: async () => {},
  },
});

// The mailers the route made, by the key and sender they were made with,
// and what each was asked to send.
type Sent = {
  to: string;
  subject: string;
  paragraphs: string[];
  replyTo?: string;
  action?: unknown;
};
const made: { apiKey: string; from: string }[] = [];
let mails: Sent[] = [];
let failing = false;
mock.module("@/integrations/resend/notice-mailer", {
  namedExports: {
    createResendNoticeMailer: (apiKey: string, from: string) => {
      made.push({ apiKey, from });
      return {
        send: async (message: Sent) => {
          if (failing) throw new Error("provider down");
          mails.push(message);
        },
      };
    },
  },
});
const errors: unknown[][] = [];
console.error = (...args: unknown[]) => {
  errors.push(args);
};

const { POST } = await import("@/app/api/v1/contact/route");

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));
const SAME_ORIGIN = {
  origin: "https://uloggd.com",
  "x-forwarded-host": "uloggd.com",
};
const VALID = {
  subject: "bug",
  name: "  Ada Lovelace \n",
  email: " ada@example.com ",
  message: "\n  The calendar skips a day.\nTwice now.  \n",
};

type Answer = {
  status: number;
  body: unknown;
  calls: Call[];
  mails: Sent[];
  errors: unknown[][];
};
const answers: Record<string, Answer> = {};

async function ask(
  name: string,
  options: {
    headers?: Record<string, string>;
    body?: unknown;
    raw?: string;
    respond?: Responder;
  } = {},
) {
  calls = [];
  mails = [];
  errors.length = 0;
  respond = options.respond ?? answerSubmit;
  const response = await POST(
    new Request("https://uloggd.com/api/v1/contact", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...SAME_ORIGIN,
        ...options.headers,
      },
      body: options.raw ?? JSON.stringify(options.body ?? VALID),
    }),
  );
  const body = await response.json().catch(() => null);
  await settle();
  answers[name] = {
    status: response.status,
    body,
    calls,
    mails,
    errors: [...errors],
  };
}

const NOBODY = { "x-probe-identity": "none" };
const at = (address: string) => ({ ...NOBODY, "cf-connecting-ip": address });

// Mail switched off as an end-to-end run has it, whatever the environment
// holds: nothing is made, nothing is sent.
process.env.RESEND_API_KEY = "re_probe";
process.env.AUTH_FROM_EMAIL = "uloggd <no-reply@uloggd.com>";
process.env.ULOGGD_E2E = "1";
(globalThis as { uloggdContactMailer?: unknown }).uloggdContactMailer =
  undefined;
await ask("underE2e", { headers: at("203.0.113.7") });
const madeUnderE2e = made.length;

// Configured and not under a test server: the real path, with a recorder in
// place of the provider.
delete process.env.ULOGGD_E2E;
(globalThis as { uloggdContactMailer?: unknown }).uloggdContactMailer =
  undefined;
await ask("anonymous", { headers: at("203.0.113.7") });
await ask("signedIn");
await ask("forwarded", {
  headers: { ...NOBODY, "x-forwarded-for": "198.51.100.4, 10.0.0.1" },
});
await ask("noAddress", { headers: NOBODY });
await ask("v6", { headers: at("2001:db8:aa:bb:1:2:3:4") });
await ask("v6SameBlock", { headers: at("2001:0db8:00aa:00bb::ffff") });
await ask("v6OtherBlock", { headers: at("2001:db8:aa:bc::1") });
await ask("v4Mapped", { headers: at("::ffff:203.0.113.7") });
await ask("notAnAddress", { headers: at("somewhere") });
await ask("nameless", {
  headers: at("203.0.113.8"),
  body: {
    subject: "other",
    name: "   ",
    email: "a@b.co",
    message: "x".repeat(10),
  },
});
await ask("emoji", {
  headers: at("203.0.113.9"),
  body: { ...VALID, message: "🎮".repeat(4000) },
});

// Refused before the database is asked.
await ask("withKey", {
  headers: { authorization: "Bearer key:profile.write,social.write" },
});
await ask("crossSite", {
  headers: { ...at("203.0.113.7"), origin: "https://elsewhere.example" },
});
await ask("crossSiteNoOrigin", {
  headers: { ...at("203.0.113.7"), origin: "", "sec-fetch-site": "cross-site" },
});
await ask("notJson", { headers: at("203.0.113.7"), raw: "subject=bug" });
// A body that says it is over 64 KiB, or says a length that is not one, is
// refused unread; one that says exactly 64 KiB is read.
const huge = JSON.stringify({ ...VALID, padding: "p".repeat(64 * 1024) });
await ask("tooLarge", {
  headers: {
    ...at("203.0.113.7"),
    "content-length": String(Buffer.byteLength(huge)),
  },
  raw: huge,
});
await ask("notALength", {
  headers: { ...at("203.0.113.7"), "content-length": "lots" },
});
await ask("atTheLimit", {
  headers: { ...at("203.0.113.10"), "content-length": String(64 * 1024) },
});
const bad: Record<string, Record<string, unknown>> = {
  subjectMissing: { ...VALID, subject: undefined },
  subjectCase: { ...VALID, subject: "BUG" },
  subjectUnknown: { ...VALID, subject: "billing" },
  nameNumber: { ...VALID, name: 7 },
  nameLong: { ...VALID, name: "n".repeat(81) },
  emailMissing: { ...VALID, email: undefined },
  emailList: { ...VALID, email: ["a@b.co"] },
  emailLong: { ...VALID, email: `${"e".repeat(247)}@test.co` },
  messageMissing: { ...VALID, message: undefined },
  messageLong: { ...VALID, message: "🎮".repeat(4001) },
};
for (const [name, body] of Object.entries(bad))
  await ask(name, { headers: at("203.0.113.7"), body });

// What the database refuses, as the answer.
const raising =
  (error: Record<string, string>): Responder =>
  (sql) => {
    if (sql.includes("submit_contact_message"))
      throw Object.assign(new Error(error.message), error);
    return [];
  };
await ask("dbEmail", {
  headers: at("203.0.113.7"),
  respond: raising({
    code: "22023",
    message: "fields_invalid",
    detail: "email",
  }),
});
await ask("dbMessage", {
  headers: at("203.0.113.7"),
  respond: raising({
    code: "22023",
    message: "fields_invalid",
    detail: "message",
  }),
});
await ask("dbUnknownField", {
  headers: at("203.0.113.7"),
  respond: raising({
    code: "22023",
    message: "fields_invalid",
    detail: "body; drop table",
  }),
});
await ask("dbLimited", {
  headers: at("203.0.113.7"),
  respond: raising({
    code: "53400",
    message: "rate_limited",
    detail: "At most 3 messages in 10 minutes.",
    hint: "590",
  }),
});
await ask("dbCrowd", {
  respond: raising({
    code: "53400",
    message: "rate_limited",
    detail: "At most 30 messages an hour from senders who are not signed in.",
    hint: "1200",
  }),
  headers: at("203.0.113.7"),
});
await ask("dbLimitedOddly", {
  headers: at("203.0.113.7"),
  respond: raising({ code: "53400", message: "rate_limited", detail: "x" }),
});
await ask("dbKeyMalformed", {
  headers: at("203.0.113.7"),
  respond: raising({ code: "P0001", message: "contact: client key malformed" }),
});

// A provider that fails: the message was stored, and the answer says so.
failing = true;
await ask("mailFails", { headers: at("203.0.113.7") });
failing = false;

console.log(
  JSON.stringify({
    viewer: VIEWER,
    message: MESSAGE,
    made,
    madeUnderE2e,
    answers,
  }),
);
