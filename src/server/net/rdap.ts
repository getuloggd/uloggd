import { PublicFetchError, publicFetch } from "./public-fetch";

/**
 * Registration facts about a registrable domain from its registry's RDAP
 * server (RFC 9082 and 9083), for the Arcade checker's network facts
 * (docs/architecture/arcade.md 3.3). The server is found through IANA's DNS
 * bootstrap file (RFC 9224), read at most once a day per process.
 *
 * Everything goes through `publicFetch`: https only, public addresses only,
 * nothing followed, a deadline and a cap on what is read. A registry that
 * redirects (to a registrar's server, say) is not followed. A failure is an
 * error code and nothing else, so no host, address or server text reaches a
 * log or the database through it.
 *
 * What is kept of an answer is decided by `parseRdapDomain`: the registrar's
 * name and IANA id, three dates, the status codes and the name servers. The
 * registrant and every other contact are never read, so they cannot be kept.
 *
 * Server code by its imports and holding no secret, so its tests import it
 * directly; they inject the fetch, and nothing in them leaves the machine.
 */

export const RDAP_BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json";
const BOOTSTRAP_BYTES = 256 * 1024;
const BOOTSTRAP_TIMEOUT_MS = 5_000;
/** A day: IANA changes the file a few times a month. */
const BOOTSTRAP_TTL_MS = 24 * 60 * 60 * 1000;
/** After a failed read, IANA is asked again only after this. */
const BOOTSTRAP_RETRY_MS = 5 * 60 * 1000;
const LOOKUP_BYTES = 128 * 1024;
export const RDAP_LOOKUP_TIMEOUT_MS = 3_000;
const STATUSES_MAX = 20;
const NAMESERVERS_MAX = 20;
const REGISTRAR_CAP = 200;
const STATUS_CAP = 100;
const SOURCE_CAP = 200;

export type RdapErrorCode =
  | "bootstrap_failed"
  | "no_service"
  | "not_found"
  | "rate_limited"
  | "redirect"
  | "status"
  | "too_large"
  | "invalid"
  | PublicFetchError["code"];

export type RdapDomain = {
  registrar: string | null;
  registrarIanaId: number | null;
  /** ISO 8601 in UTC, or null when the registry does not say. */
  registeredAt: string | null;
  expiresAt: string | null;
  changedAt: string | null;
  statuses: string[];
  nameservers: string[];
};

export type RdapLookup =
  | { ok: true; domain: RdapDomain; source: string }
  | { ok: false; error: RdapErrorCode; source: string | null };

type Fetch = typeof publicFetch;

// --- Reading an answer --------------------------------------------------

/**
 * Text a person reads in the console, as the database's
 * `arcade_plain_text` accepts it: controls become spaces, the characters
 * that draw nothing or turn text around go, a lone surrogate (which
 * PostgreSQL's jsonb refuses, failing the whole completion) is replaced,
 * and the rest is trimmed and capped in characters, never mid-pair.
 */
