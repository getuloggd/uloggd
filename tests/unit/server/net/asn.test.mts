import assert from "node:assert/strict";
import { test } from "node:test";
import {
  ASN_SOURCE,
  RIPESTAT_SOURCE_APP,
  lookupAddresses,
  parseAsOverview,
  parseNetworkInfo,
} from "@/server/net/asn.ts";
import {
  PublicFetchError,
  type PublicFetchOptions,
  type PublicFetchResult,
} from "@/server/net/public-fetch.ts";

/**
 * The network of an address from RIPEstat. Answers are fixtures in
 * RIPEstat's envelope, the fetch is a fake: nothing here leaves the machine.
 */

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
    address: "193.0.6.139",
    resolved: [],
    tls: null,
    ...extra,
  };
}

const ok = (data: unknown) => ({
  status: "ok",
  status_code: 200,
  server_id: "app111",
  data,
});

type Route = () => PublicFetchResult | Promise<PublicFetchResult>;

/** Answers by data call and resource; records every request. */
function fakeRipestat(
  networkInfo: Record<string, Route>,
  asOverview: Record<string, Route>,
) {
  const calls: { url: URL; options: PublicFetchOptions }[] = [];
  const fetch = async (target: string, options: PublicFetchOptions) => {
    const url = new URL(target);
    calls.push({ url, options });
    const resource = url.searchParams.get("resource") ?? "";
    const route = url.pathname.startsWith("/data/network-info/")
      ? networkInfo[resource]
      : url.pathname.startsWith("/data/as-overview/")
        ? asOverview[resource]
        : undefined;
    if (!route) throw new PublicFetchError("dns_failed");
    return route();
  };
  return { fetch, calls };
}

test("network-info gives the first announcing system and the prefix", () => {
  assert.deepEqual(
    parseNetworkInfo(ok({ asns: ["3333"], prefix: "193.0.0.0/21" })),
    { asn: 3333, prefix: "193.0.0.0/21" },
  );
  assert.deepEqual(
    parseNetworkInfo(
      ok({ asns: ["AS1", 13335, "64512"], prefix: "2606:4700::/32" }),
    ),
    { asn: 13335, prefix: "2606:4700::/32" },
  );
  // Not announced: an answer that knows no system.
  assert.deepEqual(parseNetworkInfo(ok({ asns: [], prefix: "" })), {
    asn: null,
    prefix: null,
  });
  assert.deepEqual(
    parseNetworkInfo(ok({ asns: ["4294967296", "0"], prefix: "1.2.3.0/33" })),
    { asn: null, prefix: null },
  );
  for (const value of [
    null,
    { status: "error", data: { asns: ["3333"] } },
    { status: "ok" },
    "ok",
  ])
    assert.equal(parseNetworkInfo(value), null);
});

test("as-overview gives the holder as plain text, capped", () => {
  assert.deepEqual(
    parseAsOverview(
      ok({
        type: "as",
        resource: "3333",
        holder:
          "RIPE-NCC-AS - Reseaux IP Europeens Network Coordination Centre (RIPE NCC)",
        announced: true,
      }),
    ),
    {
      holder:
        "RIPE-NCC-AS - Reseaux IP Europeens Network Coordination Centre (RIPE NCC)",
    },
  );
  assert.deepEqual(parseAsOverview(ok({ holder: "  ‮Host\u0000Co  " })), {
    holder: "Host Co",
  });
  assert.equal(
    parseAsOverview(ok({ holder: "x".repeat(500) }))?.holder?.length,
    200,
  );
  assert.deepEqual(parseAsOverview(ok({})), { holder: null });
  assert.equal(parseAsOverview({ status: "error" }), null);
});

