import { X509Certificate, createHash } from "node:crypto";
import dns from "node:dns";
import http from "node:http";
import https from "node:https";
import net, { type LookupFunction } from "node:net";
import type { PeerCertificate, TLSSocket } from "node:tls";

/**
 * Requests to hosts a stranger chose, made from inside the replicas
 * (docs/architecture/arcade.md 3.3): the Arcade check and data event
 * delivery.
 *
 * A developer controls the DNS of the URL they register, so the name can
 * answer with an address inside the replica's network, or answer one way when
 * checked and another when connected (DNS rebinding). The defence is to make
 * the check and the connection the same act: Node asks `lookup` for the
 * address it is about to connect to, and that lookup refuses the whole answer
 * when any address in it is not public. SNI and `Host` still carry the name,
 * so certificates and virtual hosts work as usual.
 *
 * Nothing is followed and nothing is kept: no redirects, no cookies, no
 * compression, one connection per request, a fixed User-Agent, a deadline
 * over the whole exchange and a cap on what is read.
 *
 * Server code by its imports (node:https cannot reach a browser bundle) and
 * holding no secret, it carries no `server-only` marker, so its tests can
 * import it directly.
 */

export type PublicFetchErrorCode =
  | "invalid_url"
  | "dns_failed"
  | "address_refused"
  | "timeout"
  | "tls_failed"
  | "too_large"
  | "connection_failed";

export class PublicFetchError extends Error {
  readonly code: PublicFetchErrorCode;
  constructor(code: PublicFetchErrorCode) {
    // The code is the whole message: a host, an address or a driver error
    // would end up in a stored check or a log.
    super(code);
    this.name = "PublicFetchError";
    this.code = code;
  }
}

export type ResolvedAddress = { address: string; family: number };
/** Name to every address it has. Injected by tests; the rules still apply. */
export type Resolve = (hostname: string) => Promise<ResolvedAddress[]>;

export type PublicFetchOptions = {
  method: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
  maxBytes: number;
  timeoutMs: number;
  /**
   * Origins exempt from the scheme, port and address rules, honoured only
   * when `ULOGGD_E2E=1`: the end-to-end fixture on loopback. Callers pass
   * `arcadeE2eOrigins(process.env)`.
   */
  e2eOrigins?: readonly string[];
  resolve?: Resolve;
};

export type PublicFetchResult = {
  status: number;
  headers: Record<string, string[]>;
  body: Buffer;
  truncated: boolean;
  /** The address the connection went to. */
  address: string;
  /**
   * Every address the name answered with, as the lookup checked them: with
   * several records, which one was connected to is only connection order.
   */
  resolved: string[];
  tls: { issuer: string; spkiSha256: string; validTo: string } | null;
};

export const PUBLIC_FETCH_USER_AGENT = "uloggd-arcade-check/1";
const MAX_HEADER_BYTES = 16 * 1024;

/**
 * c-ares, not `dns.lookup`. A lookup is getaddrinfo on libuv's four-thread
 * pool and cannot be cancelled, so a developer's name server that never
 * answers would hold a thread (and every fs read, zlib and crypto call
 * queued behind it) for the system resolver's whole timeout, past any
 * deadline here. A Resolver queries on its own sockets, bounded by its own
 * timeout, and follows CNAMEs in the answer. /etc/hosts is not read, which
 * for a stranger's name is no loss.
 */
const addressResolver = new dns.promises.Resolver({ timeout: 2_000, tries: 2 });

const systemResolve: Resolve = async (hostname) => {
  const [v4, v6] = await Promise.allSettled([
    addressResolver.resolve4(hostname),
    addressResolver.resolve6(hostname),
  ]);
  const found: ResolvedAddress[] = [
    ...(v4.status === "fulfilled" ? v4.value : []).map((address) => ({
      address,
      family: 4,
    })),
    ...(v6.status === "fulfilled" ? v6.value : []).map((address) => ({
      address,
      family: 6,
    })),
  ];
  if (!found.length)
    throw v4.status === "rejected" ? v4.reason : new Error("no addresses");
  return found;
};

/**
 * `localhost` names are loopback by definition (RFC 6761), whatever the
 * machine's resolver says: used only for the exempt end-to-end origins.
 */
const loopbackResolve: Resolve = async () => [
  { address: "127.0.0.1", family: 4 },
  { address: "::1", family: 6 },
];

// --- Address rules ------------------------------------------------------

