import "server-only";
import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import type { PoolClient } from "pg";
import { ApiFailure } from "@/server/api/route";
import {
  CONTACT_EMAIL_MAX,
  CONTACT_MESSAGE_MAX,
  CONTACT_MESSAGE_MIN,
  CONTACT_NAME_MAX,
  CONTACT_SUBJECTS,
  contactLength,
  isContactField,
  isContactSubject,
  trimContactText,
  type ContactField,
  type ContactSubject,
} from "@/features/contact/contact-message";

export type ContactInput = {
  subject: ContactSubject;
  name: string | null;
  email: string;
  message: string;
};

const SAID: Record<ContactField, string> = {
  subject: `subject must be one of ${CONTACT_SUBJECTS.join(", ")}.`,
  name: `name must be text of at most ${CONTACT_NAME_MAX} characters, on one line.`,
  email: `email must be an email address of at most ${CONTACT_EMAIL_MAX} characters.`,
  message: `message must be ${CONTACT_MESSAGE_MIN} to ${CONTACT_MESSAGE_MAX} characters.`,
};

/** `400 invalid_request`, `reason: fields_invalid`, naming the input. */
function fieldsInvalid(field: ContactField) {
  return new ApiFailure("invalid_request", SAID[field], {
    reason: "fields_invalid",
    field,
  });
}

/**
 * The body, as text the database can be handed.
 *
 * Only what the database cannot be asked about is checked here: that each
 * input is text, and that none is longer than it may ever be, so a body of
 * megabytes is refused before it reaches a connection. Everything else (the
 * shape of an address, the shortest message, control characters) is the
 * database's to refuse, in the same words, so the two cannot disagree.
 */
export function readContactBody(body: Record<string, unknown>): ContactInput {
  const { subject, name, email, message } = body;
  if (!isContactSubject(subject)) throw fieldsInvalid("subject");

  let named: string | null = null;
  if (name !== undefined && name !== null) {
    if (typeof name !== "string") throw fieldsInvalid("name");
    named = trimContactText(name) || null;
    if (named && contactLength(named) > CONTACT_NAME_MAX)
      throw fieldsInvalid("name");
  }

  if (typeof email !== "string") throw fieldsInvalid("email");
  const address = trimContactText(email);
  if (contactLength(address) > CONTACT_EMAIL_MAX) throw fieldsInvalid("email");

  if (typeof message !== "string") throw fieldsInvalid("message");
  const text = trimContactText(message);
  if (contactLength(text) > CONTACT_MESSAGE_MAX) throw fieldsInvalid("message");

  return {
    subject,
    name: named,
    email: address,
    message: text,
  };
}

/**
 * The ceiling the database keeps for every signed-out sender together, as
 * its DETAIL says it. Reaching it says nothing about the sender, who may
 * not have sent anything, so the answer carries `reason: busy` and the form
 * does not tell them they sent too many.
 */
const SHARED_CEILING =
  "At most 30 messages an hour from senders who are not signed in.";

/** The limits the database states in DETAIL, passed on as the message. */
const LIMITS = new Set([
  "At most 3 messages in 10 minutes.",
  "At most 10 messages in 24 hours.",
  SHARED_CEILING,
]);

type PostgresError = {
  code?: string;
  message?: string;
  detail?: string;
  hint?: string;
};

/**
 * What `public.submit_contact_message` refuses, as the API's answer: an
 * input as `fields_invalid` with the field the database named, a limit as
 * `rate_limited` with how long to wait, and the shared ceiling also with
 * `reason: busy`. The generic mapping would say none of it, and would call
 * a visitor's limit "the account's". Anything else falls through to it (a
 * malformed client key is the route's bug, raised without a code the API
 * speaks, and answers `internal`).
 */
export function contactRefusal(error: unknown): ApiFailure | null {
  const { code, message, detail, hint } = (error ?? {}) as PostgresError;
  if (
    code === "22023" &&
    message === "fields_invalid" &&
    isContactField(detail)
  )
    return fieldsInvalid(detail);
  if (code === "53400" && message === "rate_limited")
    return new ApiFailure(
      "rate_limited",
      detail && LIMITS.has(detail)
        ? detail
        : "Too many messages for now; try again later.",
      {
        ...(detail === SHARED_CEILING ? { reason: "busy" } : {}),
        retry_after: Number(hint) > 0 ? Math.ceil(Number(hint)) : 60,
      },
    );
  return null;
}

/**
 * An IPv4 address as it is; an IPv6 one by its /64, the block one
 * connection is usually handed whole, so that walking through the addresses
 * of one's own block is not a fresh sender each time. Null for anything that
 * is not an address.
 */
export function addressBlock(raw: string) {
  const address = raw
    .trim()
    .toLowerCase()
    .replace(/^\[(.*)\]$/, "$1")
    .replace(/%.*$/, "");
  if (isIPv4(address)) return address;
  if (!isIPv6(address)) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address)?.[1];
  if (mapped && isIPv4(mapped)) return mapped;
  // "::" stands for as many zero groups as the address leaves out. A dotted
  // tail is two groups, and always the last two, so never among the first
  // four kept here.
  const [head, tail] = address.split("::");
  const front = head ? head.split(":") : [];
  const back = tail ? tail.split(":") : [];
  const width = (groups: string[]) =>
    groups.reduce((sum, group) => sum + (group.includes(".") ? 2 : 1), 0);
  const groups =
    tail === undefined
      ? front
      : [
          ...front,
          ...Array<string>(8 - width(front) - width(back)).fill("0"),
          ...back,
        ];
  return `${groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":")}::/64`;
}

/**
 * Who a visitor who is not signed in is, for the database's limits: a keyed
 * hash of the address they connect from, so the database never sees the
 * address and a hash of it cannot be reversed by trying every address.
 *
 * The address is Cloudflare's `cf-connecting-ip`, which it sets on every
 * request it passes on, then the first `x-forwarded-for`. Both are only as
 * true as whatever set them: a request sent to a replica's own address,
 * around Cloudflare, can write either. That costs the forger nothing but
 * their own limit, and the ceiling the database keeps for every signed-out
 * sender together is what bounds it. No address, or no secret to key the
 * hash with, is no key: the database then counts the visitor with everybody
 * else who has none, which is stricter, never looser.
 */
export function contactClientKey(request: Request) {
  const secret = process.env.BETTER_AUTH_SECRET;
  const raw =
    request.headers.get("cf-connecting-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0];
  const block = raw ? addressBlock(raw) : null;
  if (!secret || !block) return null;
  return createHmac("sha256", secret)
    .update(`uloggd:contact:${block}`)
    .digest("base64url");
}

/** Stores the message as the caller, and answers its id. */
export async function submitContactMessage(
  client: PoolClient,
  input: ContactInput,
  clientKey: string | null,
) {
  const { rows } = await client.query<{ id: string }>(
    "select public.submit_contact_message($1, $2, $3, $4, $5) as id",
    [input.subject, input.name, input.email, input.message, clientKey],
  );
  return rows[0].id;
}

/** The signed-in sender's username, for the team's email. */
export async function readOwnUsername(client: PoolClient, profileId: string) {
  const { rows } = await client.query<{ username: string | null }>(
    "select username from public.profiles where id = $1",
    [profileId],
  );
  return rows[0]?.username ?? null;
}
