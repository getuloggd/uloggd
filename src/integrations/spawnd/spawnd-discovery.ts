import type { ProviderEmbed } from "@/features/catalog/sync/embeds";

/**
 * spawnd's demo catalogue, read the way its own pages read it.
 *
 * spawnd.gg (Nuuvem's platform for playing PC demos in the browser) has no
 * public API. Its pages are SvelteKit, and each route also answers
 * `__data.json`: the data the page renders, flattened by devalue. Two of
 * them carry every demo with every field the registry keeps, spawnd's own
 * IGDB and Steam ids included:
 *
 *   /en/games/__data.json   publishedGames: the demos playable now
 *   /en/__data.json         comingSoonGames: the announced ones (and the
 *                           home page's shelves, which repeat the first)
 *
 * The sitemap is read at most once a day, only to name game pages neither
 * list carries, for the job's report. A game page's own `__data.json`
 * answers with empty nodes (its data loads in the browser), so nothing is
 * read per game: the two listings already hold every field.
 *
 * Polite by construction: one request at a time with a pause between them,
 * a User-Agent that says who is asking, a deadline and a size cap on every
 * answer, and three to four requests a day in all. Any answer that is not
 * what these pages serve (a challenge page, HTML, a non-JSON body, a missing
 * list) throws `SpawndDiscoveryError`, and the caller writes nothing.
 *
 * Release state is not read here: a matched game's comes from the catalogue
 * (spawnd.ts), never from Steam calls on the replicas.
 *
 * If Nuuvem offers a feed one day, this file is what changes: the registry
 * (`syncEmbeds`) takes `ProviderEmbed` rows, wherever they come from.
 */

export const SPAWND_ORIGIN = "https://www.spawnd.gg";
export const SPAWND_DISCOVERY_USER_AGENT =
  "uloggd-spawnd-discovery/1.0 (+https://uloggd.com)";
/** The registry's cache key (spawnd.ts), dropped after a change. */
export const SPAWND_REGISTRY_CACHE_KEY = "embeds:registry:v1";

export type DiscoveryFailure =
  | "network"
  | "timeout"
  | "status"
  | "challenge"
  | "not_json"
  | "too_large"
  | "shape";

export class SpawndDiscoveryError extends Error {
  constructor(
    readonly reason: DiscoveryFailure,
    readonly path: string,
    detail = "",
  ) {
    super(
      `spawnd discovery: ${reason} at ${path}${detail ? ` (${detail})` : ""}`,
    );
    this.name = "SpawndDiscoveryError";
  }
}

export type DiscoveryOptions = {
  fetcher?: typeof fetch;
  /** Read the sitemap this run (the caller keeps it to once a day). */
  sitemap?: boolean;
  timeoutMs?: number;
  /** Per answer; the listings are about 130 kB, the sitemap 1.6 MB. */
  maxBytes?: number;
  /** Between two requests. */
  pauseMs?: number;
  sleep?: (ms: number) => Promise<void>;
};

export type Discovery = {
  games: ProviderEmbed[];
  /** Requests made, the sitemap included. */
  requests: number;
  published: number;
  comingSoon: number;
  /** Game pages in the sitemap that neither listing carries; null unread. */
  unlisted: string[] | null;
};

const LISTING = "/en/games/__data.json";
const HOME = "/en/__data.json";
const SITEMAP = "/sitemap.xml";

const SLUG = /^[a-z0-9][a-z0-9-]{0,120}$/;

