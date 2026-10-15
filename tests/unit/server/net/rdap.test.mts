import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PublicFetchError,
  type PublicFetchOptions,
  type PublicFetchResult,
} from "@/server/net/public-fetch.ts";
import {
  RDAP_BOOTSTRAP_URL,
  createRdapClient,
  factText,
  parseRdapBootstrap,
  parseRdapDomain,
  rdapServerFor,
} from "@/server/net/rdap.ts";

/**
 * Registration facts from RDAP. The answers are fixtures shaped as
 * registries send them, the fetch is a fake: nothing here leaves the
 * machine. What matters most is what is never kept (the registrant and every
 * contact) and that a failure is only ever an error code.
 */

const REGISTRANT = {
  objectClassName: "entity",
  handle: "REG-1",
  roles: ["registrant"],
  vcardArray: [
    "vcard",
    [
      ["version", {}, "text", "4.0"],
      ["fn", {}, "text", "Jane Registrant"],
      ["email", {}, "text", "jane@registrant.example"],
      ["tel", { type: "voice" }, "uri", "tel:+1.5555551234"],
      ["adr", {}, "text", ["", "", "123 Main St", "Springfield", "", "", ""]],
    ],
  ],
};

const DOMAIN = {
  objectClassName: "domain",
  handle: "2336799_DOMAIN_COM-VRSN",
  ldhName: "EXAMPLE.COM",
  links: [{ href: "https://rdap.registrar.example/domain/EXAMPLE.COM" }],
  status: [
    "client delete prohibited",
    "Client Transfer Prohibited",
    "client transfer prohibited",
  ],
  entities: [
    REGISTRANT,
    {
      objectClassName: "entity",
      handle: "376",
      roles: ["registrar"],
      publicIds: [{ type: "IANA Registrar ID", identifier: "376" }],
      vcardArray: [
        "vcard",
        [
          ["version", {}, "text", "4.0"],
          ["fn", {}, "text", "Example Registrar, Inc."],
        ],
      ],
      entities: [
        {
          objectClassName: "entity",
          roles: ["abuse"],
          vcardArray: [
            "vcard",
            [
              ["fn", {}, "text", "Abuse Desk"],
              ["email", {}, "text", "abuse@registrar.example"],
            ],
          ],
        },
      ],
    },
  ],
  events: [
    { eventAction: "registration", eventDate: "1995-08-14T04:00:00Z" },
    { eventAction: "expiration", eventDate: "2027-08-13T04:00:00Z" },
    { eventAction: "last changed", eventDate: "2026-08-14T07:01:44Z" },
    {
      eventAction: "last update of RDAP database",
      eventDate: "2026-10-15T12:00:00Z",
    },
  ],
  nameservers: [
    { objectClassName: "nameserver", ldhName: "A.IANA-SERVERS.NET." },
    { objectClassName: "nameserver", ldhName: "b.iana-servers.net" },
    { objectClassName: "nameserver", ldhName: "not a name" },
  ],
  secureDNS: { delegationSigned: true },
  notices: [{ title: "Terms of Use", description: ["Service subject to..."] }],
};

const BOOTSTRAP = {
  version: "1.0",
  publication: "2026-10-01T00:00:00Z",
  services: [
    [["com", "net"], ["https://rdap.verisign.com/com/v1/"]],
    [["io"], ["http://rdap.nic.io/", "https://rdap.nic.io/"]],
    [["example"], ["https://rdap.example:8443/"]],
    [["co.uk"], ["https://rdap.co-uk.example/rdap"]],
    [["uk"], ["https://rdap.nominet.uk/uk/"]],
  ],
};

function answer(
  status: number,
  body: unknown,
  extra: Partial<PublicFetchResult> = {},
): PublicFetchResult {
  return {
    status,
    headers: {},
    body: Buffer.from(typeof body === "string" ? body : JSON.stringify(body)),
    truncated: false,
    address: "203.0.113.1",
    resolved: [],
    tls: null,
    ...extra,
  };
}

