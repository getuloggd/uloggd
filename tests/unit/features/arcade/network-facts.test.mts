import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as tick } from "node:timers/promises";
import {
  NETWORK_FACTS_BUDGET_MS,
  cachedNetworkFactsOf,
  gatherNetworkFacts,
  pickLookupAddresses,
  type AddressFacts,
  type CachedNetworkFacts,
  type DomainFacts,
  type NetworkFactsDependencies,
} from "@/features/arcade/server/network-facts.ts";
import { lookupAddresses as ripestat } from "@/server/net/asn.ts";
import {
  PublicFetchError,
  type PublicFetchOptions,
  type PublicFetchResult,
} from "@/server/net/public-fetch.ts";
import { createRdapClient, type RdapLookup } from "@/server/net/rdap.ts";

/**
 * The network facts a check records: the registrable domain always, the
 * looked-up facts only while staff have lookups on. The database cache, RDAP
 * and RIPEstat are fakes, so nothing here reaches a database or the network.
 * Above all: nothing here can fail a check, and nothing is looked up when it
 * must not be.
 */

const NOW = Date.UTC(2026, 9, 15, 12);
const STAMP = new Date(NOW).toISOString();
const NO_E2E = {};

const DOMAIN_KEYS = [
  "changed_at",
  "error",
  "expires_at",
  "fetched_at",
  "nameservers",
  "registered_at",
  "registrable_domain",
  "registrar",
  "registrar_iana_id",
  "source",
  "statuses",
];
const ADDRESS_KEYS = [
  "address",
  "asn",
  "error",
  "fetched_at",
  "holder",
  "prefix",
  "source",
];

function cachedDomain(
  domain: string,
  overrides: Partial<DomainFacts> = {},
): DomainFacts {
  return {
    registrable_domain: domain,
    registrar: "Old Registrar LLC",
    registrar_iana_id: 9,
    registered_at: "2001-01-01T00:00:00+00:00",
    expires_at: "2030-01-01T00:00:00+00:00",
    changed_at: null,
    statuses: ["active"],
    nameservers: ["ns1.old.example"],
    source: "https://rdap.verisign.com/com/v1/",
    error: null,
    fetched_at: "2026-10-01T00:00:00+00:00",
    ...overrides,
  };
}

function cachedAddress(
  address: string,
  overrides: Partial<AddressFacts> = {},
): AddressFacts {
  return {
    address,
    asn: 64500,
    holder: "Old Networks",
    prefix: null,
    source: "ripestat",
    error: null,
    fetched_at: "2026-10-01T00:00:00+00:00",
    ...overrides,
  };
}

/** The cache as 0131's function answers, from what it holds and what is stale. */
function fakeCache({
  lookups = true,
  domain = null as DomainFacts | null,
  domainStale = true,
  addresses = [] as AddressFacts[],
  staleAddresses = null as string[] | null,
} = {}) {
  const calls: [string | null, string[]][] = [];
  const readCache = async (
    asked: string | null,
    wanted: readonly string[],
  ): Promise<CachedNetworkFacts> => {
    calls.push([asked, [...wanted]]);
    const held = addresses.filter((facts) => wanted.includes(facts.address));
    return {
      lookups,
      domain:
        asked !== null && domain?.registrable_domain === asked ? domain : null,
      addresses: held,
      stale: {
        domain: asked !== null && domainStale,
        addresses: wanted.filter((address) =>
          staleAddresses
            ? staleAddresses.includes(address)
            : !held.some((facts) => facts.address === address),
        ),
      },
    };
  };
  return { readCache, calls };
}

const REGISTRATION: RdapLookup = {
  ok: true,
  source: "https://rdap.verisign.com/com/v1/",
  domain: {
    registrar: "Example Registrar, Inc.",
    registrarIanaId: 376,
    registeredAt: "1995-08-14T04:00:00.000Z",
    expiresAt: "2027-08-13T04:00:00.000Z",
    changedAt: "2026-08-14T07:01:44.000Z",
    statuses: ["client transfer prohibited"],
    nameservers: ["a.iana-servers.net"],
  },
};

function fakeLookups(
  domainAnswer: RdapLookup = REGISTRATION,
  addressAnswer: (address: string) => {
    asn: number | null;
    prefix: string | null;
    holder: string | null;
    error: string | null;
  } = () => ({
    asn: 13335,
    prefix: null,
    holder: "CLOUDFLARENET - Cloudflare, Inc.",
    error: null,
  }),
) {
  const domains: { domain: string; deadline: number }[] = [];
  const addressCalls: { addresses: string[]; deadline: number }[] = [];
  const dependencies: NetworkFactsDependencies = {
    lookupDomain: async (domain, { deadline }) => {
      domains.push({ domain, deadline });
      return domainAnswer;
    },
    lookupAddresses: async (addresses, { deadline }) => {
      addressCalls.push({ addresses: [...addresses], deadline });
      return addresses.map((address) => ({
        address,
        ...addressAnswer(address),
      })) as Awaited<ReturnType<typeof ripestat>>;
    },
    now: () => NOW,
    env: NO_E2E,
  };
  return { dependencies, domains, addressCalls };
}