export function factText(value: unknown, limit: number) {
  if (typeof value !== "string") return null;
  const text = value
    .toWellFormed()
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
    .replace(/[؜​-‏‪-‮⁠-⁯﻿]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text ? Array.from(text).slice(0, limit).join("") : null;
}

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** A moment as ISO 8601 in UTC, or null outside 1980 to 2200 or unreadable. */
function moment(value: unknown) {
  if (typeof value !== "string" || value.length > 64) return null;
  const time = Date.parse(value);
  if (
    Number.isNaN(time) ||
    time < Date.UTC(1980, 0, 1) ||
    time > Date.UTC(2200, 0, 1)
  )
    return null;
  return new Date(time).toISOString();
}

const LDH_NAME =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** The `fn` of a jCard (RFC 7095): `["vcard", [[name, params, type, value], ...]]`. */
function formattedName(vcardArray: unknown) {
  for (const property of list(list(vcardArray)[1])) {
    const [name, , , value] = list(property);
    if (typeof name === "string" && name.toLowerCase() === "fn")
      return factText(value, REGISTRAR_CAP);
  }
  return null;
}

function ianaId(publicIds: unknown) {
  for (const entry of list(publicIds)) {
    const id = record(entry);
    if (
      typeof id?.type === "string" &&
      id.type.trim().toLowerCase() === "iana registrar id"
    ) {
      const text = String(id.identifier ?? "").trim();
      if (/^[1-9][0-9]{0,8}$/.test(text)) return Number(text);
    }
  }
  return null;
}

/**
 * What uloggd keeps of an RDAP domain answer, or null when the answer is
 * not a domain object. Only the top-level entity with the `registrar` role is
 * read, and of it only its name and IANA id; the registrant, the contacts and
 * every remark, notice and link are left where they are.
 */
export function parseRdapDomain(value: unknown): RdapDomain | null {
  const answer = record(value);
  if (!answer || answer.objectClassName !== "domain") return null;

  let registrar: string | null = null;
  let registrarIanaId: number | null = null;
  for (const item of list(answer.entities)) {
    const entity = record(item);
    const roles = list(entity?.roles).map((role) =>
      typeof role === "string" ? role.toLowerCase() : "",
    );
    if (!entity || !roles.includes("registrar")) continue;
    registrar = formattedName(entity.vcardArray);
    registrarIanaId = ianaId(entity.publicIds);
    break;
  }

  // The first date of each kind, as a registry lists them.
  const dates = new Map<string, string | null>();
  for (const item of list(answer.events)) {
    const event = record(item);
    const action =
      typeof event?.eventAction === "string"
        ? event.eventAction.trim().toLowerCase()
        : "";
    if (action && !dates.has(action))
      dates.set(action, moment(event?.eventDate));
  }

  const statuses: string[] = [];
  for (const item of list(answer.status)) {
    if (statuses.length === STATUSES_MAX) break;
    const status = factText(item, STATUS_CAP)?.toLowerCase();
    if (status && !statuses.includes(status)) statuses.push(status);
  }

  const nameservers: string[] = [];
  for (const item of list(answer.nameservers)) {
    if (nameservers.length === NAMESERVERS_MAX) break;
    const ldh = record(item)?.ldhName;
    const name =
      typeof ldh === "string"
        ? ldh.trim().toLowerCase().replace(/\.$/, "")
        : "";
    if (
      name.length <= 253 &&
      LDH_NAME.test(name) &&
      !nameservers.includes(name)
    )
      nameservers.push(name);
  }

  return {
    registrar,
    registrarIanaId,
    registeredAt: dates.get("registration") ?? null,
    expiresAt: dates.get("expiration") ?? null,
    changedAt: dates.get("last changed") ?? null,
    statuses,
    nameservers,
  };
}

/**
 * IANA's bootstrap file as a map from a DNS label (a TLD, or more labels
 * should IANA ever list them) to the first https base URL serving it, or
 * null when the file is not one. A base without https, or with a port or
 * credentials, which `publicFetch` would refuse anyway, is skipped.
 */
export function parseRdapBootstrap(value: unknown): Map<string, string> | null {
  const services = record(value)?.services;
  if (!Array.isArray(services)) return null;
  const servers = new Map<string, string>();
  for (const service of services) {
    const [entries, urls] = list(service);
    let base: string | null = null;
    for (const url of list(urls)) {
      if (typeof url !== "string") continue;
      try {
        const parsed = new URL(url);
        if (
          parsed.protocol === "https:" &&
          !parsed.port &&
          !parsed.username &&
          !parsed.password &&
          !parsed.search &&
          !parsed.hash
        ) {
          base = parsed.href;
          break;
        }
      } catch {
        // Not a URL: the next one, if any.
      }
    }
    if (!base) continue;
    for (const entry of list(entries))
      if (typeof entry === "string" && entry.trim())
        servers.set(entry.trim().toLowerCase().replace(/\.$/, ""), base);
  }
  return servers;
}

/** The base URL serving `domain`: the longest bootstrap entry it ends in. */
export function rdapServerFor(servers: Map<string, string>, domain: string) {
  const labels = domain.toLowerCase().split(".");
  for (let start = 0; start < labels.length; start++) {
    const base = servers.get(labels.slice(start).join("."));
    if (base) return base;
  }
  return null;
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString("utf8"));
  } catch {
    return undefined;
  }
}

// --- The client ---------------------------------------------------------

/**
 * An RDAP client with its own bootstrap cache. The module's default one is
 * shared by every check in the process; tests make their own with a fake
 * fetch and clock. The cache is process memory only: each replica reads the
 * file for itself, and losing it costs one request.
 */
