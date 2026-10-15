import net from "node:net";
import {
  ASN_SOURCE,
  lookupAddresses as ripestatLookup,
  type AddressLookup,
} from "@/server/net/asn";
import { isPublicAddress } from "@/server/net/public-fetch";
import { lookupDomain as rdapLookup, type RdapLookup } from "@/server/net/rdap";
import { registrableDomain } from "@/server/net/registrable-domain";
import { arcadeE2eOrigins } from "../url-rules";

/**
 * What a URL check records of its host's network (docs/architecture/arcade.md
 * 3.3, migration 0131): the registrable domain, always, from the vendored
 * Public Suffix List with no request made; and, only while staff have
 * `network_lookups` on, the facts the checker looked up: the domain's
 * registration (RDAP) and the networks of up to two IPv4 and two IPv6
 * addresses of the host (RIPEstat).
 *
 * The facts are cached in the database, per registrable domain and per
 * address, for every replica (`private.arcade_cached_network_facts`, read on
 * the backend connection): a check sends a fresh cached entry back as it
 * was, and looks up only what is missing or stale, within 3 s. A lookup that
 * fails sends its error code, unless the cache still holds an older answer
 * that did not fail, which is then sent unchanged: knowing a registrar from
 * last week beats knowing nothing, and the cache keeps that answer anyway.
 *
 * Nothing here can fail a check or change its gates: it never throws, and on
 * any trouble the check records no facts (a missing key is unknown, never a
 * guess). It logs no host and no address. The end-to-end fixture's origins
 * are never looked up, as they are loopback by design.
 *
 * No `server-only` marker: the database pool, which carries it, is imported
 * only when the cache is first read, so the tests of this module and of the
 * checker load it with fakes and no database.
 */

/** The longest any phase of the lookups may add to a check. */
export const NETWORK_FACTS_BUDGET_MS = 3_000;
const ADDRESSES_PER_FAMILY = 2;

/** A registration as `complete_arcade_url_check` takes it (0131). */
export type DomainFacts = {
  registrable_domain: string;
  registrar: string | null;
  registrar_iana_id: number | null;
  registered_at: string | null;
  expires_at: string | null;
  changed_at: string | null;
  statuses: string[];
  nameservers: string[];
  source: string | null;
  error: string | null;
  fetched_at: string;
};

/** An address's network as `complete_arcade_url_check` takes it (0131). */
export type AddressFacts = {
  address: string;
  asn: number | null;
  holder: string | null;
  prefix: string | null;
  source: string | null;
  error: string | null;
  fetched_at: string;
};

export type NetworkFacts = {
  domain: DomainFacts | null;
  addresses: AddressFacts[];
};

export type GatheredNetworkFacts = {
  /** Lowercase A-labels, or null for an address, a public suffix or no list. */
  registrableDomain: string | null;
  /** Null when lookups are off, skipped, or the cache could not be read. */
  facts: NetworkFacts | null;
};

/** `private.arcade_cached_network_facts`'s answer. */
export type CachedNetworkFacts = {
  lookups: boolean;
  domain: DomainFacts | null;
  addresses: AddressFacts[];
  stale: { domain: boolean; addresses: string[] };
};

export type NetworkFactsDependencies = {
  readCache?: (
    domain: string | null,
    addresses: readonly string[],
  ) => Promise<CachedNetworkFacts>;
  lookupDomain?: (
    domain: string,
    options: { deadline: number },
  ) => Promise<RdapLookup>;
  lookupAddresses?: (
    addresses: readonly string[],
    options: { deadline: number },
  ) => Promise<AddressLookup[]>;
  now?: () => number;
  budgetMs?: number;
  env?: Readonly<Record<string, string | undefined>>;
};

// --- The cache's answer, as sent back -----------------------------------

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

const text = (value: unknown) => (typeof value === "string" ? value : null);
const count = (value: unknown) =>
  typeof value === "number" && Number.isInteger(value) && value > 0
    ? value
    : null;
const texts = (value: unknown) =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

/** The keys 0131 keeps of a registration, and no other. */
function domainFactsOf(value: unknown): DomainFacts | null {
  const facts = record(value);
  const domain = text(facts?.registrable_domain);
  const fetchedAt = text(facts?.fetched_at);
  if (!facts || !domain || !fetchedAt) return null;
  return {
    registrable_domain: domain,
    registrar: text(facts.registrar),
    registrar_iana_id: count(facts.registrar_iana_id),
    registered_at: text(facts.registered_at),
    expires_at: text(facts.expires_at),
    changed_at: text(facts.changed_at),
    statuses: texts(facts.statuses),
    nameservers: texts(facts.nameservers),
    source: text(facts.source),
    error: text(facts.error),
    fetched_at: fetchedAt,
  };
}

/** The keys 0131 keeps of an address, and no other. */
function addressFactsOf(value: unknown): AddressFacts | null {
  const facts = record(value);
  const address = text(facts?.address);
  const fetchedAt = text(facts?.fetched_at);
  if (!facts || !address || !fetchedAt) return null;
  return {
    address,
    asn: count(facts.asn),
    holder: text(facts.holder),
    prefix: text(facts.prefix),
    source: text(facts.source),
    error: text(facts.error),
    fetched_at: fetchedAt,
  };
}

export function cachedNetworkFactsOf(value: unknown): CachedNetworkFacts {
  const answer = record(value);
  const stale = record(answer?.stale);
  return {
    lookups: answer?.lookups === true,
    domain: domainFactsOf(answer?.domain),
    addresses: (Array.isArray(answer?.addresses) ? answer.addresses : [])
      .map(addressFactsOf)
      .filter((facts): facts is AddressFacts => facts !== null),
    stale: {
      domain: stale?.domain === true,
      addresses: texts(stale?.addresses),
    },
  };
}

