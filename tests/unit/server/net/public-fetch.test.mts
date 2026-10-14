import assert from "node:assert/strict";
import { X509Certificate, createHash } from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import {
  PUBLIC_FETCH_USER_AGENT,
  PublicFetchError,
  guardedLookup,
  isPublicAddress,
  publicFetch,
  resolveCnameChain,
  resolvePublicAddresses,
  tlsDetails,
  type ResolvedAddress,
} from "@/server/net/public-fetch.ts";

/**
 * The fetcher the Arcade check and data events go through. A developer owns
 * the DNS of what they register, so every one of these is a way to make a
 * replica talk to something inside its own network, or to keep it talking.
 * DNS is injected and the servers are local: nothing here leaves the machine.
 */

const REFUSED = [
  // IPv4: unspecified, private, CGNAT, loopback, link-local (metadata),
  // protocol assignments, documentation, relay, benchmarking, multicast,
  // reserved and broadcast.
  "0.0.0.0",
  "0.1.2.3",
  "10.0.0.1",
  "10.255.255.255",
  "100.64.0.1",
  "100.127.255.255",
  "127.0.0.1",
  "127.255.255.254",
  "169.254.169.254",
  "172.16.0.1",
  "172.31.255.255",
  "192.0.0.8",
  "192.0.2.1",
  "192.88.99.1",
  "192.168.1.1",
  "198.18.0.1",
  "198.19.255.255",
  "198.51.100.7",
  "203.0.113.9",
  "224.0.0.1",
  "239.255.255.250",
  "240.0.0.1",
  "255.255.255.255",
  // IPv6: unspecified, loopback, IPv4-mapped and IPv4-compatible forms of
  // refused addresses, NAT64 (both prefixes), 6to4, Teredo, documentation,
  // ULA, link-local (with and without a zone), site-local, multicast,
  // discard, and space outside global unicast.
  "::",
  "::1",
  "::ffff:127.0.0.1",
  "::ffff:10.0.0.1",
  "::ffff:169.254.169.254",
  "::ffff:7f00:1",
  "0:0:0:0:0:ffff:c0a8:101",
  "::127.0.0.1",
  "64:ff9b::808:808",
  "64:ff9b::7f00:1",
  "64:ff9b:1::a00:1",
  "2002:7f00:1::1",
  "2002:808:808::1",
  "2001:0:4136:e378:8000:63bf:3fff:fdd2",
  "2001:2::1",
  "2001:db8::1",
  "3fff::1",
  "fc00::1",
  "fd12:3456:789a::1",
  "fe80::1",
  "fe80::1%eth0",
  "febf::1",
  "fec0::1",
  "ff02::1",
  "100::1",
  "5f00::1",
  "4000::1",
  "",
  "not an address",
  "1.2.3",
  "::ffff:999.1.1.1",
];
const PUBLIC = [
  "8.8.8.8",
  "1.1.1.1",
  "93.184.216.34",
  "100.63.255.255",
  "100.128.0.0",
  "172.15.255.255",
  "172.32.0.0",
  "192.169.0.1",
  "198.17.255.255",
  "198.20.0.0",
  "223.255.255.255",
  "2606:4700:4700::1111",
  "2001:4860:4860::8888",
  "2a00:1450:4001:82a::200e",
  "2400:cb00::1",
  "::ffff:8.8.8.8",
];

test("each private, reserved and IPv4-embedding range is refused", () => {
  for (const address of REFUSED)
    assert.equal(isPublicAddress(address), false, address);
  for (const address of PUBLIC)
    assert.equal(isPublicAddress(address), true, address);
});

const answers =
  (...list: ResolvedAddress[]) =>
  async () =>
    list;
const v4 = (address: string) => ({ address, family: 4 });
const v6 = (address: string) => ({ address, family: 6 });

async function refusedWith(
  promise: Promise<unknown>,
  code: PublicFetchError["code"],
) {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof PublicFetchError, String(error));
    assert.equal(error.code, code);
    return true;
  });
}