test("the registrable domain is always given, and nothing is looked up with lookups off", async () => {
  const cache = fakeCache({ lookups: false });
  const lookups = fakeLookups();
  const gathered = await gatherNetworkFacts(
    { host: "Games.Example.CO.UK.", addresses: ["104.16.1.1"] },
    { ...lookups.dependencies, readCache: cache.readCache },
  );
  assert.deepEqual(gathered, {
    registrableDomain: "example.co.uk",
    facts: null,
  });
  assert.deepEqual(cache.calls, [["example.co.uk", []]]);
  assert.equal(lookups.domains.length, 0);
  assert.equal(lookups.addressCalls.length, 0);
});

test("the end-to-end fixture's host is never looked up, nor the cache read", async () => {
  const cache = fakeCache();
  const lookups = fakeLookups();
  const e2e = {
    ULOGGD_E2E: "1",
    ARCADE_E2E_ORIGINS: "http://arcade-fixture.localhost:3201",
  };
  const gathered = await gatherNetworkFacts(
    { host: "arcade-fixture.localhost", addresses: ["127.0.0.1"] },
    { ...lookups.dependencies, readCache: cache.readCache, env: e2e },
  );
  assert.deepEqual(gathered, {
    registrableDomain: "arcade-fixture.localhost",
    facts: null,
  });
  assert.equal(cache.calls.length, 0);
  assert.equal(lookups.domains.length, 0);
  // Without ULOGGD_E2E the same name is an ordinary host.
  await gatherNetworkFacts(
    { host: "arcade-fixture.localhost", addresses: [] },
    {
      ...lookups.dependencies,
      readCache: cache.readCache,
      env: { ARCADE_E2E_ORIGINS: e2e.ARCADE_E2E_ORIGINS },
    },
  );
  assert.equal(cache.calls.length, 1);
});

test("a cache that cannot be read means no facts, no throw, and a log without the host", async (t) => {
  const warned = t.mock.method(console, "warn", () => {});
  const lookups = fakeLookups();
  const gathered = await gatherNetworkFacts(
    { host: "play.secret-studio.com", addresses: ["104.16.1.1"] },
    {
      ...lookups.dependencies,
      readCache: async () => {
        throw new Error("connect ECONNREFUSED 10.0.0.5:5432");
      },
    },
  );
  assert.deepEqual(gathered, {
    registrableDomain: "secret-studio.com",
    facts: null,
  });
  assert.equal(lookups.domains.length, 0);
  assert.equal(warned.mock.callCount(), 1);
  const line = JSON.stringify(warned.mock.calls[0].arguments);
  for (const secret of ["secret-studio", "104.16", "10.0.0.5", "ECONNREFUSED"])
    assert.ok(!line.includes(secret), secret);
});

test("fresh cached facts go back unchanged, and nothing is looked up", async () => {
  const domain = cachedDomain("example.com");
  // The database spells an address its own way; the check's spelling meets
  // it, and the cached entry goes back as the database wrote it.
  const v6 = cachedAddress("2606:4700::6810:101");
  const v4 = cachedAddress("104.16.1.1");
  const asked: string[][] = [];
  const readCache = async (
    wanted: string | null,
    addresses: readonly string[],
  ): Promise<CachedNetworkFacts> => {
    asked.push([...addresses]);
    return {
      lookups: true,
      domain: wanted === "example.com" ? domain : null,
      addresses: addresses.length ? [v4, v6] : [],
      stale: { domain: false, addresses: [] },
    };
  };
  const lookups = fakeLookups();
  const gathered = await gatherNetworkFacts(
    {
      host: "play.example.com",
      addresses: ["104.16.1.1", "2606:4700:0:0:0:0:6810:0101"],
    },
    { ...lookups.dependencies, readCache },
  );
  assert.deepEqual(asked[1], ["104.16.1.1", "2606:4700:0:0:0:0:6810:0101"]);
  assert.deepEqual(gathered.facts, { domain, addresses: [v4, v6] });
  assert.equal(lookups.domains.length, 0);
  assert.equal(lookups.addressCalls.length, 0);
});

