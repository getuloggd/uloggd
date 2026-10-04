import "server-only";
import { createIgdbClient } from "./igdb-client";
import { mapCatalogQueries } from "@/server/cache/catalog-concurrency";
import { inCatalogBackground } from "@/server/cache/catalog-background";
type TwitchToken = { access_token: string; expires_in: number };
let tokenCache: { value: string; expiresAt: number } | null = null;
let tokenFlight: Promise<string> | null = null;

/**
 * How long to wait for Twitch or IGDB before giving up.
 *
 * `fetch` has no limit of its own that matters here (Node waits minutes for
 * headers), so an IGDB that accepted the connection and never answered held
 * the page, and the memory for it, that long. Ten seconds is far past a slow
 * answer; past it, the readers that decorate a page fall back to less and the
 * ones that are the page say it could not be loaded.
 */
const IGDB_TIMEOUT_MS = 10_000;

async function getAccessToken() {
  if (tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.value;
  tokenFlight ??= fetchAccessToken().finally(() => {
    tokenFlight = null;
  });
  return tokenFlight;
}

async function fetchAccessToken() {
  const clientId = process.env.TWITCH_CLIENT_ID;
  const clientSecret = process.env.TWITCH_CLIENT_SECRET;
  if (!clientId || !clientSecret)
    throw new Error("Missing Twitch/IGDB credentials");

  const response = await fetch("https://id.twitch.tv/oauth2/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      grant_type: "client_credentials",
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(IGDB_TIMEOUT_MS),
  });
  if (!response.ok)
    throw new Error(`Twitch authentication failed (${response.status})`);
  const data = (await response.json()) as TwitchToken;
  tokenCache = {
    value: data.access_token,
    expiresAt: Date.now() + (data.expires_in - 60) * 1000,
  };
  return data.access_token;
}

/** One live lease per fetch, coordinated by the cluster primary. */
declare global {
  var uloggdIgdbClient: ReturnType<typeof createIgdbClient> | undefined;
}
const igdbClient = (globalThis.uloggdIgdbClient ??= createIgdbClient({
  limit: Number(process.env.IGDB_REQUESTS_PER_SECOND) || 4,
}));

/**
 * What a burst of 429s does to the next reader.
 *
 * The schedule keeps this deployment inside four requests a second, and it is
 * still possible to be refused: the credentials are shared, a deploy restarts
 * the workers with an empty memo, and a crawler can ask for forty pages at
 * once. What made that a wall in the log was every one of those readers
 * waiting its turn, sending anyway, being refused, retrying five times and
 * holding everybody else back while it did.
 *
 * So a few refusals in a row open a breaker. While it is open nothing is
 * sent: a reader with a previous answer serves it at once, and a reader
 * without one fails at once instead of occupying a slot that would be refused
 * too. That is what lets the budget actually recover, rather than being spent
 * on requests that cannot succeed.
 */
const BREAKER_STRIKES = 3;
const BREAKER_MAX_MS = 30_000;
let strikes = 0;
let breakerUntil = 0;

/**
 * What this process has asked IGDB, for the bootstrap report and ops. Counts
 * only, never a body, a token or an answer.
 */
export const igdbRequestStats = { requests: 0, refused: 0, retries: 0 };
let nextJobRequest = 0;

function breakerOpen() {
  return Date.now() < breakerUntil;
}

function noteRefusal() {
  strikes += 1;
  if (strikes < BREAKER_STRIKES) return;
  breakerUntil = Math.max(
    breakerUntil,
    Date.now() +
      Math.min(BREAKER_MAX_MS, 4_000 * (strikes - BREAKER_STRIKES + 1)),
  );
}

function noteAnswer() {
  strikes = 0;
  breakerUntil = 0;
}

/** Tells every worker to send nothing for `ms`, after IGDB answered 429. */
function holdIgdb(ms: number) {
  igdbClient.hold(ms);
}