function ipv4Value(address: string): number | null {
  if (!net.isIPv4(address)) return null;
  const parts = address.split(".").map(Number);
  return (
    ((parts[0] << 24) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0
  );
}

/** Loopback, private, link-local, CGNAT, multicast, reserved, unspecified. */
const IPV4_REFUSED: readonly [string, number][] = [
  ["0.0.0.0", 8], // this network, unspecified
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // CGNAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay anycast
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved, broadcast
];
const IPV4_RANGES = IPV4_REFUSED.map(
  ([base, prefix]) => [ipv4Value(base)!, prefix] as const,
);

function isPublicIpv4(value: number) {
  return !IPV4_RANGES.some(
    ([base, prefix]) => value >>> (32 - prefix) === base >>> (32 - prefix),
  );
}

/** The eight 16-bit groups of an IPv6 address, or null. */
function ipv6Groups(address: string): number[] | null {
  if (!net.isIPv6(address) || address.includes("%")) return null;
  let text = address;
  const lastColon = text.lastIndexOf(":");
  const tail = text.slice(lastColon + 1);
  if (tail.includes(".")) {
    const value = ipv4Value(tail);
    if (value === null) return null;
    text = `${text.slice(0, lastColon + 1)}${(value >>> 16).toString(16)}:${(value & 0xffff).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const gap = halves.length === 2 ? 8 - head.length - rest.length : 0;
  if (gap < 0) return null;
  const groups = [...head, ...Array<string>(gap).fill("0"), ...rest].map(
    (group) => Number.parseInt(group, 16),
  );
  if (
    groups.length !== 8 ||
    groups.some((group) => !(group >= 0 && group <= 0xffff))
  )
    return null;
  return groups;
}

/**
 * Whether an address may be connected to. Anything unparseable is not.
 *
 * IPv6 is an allowlist: only global unicast (2000::/3) passes, minus the
 * ranges inside it that embed an IPv4 address or are reserved, so loopback,
 * ULA, link-local, multicast, NAT64 (64:ff9b::/96 and 64:ff9b:1::/48) and the
 * rest of the special space fall outside it by construction. An IPv4-mapped
 * address is judged by the IPv4 address it carries.
 */
export function isPublicAddress(address: string): boolean {
  const v4 = ipv4Value(address);
  if (v4 !== null) return isPublicIpv4(v4);
  const groups = ipv6Groups(address);
  if (!groups) return false;
  const [first, second] = groups;
  if (groups.slice(0, 5).every((group) => group === 0) && groups[5] === 0xffff)
    return isPublicIpv4(((groups[6] << 16) | groups[7]) >>> 0);
  if ((first & 0xe000) !== 0x2000) return false;
  if (first === 0x2001 && second < 0x0200) return false; // Teredo and 2001::/23
  if (first === 0x2001 && second === 0x0db8) return false; // documentation
  if (first === 0x2002) return false; // 6to4
  if (first === 0x3fff && (second & 0xf000) === 0) return false; // documentation
  return true;
}

function isAddressRefusal(error: unknown): error is PublicFetchError {
  return error instanceof PublicFetchError;
}

/**
 * Every address of a name, refused as a whole when any one is not public: an
 * answer that mixes a public address with a private one is a rebinding
 * attempt, not a choice for the client to make.
 */
export async function resolvePublicAddresses(
  hostname: string,
  { resolve = systemResolve, exempt = false } = {},
): Promise<ResolvedAddress[]> {
  let answers: ResolvedAddress[];
  try {
    answers = await resolve(hostname);
  } catch {
    throw new PublicFetchError("dns_failed");
  }
  if (!answers.length) throw new PublicFetchError("dns_failed");
  if (!exempt && answers.some(({ address }) => !isPublicAddress(address)))
    throw new PublicFetchError("address_refused");
  return answers;
}

/**
 * The lookup Node calls on the way to connecting. It answers in both of
 * Node's shapes: one address, or all of them (`all: true`, which
 * `autoSelectFamily` asks for). Either way only checked addresses go out,
 * and `checked` hears the whole answer once it passed.
 */
export function guardedLookup(
  resolve: Resolve,
  exempt: boolean,
  checked?: (answers: ResolvedAddress[]) => void,
): LookupFunction {
  return (hostname, options, callback) => {
    const family =
      options?.family === 4 || options?.family === "IPv4"
        ? 4
        : options?.family === 6 || options?.family === "IPv6"
          ? 6
          : 0;
    resolvePublicAddresses(hostname, { resolve, exempt }).then(
      (answers) => {
        checked?.(answers);
        const wanted = family
          ? answers.filter((answer) => answer.family === family)
          : answers;
        if (!wanted.length)
          return callback(new PublicFetchError("dns_failed"), "", 0);
        if (options?.all) return callback(null, wanted);
        callback(null, wanted[0].address, wanted[0].family);
      },
      (error: PublicFetchError) => callback(error, "", 0),
    );
  };
}

// --- TLS ----------------------------------------------------------------

function firstName(value: string | string[] | undefined) {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/**
 * The leaf certificate's issuer organisation (its common name when it has
 * none), the sha256 of its SubjectPublicKeyInfo, and its expiry. The
 * organisation is what make-live compares as the provider, so an
 * intermediate rotation (R10 to R11) is not a provider change.
 */
export function tlsDetails(
  certificate: Partial<PeerCertificate> | null | undefined,
): PublicFetchResult["tls"] {
  if (!certificate?.raw?.length) return null;
  let spkiSha256 = "";
  try {
    spkiSha256 = createHash("sha256")
      .update(
        new X509Certificate(certificate.raw).publicKey.export({
          type: "spki",
          format: "der",
        }),
      )
      .digest("base64");
  } catch {
    // An unreadable key is recorded as unknown, never as a match.
  }
  const issuer =
    firstName(certificate.issuer?.O) ?? firstName(certificate.issuer?.CN) ?? "";
  const expiry = certificate.valid_to ? new Date(certificate.valid_to) : null;
  return {
    issuer: issuer.slice(0, 300),
    spkiSha256,
    validTo:
      expiry && !Number.isNaN(expiry.getTime())
        ? expiry.toISOString()
        : (certificate.valid_to ?? ""),
  };
}

// --- The request --------------------------------------------------------

const DROPPED_HEADERS = new Set([
  "cookie",
  "host",
  "user-agent",
  "accept-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
  "upgrade",
  "te",
  "proxy-authorization",
  "proxy-connection",
]);

const TLS_ERROR =
  /^(ERR_TLS_|ERR_SSL_|CERT_|UNABLE_TO_|DEPTH_ZERO_|SELF_SIGNED_|HOSTNAME_MISMATCH|ERR_OSSL_|EPROTO$)/;

function classify(error: unknown): PublicFetchError {
  if (error instanceof PublicFetchError) return error;
  const code = (error as NodeJS.ErrnoException | undefined)?.code ?? "";
  if (TLS_ERROR.test(code)) return new PublicFetchError("tls_failed");
  if (code === "HPE_HEADER_OVERFLOW") return new PublicFetchError("too_large");
  if (code === "ENOTFOUND" || code === "EAI_AGAIN" || code === "ENODATA")
    return new PublicFetchError("dns_failed");
  // Node wraps a failed lookup in an aggregate when it tried several
  // addresses; the refusal inside it is the reason.
  const nested = (error as { errors?: unknown[] } | undefined)?.errors;
  if (Array.isArray(nested)) {
    const refusal = nested.find(isAddressRefusal);
    if (refusal) return refusal;
  }
  return new PublicFetchError("connection_failed");
}

function headerMap(raw: string[]) {
  const headers: Record<string, string[]> = {};
  for (let index = 0; index + 1 < raw.length; index += 2) {
    const name = raw[index].toLowerCase();
    (headers[name] ??= []).push(raw[index + 1]);
  }
  return headers;
}

/**
 * One request to a public host. Resolves with whatever status came back,
 * 3xx included (never followed); rejects only with a `PublicFetchError`.
 * The body is cut at `maxBytes` and `truncated` says so.
 */
export function publicFetch(
  target: string,
  options: PublicFetchOptions,
): Promise<PublicFetchResult> {
  let url: URL;
  try {
    url = new URL(target);
  } catch {
    return Promise.reject(new PublicFetchError("invalid_url"));
  }
  const exempt =
    process.env.ULOGGD_E2E === "1" &&
    (options.e2eOrigins ?? []).includes(url.origin);
  const secure = url.protocol === "https:";
  if (
    url.username ||
    url.password ||
    (options.method !== "GET" && options.method !== "POST") ||
    !(options.maxBytes > 0) ||
    !(options.timeoutMs > 0) ||
    (exempt
      ? !secure && url.protocol !== "http:"
      : !secure ||
        url.port !== "" ||
        url.hostname.startsWith("[") ||
        net.isIP(url.hostname) !== 0)
  )
    // An address literal would skip the lookup, and with it every rule.
    return Promise.reject(new PublicFetchError("invalid_url"));

  const headers: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(options.headers ?? {}))
    if (!DROPPED_HEADERS.has(name.toLowerCase()))
      headers[name.toLowerCase()] = value;
  headers["user-agent"] = PUBLIC_FETCH_USER_AGENT;
  headers["accept-encoding"] = "identity";
  headers.connection = "close";
  if (options.body !== undefined)
    headers["content-length"] = Buffer.byteLength(options.body);

  return new Promise<PublicFetchResult>((resolve, reject) => {
    let settled = false;
    let request: http.ClientRequest;
    let resolved: string[] = [];
    const deadline = setTimeout(() => {
      fail(new PublicFetchError("timeout"));
    }, options.timeoutMs);

    function fail(error: unknown) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      request?.destroy();
      reject(classify(error));
    }
    function succeed(result: PublicFetchResult) {
      if (settled) return;
      settled = true;
      clearTimeout(deadline);
      request.destroy();
      resolve(result);
    }

    const requestOptions: https.RequestOptions = {
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port ? Number(url.port) : secure ? 443 : 80,
      path: url.pathname + url.search,
      method: options.method,
      headers,
      agent: false,
      lookup: guardedLookup(
        options.resolve ??
          (exempt &&
          (url.hostname === "localhost" || url.hostname.endsWith(".localhost"))
            ? loopbackResolve
            : systemResolve),
        exempt,
        (answers) => {
          resolved = answers.map(({ address }) => address);
        },
      ),
      maxHeaderSize: MAX_HEADER_BYTES,
      ...(secure
        ? {
            servername: url.hostname,
            rejectUnauthorized: true,
            minVersion: "TLSv1.2" as const,
          }
        : {}),
    };
    try {
      request = (secure ? https : http).request(requestOptions);
    } catch (error) {
      // Invalid header names or values throw before anything is sent.
      clearTimeout(deadline);
      settled = true;
      reject(
        (error as NodeJS.ErrnoException)?.code?.startsWith("ERR_INVALID")
          ? new PublicFetchError("invalid_url")
          : classify(error),
      );
      return;
    }

    request.on("error", fail);
    request.on("response", (response) => {
      const socket = response.socket as TLSSocket | null;
      const address = socket?.remoteAddress ?? "";
      const tls =
        secure && typeof socket?.getPeerCertificate === "function"
          ? tlsDetails(socket.getPeerCertificate(false))
          : null;
      const chunks: Buffer[] = [];
      let size = 0;
      let truncated = false;
      const finish = () =>
        succeed({
          status: response.statusCode ?? 0,
          headers: headerMap(response.rawHeaders),
          body: Buffer.concat(chunks, size),
          truncated,
          address,
          resolved,
          tls,
        });
      response.on("data", (chunk: Buffer) => {
        if (settled) return;
        const room = options.maxBytes - size;
        if (chunk.length > room) {
          if (room > 0) chunks.push(chunk.subarray(0, room));
          size += Math.max(room, 0);
          truncated = true;
          // Stop reading: the rest is never downloaded.
          finish();
          return;
        }
        chunks.push(chunk);
        size += chunk.length;
      });
      response.on("end", finish);
      // A body cut off by the server before its end is not an answer.
      response.on("close", () =>
        fail(new PublicFetchError("connection_failed")),
      );
      response.on("error", fail);
    });
    request.end(options.body);
  });
}

// --- CNAME --------------------------------------------------------------

const cnameResolver = new dns.promises.Resolver({ timeout: 2_000, tries: 2 });

/**
 * The CNAME chain of a host, in order, ending at the last name that has no
 * CNAME of its own. Empty when the host has none. Bounded at 8 hops and
 * stopped on a loop; a failed query ends the chain rather than the check.
 */
export async function resolveCnameChain(
  host: string,
  resolveCname: (name: string) => Promise<string[]> = (name) =>
    cnameResolver.resolveCname(name),
): Promise<string[]> {
  const chain: string[] = [];
  let current = host.toLowerCase();
  for (let hop = 0; hop < 8; hop++) {
    let next: string | undefined;
    try {
      [next] = await resolveCname(current);
    } catch {
      break;
    }
    if (!next) break;
    next = next.toLowerCase().replace(/\.$/, "");
    if (next === host.toLowerCase() || chain.includes(next)) break;
    chain.push(next);
    current = next;
  }
  return chain;
}