/** One polite GET, refused unless it is the kind of answer the path serves. */
async function read(
  path: string,
  kind: "json" | "xml",
  options: Required<Pick<DiscoveryOptions, "timeoutMs" | "maxBytes">> & {
    fetcher: typeof fetch;
  },
) {
  let response: Response;
  try {
    response = await options.fetcher(`${SPAWND_ORIGIN}${path}`, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(options.timeoutMs),
      headers: {
        "User-Agent": SPAWND_DISCOVERY_USER_AGENT,
        Accept: kind === "json" ? "application/json" : "application/xml",
      },
    });
  } catch (error) {
    throw new SpawndDiscoveryError(
      error instanceof Error && error.name === "TimeoutError"
        ? "timeout"
        : "network",
      path,
    );
  }
  const type = response.headers.get("content-type") ?? "";
  // Cloudflare's interstitial answers 403 or 503 with this header and an
  // HTML page; a cached copy of it can even come back as 200.
  if (response.headers.get("cf-mitigated") === "challenge") {
    await response.body?.cancel().catch(() => {});
    throw new SpawndDiscoveryError("challenge", path);
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    throw new SpawndDiscoveryError("status", path, String(response.status));
  }
  if (!type.includes(kind)) {
    await response.body?.cancel().catch(() => {});
    throw new SpawndDiscoveryError(
      type.includes("html") ? "challenge" : "not_json",
      path,
      type,
    );
  }
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > options.maxBytes) {
    await response.body?.cancel().catch(() => {});
    throw new SpawndDiscoveryError("too_large", path, String(declared));
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = response.body?.getReader();
  if (reader)
    for (;;) {
      let next: ReadableStreamReadResult<Uint8Array>;
      try {
        next = await reader.read();
      } catch {
        throw new SpawndDiscoveryError("network", path, "body");
      }
      if (next.done) break;
      size += next.value.byteLength;
      if (size > options.maxBytes) {
        await reader.cancel().catch(() => {});
        throw new SpawndDiscoveryError("too_large", path, String(size));
      }
      chunks.push(next.value);
    }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * devalue's flattened form back to values: an array of values where, inside
 * objects and arrays, a number is the index of another value. Negative
 * numbers are its sentinels (undefined, NaN and the like), read as null.
 */
export function unflatten(values: unknown[]): unknown {
  const memo = new Map<number, unknown>();
  const resolve = (ref: unknown): unknown => {
    if (typeof ref !== "number" || !Number.isInteger(ref)) return null;
    if (ref < 0 || ref >= values.length) return null;
    if (memo.has(ref)) return memo.get(ref);
    const raw = values[ref];
    if (Array.isArray(raw)) {
      const tag = raw[0];
      if (typeof tag === "string") {
        // devalue's tagged types: only dates and big integers reach these
        // pages; the rest are read as plain lists.
        if (tag === "Date" || tag === "BigInt") {
          memo.set(ref, raw[1] ?? null);
          return raw[1] ?? null;
        }
        if (tag === "Set" || tag === "Map" || tag === "Object") {
          const out: unknown[] = [];
          memo.set(ref, out);
          for (const item of raw.slice(1)) out.push(resolve(item));
          return out;
        }
      }
      const out: unknown[] = [];
      memo.set(ref, out);
      for (const item of raw) out.push(resolve(item));
      return out;
    }
    if (raw !== null && typeof raw === "object") {
      const out: Record<string, unknown> = {};
      memo.set(ref, out);
      for (const [key, value] of Object.entries(raw)) out[key] = resolve(value);
      return out;
    }
    memo.set(ref, raw);
    return raw;
  };
  return values.length ? resolve(0) : null;
}

/** The decoded data of every node of a SvelteKit `__data.json` answer. */
export function decodeSvelteKitData(text: string, path = "payload") {
  let payload: unknown;
  try {
    payload = JSON.parse(text);
  } catch {
    throw new SpawndDiscoveryError("not_json", path);
  }
  const nodes = (payload as { nodes?: unknown })?.nodes;
  if ((payload as { type?: unknown })?.type !== "data" || !Array.isArray(nodes))
    throw new SpawndDiscoveryError("shape", path, "no nodes");
  return nodes.map((node) => {
    const data = (node as { data?: unknown } | null)?.data;
    return Array.isArray(data) ? unflatten(data) : null;
  });
}

/** The first list called `name` in any node, or null when none has it. */
function listNamed(roots: unknown[], name: string) {
  for (const root of roots)
    if (
      root &&
      typeof root === "object" &&
      Array.isArray((root as Record<string, unknown>)[name])
    )
      return (root as Record<string, unknown[]>)[name];
  return null;
}

const text = (value: unknown) =>
  typeof value === "string" && value.trim() ? value.trim() : null;
const whole = (value: unknown) => {
  const number =
    typeof value === "string" && /^\d{1,15}$/.test(value.trim())
      ? Number(value)
      : value;
  return typeof number === "number" &&
    Number.isSafeInteger(number) &&
    number > 0
    ? number
    : null;
};

const PLATFORMS: Record<string, string> = {
  windows: "windows",
  win: "windows",
  pc: "windows",
  mac: "mac_os",
  macos: "mac_os",
  mac_os: "mac_os",
  osx: "mac_os",
  linux: "steam_os",
  steamdeck: "steam_os",
  steam_deck: "steam_os",
  steamos: "steam_os",
  steam_os: "steam_os",
};

// The site's description sometimes opens with a line of its own marketing
// ("click and play 9 Kings on spawnd: ..."); the panel already says where
// the demo comes from.
const LEAD_IN =
  /^\s*(?:click and play|jogue|juega|play)\b.{0,160}?\b(?:on|no|en)\s+spawnd\s*:\s*/i;
const describe = (value: unknown) => {
  const cleaned = text(value)?.replace(LEAD_IN, "").trim();
  return cleaned || null;
};

/**
 * One game of a listing as the registry takes it, or null when it lacks what
 * an embed needs (spawnd's id and a slug). `published` is what spawnd says
 * of the demo; anything else is read as announced, never as playable.
 */
export function embedFromRecord(record: unknown): ProviderEmbed | null {
  if (!record || typeof record !== "object") return null;
  const game = record as Record<string, unknown>;
  const id = whole(game.id);
  const slug = text(game.slug)?.toLowerCase() ?? null;
  const name = text(game.name);
  if (!id || !slug || !SLUG.test(slug) || !name) return null;
  const stores: Record<string, string> = {};
  if (game.stores && typeof game.stores === "object")
    for (const [store, url] of Object.entries(game.stores))
      if (typeof url === "string" && /^https:\/\//.test(url))
        stores[store.toLowerCase()] = url;
  const platforms = Array.isArray(game.platforms)
    ? [
        ...new Set(
          game.platforms
            .map((platform) =>
              typeof platform === "string"
                ? PLATFORMS[platform.trim().toLowerCase().replace(/[- ]/g, "_")]
                : undefined,
            )
            .filter((platform): platform is string => Boolean(platform)),
        ),
      ]
    : [];
  const status = text(game.status)?.toLowerCase().replace(/[- ]/g, "_");
  const wishlist = text(game.wishlistUrl);
  const type = text(game.gameType)?.toLowerCase();
  return {
    spawnd_id: id,
    igdb_id: whole(game.igdbId),
    steam_app_id: whole(game.steamAppid ?? game.steamAppId),
    name,
    slug,
    description: describe(game.description),
    embed_description:
      describe(game.embedDescription) ?? describe(game.description),
    game_type: type === "game" || type === "tech" ? type : "demo",
    status: status === "published" ? "published" : "coming_soon",
    released: null,
    release_date: null,
    platforms,
    game_url: `${SPAWND_ORIGIN}/en/games/${slug}`,
    embed_url: `${SPAWND_ORIGIN}/-/games/embed/${id}?description=true`,
    stores,
    wishlist_url:
      wishlist && /^https:\/\//.test(wishlist)
        ? wishlist
        : (stores.steam ?? null),
  };
}

/** Game page slugs in a sitemap, any language. */
export function sitemapGameSlugs(xml: string) {
  const slugs = new Set<string>();
  for (const match of xml.matchAll(
    /<loc>\s*https?:\/\/(?:www\.)?spawnd\.gg\/[a-z-]{1,5}\/games\/([a-z0-9][a-z0-9-]*)\/?\s*<\/loc>/gi,
  ))
    if (!["embed", "play"].includes(match[1].toLowerCase()))
      slugs.add(match[1].toLowerCase());
  return [...slugs].sort();
}

/**
 * Both listings, merged by spawnd id: a game the published list carries is
 * playable whatever another shelf says about it.
 */
export function embedsFromListings(listing: unknown[], home: unknown[]) {
  const published = listNamed(listing, "publishedGames");
  if (!published)
    throw new SpawndDiscoveryError("shape", LISTING, "no publishedGames");
  const announced = listNamed(home, "comingSoonGames");
  if (!announced)
    throw new SpawndDiscoveryError("shape", HOME, "no comingSoonGames");
  const games = new Map<number, ProviderEmbed>();
  for (const record of published) {
    const embed = embedFromRecord(record);
    if (embed?.status === "published") games.set(embed.spawnd_id!, embed);
  }
  for (const record of announced) {
    const embed = embedFromRecord(record);
    if (embed && !games.has(embed.spawnd_id!))
      games.set(embed.spawnd_id!, { ...embed, status: "coming_soon" });
  }
  return {
    games: [...games.values()].sort(
      (a, b) =>
        a.name.localeCompare(b.name, "en") || a.slug.localeCompare(b.slug),
    ),
    published: [...games.values()].filter((game) => game.status === "published")
      .length,
    comingSoon: [...games.values()].filter(
      (game) => game.status === "coming_soon",
    ).length,
  };
}

export async function discoverSpawndCatalogue(
  options: DiscoveryOptions = {},
): Promise<Discovery> {
  const settings = {
    fetcher: options.fetcher ?? fetch,
    timeoutMs: options.timeoutMs ?? 20_000,
    maxBytes: options.maxBytes ?? 4 * 1024 * 1024,
  };
  const pause = options.pauseMs ?? 2_000;
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise((resolve) => setTimeout(resolve, ms)));
  let requests = 0;
  const get = async (path: string, kind: "json" | "xml") => {
    if (requests) await sleep(pause);
    requests++;
    return read(path, kind, settings);
  };
  const listing = decodeSvelteKitData(await get(LISTING, "json"), LISTING);
  const home = decodeSvelteKitData(await get(HOME, "json"), HOME);
  const { games, published, comingSoon } = embedsFromListings(listing, home);
  let unlisted: string[] | null = null;
  if (options.sitemap) {
    const known = new Set(games.map((game) => game.slug));
    unlisted = sitemapGameSlugs(await get(SITEMAP, "xml")).filter(
      (slug) => !known.has(slug),
    );
  }
  return { games, requests, published, comingSoon, unlisted };
}