test("a name resolving into any refused range is never connected", async () => {
  for (const address of REFUSED.filter(Boolean)) {
    const family = address.includes(":") ? 6 : 4;
    await refusedWith(
      publicFetch("https://game.example.com/", {
        method: "GET",
        maxBytes: 1024,
        timeoutMs: 2_000,
        resolve: answers({ address, family }),
      }),
      "address_refused",
    );
  }
});

test("mixed DNS answers are refused whole, in either order", async () => {
  for (const list of [
    [v4("93.184.216.34"), v4("127.0.0.1")],
    [v4("10.0.0.1"), v4("93.184.216.34")],
    [v6("2606:4700:4700::1111"), v6("::ffff:192.168.0.1")],
    [v4("8.8.8.8"), v6("64:ff9b::808:808")],
  ])
    await refusedWith(
      publicFetch("https://game.example.com/", {
        method: "GET",
        maxBytes: 1024,
        timeoutMs: 2_000,
        resolve: answers(...list),
      }),
      "address_refused",
    );
  await refusedWith(
    resolvePublicAddresses("game.example.com", {
      resolve: answers(v4("93.184.216.34"), v6("fd00::1")),
    }),
    "address_refused",
  );
});

test("DNS failures and empty answers are dns_failed", async () => {
  await refusedWith(
    resolvePublicAddresses("game.example.com", {
      resolve: async () => {
        throw Object.assign(new Error("nope"), { code: "ENOTFOUND" });
      },
    }),
    "dns_failed",
  );
  await refusedWith(
    resolvePublicAddresses("game.example.com", { resolve: answers() }),
    "dns_failed",
  );
});

/**
 * A stranger's name server can leave a query unanswered. Through
 * `dns.lookup` that holds one of libuv's four threads, which fs, zlib and
 * crypto share, for the system resolver's whole timeout; c-ares has its own
 * sockets and its own bound. So the default resolver is c-ares, both
 * families at once, and one family failing is not the name failing.
 */
test("names are resolved with c-ares, never getaddrinfo, both families merged", async (t) => {
  const asked: string[] = [];
  t.mock.method(dns.promises, "lookup", async () => {
    throw new Error("getaddrinfo was used");
  });
  const resolver = dns.promises.Resolver.prototype;
  let v6: () => Promise<string[]> = async () => {
    throw Object.assign(new Error("queryAaaa ENODATA"), { code: "ENODATA" });
  };
  t.mock.method(resolver, "resolve4", async (name: string) => {
    asked.push(`A ${name}`);
    return ["93.184.216.34"];
  });
  t.mock.method(resolver, "resolve6", async (name: string) => {
    asked.push(`AAAA ${name}`);
    return v6();
  });
  assert.deepEqual(await resolvePublicAddresses("game.example.com"), [
    { address: "93.184.216.34", family: 4 },
  ]);
  assert.deepEqual(asked.sort(), [
    "A game.example.com",
    "AAAA game.example.com",
  ]);

  v6 = async () => ["2606:2800:220:1:248:1893:25c8:1946"];
  assert.deepEqual(await resolvePublicAddresses("game.example.com"), [
    { address: "93.184.216.34", family: 4 },
    { address: "2606:2800:220:1:248:1893:25c8:1946", family: 6 },
  ]);
  // The rules still apply to what c-ares found.
  v6 = async () => ["::1"];
  await refusedWith(
    resolvePublicAddresses("game.example.com"),
    "address_refused",
  );

  t.mock.method(resolver, "resolve4", async () => {
    throw Object.assign(new Error("queryA ETIMEOUT"), { code: "ETIMEOUT" });
  });
  v6 = async () => {
    throw Object.assign(new Error("queryAaaa ETIMEOUT"), { code: "ETIMEOUT" });
  };
  await refusedWith(resolvePublicAddresses("game.example.com"), "dns_failed");
});