type Call = { url: string; options: PublicFetchOptions };

/** A fetch that answers from `routes` by URL and records every call. */
function fakeFetch(
  routes: Record<string, () => Promise<PublicFetchResult> | PublicFetchResult>,
) {
  const calls: Call[] = [];
  const fetch = async (url: string, options: PublicFetchOptions) => {
    calls.push({ url, options });
    const route = routes[url];
    if (!route) throw new PublicFetchError("dns_failed");
    return route();
  };
  return { fetch, calls };
}

const COM = "https://rdap.verisign.com/com/v1/domain/example.com";

test("an answer keeps the registrar, its IANA id, three dates, statuses and name servers", () => {
  assert.deepEqual(parseRdapDomain(DOMAIN), {
    registrar: "Example Registrar, Inc.",
    registrarIanaId: 376,
    registeredAt: "1995-08-14T04:00:00.000Z",
    expiresAt: "2027-08-13T04:00:00.000Z",
    changedAt: "2026-08-14T07:01:44.000Z",
    statuses: ["client delete prohibited", "client transfer prohibited"],
    nameservers: ["a.iana-servers.net", "b.iana-servers.net"],
  });
});

test("the registrant and every contact are never kept", () => {
  const kept = JSON.stringify(parseRdapDomain(DOMAIN));
  for (const secret of [
    "Jane",
    "registrant",
    "jane@",
    "5555551234",
    "Main St",
    "Springfield",
    "Abuse",
    "abuse@",
    "REG-1",
    "Terms of Use",
    "rdap.registrar.example",
  ])
    assert.ok(!kept.toLowerCase().includes(secret.toLowerCase()), secret);
  // A registrant listed with the registrar's role too is still only read
  // for a name and an id; its other properties stay where they were.
  const shared = parseRdapDomain({
    ...DOMAIN,
    entities: [{ ...REGISTRANT, roles: ["registrant", "registrar"] }],
  });
  assert.equal(shared?.registrar, "Jane Registrant");
  assert.ok(!JSON.stringify(shared).includes("jane@"));
});

test("anything but a domain object is no answer", () => {
  for (const value of [
    null,
    undefined,
    "domain",
    [],
    { objectClassName: "entity" },
    { ldhName: "example.com" },
  ])
    assert.equal(parseRdapDomain(value), null);
  // A domain object with nothing in it is an answer with nothing known.
  assert.deepEqual(parseRdapDomain({ objectClassName: "domain" }), {
    registrar: null,
    registrarIanaId: null,
    registeredAt: null,
    expiresAt: null,
    changedAt: null,
    statuses: [],
    nameservers: [],
  });
});

test("odd values are bounded, cleaned or dropped, never passed on", () => {
  const parsed = parseRdapDomain({
    objectClassName: "domain",
    status: Array.from({ length: 30 }, (_, index) => `status ${index}`),
    nameservers: Array.from({ length: 30 }, (_, index) => ({
      ldhName: `ns${index}.example.net`,
    })),
    entities: [
      {
        roles: ["registrar"],
        publicIds: [{ type: "IANA Registrar ID", identifier: "0" }],
        vcardArray: ["vcard", [["fn", {}, "text", "  Evil‮\u0000Name  "]]],
      },
    ],
    events: [
      { eventAction: "registration", eventDate: "1970-01-01T00:00:00Z" },
      { eventAction: "expiration", eventDate: "tomorrow" },
      { eventAction: "last changed", eventDate: 1234 },
    ],
  });
  assert.equal(parsed?.statuses.length, 20);
  assert.equal(parsed?.nameservers.length, 20);
  assert.equal(parsed?.registrar, "Evil Name");
  assert.equal(parsed?.registrarIanaId, null);
  assert.equal(parsed?.registeredAt, null);
  assert.equal(parsed?.expiresAt, null);
  assert.equal(parsed?.changedAt, null);
});

