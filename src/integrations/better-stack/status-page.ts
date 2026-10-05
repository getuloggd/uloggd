/**
 * The public status page's aggregate state, as Better Stack publishes it.
 *
 * Better Stack already folds every monitor on the page into one word,
 * `data.attributes.aggregate_state` in `index.json`, and that word is the only
 * thing read here. There is no second status logic: the footer says what the
 * status page says, or says nothing about health at all.
 *
 * A failure is never "operational". A timeout, an error status, a body that
 * is not JSON or a state this code does not know all become "unknown", which
 * the badge shows as a plain link to the status page.
 *
 * Pure apart from the injected fetch and clock, so every path is unit tested.
 */

export const STATUS_PAGE_URL = "https://status.uloggd.com";
export const STATUS_INDEX_URL = `${STATUS_PAGE_URL}/index.json`;

export type SystemState =
  "operational" | "degraded" | "downtime" | "maintenance" | "unknown";

const KNOWN = new Set<SystemState>([
  "operational",
  "degraded",
  "downtime",
  "maintenance",
]);

/** Reads `data.attributes.aggregate_state`; anything else is "unknown". */
export function aggregateStateOf(body: unknown): SystemState {
  const state = (
    body as { data?: { attributes?: { aggregate_state?: unknown } } } | null
  )?.data?.attributes?.aggregate_state;
  return typeof state === "string" && KNOWN.has(state as SystemState)
    ? (state as SystemState)
    : "unknown";
}

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

export type StatusReaderOptions = {
  fetch: Fetch;
  now?: () => number;
  /** How long an answer from Better Stack is reused. */
  freshMs?: number;
  /** How long a failure is remembered before asking again. */
  failureMs?: number;
  /** How long one request may take. */
  timeoutMs?: number;
};

/**
 * A small per-process cache in front of Better Stack: one request at a time,
 * its answer reused for `freshMs`, so visitors share a state instead of each
 * asking. When the answer is stale the next reader waits for a new one (at
 * most `timeoutMs`) rather than being shown the old one, so a page can never
 * say "operational" on the strength of a request that has since failed.
 */
export function createStatusReader(options: StatusReaderOptions) {
  const now = options.now ?? Date.now;
  const freshMs = options.freshMs ?? 45_000;
  const failureMs = options.failureMs ?? 15_000;
  const timeoutMs = options.timeoutMs ?? 1_500;
  let cached: { state: SystemState; until: number } | null = null;
  let inflight: Promise<SystemState> | null = null;

  async function ask(): Promise<SystemState> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await options.fetch(STATUS_INDEX_URL, {
        signal: controller.signal,
      });
      if (!response.ok) return "unknown";
      // Better Stack serves this JSON as text/html, so the body is parsed
      // from text rather than trusted by its content type.
      return aggregateStateOf(JSON.parse(await response.text()));
    } catch {
      return "unknown";
    } finally {
      clearTimeout(timer);
    }
  }

  return async function readSystemState(): Promise<SystemState> {
    if (cached && now() < cached.until) return cached.state;
    inflight ??= ask().then((state) => {
      cached = {
        state,
        until: now() + (state === "unknown" ? failureMs : freshMs),
      };
      inflight = null;
      return state;
    });
    return inflight;
  };
}