test("stale or missing facts are looked up: two addresses of each family at most, public only", async () => {
  const cache = fakeCache();
  const lookups = fakeLookups();
  const gathered = await gatherNetworkFacts(
    {
      host: "play.example.com",
      addresses: [
        "172.67.1.1",
        "10.0.0.1",
        "104.16.2.2",
        "104.16.1.1",
        "::1",
        "2606:4700::3",
        "2606:4700::1",
        "2606:4700::2",
        "104.16.1.1",
      ],
    },
    { ...lookups.dependencies, readCache: cache.readCache },
  );
  const picked = ["104.16.1.1", "104.16.2.2", "2606:4700::1", "2606:4700::2"];
  assert.deepEqual(cache.calls, [
    ["example.com", []],
    [null, picked],
  ]);
  assert.deepEqual(lookups.domains, [
    { domain: "example.com", deadline: NOW + NETWORK_FACTS_BUDGET_MS },
  ]);
  assert.deepEqual(lookups.addressCalls, [
    { addresses: picked, deadline: NOW + NETWORK_FACTS_BUDGET_MS },
  ]);
  assert.deepEqual(gathered.facts?.domain, {
    registrable_domain: "example.com",
    registrar: "Example Registrar, Inc.",
    registrar_iana_id: 376,
    registered_at: "1995-08-14T04:00:00.000Z",
    expires_at: "2027-08-13T04:00:00.000Z",
    changed_at: "2026-08-14T07:01:44.000Z",
    statuses: ["client transfer prohibited"],
    nameservers: ["a.iana-servers.net"],
    source: "https://rdap.verisign.com/com/v1/",
    error: null,
    fetched_at: STAMP,
  });
  assert.deepEqual(
    gathered.facts?.addresses.map((facts) => facts.address),
    picked,
  );
  assert.deepEqual(gathered.facts?.addresses[0], {
    address: "104.16.1.1",
    asn: 13335,
    holder: "CLOUDFLARENET - Cloudflare, Inc.",
    prefix: null,
    source: "ripestat",
    error: null,
    fetched_at: STAMP,
  });
  assert.deepEqual(
    pickLookupAddresses(["8.8.8.8", "192.168.1.1", "fe80::1", "2001:db8::1"]),
    ["8.8.8.8"],
  );
});

test("the facts carry exactly the keys 0131 keeps, and nothing of a registrant", async () => {
  // Even a cache answer with more in it goes back with the keys and no more.
  const cache = fakeCache({
    domain: {
      ...cachedDomain("example.com"),
      registrant: "Jane Registrant",
    } as DomainFacts,
    domainStale: false,
    addresses: [
      {
        ...cachedAddress("104.16.1.1"),
        contact: "noc@example.net",
      } as AddressFacts,
    ],
    staleAddresses: [],
  });
  const lookups = fakeLookups();
  const cached = await gatherNetworkFacts(
    { host: "example.com", addresses: ["104.16.1.1", "2606:4700::1"] },
    {
      ...lookups.dependencies,
      readCache: async (domain, addresses) =>
        cachedNetworkFactsOf(
          JSON.parse(JSON.stringify(await cache.readCache(domain, addresses))),
        ),
    },
  );
  const fresh = await gatherNetworkFacts(
    { host: "example.com", addresses: ["104.16.1.1"] },
    { ...lookups.dependencies, readCache: fakeCache().readCache },
  );
  for (const { facts } of [cached, fresh]) {
    assert.ok(facts);
    assert.deepEqual(Object.keys(facts).sort(), ["addresses", "domain"]);
    assert.deepEqual(Object.keys(facts.domain!).sort(), DOMAIN_KEYS);
    for (const address of facts.addresses)
      assert.deepEqual(Object.keys(address).sort(), ADDRESS_KEYS);
    const text = JSON.stringify(facts);
    assert.ok(!text.includes("Jane"));
    assert.ok(!text.includes("noc@"));
  }
});

test("a failed lookup keeps an older answer that did not fail, else sends its error code", async () => {
  const failing = fakeLookups(
    { ok: false, error: "timeout", source: null },
    () => ({ asn: null, prefix: null, holder: null, error: "rate_limited" }),
  );
  const domain = cachedDomain("example.com");
  const address = cachedAddress("104.16.1.1");
  const stale = fakeCache({
    domain,
    domainStale: true,
    addresses: [address],
    staleAddresses: ["104.16.1.1"],
  });
  const kept = await gatherNetworkFacts(
    { host: "example.com", addresses: ["104.16.1.1", "2606:4700::1"] },
    { ...failing.dependencies, readCache: stale.readCache },
  );
  assert.deepEqual(kept.facts, {
    domain,
    addresses: [
      address,
      {
        address: "2606:4700::1",
        asn: null,
        holder: null,
        prefix: null,
        source: "ripestat",
        error: "rate_limited",
        fetched_at: STAMP,
      },
    ],
  });

  // A cached failure is no answer to keep: the new failure is sent.
  const failedBefore = fakeCache({
    domain: cachedDomain("example.com", {
      registrar: null,
      error: "not_found",
    }),
  });
  const replaced = await gatherNetworkFacts(
    { host: "example.com", addresses: [] },
    { ...failing.dependencies, readCache: failedBefore.readCache },
  );
  assert.deepEqual(replaced.facts, {
    domain: {
      registrable_domain: "example.com",
      registrar: null,
      registrar_iana_id: null,
      registered_at: null,
      expires_at: null,
      changed_at: null,
      statuses: [],
      nameservers: [],
      source: null,
      error: "timeout",
      fetched_at: STAMP,
    },
    addresses: [],
  });

  // A system found without its holder is newer than the cache: sent.
  const partial = fakeLookups(REGISTRATION, () => ({
    asn: 13335,
    prefix: "104.16.0.0/13",
    holder: null,
    error: "timeout",
  }));
  const newer = await gatherNetworkFacts(
    { host: "example.com", addresses: ["104.16.1.1"] },
    { ...partial.dependencies, readCache: stale.readCache },
  );
  assert.equal(newer.facts?.addresses[0].asn, 13335);
  assert.equal(newer.facts?.addresses[0].error, "timeout");
});

