import type { CatalogDocument } from "@/integrations/igdb/catalog-document";
import type { CatalogSearchFilters } from "@/integrations/igdb/igdb";

/**
 * Which engine answers catalogue search, and what happens when it cannot.
 *
 *   SEARCH_ENGINE=qirvox    (default) Qirvox finds and ranks, PostgreSQL
 *                           hydrates and filters; on any failure, PostgreSQL
 *                           search answers instead.
 *   SEARCH_ENGINE=postgres  PostgreSQL search only, as before Qirvox.
 *
 * Read when the process starts: changing it on the host and restarting is
 * the whole rollback, no deploy. The decision is made here and nowhere else
 * (persistent-catalog.ts builds the providers from it).
 *
 * Every call is measured per path, and a fallback is counted with its
 * reason; a summary line is logged every five minutes per worker, without
 * queries. SEARCH_SHADOW_SAMPLE (0 to 1, default 0) also runs that share of
 * Qirvox-answered searches on PostgreSQL after answering, to compare the
 * two; the user's answer never waits for it.
 */
export type SearchEngineName = "qirvox" | "postgres";

export function searchEngineName(
  env: Record<string, string | undefined> = process.env,
): SearchEngineName {
  return env.SEARCH_ENGINE?.trim().toLowerCase() === "postgres"
    ? "postgres"
    : "qirvox";
}

export interface CatalogSearch {
  search(query: string, limit?: number): Promise<CatalogDocument[]>;
  browse(
    filters: CatalogSearchFilters,
  ): Promise<{ rows: CatalogDocument[]; total: number }>;
  count(query: string, cap: number): Promise<number>;
}

type Operation = "search" | "browse" | "count";
type Path = "qirvox" | "postgres" | "fallback";

/** How long Qirvox and its hydration may take before PostgreSQL answers instead. */
const TIMEOUT_MS = 2_000;
const SAMPLES = 512;

class Reservoir {
  private values: number[] = [];
  private seen = 0;
  add(value: number) {
    this.seen += 1;
    if (this.values.length < SAMPLES) this.values.push(value);
    else {
      const slot = Math.floor(Math.random() * this.seen);
      if (slot < SAMPLES) this.values[slot] = value;
    }
  }
  summary() {
    if (!this.values.length) return null;
    const sorted = this.values.toSorted((a, b) => a - b);
    const at = (p: number) =>
      +sorted[
        Math.min(sorted.length - 1, Math.floor(sorted.length * p))
      ].toFixed(1);
    return { n: this.seen, p50: at(0.5), p95: at(0.95), p99: at(0.99) };
  }
  reset() {
    this.values = [];
    this.seen = 0;
  }
}

/** Counters and latencies of one worker, logged and served by /api/health/search. */
export class SearchMetrics {
  private latency = new Map<string, Reservoir>();
  private counts = new Map<string, number>();
  private fallbacks = new Map<string, number>();
  private shadow = { compared: 0, sameFirst: 0, overlap: 0, errors: 0 };
  private lastFallbackLog = new Map<string, number>();

  constructor(
    private readonly log = (line: Record<string, unknown>) =>
      console.info("search.engine", line),
  ) {}

