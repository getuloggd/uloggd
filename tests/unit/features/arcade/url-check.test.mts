import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, beforeEach, test } from "node:test";
import {
  ARCADE_PROOF_PATH,
  arcadeUrlCheckJson,
  evaluateFraming,
  providerOf,
  runArcadeUrlCheck,
} from "@/features/arcade/server/url-check.ts";

/**
 * The check against a local fixture site, through the end-to-end exemption
 * (loopback over http, as the Playwright fixture runs). The gates are what
 * stop a release; each case is a way a site fails one of them.
 */

const APP = "6f1c2a7e-3b4d-4e5f-8a9b-0c1d2e3f4a5b";
const SITE = "http://localhost:3100";

type Answer = {
  status: number;
  headers?: Record<string, string | string[]>;
  body?: string | Buffer;
  /** Close the connection without answering: a fetch that fails. */
  drop?: boolean;
  /** Milliseconds before answering, to choose which script answers first. */
  delay?: number;
};
let routes: Record<string, Answer> = {};
let hits: string[] = [];
let server: http.Server;
let origin = "";
const saved = {
  e2e: process.env.ULOGGD_E2E,
  origins: process.env.ARCADE_E2E_ORIGINS,
};

before(async () => {
  server = http.createServer((request, response) => {
    const path = request.url ?? "/";
    hits.push(path);
    const answer = routes[path] ?? { status: 404, body: "not found" };
    if (answer.drop) {
      request.socket.destroy();
      return;
    }
    const send = () => {
      response.writeHead(answer.status, answer.headers ?? {});
      response.end(answer.body ?? "");
    };
    if (answer.delay) setTimeout(send, answer.delay);
    else send();
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  origin = `http://arcade-fixture.localhost:${(server.address() as AddressInfo).port}`;
  process.env.ULOGGD_E2E = "1";
  process.env.ARCADE_E2E_ORIGINS = origin;
});

after(async () => {
  for (const [name, value] of [
    ["ULOGGD_E2E", saved.e2e],
    ["ARCADE_E2E_ORIGINS", saved.origins],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

const GAME = `<!doctype html><html><head><title>Star Hopper</title>
<script type="module" src="/assets/index.js"></script>
<script src="https://www.googletagmanager.com/gtag/js"></script>
</head><body><canvas></canvas></body></html>`;

beforeEach(() => {
  hits = [];
  routes = {
    [ARCADE_PROOF_PATH]: {
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        apps: ["11111111-1111-4111-8111-111111111111", APP],
      }),
    },
    "/game/": {
      status: 200,
      headers: {
        "content-type": "text/html; charset=UTF-8",
        "content-security-policy": `default-src 'self'; frame-ancestors 'self' ${SITE}`,
      },
      body: GAME,
    },
    "/assets/index.js": {
      status: 200,
      headers: { "content-type": "text/javascript" },
      body: 'console.log("@uloggd/arcade-sdk@0.1.0")',
    },
  };
});

function check(
  overrides: Partial<Parameters<typeof runArcadeUrlCheck>[0]> = {},
  dependencies?: Parameters<typeof runArcadeUrlCheck>[1],
) {
  return runArcadeUrlCheck(
    {
      appId: APP,
      url: `${origin}/game/`,
      dataEventsUrl: `${origin}/uloggd-events`,
      siteOrigin: SITE,
      ...overrides,
    },
    dependencies,
  );
}

test("a site that passes: proof, no redirect, framing and signals", async () => {
  const result = await check({
    declaredOrigins: ["https://www.googletagmanager.com"],
  });
  assert.deepEqual(result.proof, { ok: true, status: 200, error: null });
  assert.deepEqual(result.entry, {
    ok: true,
    status: 200,
    contentType: "text/html; charset=utf-8",
    location: null,
    sha256: createHash("sha256").update(GAME).digest("hex"),
    bytes: Buffer.byteLength(GAME),
  });
  assert.equal(result.framing.ok, true);
  assert.equal(result.framing.xFrameOptions, null);
  assert.equal(result.framing.frameAncestors, `frame-ancestors 'self' ${SITE}`);
  // The whole answer, both loopbacks, not only the one connected to.
  assert.deepEqual(result.network.addresses, ["127.0.0.1", "::1"]);
  assert.deepEqual(result.network.cnameChain, []);
  assert.equal(result.network.tlsIssuer, null);
  assert.equal(result.network.provider, null);
  assert.equal(result.signals.scripts_scanned, 1);
  // The script it fetched, with the hash of what it served.
  const script = 'console.log("@uloggd/arcade-sdk@0.1.0")';
  assert.deepEqual(result.signals.script_hashes, [
    {
      url: `${origin}/assets/index.js`,
      status: 200,
      sha256: createHash("sha256").update(script).digest("hex"),
      bytes: Buffer.byteLength(script),
      truncated: false,
    },
  ]);
  assert.equal(result.signals.sdk_version, "0.1.0");
  assert.deepEqual(result.signals.tracker_origins, [
    "https://www.googletagmanager.com",
  ]);
  assert.deepEqual(result.signals.undeclared_origins, []);
  assert.deepEqual(result.dataEvents, { checked: true, ok: true, error: null });
  assert.equal(result.error, null);
  assert.deepEqual(
    hits.sort(),
    [ARCADE_PROOF_PATH, "/assets/index.js", "/game/"].sort(),
  );
});

test("the proof file must name this app, parse, fit in 4 KiB and answer 200", async () => {
  const proof = (answer: Answer) => {
    routes[ARCADE_PROOF_PATH] = answer;
    return check();
  };
  const cases: [Answer, string][] = [
    [
      { status: 200, body: JSON.stringify({ apps: ["someone-else"] }) },
      "proof_app_missing",
    ],
    [{ status: 200, body: JSON.stringify({ apps: APP }) }, "proof_invalid"],
    [{ status: 200, body: JSON.stringify([APP]) }, "proof_invalid"],
    [{ status: 200, body: "{apps: [" }, "proof_invalid"],
    [{ status: 404, body: "" }, "proof_status"],
    [{ status: 302, headers: { location: "/elsewhere.json" } }, "proof_status"],
    [
      {
        status: 200,
        body: JSON.stringify({ apps: [APP], pad: "x".repeat(5000) }),
      },
      "proof_too_large",
    ],
  ];
  for (const [answer, error] of cases) {
    const result = await proof(answer);
    assert.equal(result.proof.ok, false, error);
    assert.equal(result.proof.error, error);
  }
  // Exactly 4 KiB is allowed, a byte order mark included.
  const body = JSON.stringify({ apps: [APP.toUpperCase()], pad: "" });
  const padded = `${String.fromCharCode(0xfeff)}${body.replace('"pad":""', `"pad":"${"x".repeat(4096 - body.length - 3)}"`)}`;
  assert.equal(Buffer.byteLength(padded), 4096);
  const exact = await proof({ status: 200, body: padded });
  assert.deepEqual(exact.proof, { ok: true, status: 200, error: null });
});

test("a redirect fails the check, records Location and is not followed", async () => {
  routes["/game/"] = {
    status: 302,
    headers: { location: "https://arcade-evil.localhost:3202/phish" },
  };
  const result = await check();
  assert.equal(result.entry.ok, false);
  assert.equal(result.entry.status, 302);
  assert.equal(
    result.entry.location,
    "https://arcade-evil.localhost:3202/phish",
  );
  assert.equal(result.entry.sha256, null);
  assert.equal(result.signals.scripts_scanned, 0);
  assert.deepEqual(result.signals.script_hashes, []);
  assert.ok(!hits.includes("/assets/index.js"));
});

test("a 200 that is not HTML fails the redirect gate", async () => {
  routes["/game/"] = {
    status: 200,
    headers: { "content-type": "application/octet-stream" },
    body: GAME,
  };
  const result = await check();
  assert.equal(result.entry.ok, false);
  assert.equal(result.entry.contentType, "application/octet-stream");
});

test("framing: X-Frame-Options or a frame-ancestors without the site fails", async () => {
  const framed = async (headers: Record<string, string | string[]>) => {
    routes["/game/"] = {
      status: 200,
      headers: { "content-type": "text/html", ...headers },
      body: GAME,
    };
    return (await check()).framing;
  };
  assert.equal((await framed({ "x-frame-options": "SAMEORIGIN" })).ok, false);
  assert.equal(
    (await framed({ "x-frame-options": "ALLOW-FROM http://localhost:3100" }))
      .ok,
    false,
  );
  assert.equal(
    (await framed({ "content-security-policy": "frame-ancestors 'self'" })).ok,
    false,
  );
  assert.equal(
    (await framed({ "content-security-policy": "frame-ancestors 'none'" })).ok,
    false,
  );
  // Every enforced policy must admit the site.
  assert.equal(
    (
      await framed({
        "content-security-policy": [
          `frame-ancestors ${SITE}`,
          "frame-ancestors https://other.example",
        ],
      })
    ).ok,
    false,
  );
  assert.equal((await framed({})).ok, true);
  assert.equal(
    (await framed({ "content-security-policy": "default-src 'self'" })).ok,
    true,
  );
  assert.equal(
    (
      await framed({
        "content-security-policy-report-only": "frame-ancestors 'none'",
      })
    ).ok,
    true,
  );
});

test("frame-ancestors sources against https://uloggd.com", () => {
  const admits = (directive: string) =>
    evaluateFraming(
      { "content-security-policy": [directive] },
      "https://uloggd.com",
      "https://play.studio.io",
    ).ok;
  for (const yes of [
    "frame-ancestors https://uloggd.com",
    "frame-ancestors uloggd.com",
    "frame-ancestors https://uloggd.com/",
    "frame-ancestors https://uloggd.com:443",
    "frame-ancestors http://uloggd.com",
    "frame-ancestors https:",
    // CSP3: an http scheme or host source also matches its https upgrade.
    "frame-ancestors http:",
    "frame-ancestors *",
    "frame-ancestors 'self' https://uloggd.com",
    "FRAME-ANCESTORS HTTPS://ULOGGD.COM",
    "frame-ancestors https://*.uloggd.com https://uloggd.com",
  ])
    assert.equal(admits(yes), true, yes);
  for (const no of [
    "frame-ancestors 'self'",
    "frame-ancestors 'none'",
    "frame-ancestors https://*.uloggd.com",
    "frame-ancestors https://uloggd.com:8443",
    "frame-ancestors https://uloggd.com.evil.io",
    "frame-ancestors https://www.uloggd.com",
    "frame-ancestors ws:",
    "frame-ancestors",
  ])
    assert.equal(admits(no), false, no);
});

test("at most 8 same-origin scripts are fetched", async () => {
  const tags = Array.from(
    { length: 12 },
    (_, index) => `<script src="/s${index}.js"></script>`,
  ).join("");
  routes["/game/"] = {
    status: 200,
    headers: { "content-type": "text/html" },
    body: `<!doctype html>${tags}`,
  };
  for (let index = 0; index < 12; index++)
    routes[`/s${index}.js`] = { status: 200, body: `// script ${index}` };
  const result = await check();
  const fetched = hits.filter((path) => /^\/s\d+\.js$/.test(path));
  assert.equal(fetched.length, 8);
  assert.equal(result.signals.scripts_scanned, 8);
  // Each one hashed, in URL order whichever answered first.
  assert.deepEqual(
    result.signals.script_hashes,
    Array.from({ length: 8 }, (_, index) => ({
      url: `${origin}/s${index}.js`,
      status: 200,
      sha256: createHash("sha256").update(`// script ${index}`).digest("hex"),
      bytes: Buffer.byteLength(`// script ${index}`),
      truncated: false,
    })),
  );
});

test("a script that does not answer 200 is listed without a hash", async () => {
  routes["/game/"] = {
    status: 200,
    headers: { "content-type": "text/html" },
    body: `<!doctype html><script src="/ok.js"></script><script src="/missing.js"></script><script src="/dropped.js"></script><script src="/moved.js"></script>`,
  };
  routes["/ok.js"] = { status: 200, body: "let ok = 1;" };
  routes["/dropped.js"] = { status: 200, drop: true };
  routes["/moved.js"] = {
    status: 301,
    headers: { location: "/ok.js" },
  };
  const result = await check();
  assert.equal(result.entry.ok, true);
  assert.equal(result.error, null);
  assert.equal(result.signals.scripts_scanned, 1);
  assert.deepEqual(result.signals.script_hashes, [
    {
      url: `${origin}/dropped.js`,
      status: null,
      sha256: null,
      bytes: 0,
      truncated: false,
    },
    {
      url: `${origin}/missing.js`,
      status: 404,
      sha256: null,
      bytes: Buffer.byteLength("not found"),
      truncated: false,
    },
    {
      url: `${origin}/moved.js`,
      status: 301,
      sha256: null,
      bytes: 0,
      truncated: false,
    },
    {
      url: `${origin}/ok.js`,
      status: 200,
      sha256: createHash("sha256").update("let ok = 1;").digest("hex"),
      bytes: Buffer.byteLength("let ok = 1;"),
      truncated: false,
    },
  ]);
});

test("a script cut at its allowance is hashed from its start, and one past the total is listed unread", async () => {
  // Six scripts of 1.5 MiB: the first four each read their 1 MiB, which is
  // the 4 MiB total, so the last two are never requested. They are still
  // listed, cut short with no status or hash, so a later check that does
  // read them is not "added" and one that does not is not "removed".
  const big = Buffer.alloc(1.5 * 1024 * 1024, "a");
  const tags = Array.from(
    { length: 6 },
    (_, index) => `<script src="/big${index}.js"></script>`,
  ).join("");
  routes["/game/"] = {
    status: 200,
    headers: { "content-type": "text/html" },
    body: `<!doctype html>${tags}`,
  };
  for (let index = 0; index < 6; index++)
    routes[`/big${index}.js`] = { status: 200, body: big };
  const result = await check();
  const start = big.subarray(0, 1024 * 1024);
  assert.deepEqual(result.signals.script_hashes, [
    ...Array.from({ length: 4 }, (_, index) => ({
      url: `${origin}/big${index}.js`,
      status: 200,
      sha256: createHash("sha256").update(start).digest("hex"),
      bytes: 1024 * 1024,
      truncated: true,
    })),
    ...[4, 5].map((index) => ({
      url: `${origin}/big${index}.js`,
      status: null,
      sha256: null,
      bytes: 0,
      truncated: true,
    })),
  ]);
  assert.equal(
    hits.filter((path) => path.startsWith("/big")).length,
    4,
    JSON.stringify(hits),
  );
});

test("the same site gives the same script hashes whichever script answers first", async () => {
  const KiB = 1024;
  const layouts: { sizes: number[]; fifth: number; cut: boolean }[] = [
    // A bundle cut at its 1 MiB, then small ones: the fifth still gets a
    // whole allowance, even when the bundle answers before the small ones.
    {
      sizes: [1536 * KiB, 10 * KiB, 10 * KiB, 10 * KiB, 600 * KiB],
      fifth: 600 * KiB,
      cut: false,
    },
    // No script reaches 1 MiB, and the fifth is read whole either way.
    {
      sizes: [900 * KiB, 10 * KiB, 10 * KiB, 10 * KiB, 600 * KiB],
      fifth: 600 * KiB,
      cut: false,
    },
    // The first four leave 124 KiB: the fifth is cut there in either order.
    {
      sizes: [1536 * KiB, 1536 * KiB, 1536 * KiB, 900 * KiB, 600 * KiB],
      fifth: 124 * KiB,
      cut: true,
    },
  ];
  routes["/game/"] = {
    status: 200,
    headers: { "content-type": "text/html" },
    body: `<!doctype html>${[0, 1, 2, 3, 4].map((index) => `<script src="/s${index}.js"></script>`).join("")}`,
  };
  for (const { sizes, fifth, cut } of layouts) {
    const lists = [];
    // First the large first script answers last, then first.
    for (const late of [[0], [1, 2, 3]]) {
      sizes.forEach((size, index) => {
        routes[`/s${index}.js`] = {
          status: 200,
          body: Buffer.alloc(size, String.fromCharCode(97 + index)),
          delay: late.includes(index) ? 300 : 0,
        };
      });
      lists.push((await check()).signals.script_hashes ?? []);
    }
    const label = sizes.map((size) => size / KiB).join(", ");
    assert.deepEqual(lists[1], lists[0], label);
    assert.equal(lists[0].length, 5, label);
    const last = lists[0][4];
    assert.equal(last.url, `${origin}/s4.js`, label);
    assert.equal(last.status, 200, label);
    assert.equal(last.bytes, fifth, label);
    assert.equal(last.truncated, cut, label);
    assert.equal(
      last.sha256,
      createHash("sha256").update(Buffer.alloc(fifth, "e")).digest("hex"),
      label,
    );
  }
});

test("a URL the rules refuse is never requested", async () => {
  for (const [url, reason] of [
    [`${origin}/game/?x=1`, "url_invalid"],
    ["https://uloggd.com.evil.io/", "url_denied"],
    ["http://arcade-evil.localhost:3202/", "url_invalid"],
  ] as const) {
    const result = await check({ url });
    assert.equal(result.error, reason, url);
    assert.equal(result.proof.ok, false);
    assert.equal(result.proof.error, reason);
  }
  assert.deepEqual(hits, []);
});

test("addresses outside the public internet stop the check", async () => {
  const privateDns = async () => [{ address: "10.1.2.3", family: 4 }];
  const result = await check(
    {
      url: "https://play.studio.io/game/",
      dataEventsUrl: "https://api.studio.io/events",
    },
    { resolve: privateDns, resolveCname: async () => [] },
  );
  assert.equal(result.error, "address_refused");
  assert.equal(result.proof.error, "address_refused");
  assert.deepEqual(result.dataEvents, {
    checked: true,
    ok: false,
    error: "address_refused",
  });
});

test("the fingerprint keeps every address the name answered with", async () => {
  // A host with several records: whichever one the connection took, the
  // stored set is the same, so two checks differ only when DNS did.
  const records = async () => [
    { address: "127.0.0.1", family: 4 },
    { address: "127.0.0.9", family: 4 },
  ];
  const result = await check({}, { resolve: records });
  assert.equal(result.entry.ok, true);
  assert.deepEqual(result.network.addresses, ["127.0.0.1", "127.0.0.9"]);
});

test("the data events URL: rules and DNS only, never a request", async () => {
  const none = await check({ dataEventsUrl: null });
  assert.deepEqual(none.dataEvents, { checked: false, ok: null, error: null });
  const invalid = await check({ dataEventsUrl: "http://api.studio.io/events" });
  assert.deepEqual(invalid.dataEvents, {
    checked: true,
    ok: false,
    error: "url_invalid",
  });
  const denied = await check({ dataEventsUrl: "https://events.uloggd.com/x" });
  assert.equal(denied.dataEvents.error, "url_denied");
  assert.ok(!hits.includes("/uloggd-events"));
});

test("the provider is the CNAME target's last two labels, else the issuer", () => {
  assert.equal(
    providerOf(
      ["studio.netlify.app", "apex-loadbalancer.netlify.com"],
      "Let's Encrypt",
    ),
    "netlify.com",
  );
  assert.equal(providerOf([], "Let's Encrypt"), "Let's Encrypt");
  assert.equal(providerOf([], null), null);
});

test("the stored jsonb is snake_case with the contract's keys", async () => {
  const json = arcadeUrlCheckJson(await check());
  assert.deepEqual(Object.keys(json).sort(), [
    "data_events",
    "entry",
    "error",
    "framing",
    "network",
    "proof",
    "signals",
  ]);
  assert.deepEqual(Object.keys(json.entry).sort(), [
    "bytes",
    "content_type",
    "location",
    "ok",
    "sha256",
    "status",
  ]);
  assert.deepEqual(Object.keys(json.framing).sort(), [
    "frame_ancestors",
    "ok",
    "x_frame_options",
  ]);
  assert.deepEqual(Object.keys(json.network).sort(), [
    "addresses",
    "cname_chain",
    "facts",
    "hsts",
    "provider",
    "registrable_domain",
    "tls_issuer",
    "tls_spki_sha256",
  ]);
  assert.deepEqual(Object.keys(json.data_events).sort(), [
    "checked",
    "error",
    "ok",
  ]);
});

test("every check records its host's registrable domain; facts only from a gatherer", async () => {
  const result = await check();
  assert.equal(result.network.registrableDomain, "arcade-fixture.localhost");
  assert.equal(result.network.facts, null);
  const json = arcadeUrlCheckJson(result);
  assert.equal(json.network.registrable_domain, "arcade-fixture.localhost");
  assert.equal(json.network.facts, null);
  // A URL the rules refuse names no domain.
  const refused = await check({ url: "https://uloggd.com.evil.io/" });
  assert.equal(refused.network.registrableDomain, null);
  assert.equal(arcadeUrlCheckJson(refused).network.registrable_domain, null);
});

test("network facts start with the check, get its addresses, and never decide it", async () => {
  const FACTS = { domain: null, addresses: [] };
  const seen: { hitsAtStart: number; host: string; addresses: string[] }[] = [];
  const gathered = await check(
    {},
    {
      networkFacts: async ({ host, addresses }) => {
        const hitsAtStart = hits.length;
        seen.push({ hitsAtStart, host, addresses: [...(await addresses)] });
        return { registrableDomain: "arcade-fixture.localhost", facts: FACTS };
      },
    },
  );
  // Called before the first request reached the site.
  assert.deepEqual(seen, [
    {
      hitsAtStart: 0,
      host: "arcade-fixture.localhost",
      addresses: ["127.0.0.1", "::1"],
    },
  ]);
  assert.deepEqual(gathered.network.facts, FACTS);
  assert.deepEqual(arcadeUrlCheckJson(gathered).network.facts, FACTS);

  // A gatherer that fails changes nothing but the facts.
  const plain = await check();
  const failed = await check(
    {},
    {
      networkFacts: async () => {
        throw new Error("lookups exploded");
      },
    },
  );
  assert.equal(failed.network.facts, null);
  for (const result of [gathered, failed])
    for (const key of [
      "proof",
      "entry",
      "framing",
      "signals",
      "dataEvents",
      "error",
    ] as const)
      assert.deepEqual(result[key], plain[key], key);
});
