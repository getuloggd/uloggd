/**
 * A game's websites as the catalogue keeps them: one row per address, in the
 * shape `catalog.game_websites` stores and the Arcade's official-site checks
 * read.
 *
 * Pure: no IGDB transport, no database, no environment. It reads a fresh IGDB
 * answer or a stored document of any field policy, and it is the one place
 * that decides when two links are the same website, so the repository that
 * tracks them and the readers that show them cannot disagree about it.
 *
 * IGDB's links are typed in by people. Anything that is not a plain web
 * address on a DNS name is dropped rather than stored: other schemes,
 * credentials in the authority, IP addresses, hosts no domain could be.
 */

/** The `website_types` id of "Official Website". */
export const IGDB_OFFICIAL_WEBSITE_TYPE = 1;

/** Longest address kept, in bytes, as the column allows. */
export const MAX_WEBSITE_URL_BYTES = 2048;

/** More links than this is a data entry problem; the oldest entries are kept. */
export const MAX_WEBSITES_PER_GAME = 50;

export type WebsiteRow = {
  /** The WHATWG serialisation, host without its root dot. Unique per game. */
  url: string;
  /** Lowercase ASCII (an IDN as punycode), without the root dot. */
  host: string;
  igdbWebsiteId: number | null;
  /** A `website_types` id; null in documents from before field policy 4. */
  type: number | null;
  trusted: boolean | null;
};

const MAX_HOST = 253;
// One DNS label as the column's check allows it (`[a-z0-9_.-]`): no empty
// label, so `.`, `..` and `a..b`, which the URL parser lets through, fail.
const LABEL = /^[a-z0-9_-]{1,63}$/;
// The URL parser writes every IPv4 spelling (`0x7f.1`, `2130706433`) as four
// decimals, so this one shape covers them all.
const IPV4 = /^\d+\.\d+\.\d+\.\d+$/;
const encoder = new TextEncoder();

function address(raw: unknown): { url: string; host: string } | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  // `example.com.` is the same host as `example.com`; without the root dot
  // both spellings are one row.
  const host = parsed.hostname.replace(/\.$/, "").toLowerCase();
  if (!host || host.length > MAX_HOST) return null;
  if (host.startsWith("[") || IPV4.test(host)) return null;
  if (!host.split(".").every((label) => LABEL.test(label))) return null;
  if (host !== parsed.hostname) parsed.hostname = host;
  const url = parsed.href;
  // Measured after serialisation: percent-encoding can triple a path.
  if (encoder.encode(url).length > MAX_WEBSITE_URL_BYTES) return null;
  return { url, host };
}

// The website id goes to a bigint column, which holds every safe integer.
const positiveId = (value: unknown) =>
  Number.isSafeInteger(value) && (value as number) > 0
    ? (value as number)
    : null;

// The type goes to an integer column. A larger value would fail the insert,
// and with it the transaction writing the whole batch of games, again on
// every retry; an unknown type costs only that link's type.
const MAX_TYPE_ID = 2_147_483_647;

/** `websites.type` arrives as an id, or as `{ id, type }` when expanded. */
function typeId(value: unknown) {
  const id =
    typeof value === "object" && value !== null && "id" in value
      ? (value as { id: unknown }).id
      : value;
  return Number.isSafeInteger(id) &&
    (id as number) >= 0 &&
    (id as number) <= MAX_TYPE_ID
    ? (id as number)
    : null;
}

// Oldest IGDB entry first, entries without an id last, then by address in
// code-unit order (never the locale's).
function byAge(a: WebsiteRow, b: WebsiteRow) {
  if (a.igdbWebsiteId !== b.igdbWebsiteId) {
    if (a.igdbWebsiteId === null) return 1;
    if (b.igdbWebsiteId === null) return -1;
    return a.igdbWebsiteId - b.igdbWebsiteId;
  }
  return a.url < b.url ? -1 : a.url > b.url ? 1 : 0;
}

/**
 * The websites of one game document, normalised, deduplicated and capped.
 *
 * When two IGDB entries spell the same address, the older one (lower id)
 * speaks for it, so the answer does not depend on the order IGDB lists them
 * in, and an entry added later cannot re-type an address already listed. The
 * cap keeps the oldest entries for the same reason.
 */
export function websiteRows(document: { websites?: unknown }): WebsiteRow[] {
  const entries = Array.isArray(document.websites) ? document.websites : [];
  const rows = new Map<string, WebsiteRow>();
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) continue;
    const website = entry as Record<string, unknown>;
    const where = address(website.url);
    if (!where) continue;
    const row: WebsiteRow = {
      ...where,
      igdbWebsiteId: positiveId(website.id),
      type: typeId(website.type),
      trusted: typeof website.trusted === "boolean" ? website.trusted : null,
    };
    const kept = rows.get(row.url);
    if (!kept || byAge(row, kept) < 0) rows.set(row.url, row);
  }
  return [...rows.values()].sort(byAge).slice(0, MAX_WEBSITES_PER_GAME);
}

/**
 * Whether a `website_types` label names the official site. Documents carry
 * only the id; this is how a reader confirms the table still means by
 * `IGDB_OFFICIAL_WEBSITE_TYPE` what the Arcade assumes, so a renumbering
 * upstream fails closed instead of making a store page "official".
 */
export function isOfficialWebsiteTypeName(name: unknown): boolean {
  return (
    typeof name === "string" &&
    name.normalize("NFKC").toLowerCase().trim().replace(/\s+/g, " ") ===
      "official website"
  );
}