test("the lookup answers in both shapes Node asks for, all: true included", async () => {
  const lookup = guardedLookup(
    answers(v6("2606:4700:4700::1111"), v4("93.184.216.34")),
    false,
  );
  const call = (options: Parameters<typeof lookup>[1]) =>
    new Promise<unknown[]>((resolve) =>
      lookup("game.example.com", options, (...args) => resolve(args)),
    );
  assert.deepEqual(await call({ all: true }), [
    null,
    [v6("2606:4700:4700::1111"), v4("93.184.216.34")],
  ]);
  assert.deepEqual(await call({ all: true, family: 4 }), [
    null,
    [v4("93.184.216.34")],
  ]);
  assert.deepEqual(await call({}), [null, "2606:4700:4700::1111", 6]);
  assert.deepEqual(await call({ family: 4 }), [null, "93.184.216.34", 4]);

  const refusing = guardedLookup(
    answers(v4("93.184.216.34"), v4("169.254.169.254")),
    false,
  );
  for (const options of [{ all: true }, {}]) {
    const [error, address] = await new Promise<unknown[]>((resolve) =>
      refusing("game.example.com", options, (...args) => resolve(args)),
    );
    assert.ok(error instanceof PublicFetchError);
    assert.equal(error.code, "address_refused");
    assert.equal(address, "");
  }
});

test("URLs that would skip the lookup or the rules are refused up front", async () => {
  for (const url of [
    "https://127.0.0.1/",
    "https://93.184.216.34/",
    "https://[::1]/",
    "https://[2606:4700:4700::1111]/",
    "http://game.example.com/",
    "https://game.example.com:8443/",
    "https://user:pass@game.example.com/",
    "ftp://game.example.com/",
    "not a url",
  ])
    await refusedWith(
      publicFetch(url, {
        method: "GET",
        maxBytes: 1024,
        timeoutMs: 1_000,
        resolve: answers(v4("93.184.216.34")),
      }),
      "invalid_url",
    );
});

// --- Against local servers, through the end-to-end exemption -----------

type Seen = {
  method?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
};
let server: http.Server;
let origin = "";
let redirectedTo = 0;
let lastRequest: Seen = { headers: {}, body: "" };
const previousE2e = process.env.ULOGGD_E2E;

