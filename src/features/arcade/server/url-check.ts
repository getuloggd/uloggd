import { createHash } from "node:crypto";
import type { Signals } from "../contracts";
import { arcadeE2eOrigins, parseArcadeUrl } from "../url-rules";
import {
  SIGNAL_TEXT,
  createSignalCollector,
  emptySignals,
} from "./html-signals";
import type { GatheredNetworkFacts, NetworkFacts } from "./network-facts";
import {
  PublicFetchError,
  publicFetch,
  resolveCnameChain,
  resolvePublicAddresses,
  type PublicFetchResult,
  type Resolve,
} from "@/server/net/public-fetch";
import { registrableDomain } from "@/server/net/registrable-domain";

/**
 * The server-side check of a release's URL (docs/architecture/arcade.md
 * 3.3), run from a replica on Verificar URL, before submission, approval and
 * make-live, daily, and after a report.
 *
 * Three results gate: the proof file (whoever controls the origin root names
 * this app), no redirect (the entry answers 200 with HTML), and framing (the
 * site allows uloggd to frame it). Everything else is recorded for reviewers
 * and for make-live's provider comparison: the network fingerprint and the
 * signals. The URL always comes from the database (a pending check or a
 * claimed re-check); the rules run again here anyway, so a rule tightened
 * after registration applies to the next check.
 *
 * The host's registrable domain is recorded on every check, and with it the
 * network facts the caller's `networkFacts` gathers (network-facts.ts): they
 * start with the check and never decide a gate.
 *
 * It never throws for anything the site does. The routes serialise the
 * result with `arcadeUrlCheckJson` for `private.complete_arcade_url_check`.
 */

export type ArcadeUrlCheckResult = {
  proof: { ok: boolean; status: number | null; error: string | null };
  entry: {
    /** 200 with `text/html`: the "no redirect" gate (see the contract note). */
    ok: boolean;
    status: number | null;
    contentType: string | null;
    location: string | null;
    sha256: string | null;
    bytes: number;
  };
  framing: {
    ok: boolean;
    xFrameOptions: string | null;
    frameAncestors: string | null;
  };
  network: {
    addresses: string[];
    cnameChain: string[];
    tlsIssuer: string | null;
    tlsSpkiSha256: string | null;
    hsts: string | null;
    provider: string | null;
    /** Under the Public Suffix List; null without a valid host or domain. */
    registrableDomain: string | null;
    /** Null when nothing was looked up (see network-facts.ts). */
    facts: NetworkFacts | null;
  };
  signals: Signals;
  dataEvents: { checked: boolean; ok: boolean | null; error: string | null };
  error: string | null;
};

const TIMEOUT_MS = 5_000;
const PROOF_BYTES = 4 * 1024;
const ENTRY_BYTES = 512 * 1024;
const SCRIPT_BYTES = 1024 * 1024;
const SCRIPTS_TOTAL = 4 * 1024 * 1024;
const SCRIPTS_MAX = 8;
const SCRIPT_CONCURRENCY = 4;
/** Recorded header values and URLs are a stranger's text: bounded. */
const TEXT_CAP = 1024;

export const ARCADE_PROOF_PATH = "/.well-known/uloggd-arcade.json";

function cap(value: string | null | undefined, limit = TEXT_CAP) {
  return value == null ? null : value.slice(0, limit);
}

function first(headers: Record<string, string[]>, name: string) {
  return headers[name]?.[0] ?? null;
}

/**
 * Whether one `frame-ancestors` source admits `site` as an ancestor of a
 * document at `self` (CSP3 source matching, without paths, which do not
 * apply to ancestors).
 */