export function createRdapClient({
  fetch = publicFetch,
  now = Date.now,
}: { fetch?: Fetch; now?: () => number } = {}) {
  let servers: Map<string, string> | null = null;
  let freshUntil = 0;
  let retryAfter = 0;
  let reading: Promise<Map<string, string> | null> | null = null;

  async function readBootstrap() {
    try {
      const response = await fetch(RDAP_BOOTSTRAP_URL, {
        method: "GET",
        headers: { accept: "application/json" },
        maxBytes: BOOTSTRAP_BYTES,
        timeoutMs: BOOTSTRAP_TIMEOUT_MS,
      });
      const parsed =
        response.status === 200 && !response.truncated
          ? parseRdapBootstrap(parseJson(response.body))
          : null;
      if (parsed?.size) {
        servers = parsed;
        freshUntil = now() + BOOTSTRAP_TTL_MS;
        return parsed;
      }
    } catch {
      // A failed read is answered below, as a bad file is.
    }
    retryAfter = now() + BOOTSTRAP_RETRY_MS;
    return null;
  }

  /**
   * The bootstrap map: the cached one while fresh, else one read shared by
   * every caller waiting for it. A stale map still answers while a new read
   * fails, as a registry rarely moves its server.
   */
  function bootstrap(): Promise<Map<string, string> | null> {
    const time = now();
    if (servers && time < freshUntil) return Promise.resolve(servers);
    if (time < retryAfter) return Promise.resolve(servers);
    reading ??= readBootstrap().finally(() => {
      reading = null;
    });
    return reading.then((read) => read ?? servers);
  }

  /**
   * The registration of `domain` (a registrable domain in A-labels), given
   * up at `deadline` (a `now()` time; 3 s from now when not given). The
   * bootstrap read is not cut short by the deadline: it goes on, so the next
   * lookup has it. Never throws.
   */
  async function lookupDomain(
    domain: string,
    { deadline = now() + RDAP_LOOKUP_TIMEOUT_MS }: { deadline?: number } = {},
  ): Promise<RdapLookup> {
    // Only a name goes into the path: nothing a caller passes can add a
    // segment, a query or another host.
    if (domain.length > 253 || !LDH_NAME.test(domain))
      return { ok: false, error: "invalid_url", source: null };
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<"late">((resolve) => {
      timer = setTimeout(() => resolve("late"), Math.max(0, deadline - now()));
    });
    try {
      const found = await Promise.race([bootstrap(), late]);
      if (found === "late")
        return { ok: false, error: "timeout", source: null };
      if (!found) return { ok: false, error: "bootstrap_failed", source: null };
      const base = rdapServerFor(found, domain);
      if (!base) return { ok: false, error: "no_service", source: null };
      const source = base.slice(0, SOURCE_CAP);
      const timeoutMs = Math.min(RDAP_LOOKUP_TIMEOUT_MS, deadline - now());
      if (timeoutMs <= 0) return { ok: false, error: "timeout", source };
      let response;
      try {
        response = await fetch(
          `${base.endsWith("/") ? base : `${base}/`}domain/${domain}`,
          {
            method: "GET",
            headers: { accept: "application/rdap+json" },
            maxBytes: LOOKUP_BYTES,
            timeoutMs,
          },
        );
      } catch (error) {
        return {
          ok: false,
          error:
            error instanceof PublicFetchError
              ? error.code
              : "connection_failed",
          source,
        };
      }
      const { status } = response;
      if (status === 404) return { ok: false, error: "not_found", source };
      if (status === 429) return { ok: false, error: "rate_limited", source };
      if (status >= 300 && status < 400)
        return { ok: false, error: "redirect", source };
      if (status !== 200) return { ok: false, error: "status", source };
      if (response.truncated) return { ok: false, error: "too_large", source };
      const parsed = parseRdapDomain(parseJson(response.body));
      if (!parsed) return { ok: false, error: "invalid", source };
      return { ok: true, domain: parsed, source };
    } catch {
      return { ok: false, error: "connection_failed", source: null };
    } finally {
      clearTimeout(timer);
    }
  }

  return { lookupDomain, bootstrap };
}

const shared = createRdapClient();

/** The registration of `domain` through the process's shared client. */
export function lookupDomain(domain: string, options?: { deadline?: number }) {
  return shared.lookupDomain(domain, options);
}
