import net from "node:net";
import { PublicFetchError, publicFetch } from "./public-fetch";
import { factText } from "./rdap";

/**
 * The network an address is in, from RIPEstat's Data API (RIPE NCC), for
 * the Arcade checker's network facts (docs/architecture/arcade.md 3.3):
 * `network-info` gives the announced prefix holding the address and the
 * autonomous systems announcing it, `as-overview` the holder of an
 * autonomous system.
 *
 * RIPEstat asks callers to name themselves with `sourceapp` and to keep their
 * request rate and concurrency modest; one check asks about at most four
 * addresses and the systems they share, each system once.
 *
 * Everything goes through `publicFetch` (https, public addresses, no
 * redirects, a deadline and a cap). A failure is an error code and nothing
 * else. Server code by its imports and holding no secret, so its tests import
 * it directly with a fake fetch.
 */

const RIPESTAT = "https://stat.ripe.net/data";
export const RIPESTAT_SOURCE_APP = "uloggd-arcade";
export const ASN_SOURCE = "ripestat";
const ANSWER_BYTES = 64 * 1024;
export const ASN_LOOKUP_TIMEOUT_MS = 3_000;
const HOLDER_CAP = 200;

export type AsnErrorCode =
  | "not_found"
  | "rate_limited"
  | "redirect"
  | "status"
  | "too_large"
  | "invalid"
  | PublicFetchError["code"];

export type AddressLookup = {
  address: string;
  asn: number | null;
  /** The announced prefix holding the address, in CIDR notation. */
  prefix: string | null;
  holder: string | null;
  /**
   * Null when everything was found. Set when the address is not announced
   * or its lookup failed (`asn` is then null), or when only the holder
   * could not be read (the system and prefix are still given).
   */
  error: AsnErrorCode | null;
};

type Fetch = typeof publicFetch;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** An autonomous system number, 1 to 2^32 - 1, from a string or a number. */
function asnOf(value: unknown) {
  const text = typeof value === "number" ? String(value) : value;
  if (typeof text !== "string" || !/^[1-9][0-9]{0,9}$/.test(text.trim()))
    return null;
  const asn = Number(text.trim());
  return asn <= 4294967295 ? asn : null;
}

/** A prefix as `address/length`, or null. */
function prefixOf(value: unknown) {
  if (typeof value !== "string" || value.length > 64) return null;
  const [address, length, extra] = value.trim().split("/");
  const family = net.isIP(address ?? "");
  if (!family || extra !== undefined || !/^[0-9]{1,3}$/.test(length ?? ""))
    return null;
  return Number(length) <= (family === 4 ? 32 : 128)
    ? `${address.toLowerCase()}/${Number(length)}`
    : null;
}

/** RIPEstat's envelope: `{status: "ok", data: {...}}`, else null. */
function dataOf(value: unknown) {
  const answer = record(value);
  return answer?.status === "ok" ? record(answer.data) : null;
}

/**
 * What `network-info` says of an address: the first autonomous system
 * announcing it (a prefix announced by several is rare, and any one of them
 * is the network the game is on) and the prefix. Null when the answer is not
 * RIPEstat's.
 */
export function parseNetworkInfo(
  value: unknown,
): { asn: number | null; prefix: string | null } | null {
  const data = dataOf(value);
  if (!data) return null;
  const asns = Array.isArray(data.asns) ? data.asns : [];
  let asn: number | null = null;
  for (const item of asns) if ((asn = asnOf(item)) !== null) break;
  return { asn, prefix: prefixOf(data.prefix) };
}

/** What `as-overview` says of a system: its holder, or null. */
export function parseAsOverview(
  value: unknown,
): { holder: string | null } | null {
  const data = dataOf(value);
  if (!data) return null;
  return { holder: factText(data.holder, HOLDER_CAP) };
}

async function ask(
  call: "network-info" | "as-overview",
  resource: string,
  { fetch, timeoutMs }: { fetch: Fetch; timeoutMs: number },
): Promise<{ ok: true; body: unknown } | { ok: false; error: AsnErrorCode }> {
  if (timeoutMs <= 0) return { ok: false, error: "timeout" };
  const query = new URLSearchParams({
    resource,
    sourceapp: RIPESTAT_SOURCE_APP,
  });
  let response;
  try {
    response = await fetch(`${RIPESTAT}/${call}/data.json?${query}`, {
      method: "GET",
      headers: { accept: "application/json" },
      maxBytes: ANSWER_BYTES,
      timeoutMs,
    });
  } catch (error) {
    return {
      ok: false,
      error:
        error instanceof PublicFetchError ? error.code : "connection_failed",
    };
  }
  const { status } = response;
  if (status === 429) return { ok: false, error: "rate_limited" };
  if (status >= 300 && status < 400) return { ok: false, error: "redirect" };
  if (status !== 200) return { ok: false, error: "status" };
  if (response.truncated) return { ok: false, error: "too_large" };
  try {
    return { ok: true, body: JSON.parse(response.body.toString("utf8")) };
  } catch {
    return { ok: false, error: "invalid" };
  }
}

/**
 * The networks of `addresses` (IP addresses, as the check resolved them),
 * given up at `deadline` (a `now()` time; 3 s from now when not given): every
 * request's own timeout ends there. The prefixes are asked for at once, then
 * each autonomous system found once for its holder. One answer per address,
 * in their order. Never throws.
 */
export async function lookupAddresses(
  addresses: readonly string[],
  {
    deadline,
    fetch = publicFetch,
    now = Date.now,
  }: { deadline?: number; fetch?: Fetch; now?: () => number } = {},
): Promise<AddressLookup[]> {
  const end = deadline ?? now() + ASN_LOOKUP_TIMEOUT_MS;
  const remaining = () => Math.min(ASN_LOOKUP_TIMEOUT_MS, end - now());
  try {
    const infos = await Promise.all(
      addresses.map(async (address): Promise<AddressLookup> => {
        const failed = (error: AsnErrorCode): AddressLookup => ({
          address,
          asn: null,
          prefix: null,
          holder: null,
          error,
        });
        if (!net.isIP(address)) return failed("invalid_url");
        const answer = await ask("network-info", address, {
          fetch,
          timeoutMs: remaining(),
        });
        if (!answer.ok) return failed(answer.error);
        const info = parseNetworkInfo(answer.body);
        if (!info) return failed("invalid");
        if (info.asn === null) return failed("not_found");
        return { address, ...info, holder: null, error: null };
      }),
    );

    const systems = [
      ...new Set(
        infos.flatMap((info) => (info.asn === null ? [] : [info.asn])),
      ),
    ];
    const holders = new Map(
      await Promise.all(
        systems.map(async (asn) => {
          const answer = await ask("as-overview", `AS${asn}`, {
            fetch,
            timeoutMs: remaining(),
          });
          const overview = answer.ok ? parseAsOverview(answer.body) : null;
          return [
            asn,
            overview
              ? { holder: overview.holder, error: null }
              : { holder: null, error: answer.ok ? "invalid" : answer.error },
          ] as const;
        }),
      ),
    );

    return infos.map((info) => {
      const holder = info.asn === null ? undefined : holders.get(info.asn);
      return holder
        ? { ...info, holder: holder.holder, error: holder.error }
        : info;
    });
  } catch {
    return addresses.map((address) => ({
      address,
      asn: null,
      prefix: null,
      holder: null,
      error: "connection_failed",
    }));
  }
}