function sourceAdmits(source: string, site: URL, self: URL) {
  const text = source.toLowerCase();
  if (text === "'none'") return false;
  if (text === "'self'") return site.origin === self.origin;
  if (text === "*")
    return site.protocol === "https:" || site.protocol === "http:";
  if (/^[a-z][a-z0-9+.-]*:$/.test(text))
    return (
      text === site.protocol || (text === "http:" && site.protocol === "https:")
    );
  if (text.startsWith("'")) return false;
  let rest = text;
  let scheme: string | null = null;
  const separator = rest.indexOf("://");
  if (separator >= 0) {
    scheme = `${rest.slice(0, separator)}:`;
    rest = rest.slice(separator + 3);
  }
  const slash = rest.indexOf("/");
  if (slash >= 0) rest = rest.slice(0, slash);
  let host = rest;
  let port: string | null = null;
  const colon = rest.lastIndexOf(":");
  if (colon >= 0) {
    host = rest.slice(0, colon);
    port = rest.slice(colon + 1);
  }
  const schemeOk = scheme
    ? scheme === site.protocol ||
      (scheme === "http:" && site.protocol === "https:")
    : site.protocol === self.protocol || site.protocol === "https:";
  const hostOk =
    host === "*" ||
    (host.startsWith("*.")
      ? site.hostname.endsWith(host.slice(1))
      : host === site.hostname);
  const sitePort = site.port || (site.protocol === "https:" ? "443" : "80");
  const portOk =
    port === "*" ||
    (port === null
      ? site.port === ""
      : port === sitePort ||
        (scheme === "http:" &&
          site.protocol === "https:" &&
          port === "80" &&
          sitePort === "443"));
  return schemeOk && hostOk && portOk;
}

/**
 * Framing is allowed when there is no `X-Frame-Options` at all, and every
 * enforced policy's `frame-ancestors` (if it has one) admits the site.
 * Report-only policies do not block, so they are not read.
 */
export function evaluateFraming(
  headers: Record<string, string[]>,
  siteOrigin: string,
  entryOrigin: string,
): ArcadeUrlCheckResult["framing"] {
  const xFrameOptions = headers["x-frame-options"]?.join(", ") ?? null;
  const site = new URL(siteOrigin);
  const self = new URL(entryOrigin);
  const directives: string[] = [];
  let admitted = true;
  for (const header of headers["content-security-policy"] ?? [])
    for (const policy of header.split(",")) {
      const directive = policy
        .split(";")
        .map((part) => part.trim())
        .find((part) => /^frame-ancestors(\s|$)/i.test(part));
      if (!directive) continue;
      directives.push(directive);
      const sources = directive.split(/\s+/).slice(1);
      if (!sources.some((source) => sourceAdmits(source, site, self)))
        admitted = false;
    }
  return {
    ok: xFrameOptions === null && admitted,
    xFrameOptions: cap(xFrameOptions),
    frameAncestors: directives.length ? cap(directives.join("; ")) : null,
  };
}

/**
 * The hosting provider make-live compares with approval: the last two labels
 * of the final CNAME target, or the TLS issuer's organisation when the host
 * has no CNAME.
 */
export function providerOf(
  cnameChain: readonly string[],
  tlsIssuer: string | null,
) {
  const target = cnameChain.at(-1);
  if (target) return target.split(".").filter(Boolean).slice(-2).join(".");
  return tlsIssuer || null;
}

/** The MIME type as served, lowercased with its spacing tidied. */
function contentTypeOf(value: string | null) {
  if (value === null) return null;
  return cap(
    value
      .split(";")
      .map((part) => part.trim().toLowerCase())
      .filter(Boolean)
      .join("; "),
  );
}

function failure(error: unknown) {
  return error instanceof PublicFetchError ? error.code : "connection_failed";
}

type Dependencies = {
  resolve?: Resolve;
  resolveCname?: (name: string) => Promise<string[]>;
  /** `gatherNetworkFacts` from a request; without it nothing is looked up. */
  networkFacts?: (input: {
    host: string;
    addresses: PromiseLike<readonly string[]>;
  }) => Promise<GatheredNetworkFacts>;
};