test("fact text: plain, capped in characters, never a lone surrogate", () => {
  assert.equal(factText("a\u0007b​c\n d", 50), "a bc d");
  assert.equal(factText("   ", 50), null);
  assert.equal(factText(42, 50), null);
  // A pair is never cut in two, and a lone half is replaced: PostgreSQL's
  // jsonb would refuse it and fail the whole completion.
  assert.equal(factText("ab\u{1F600}cd", 3), "ab\u{1F600}");
  assert.equal(factText("x\ud800y", 10), "x�y");
  assert.equal(factText("é".repeat(300), 200)?.length, 200);
});

test("the bootstrap names an https server per TLD, the longest entry winning", () => {
  const servers = parseRdapBootstrap(BOOTSTRAP);
  assert.ok(servers);
  assert.equal(servers.get("com"), "https://rdap.verisign.com/com/v1/");
  assert.equal(servers.get("io"), "https://rdap.nic.io/");
  // A port would be refused by the fetcher anyway: not listed.
  assert.equal(servers.has("example"), false);
  assert.equal(rdapServerFor(servers, "example.com"), servers.get("com"));
  assert.equal(
    rdapServerFor(servers, "games.example.co.uk"),
    "https://rdap.co-uk.example/rdap",
  );
  assert.equal(
    rdapServerFor(servers, "example.uk"),
    "https://rdap.nominet.uk/uk/",
  );
  assert.equal(rdapServerFor(servers, "example.de"), null);
  for (const value of [null, {}, { services: "no" }, []])
    assert.equal(parseRdapBootstrap(value), null);
});

test("a lookup asks the registry over https for RDAP JSON, within its caps", async () => {
  const { fetch, calls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
    [COM]: () => answer(200, DOMAIN),
  });
  const client = createRdapClient({ fetch });
  const found = await client.lookupDomain("example.com");
  assert.equal(found.ok, true);
  assert.equal(found.source, "https://rdap.verisign.com/com/v1/");
  assert.equal(found.ok && found.domain.registrar, "Example Registrar, Inc.");
  assert.deepEqual(
    calls.map(({ url }) => url),
    [RDAP_BOOTSTRAP_URL, COM],
  );
  assert.equal(calls[0].options.maxBytes, 256 * 1024);
  assert.equal(calls[0].options.timeoutMs, 5_000);
  assert.equal(calls[1].options.method, "GET");
  assert.equal(calls[1].options.headers?.accept, "application/rdap+json");
  assert.equal(calls[1].options.maxBytes, 128 * 1024);
  assert.ok(calls[1].options.timeoutMs <= 3_000);
  assert.ok(calls[1].options.timeoutMs > 0);
  // A base listed without its last slash still gets one.
  const { fetch: fetchUk, calls: ukCalls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
  });
  await createRdapClient({ fetch: fetchUk }).lookupDomain("example.co.uk");
  assert.equal(
    ukCalls[1].url,
    "https://rdap.co-uk.example/rdap/domain/example.co.uk",
  );
});

test("the bootstrap is read once a day, one read shared by concurrent lookups", async () => {
  let time = Date.UTC(2026, 9, 15);
  const { fetch, calls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
    [COM]: () => answer(200, DOMAIN),
  });
  const client = createRdapClient({ fetch, now: () => time });
  const reads = () =>
    calls.filter(({ url }) => url === RDAP_BOOTSTRAP_URL).length;
  // Deadlines are on the client's clock.
  const lookup = () =>
    client.lookupDomain("example.com", { deadline: time + 3_000 });
  await Promise.all([lookup(), lookup()]);
  assert.equal(reads(), 1);
  time += 23 * 60 * 60 * 1000;
  await lookup();
  assert.equal(reads(), 1);
  time += 2 * 60 * 60 * 1000;
  await lookup();
  assert.equal(reads(), 2);
});