before(async () => {
  server = http.createServer((request, response) => {
    let body = "";
    request.on("data", (chunk) => (body += chunk));
    request.on("end", () => {
      lastRequest = { method: request.method, headers: request.headers, body };
      const path = request.url ?? "/";
      if (path === "/redirect") {
        response.writeHead(302, { location: `${origin}/landed` });
        response.end();
      } else if (path === "/landed") {
        redirectedTo++;
        response.end("landed");
      } else if (path === "/big") {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(Buffer.alloc(1024 * 1024, 97));
      } else if (path === "/exact") {
        response.end(Buffer.alloc(1000, 98));
      } else if (path === "/huge-header") {
        response.writeHead(200, { "x-filler": "f".repeat(20_000) });
        response.end("ok");
      } else if (path === "/silent") {
        // Never answers.
      } else if (path === "/drip") {
        response.writeHead(200, { "content-type": "text/html" });
        const timer = setInterval(() => response.write("a"), 50);
        response.on("close", () => clearInterval(timer));
      } else if (path === "/cut") {
        response.writeHead(200, { "content-length": "100" });
        response.write("partial");
        setTimeout(() => request.socket.destroy(), 20);
      } else {
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "set-cookie": "session=1",
        });
        response.end("<!doctype html><title>ok</title>");
      }
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  origin = `http://fixture.localhost:${(server.address() as AddressInfo).port}`;
  process.env.ULOGGD_E2E = "1";
});

after(async () => {
  if (previousE2e === undefined) delete process.env.ULOGGD_E2E;
  else process.env.ULOGGD_E2E = previousE2e;
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
});

function local(
  path: string,
  extra: Partial<Parameters<typeof publicFetch>[1]> = {},
) {
  return publicFetch(`${origin}${path}`, {
    method: "GET",
    maxBytes: 64 * 1024,
    timeoutMs: 3_000,
    e2eOrigins: [origin],
    resolve: answers(v4("127.0.0.1")),
    ...extra,
  });
}

test("a fetch sends the fixed User-Agent, no cookies, no compression", async () => {
  const result = await local("/", {
    headers: {
      cookie: "stolen=1",
      "User-Agent": "spoofed",
      "accept-encoding": "gzip",
      accept: "text/html",
    },
  });
  assert.equal(result.status, 200);
  assert.equal(result.body.toString(), "<!doctype html><title>ok</title>");
  assert.equal(result.truncated, false);
  assert.equal(result.address, "127.0.0.1");
  assert.deepEqual(result.resolved, ["127.0.0.1"]);
  assert.equal(result.tls, null);
  assert.deepEqual(result.headers["content-type"], [
    "text/html; charset=utf-8",
  ]);
  assert.equal(lastRequest.headers["user-agent"], PUBLIC_FETCH_USER_AGENT);
  assert.equal(lastRequest.headers.cookie, undefined);
  assert.equal(lastRequest.headers["accept-encoding"], "identity");
  assert.equal(lastRequest.headers.accept, "text/html");
  assert.equal(lastRequest.headers.host, new URL(origin).host);
});

test("the result names every checked address, not only the one connected to", async () => {
  const result = await local("/", {
    resolve: answers(v4("127.0.0.1"), v6("::1")),
  });
  assert.equal(result.status, 200);
  assert.equal(result.address, "127.0.0.1");
  assert.deepEqual(result.resolved, ["127.0.0.1", "::1"]);
});

test("a POST carries its body and length", async () => {
  const body = JSON.stringify({ event_token: "x.y.z" });
  const result = await local("/", {
    method: "POST",
    body,
    headers: { "content-type": "application/json" },
  });
  assert.equal(result.status, 200);
  assert.equal(lastRequest.method, "POST");
  assert.equal(lastRequest.body, body);
  assert.equal(lastRequest.headers["content-length"], String(body.length));
});

test("a redirect is returned, never followed", async () => {
  const before = redirectedTo;
  const result = await local("/redirect");
  assert.equal(result.status, 302);
  assert.deepEqual(result.headers.location, [`${origin}/landed`]);
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(redirectedTo, before);
});

test("the body is cut at maxBytes and the rest is not read", async () => {
  const big = await local("/big", { maxBytes: 1000 });
  assert.equal(big.body.length, 1000);
  assert.equal(big.truncated, true);
  const exact = await local("/exact", { maxBytes: 1000 });
  assert.equal(exact.body.length, 1000);
  assert.equal(exact.truncated, false);
});

test("oversized headers are too_large", async () => {
  await refusedWith(local("/huge-header"), "too_large");
});

test("a silent or dripping server is cut off at the deadline", async () => {
  for (const path of ["/silent", "/drip"]) {
    const started = Date.now();
    await refusedWith(local(path, { timeoutMs: 300 }), "timeout");
    assert.ok(Date.now() - started < 2_000, `${path} held the request`);
  }
});

test("a body cut off before its end is connection_failed", async () => {
  await refusedWith(local("/cut"), "connection_failed");
});

test("the exemption needs ULOGGD_E2E=1 and the exact origin", async () => {
  process.env.ULOGGD_E2E = "0";
  try {
    await refusedWith(local("/"), "invalid_url");
  } finally {
    process.env.ULOGGD_E2E = "1";
  }
  await refusedWith(
    local("/", { e2eOrigins: ["http://fixture.localhost:1"] }),
    "invalid_url",
  );
  await refusedWith(local("/", { e2eOrigins: [] }), "invalid_url");
});

test("a closed port is connection_failed", async () => {
  const closed = http.createServer();
  await new Promise<void>((resolve) =>
    closed.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (closed.address() as AddressInfo).port;
  await new Promise((resolve) => closed.close(resolve));
  const gone = `http://gone.localhost:${port}`;
  await refusedWith(
    publicFetch(`${gone}/`, {
      method: "GET",
      maxBytes: 1024,
      timeoutMs: 2_000,
      e2eOrigins: [gone],
      resolve: answers(v4("127.0.0.1")),
    }),
    "connection_failed",
  );
});

// --- TLS and CNAME ------------------------------------------------------

// A throwaway self-signed certificate (its key was discarded at creation).
const CERTIFICATE = `-----BEGIN CERTIFICATE-----
MIIBpTCCAUugAwIBAgIULCia/y0ccHAduMYMGaXEV+OGF0kwCgYIKoZIzj0EAwIw
JzEYMBYGA1UECgwPRXhhbXBsZSBUZXN0IENBMQswCQYDVQQDDAJUMTAgFw0yNjEw
MTMwMjQ0NTNaGA8yMTI2MDkxOTAyNDQ1M1owJzEYMBYGA1UECgwPRXhhbXBsZSBU
ZXN0IENBMQswCQYDVQQDDAJUMTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABGf8
+sncALczSEMlA0+Jshj+q9tYqTuUAJFo+T7pVjxZYoAwq6Xh9t1ABeh28k4bP/v8
BGwUN4dRTRuVcdCl3F+jUzBRMB0GA1UdDgQWBBR72EFlaw4M+yRfxVsM6WZEB1W+
xDAfBgNVHSMEGDAWgBR72EFlaw4M+yRfxVsM6WZEB1W+xDAPBgNVHRMBAf8EBTAD
AQH/MAoGCCqGSM49BAMCA0gAMEUCIQDnfwvXLSmNMLbyEHW2fXtmWiUEiQZvnox2
CGVZWCZc1QIgeWkCFZUcS8CFPmNJrNmb96aCntUmYlJOzxbj2tnCkCU=
-----END CERTIFICATE-----`;

test("TLS details: issuer organisation, SPKI sha256 and expiry", () => {
  const certificate = new X509Certificate(CERTIFICATE);
  const spki = createHash("sha256")
    .update(certificate.publicKey.export({ type: "spki", format: "der" }))
    .digest("base64");
  const details = tlsDetails({
    raw: certificate.raw,
    issuer: { O: "Example Test CA", CN: "T1" } as never,
    valid_to: certificate.validTo,
  });
  assert.deepEqual(details, {
    issuer: "Example Test CA",
    spkiSha256: spki,
    validTo: new Date(certificate.validTo).toISOString(),
  });
  // No organisation: the common name stands in.
  assert.equal(
    tlsDetails({
      raw: certificate.raw,
      issuer: { CN: "R11" } as never,
      valid_to: certificate.validTo,
    })?.issuer,
    "R11",
  );
  assert.equal(tlsDetails(null), null);
  assert.equal(tlsDetails({}), null);
});

test("the CNAME chain is followed in order, bounded and loop-safe", async () => {
  const records: Record<string, string> = {
    "play.studio.io": "studio-play.netlify.app.",
    "studio-play.netlify.app": "apex-loadbalancer.netlify.com",
    "loop-a.example.com": "loop-b.example.com",
    "loop-b.example.com": "loop-a.example.com",
  };
  const resolver = async (name: string) => {
    if (records[name]) return [records[name]];
    throw Object.assign(new Error("no data"), { code: "ENODATA" });
  };
  assert.deepEqual(await resolveCnameChain("play.studio.io", resolver), [
    "studio-play.netlify.app",
    "apex-loadbalancer.netlify.com",
  ]);
  assert.deepEqual(await resolveCnameChain("apex.studio.io", resolver), []);
  assert.deepEqual(await resolveCnameChain("loop-a.example.com", resolver), [
    "loop-b.example.com",
  ]);
  let hops = 0;
  const endless = async (name: string) => {
    hops++;
    return [`x${name}`];
  };
  assert.equal((await resolveCnameChain("a.example.com", endless)).length, 8);
  assert.equal(hops, 8);
});