  served(path: Path, operation: Operation, ms: number, results: number) {
    const key = `${path}.${operation}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    if (!this.latency.has(key)) this.latency.set(key, new Reservoir());
    this.latency.get(key)!.add(ms);
    if (results === 0)
      this.counts.set(
        `${key}.empty`,
        (this.counts.get(`${key}.empty`) ?? 0) + 1,
      );
  }

  fellBack(operation: Operation, reason: string) {
    const key = `${operation}:${reason}`;
    this.fallbacks.set(key, (this.fallbacks.get(key) ?? 0) + 1);
    // The first of each kind at once (once per five minutes), so a failure
    // shows in the logs before the summary.
    const now = Date.now();
    if (now - (this.lastFallbackLog.get(key) ?? 0) > 300_000) {
      this.lastFallbackLog.set(key, now);
      this.log({ event: "fallback", operation, reason });
    }
  }

  compared(primary: CatalogDocument[], other: CatalogDocument[]) {
    const ours = primary.map((row) => row.id);
    const theirs = new Set(other.map((row) => row.id));
    this.shadow.compared += 1;
    if (ours[0] !== undefined && ours[0] === other[0]?.id)
      this.shadow.sameFirst += 1;
    if (ours.length)
      this.shadow.overlap +=
        ours.filter((id) => theirs.has(id)).length / ours.length;
  }

  shadowFailed() {
    this.shadow.errors += 1;
  }

  snapshot() {
    return {
      counts: Object.fromEntries(this.counts),
      fallbacks: Object.fromEntries(this.fallbacks),
      latencyMs: Object.fromEntries(
        [...this.latency].map(([key, reservoir]) => [key, reservoir.summary()]),
      ),
      shadow: {
        ...this.shadow,
        sameFirstRate: this.shadow.compared
          ? +(this.shadow.sameFirst / this.shadow.compared).toFixed(3)
          : null,
        meanOverlap: this.shadow.compared
          ? +(this.shadow.overlap / this.shadow.compared).toFixed(3)
          : null,
      },
    };
  }

  /** Logs the period's summary and starts a new period. */
  flush(extra: Record<string, unknown>) {
    const line = { event: "summary", ...extra, ...this.snapshot() };
    if (this.counts.size || this.fallbacks.size) this.log(line);
    this.latency.forEach((reservoir) => reservoir.reset());
    this.counts.clear();
    this.fallbacks.clear();
    this.shadow = { compared: 0, sameFirst: 0, overlap: 0, errors: 0 };
  }
}

function reasonOf(error: unknown) {
  if (error instanceof Error && error.name === "QirvoxUnavailable")
    return (error as Error & { reason: string }).reason.split(":")[0];
  if (error instanceof Error && error.name === "SearchTimeout")
    return "timeout";
  return "error";
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const error = new Error(`no answer in ${ms}ms`);
        error.name = "SearchTimeout";
        reject(error);
      }, ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * Qirvox first, PostgreSQL when it cannot answer: not ready, failed, too
 * slow, or a thrown error of any kind. The user always gets PostgreSQL's
 * answer rather than an error, and the fallback is counted by reason.
 */
export class FallbackSearch implements CatalogSearch {
  constructor(
    private readonly primary: CatalogSearch,
    private readonly fallback: CatalogSearch,
    readonly metrics: SearchMetrics,
    private readonly options: {
      timeoutMs?: number;
      shadowSample?: number;
    } = {},
  ) {}

  private async run<T>(
    operation: Operation,
    primary: () => Promise<T>,
    fallback: () => Promise<T>,
    size: (result: T) => number,
  ): Promise<T> {
    const started = performance.now();
    try {
      const result = await withTimeout(
        primary(),
        this.options.timeoutMs ?? TIMEOUT_MS,
      );
      this.metrics.served(
        "qirvox",
        operation,
        performance.now() - started,
        size(result),
      );
      return result;
    } catch (error) {
      this.metrics.fellBack(operation, reasonOf(error));
      const again = performance.now();
      const result = await fallback();
      this.metrics.served(
        "fallback",
        operation,
        performance.now() - again,
        size(result),
      );
      return result;
    }
  }

  async search(query: string, limit?: number) {
    const rows = await this.run(
      "search",
      () => this.primary.search(query, limit),
      () => this.fallback.search(query, limit),
      (result) => result.length,
    );
    this.shadow(query, limit, rows);
    return rows;
  }

  browse(filters: CatalogSearchFilters) {
    return this.run(
      "browse",
      () => this.primary.browse(filters),
      () => this.fallback.browse(filters),
      (result) => result.rows.length,
    );
  }

  count(query: string, cap: number) {
    return this.run(
      "count",
      () => this.primary.count(query, cap),
      () => this.fallback.count(query, cap),
      () => 1,
    );
  }

  /** A sampled comparison with PostgreSQL, after the answer has gone. */
  private shadow(
    query: string,
    limit: number | undefined,
    rows: CatalogDocument[],
  ) {
    const sample = this.options.shadowSample ?? 0;
    if (!(sample > 0) || Math.random() >= sample) return;
    setImmediate(() => {
      this.fallback
        .search(query, limit)
        .then((other) => this.metrics.compared(rows, other))
        .catch(() => this.metrics.shadowFailed());
    });
  }
}

/** PostgreSQL alone (SEARCH_ENGINE=postgres), measured the same way. */
export class MeasuredSearch implements CatalogSearch {
  constructor(
    private readonly inner: CatalogSearch,
    readonly metrics: SearchMetrics,
  ) {}

  private async run<T>(
    operation: Operation,
    call: () => Promise<T>,
    size: (result: T) => number,
  ) {
    const started = performance.now();
    const result = await call();
    this.metrics.served(
      "postgres",
      operation,
      performance.now() - started,
      size(result),
    );
    return result;
  }

  search(query: string, limit?: number) {
    return this.run(
      "search",
      () => this.inner.search(query, limit),
      (r) => r.length,
    );
  }
  browse(filters: CatalogSearchFilters) {
    return this.run(
      "browse",
      () => this.inner.browse(filters),
      (r) => r.rows.length,
    );
  }
  count(query: string, cap: number) {
    return this.run(
      "count",
      () => this.inner.count(query, cap),
      () => 1,
    );
  }
}