async function readCachedFacts(
  domain: string | null,
  addresses: readonly string[],
) {
  const { apiPool } = await import("@/server/db/pool");
  const { rows } = await apiPool().query<{ value: unknown }>(
    "select private.arcade_cached_network_facts($1::text, $2::inet[]) as value",
    [domain, addresses],
  );
  return cachedNetworkFactsOf(rows[0]?.value);
}

// --- Gathering ----------------------------------------------------------

/**
 * One spelling per address, so the check's `2001:DB8::1` meets the
 * database's `2001:db8::1`.
 */
function canonical(address: string) {
  if (!net.isIPv6(address)) return address;
  try {
    return new URL(`http://[${address}]`).hostname.slice(1, -1);
  } catch {
    return address.toLowerCase();
  }
}

/**
 * The addresses whose networks are looked up: public ones only, at most two
 * of each family, chosen in sorted order so the same DNS answer always gives
 * the same choice.
 */
export function pickLookupAddresses(addresses: readonly string[]) {
  const v4: string[] = [];
  const v6: string[] = [];
  for (const address of [...new Set(addresses)].sort()) {
    if (!isPublicAddress(address)) continue;
    const family = net.isIPv4(address) ? v4 : v6;
    if (family.length < ADDRESSES_PER_FAMILY) family.push(address);
  }
  return [...v4, ...v6];
}

let warnedAt = 0;
function warn() {
  // One line a minute at most, and never the host: an outage would
  // otherwise log every check.
  if (Date.now() - warnedAt < 60_000) return;
  warnedAt = Date.now();
  console.warn("[arcade] network facts unavailable; checks record none");
}

/**
 * The check's registrable domain and, while lookups are on, its network
 * facts (see the module comment). `addresses` may be a promise: the
 * registration lookup starts at once, with the check, and the address
 * lookups when the check knows its addresses. Never throws.
 */
export async function gatherNetworkFacts(
  input: {
    host: string;
    addresses: readonly string[] | PromiseLike<readonly string[]>;
  },
  dependencies: NetworkFactsDependencies = {},
): Promise<GatheredNetworkFacts> {
  const {
    readCache = readCachedFacts,
    lookupDomain = rdapLookup,
    lookupAddresses = ripestatLookup,
    now = Date.now,
    budgetMs = NETWORK_FACTS_BUDGET_MS,
    env = process.env,
  } = dependencies;
  const host = input.host.toLowerCase().replace(/\.$/, "");
  let domain: string | null = null;
  try {
    domain = registrableDomain(host);
  } catch {
    // The list answers null for anything it cannot read; a throw is the
    // same answer.
  }
  const unknown = { registrableDomain: domain, facts: null };
  if (arcadeE2eOrigins(env).some((origin) => new URL(origin).hostname === host))
    return unknown;

  let first: CachedNetworkFacts;
  try {
    first = await readCache(domain, []);
  } catch {
    warn();
    return unknown;
  }
  if (!first.lookups) return unknown;

  const stamp = () => new Date(now()).toISOString();

  async function registration(name: string): Promise<DomainFacts | null> {
    const kept =
      first.domain?.registrable_domain === name ? first.domain : null;
    if (!first.stale.domain) return kept;
    const answer = await lookupDomain(name, { deadline: now() + budgetMs });
    if (answer.ok)
      return {
        registrable_domain: name,
        registrar: answer.domain.registrar,
        registrar_iana_id: answer.domain.registrarIanaId,
        registered_at: answer.domain.registeredAt,
        expires_at: answer.domain.expiresAt,
        changed_at: answer.domain.changedAt,
        statuses: answer.domain.statuses,
        nameservers: answer.domain.nameservers,
        source: answer.source,
        error: null,
        fetched_at: stamp(),
      };
    if (kept && kept.error === null) return kept;
    return {
      registrable_domain: name,
      registrar: null,
      registrar_iana_id: null,
      registered_at: null,
      expires_at: null,
      changed_at: null,
      statuses: [],
      nameservers: [],
      source: answer.source,
      error: answer.error,
      fetched_at: stamp(),
    };
  }

  async function networks(): Promise<AddressFacts[]> {
    const picked = pickLookupAddresses(await input.addresses);
    if (!picked.length) return [];
    const cached = await readCache(null, picked);
    const kept = new Map(
      cached.addresses.map((facts) => [canonical(facts.address), facts]),
    );
    const stale = new Set(cached.stale.addresses.map(canonical));
    const wanted = picked.filter(
      (address) =>
        stale.has(canonical(address)) || !kept.has(canonical(address)),
    );
    const answers = new Map(
      (wanted.length
        ? await lookupAddresses(wanted, { deadline: now() + budgetMs })
        : []
      ).map((answer) => [canonical(answer.address), answer]),
    );
    const fetchedAt = stamp();
    return picked.flatMap((address): AddressFacts[] => {
      const before = kept.get(canonical(address));
      const answer = answers.get(canonical(address));
      if (!answer) return before ? [before] : [];
      if (answer.asn === null && before && before.error === null)
        return [before];
      return [
        {
          address,
          asn: answer.asn,
          holder: answer.holder,
          prefix: answer.prefix,
          source: ASN_SOURCE,
          error: answer.error,
          fetched_at: fetchedAt,
        },
      ];
    });
  }

  try {
    const [registered, addressed] = await Promise.all([
      domain === null ? null : registration(domain),
      networks().catch(() => {
        warn();
        return [];
      }),
    ]);
    return {
      registrableDomain: domain,
      facts: { domain: registered, addresses: addressed },
    };
  } catch {
    warn();
    return unknown;
  }
}