async function checkProof(
  origin: string,
  appId: string,
  fetchOptions: { e2eOrigins: readonly string[]; resolve?: Resolve },
) {
  try {
    const response = await publicFetch(`${origin}${ARCADE_PROOF_PATH}`, {
      method: "GET",
      headers: { accept: "application/json" },
      maxBytes: PROOF_BYTES,
      timeoutMs: TIMEOUT_MS,
      ...fetchOptions,
    });
    const answer = (error: string | null) => ({
      proof: { ok: error === null, status: response.status, error },
      response,
    });
    if (response.status !== 200) return answer("proof_status");
    // Exactly 4 KiB fits; one byte more is cut, and a cut file is refused.
    if (response.truncated) return answer("proof_too_large");
    let parsed: unknown;
    try {
      // A byte order mark is not JSON, but editors write one.
      const text = response.body.toString("utf8");
      parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
    } catch {
      return answer("proof_invalid");
    }
    const apps = (parsed as { apps?: unknown } | null)?.apps;
    if (!Array.isArray(apps)) return answer("proof_invalid");
    const wanted = appId.toLowerCase();
    return answer(
      apps.some(
        (app) => typeof app === "string" && app.toLowerCase() === wanted,
      )
        ? null
        : "proof_app_missing",
    );
  } catch (error) {
    return {
      proof: { ok: false, status: null, error: failure(error) },
      response: null,
    };
  }
}

async function checkDataEvents(
  url: string | null,
  e2eOrigins: readonly string[],
  resolve: Resolve | undefined,
): Promise<ArcadeUrlCheckResult["dataEvents"]> {
  if (!url) return { checked: false, ok: null, error: null };
  const verdict = parseArcadeUrl(url, "data_events", { e2eOrigins });
  if (!verdict.ok) return { checked: true, ok: false, error: verdict.reason };
  // The E2E fixture is loopback by design; there is nothing to resolve.
  if (e2eOrigins.includes(verdict.origin))
    return { checked: true, ok: true, error: null };
  try {
    await resolvePublicAddresses(new URL(verdict.origin).hostname, {
      resolve,
    });
    return { checked: true, ok: true, error: null };
  } catch (error) {
    return { checked: true, ok: false, error: failure(error) };
  }
}