export async function igdbFetch<T>(
  endpoint: string,
  body: string,
): Promise<T[]> {
  const clientId = process.env.TWITCH_CLIENT_ID;
  if (!clientId) throw new Error("Missing Twitch client ID");
  const token = await getAccessToken();
  for (let attempt = 0; ; attempt += 1) {
    if (globalThis.uloggdCatalogueCli) {
      // Reserve background capacity before taking the shared four/sec lease.
      // Sync work must leave capacity for visitors' cold catalog misses.
      const start = Math.max(Date.now(), nextJobRequest);
      nextJobRequest = start + 1100;
      if (start > Date.now())
        await new Promise((resolve) => setTimeout(resolve, start - Date.now()));
    }
    if (breakerOpen()) throw new Error("IGDB is rate limited right now");
    const release = await igdbClient.acquire(
      inCatalogBackground() || globalThis.uloggdCatalogueCli
        ? "background"
        : "foreground",
    );
    let delay = 0;
    let releaseShared: (() => void) | undefined;
    try {
      const { acquireSharedIgdbRequest } =
        await import("./shared-request-gate");
      releaseShared = await acquireSharedIgdbRequest();
      if (breakerOpen()) throw new Error("IGDB is rate limited right now");
      igdbRequestStats.requests++;
      if (attempt > 0) igdbRequestStats.retries++;
      const response = await fetch(`https://api.igdb.com/v4/${endpoint}`, {
        method: "POST",
        headers: {
          "Client-ID": clientId,
          Authorization: `Bearer ${token}`,
          "Content-Type": "text/plain",
        },
        body,
        cache: "no-store",
        signal: AbortSignal.timeout(IGDB_TIMEOUT_MS),
      });
      if (response.status === 429) {
        igdbRequestStats.refused++;
        noteRefusal();
        const retryAfter = Number(response.headers.get("Retry-After"));
        delay = Math.min(
          BREAKER_MAX_MS,
          (Number.isFinite(retryAfter) && retryAfter > 0
            ? retryAfter * 1000
            : 1100) +
            Math.random() * 200,
        );
        holdIgdb(delay);
      }
      if (response.status === 429 && attempt < 1) {
        await response.body?.cancel();
      } else {
        if (!response.ok)
          throw new Error(`IGDB request failed (${response.status})`);
        const rows = await response.json();
        if (!Array.isArray(rows)) throw new Error("Invalid IGDB response");
        noteAnswer();
        return rows as T[];
      }
    } finally {
      releaseShared?.();
      release();
    }
    // Retries wait without occupying one of the eight open request leases.
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
}

/** Throws unless every named sub-query of a multiquery came back. */
export function assertMultiquery(body: string, rows: unknown[]) {
  const expected = [...body.matchAll(/query\s+\S+\s+"(q\d+)"/g)].map(
    (match) => match[1],
  );
  const results = new Map(
    (rows as { name?: string; result?: unknown[]; count?: number }[]).map(
      (row) => [row.name, row],
    ),
  );
  if (
    expected.some((name) => {
      const row = results.get(name);
      return !Array.isArray(row?.result) && typeof row?.count !== "number";
    })
  )
    throw new Error("IGDB omitted a query result");
}

/**
 * Sub-queries packed ten to a request, straight to IGDB. For readers that
 * cache each answer under its own key: caching the packed request as well
 * would only store the same rows a second time, under a key nobody repeats.
 */
export async function fetchMultiquery<T>(
  parts: { endpoint: string; body: string }[],
): Promise<T[][]> {
  const groups = Array.from(
    { length: Math.ceil(parts.length / 10) },
    (_, index) => parts.slice(index * 10, index * 10 + 10),
  );
  const answers = await mapCatalogQueries(groups, async (group) => {
    const body = group
      .map(
        (part, index) =>
          `query ${part.endpoint} "q${index}" {
${part.body.trim()}
};`,
      )
      .join("\n");
    const rows = await igdbFetch<{ name: string; result?: T[] }>(
      "multiquery",
      body,
    );
    assertMultiquery(body, rows);
    const byName = new Map(rows.map((row) => [row.name, row]));
    return group.map((_, index) => byName.get(`q${index}`)?.result ?? []);
  });
  return answers.flat();
}

/**
 * How many rows of an endpoint IGDB holds, optionally under a filter. Used to
 * prove a bootstrap complete against the source rather than trusting an empty
 * last page.
 */
export async function igdbCount(endpoint: string, where = ""): Promise<number> {
  if (!/^[a-z_]+$/.test(endpoint)) throw new Error("Invalid IGDB endpoint");
  const body = `query ${endpoint}/count "q0" {${where ? ` where ${where};` : ""} };`;
  const rows = await igdbFetch<{ name: string; count?: number }>(
    "multiquery",
    body,
  );
  const count = rows.find((row) => row.name === "q0")?.count;
  if (typeof count !== "number") throw new Error("IGDB omitted a count");
  return count;
}