test("the registration lookup starts with the check, the address lookups when it knows its addresses", async () => {
  const cache = fakeCache();
  const lookups = fakeLookups();
  let know!: (addresses: string[]) => void;
  const gathering = gatherNetworkFacts(
    {
      host: "play.example.com",
      addresses: new Promise<string[]>((resolve) => (know = resolve)),
    },
    { ...lookups.dependencies, readCache: cache.readCache },
  );
  await tick();
  await tick();
  assert.equal(lookups.domains.length, 1);
  assert.equal(lookups.addressCalls.length, 0);
  know(["104.16.1.1"]);
  const gathered = await gathering;
  assert.equal(lookups.addressCalls.length, 1);
  assert.equal(gathered.facts?.addresses.length, 1);
});

test("a host with no registrable domain asks no registry; its networks still count", async () => {
  const cache = fakeCache();
  const lookups = fakeLookups();
  const gathered = await gatherNetworkFacts(
    { host: "github.io", addresses: ["185.199.108.153"] },
    { ...lookups.dependencies, readCache: cache.readCache },
  );
  assert.equal(gathered.registrableDomain, null);
  assert.equal(gathered.facts?.domain, null);
  assert.equal(lookups.domains.length, 0);
  assert.equal(gathered.facts?.addresses[0].asn, 13335);
  assert.deepEqual(cache.calls[0], [null, []]);
});

test("lookups that never answer end within the budget", async () => {
  // Fakes of the network that never answer: each request fails only when
  // its own timeout runs out, as publicFetch's does.
  const calls: PublicFetchOptions[] = [];
  const silent = (_url: string, options: PublicFetchOptions) => {
    calls.push(options);
    // Unref'd: the bootstrap read outlives the budget by design, and must
    // not hold the test process open for its own 5 s.
    return new Promise<PublicFetchResult>((_, reject) =>
      setTimeout(
        () => reject(new PublicFetchError("timeout")),
        options.timeoutMs,
      ).unref(),
    );
  };
  const rdap = createRdapClient({ fetch: silent });
  const started = Date.now();
  const gathered = await gatherNetworkFacts(
    { host: "play.example.com", addresses: ["104.16.1.1", "2606:4700::1"] },
    {
      readCache: fakeCache().readCache,
      lookupDomain: (domain, options) => rdap.lookupDomain(domain, options),
      lookupAddresses: (addresses, options) =>
        ripestat(addresses, { ...options, fetch: silent }),
      budgetMs: 100,
      env: NO_E2E,
    },
  );
  assert.ok(Date.now() - started < 2_000);
  assert.equal(gathered.facts?.domain?.error, "timeout");
  assert.deepEqual(
    gathered.facts?.addresses.map((facts) => facts.error),
    ["timeout", "timeout"],
  );
  for (const options of calls.slice(1)) assert.ok(options.timeoutMs <= 100);
});

test("the cache's answer is read defensively", () => {
  for (const value of [null, "x", [], { lookups: "yes" }])
    assert.deepEqual(cachedNetworkFactsOf(value), {
      lookups: false,
      domain: null,
      addresses: [],
      stale: { domain: false, addresses: [] },
    });
  assert.deepEqual(
    cachedNetworkFactsOf({
      lookups: true,
      domain: { registrable_domain: "example.com" },
      addresses: [
        { address: "1.1.1.1", fetched_at: "2026-10-01T00:00:00+00:00" },
        4,
      ],
      stale: { domain: true, addresses: ["1.1.1.1", 5] },
    }),
    {
      lookups: true,
      domain: null,
      addresses: [
        {
          address: "1.1.1.1",
          asn: null,
          holder: null,
          prefix: null,
          source: null,
          error: null,
          fetched_at: "2026-10-01T00:00:00+00:00",
        },
      ],
      stale: { domain: true, addresses: ["1.1.1.1"] },
    },
  );
});