/** The release's URL, checked once. See the module comment. */
export async function runArcadeUrlCheck(
  input: {
    appId: string;
    url: string;
    dataEventsUrl: string | null;
    siteOrigin: string;
    /** The release's declared third parties, for `undeclared_origins`. */
    declaredOrigins?: readonly string[];
  },
  dependencies: Dependencies = {},
): Promise<ArcadeUrlCheckResult> {
  const e2eOrigins = arcadeE2eOrigins(process.env);
  const result: ArcadeUrlCheckResult = {
    proof: { ok: false, status: null, error: null },
    entry: {
      ok: false,
      status: null,
      contentType: null,
      location: null,
      sha256: null,
      bytes: 0,
    },
    framing: { ok: false, xFrameOptions: null, frameAncestors: null },
    network: {
      addresses: [],
      cnameChain: [],
      tlsIssuer: null,
      tlsSpkiSha256: null,
      hsts: null,
      provider: null,
      registrableDomain: null,
      facts: null,
    },
    signals: emptySignals(),
    dataEvents: { checked: false, ok: null, error: null },
    error: null,
  };

  const dataEvents = checkDataEvents(
    input.dataEventsUrl,
    e2eOrigins,
    dependencies.resolve,
  );
  const entry = parseArcadeUrl(input.url, "entry", { e2eOrigins });
  if (!entry.ok) {
    result.proof.error = entry.reason;
    result.error = entry.reason;
    result.dataEvents = await dataEvents;
    return result;
  }

  const exempt = e2eOrigins.includes(entry.origin);
  const fetchOptions = { e2eOrigins, resolve: dependencies.resolve };
  const addresses = new Set<string>();
  const host = new URL(entry.origin).hostname;
  result.network.registrableDomain = registrableDomain(host);
  // The registration lookup runs alongside the fetches below, and the
  // address lookups once those know the addresses, so the lookups add at
  // most about one budget (network-facts.ts) to a check, never two. Their
  // failure is no facts, never a failed check.
  let addressesKnown: (found: string[]) => void = () => {};
  const facts = dependencies.networkFacts
    ? dependencies
        .networkFacts({
          host,
          addresses: new Promise<string[]>((resolve) => {
            addressesKnown = resolve;
          }),
        })
        .catch(() => null)
    : Promise.resolve(null);
  const [proof, page, cnameChain] = await Promise.all([
    checkProof(entry.origin, input.appId, fetchOptions),
    publicFetch(entry.href, {
      method: "GET",
      headers: { accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1" },
      maxBytes: ENTRY_BYTES,
      timeoutMs: TIMEOUT_MS,
      ...fetchOptions,
    }).catch((error: unknown) => failure(error)),
    exempt
      ? Promise.resolve<string[]>([])
      : resolveCnameChain(host, dependencies.resolveCname),
  ]);
  result.proof = proof.proof;
  if (proof.response) record(addresses, proof.response);
  if (typeof page !== "string") record(addresses, page);
  // The scripts are same-origin: the host's addresses are known now.
  addressesKnown([...addresses]);

  let tls: PublicFetchResult["tls"] = proof.response?.tls ?? null;
  if (typeof page === "string") {
    result.error = page;
  } else {
    tls = page.tls ?? tls;
    const contentType = contentTypeOf(first(page.headers, "content-type"));
    const redirected = page.status >= 300 && page.status < 400;
    result.entry = {
      ok: page.status === 200 && contentType?.split(";")[0] === "text/html",
      status: page.status,
      contentType,
      location: redirected ? cap(first(page.headers, "location")) : null,
      sha256:
        page.status === 200
          ? createHash("sha256").update(page.body).digest("hex")
          : null,
      bytes: page.body.length,
    };
    result.framing = evaluateFraming(
      page.headers,
      input.siteOrigin,
      entry.origin,
    );
    result.network.hsts = cap(first(page.headers, "strict-transport-security"));

    if (result.entry.ok) {
      const collector = createSignalCollector({
        pageUrl: entry.href,
        declaredOrigins: input.declaredOrigins,
      });
      collector.document(page.body.toString("utf8"));
      await scanScripts(
        collector.scriptUrls.slice(0, SCRIPTS_MAX),
        collector,
        fetchOptions,
        addresses,
      );
      result.signals = collector.result();
    }
  }

  result.network.addresses = [...addresses].sort();
  result.network.cnameChain = cnameChain;
  result.network.tlsIssuer = tls?.issuer || null;
  result.network.tlsSpkiSha256 = tls?.spkiSha256 || null;
  result.network.provider = providerOf(cnameChain, result.network.tlsIssuer);
  result.dataEvents = await dataEvents;
  result.network.facts = (await facts)?.facts ?? null;
  return result;
}

/**
 * The network fingerprint's addresses (arcade.md 3.3 item 4): every address
 * the name answered with, not only the one connected to, so two checks of a
 * host with several records do not differ by connection order alone.
 */
function record(addresses: Set<string>, response: PublicFetchResult) {
  for (const address of [...response.resolved, response.address])
    if (address) addresses.add(address);
}

/**
 * Same-origin scripts, a few at a time, within 1 MiB each and 4 MiB in all.
 * A script's allowance is what the scripts before it in the page left, never
 * what happened to answer first, so the same site gives the same list and
 * the same hashes on every check: one whose share depends on earlier scripts
 * still in flight waits for them before it is requested. An earlier script
 * still in flight counts at its whole allowance, the most it can read, so
 * the total holds however the fetches overlap.
 *
 * Every script is listed. One fetched is hashed from the bytes already read:
 * a 200 gets the hash of what it served (of its start when cut at its
 * allowance), anything else null. One the total left nothing for is never
 * requested and is listed as cut short with no status or hash, so the staff
 * diff reads it as unread on that side rather than removed.
 */
async function scanScripts(
  urls: readonly string[],
  collector: Pick<
    ReturnType<typeof createSignalCollector>,
    "script" | "scriptHash"
  >,
  fetchOptions: { e2eOrigins: readonly string[]; resolve?: Resolve },
  addresses: Set<string>,
) {
  // By place in the page: the bytes a script read once it is done, until
  // then the most it may read (its allowance, a whole one before it has it).
  const charged = urls.map(() => SCRIPT_BYTES);
  const done = urls.map(() => false);
  const settled: Promise<void>[] = [];
  let next = 0;

  async function allowanceOf(index: number) {
    for (;;) {
      let left = SCRIPTS_TOTAL;
      const running: Promise<void>[] = [];
      for (let before = 0; before < index; before++) {
        left -= charged[before];
        if (!done[before]) running.push(settled[before]);
      }
      // A whole allowance even if every earlier script still running reads
      // all of its own, or nothing earlier still running: either way the
      // answer can no longer depend on which fetch finishes first.
      if (left >= SCRIPT_BYTES || !running.length)
        return Math.max(0, Math.min(SCRIPT_BYTES, left));
      await Promise.race(running);
    }
  }

  async function scan(index: number) {
    const url = urls[index];
    const allowance = await allowanceOf(index);
    charged[index] = allowance;
    if (allowance === 0) {
      collector.scriptHash({
        url: url.slice(0, SIGNAL_TEXT),
        status: null,
        sha256: null,
        bytes: 0,
        truncated: true,
      });
      return;
    }
    try {
      const response = await publicFetch(url, {
        method: "GET",
        headers: { accept: "*/*" },
        maxBytes: allowance,
        timeoutMs: TIMEOUT_MS,
        ...fetchOptions,
      });
      charged[index] = response.body.length;
      record(addresses, response);
      const ok = response.status === 200;
      collector.scriptHash({
        url: url.slice(0, SIGNAL_TEXT),
        status: response.status,
        sha256: ok
          ? createHash("sha256").update(response.body).digest("hex")
          : null,
        bytes: response.body.length,
        truncated: response.truncated,
      });
      if (ok) collector.script(response.body.toString("utf8"));
    } catch {
      charged[index] = 0;
      collector.scriptHash({
        url: url.slice(0, SIGNAL_TEXT),
        status: null,
        sha256: null,
        bytes: 0,
        truncated: false,
      });
    }
  }

  async function worker() {
    while (next < urls.length) {
      // Claimed in page order, and its promise made before any await, so a
      // later script always finds every earlier one's.
      const index = next++;
      let finish!: () => void;
      settled[index] = new Promise<void>((resolve) => (finish = resolve));
      try {
        await scan(index);
      } finally {
        done[index] = true;
        finish();
      }
    }
  }
  await Promise.all(Array.from({ length: SCRIPT_CONCURRENCY }, worker));
}

/** The result as the snake_case jsonb `complete_arcade_url_check` takes. */
export function arcadeUrlCheckJson(result: ArcadeUrlCheckResult) {
  return {
    proof: result.proof,
    entry: {
      ok: result.entry.ok,
      status: result.entry.status,
      content_type: result.entry.contentType,
      location: result.entry.location,
      sha256: result.entry.sha256,
      bytes: result.entry.bytes,
    },
    framing: {
      ok: result.framing.ok,
      x_frame_options: result.framing.xFrameOptions,
      frame_ancestors: result.framing.frameAncestors,
    },
    network: {
      addresses: result.network.addresses,
      cname_chain: result.network.cnameChain,
      tls_issuer: result.network.tlsIssuer,
      tls_spki_sha256: result.network.tlsSpkiSha256,
      hsts: result.network.hsts,
      provider: result.network.provider,
      // Always sent, null when unknown. `facts` is null when nothing was
      // looked up, which the database reads as unknown, as it would a
      // missing key.
      registrable_domain: result.network.registrableDomain,
      facts: result.network.facts,
    },
    signals: result.signals,
    data_events: result.dataEvents,
    error: result.error,
  };
}