test("each address is asked once, each system once, naming uloggd as sourceapp", async () => {
  const { fetch, calls } = fakeRipestat(
    {
      "104.16.1.1": () =>
        answer(200, ok({ asns: ["13335"], prefix: "104.16.0.0/13" })),
      "104.16.2.2": () =>
        answer(200, ok({ asns: ["13335"], prefix: "104.16.0.0/13" })),
      "2606:4700::6810:101": () =>
        answer(200, ok({ asns: ["13335"], prefix: "2606:4700::/32" })),
    },
    {
      AS13335: () =>
        answer(200, ok({ holder: "CLOUDFLARENET - Cloudflare, Inc." })),
    },
  );
  const found = await lookupAddresses(
    ["104.16.1.1", "104.16.2.2", "2606:4700::6810:101"],
    { fetch },
  );
  assert.deepEqual(found, [
    {
      address: "104.16.1.1",
      asn: 13335,
      prefix: "104.16.0.0/13",
      holder: "CLOUDFLARENET - Cloudflare, Inc.",
      error: null,
    },
    {
      address: "104.16.2.2",
      asn: 13335,
      prefix: "104.16.0.0/13",
      holder: "CLOUDFLARENET - Cloudflare, Inc.",
      error: null,
    },
    {
      address: "2606:4700::6810:101",
      asn: 13335,
      prefix: "2606:4700::/32",
      holder: "CLOUDFLARENET - Cloudflare, Inc.",
      error: null,
    },
  ]);
  assert.equal(calls.length, 4);
  for (const { url, options } of calls) {
    assert.equal(url.origin, "https://stat.ripe.net");
    assert.match(
      url.pathname,
      /^\/data\/(network-info|as-overview)\/data\.json$/,
    );
    assert.equal(url.searchParams.get("sourceapp"), RIPESTAT_SOURCE_APP);
    assert.equal(options.method, "GET");
    assert.equal(options.maxBytes, 64 * 1024);
    assert.ok(options.timeoutMs > 0 && options.timeoutMs <= 3_000);
  }
  assert.equal(
    calls.filter(({ url }) => url.pathname.includes("as-overview")).length,
    1,
  );
  assert.equal(ASN_SOURCE, "ripestat");
});

test("failures are error codes; a holder that fails keeps the system", async () => {
  const { fetch } = fakeRipestat(
    {
      "1.1.1.1": () =>
        answer(200, ok({ asns: ["13335"], prefix: "1.1.1.0/24" })),
      "8.8.8.8": () => answer(429, ""),
      "9.9.9.9": () => answer(200, ok({ asns: [], prefix: "" })),
      "4.4.4.4": () =>
        answer(302, "", { headers: { location: ["https://x/"] } }),
      "5.5.5.5": () => answer(200, ok({ asns: ["1"] }), { truncated: true }),
      "6.6.6.6": () => answer(200, "<html>"),
      "7.7.7.7": () => answer(503, ""),
      "3.3.3.3": () => {
        throw new PublicFetchError("timeout");
      },
      "2.2.2.2": () => {
        throw new Error("ECONNRESET 2.2.2.2");
      },
    },
    { AS13335: () => answer(500, "") },
  );
  const found = await lookupAddresses(
    [
      "1.1.1.1",
      "8.8.8.8",
      "9.9.9.9",
      "4.4.4.4",
      "5.5.5.5",
      "6.6.6.6",
      "7.7.7.7",
      "3.3.3.3",
      "2.2.2.2",
      "not an address",
    ],
    { fetch },
  );
  assert.deepEqual(
    found.map(({ address, asn, error }) => [address, asn, error]),
    [
      ["1.1.1.1", 13335, "status"],
      ["8.8.8.8", null, "rate_limited"],
      ["9.9.9.9", null, "not_found"],
      ["4.4.4.4", null, "redirect"],
      ["5.5.5.5", null, "too_large"],
      ["6.6.6.6", null, "invalid"],
      ["7.7.7.7", null, "status"],
      ["3.3.3.3", null, "timeout"],
      ["2.2.2.2", null, "connection_failed"],
      ["not an address", null, "invalid_url"],
    ],
  );
  assert.equal(found[0].prefix, "1.1.1.0/24");
  assert.equal(found[0].holder, null);
});

test("nothing is asked once the deadline has passed", async () => {
  const { fetch, calls } = fakeRipestat({}, {});
  const found = await lookupAddresses(["1.1.1.1"], {
    fetch,
    deadline: Date.now() - 1,
  });
  assert.deepEqual(found, [
    {
      address: "1.1.1.1",
      asn: null,
      prefix: null,
      holder: null,
      error: "timeout",
    },
  ]);
  assert.equal(calls.length, 0);
  // Each request gets what is left of the budget, never more than 3 s.
  const { fetch: timed, calls: timedCalls } = fakeRipestat(
    {
      "1.1.1.1": () =>
        answer(200, ok({ asns: ["13335"], prefix: "1.1.1.0/24" })),
    },
    { AS13335: () => answer(200, ok({ holder: "Cloudflare" })) },
  );
  await lookupAddresses(["1.1.1.1"], {
    fetch: timed,
    deadline: Date.now() + 500,
  });
  for (const { options } of timedCalls) assert.ok(options.timeoutMs <= 500);
});