test("a failed bootstrap read is an error code, retried after five minutes", async () => {
  let time = Date.UTC(2026, 9, 15);
  let bootstrapStatus = 503;
  const { fetch, calls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(bootstrapStatus, BOOTSTRAP),
    [COM]: () => answer(200, DOMAIN),
  });
  const client = createRdapClient({ fetch, now: () => time });
  const deadline = () => ({ deadline: time + 3_000 });
  assert.deepEqual(await client.lookupDomain("example.com", deadline()), {
    ok: false,
    error: "bootstrap_failed",
    source: null,
  });
  bootstrapStatus = 200;
  time += 60_000;
  assert.equal(
    (await client.lookupDomain("example.com", deadline())).ok,
    false,
  );
  assert.equal(calls.length, 1);
  time += 5 * 60_000;
  assert.equal((await client.lookupDomain("example.com", deadline())).ok, true);
  // Once read, a later failed refresh keeps answering with the old map.
  bootstrapStatus = 500;
  time += 25 * 60 * 60 * 1000;
  assert.equal((await client.lookupDomain("example.com", deadline())).ok, true);
});

test("every failure is an error code and nothing else", async () => {
  const cases: [
    string,
    () => PublicFetchResult | Promise<PublicFetchResult>,
  ][] = [
    ["not_found", () => answer(404, { errorCode: 404 })],
    ["rate_limited", () => answer(429, "")],
    [
      "redirect",
      () =>
        answer(301, "", {
          headers: { location: ["https://rdap.registrar.example/x"] },
        }),
    ],
    ["status", () => answer(500, "")],
    ["too_large", () => answer(200, DOMAIN, { truncated: true })],
    ["invalid", () => answer(200, "<html>not json</html>")],
    ["invalid", () => answer(200, { objectClassName: "entity" })],
    [
      "timeout",
      () => {
        throw new PublicFetchError("timeout");
      },
    ],
    [
      "connection_failed",
      () => {
        throw new Error("socket hang up at 203.0.113.1");
      },
    ],
  ];
  for (const [code, route] of cases) {
    const { fetch } = fakeFetch({
      [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
      [COM]: route,
    });
    const found = await createRdapClient({ fetch }).lookupDomain("example.com");
    assert.deepEqual(
      found,
      { ok: false, error: code, source: "https://rdap.verisign.com/com/v1/" },
      code,
    );
  }
  const { fetch, calls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
  });
  const client = createRdapClient({ fetch });
  assert.deepEqual(await client.lookupDomain("example.de"), {
    ok: false,
    error: "no_service",
    source: null,
  });
  // Only a name reaches the path: nothing is asked for anything else.
  for (const bad of ["example.com/../x", "example.com?x=1", "", "EXAMPLE..com"])
    assert.deepEqual(await client.lookupDomain(bad), {
      ok: false,
      error: "invalid_url",
      source: null,
    });
  assert.equal(calls.length, 1);
});

test("a lookup ends at its deadline, even while the bootstrap is still being read", async () => {
  const { fetch } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => new Promise<PublicFetchResult>(() => {}),
  });
  const started = Date.now();
  const found = await createRdapClient({ fetch }).lookupDomain("example.com", {
    deadline: started + 50,
  });
  assert.deepEqual(found, { ok: false, error: "timeout", source: null });
  assert.ok(Date.now() - started < 1_000);
  // And the registry gets only what is left of the budget.
  const { fetch: slow, calls } = fakeFetch({
    [RDAP_BOOTSTRAP_URL]: () => answer(200, BOOTSTRAP),
    [COM]: () => answer(200, DOMAIN),
  });
  await createRdapClient({ fetch: slow }).lookupDomain("example.com", {
    deadline: Date.now() + 400,
  });
  assert.ok(calls[1].options.timeoutMs <= 400);
});
