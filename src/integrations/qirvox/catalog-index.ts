import {
  mkdir,
  open,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import type { CatalogSource, ChangeCursor, SourceRow } from "./catalog-source";
import { gameDocument } from "./game-documents";
import type { QirvoxEngine, QirvoxNative } from "./native";

/**
 * The games index of one process: loaded once, resident, kept current.
 *
 *   boot:  open the snapshot another worker (or an earlier run) wrote, if it
 *          is recent and readable; otherwise build from the catalogue, one
 *          worker at a time (a lock file), and write the snapshot for the
 *          others. Never on a request: a search arriving meanwhile is told
 *          the index is not ready, and PostgreSQL answers it.
 *   sync:  every minute, the games changed since the snapshot's cursor
 *          (updated_at), and the games whose popularity was recomputed,
 *          upserted or removed in place.
 *
 * Every worker holds its own copy (about 85 MB) and follows the catalogue
 * on its own, so nothing has to be sent between them. A failure leaves the
 * worker on PostgreSQL and is retried after a pause.
 */

export type IndexState = "idle" | "starting" | "ready" | "failed";

export type IndexStatus = {
  state: IndexState;
  reason: string | null;
  documents: number | null;
  /** How the index was obtained: "snapshot" or "build". */
  origin: string | null;
  loadedAt: string | null;
  syncedAt: string | null;
  lastSyncError: string | null;
  /**
   * Versions, for logs, health and comparing replicas; never for product
   * behaviour. indexVersion: when the base index (snapshot or build) was
   * made. sourceVersion: the catalogue's updated_at of the last change this
   * index applied. engineVersion: the Qirvox build.
   */
  indexVersion: string | null;
  sourceVersion: string | null;
  engineVersion: string | null;
};

type Meta = {
  format: 1;
  cursor: ChangeCursor;
  popularity: string;
  builtAt: string;
  documents: number;
};

export type CatalogIndexOptions = {
  native: () => Promise<QirvoxNative>;
  source: CatalogSource;
  /** Where snapshots live (shared by the workers of one machine). */
  directory: string;
  log?: (event: string, data: Record<string, unknown>) => void;
  now?: () => number;
  syncIntervalMs?: number;
  /** A snapshot older than this is rebuilt from the catalogue. */
  maxSnapshotAgeMs?: number;
  /** How long a build may hold the lock before another worker takes over. */
  lockStaleMs?: number;
  retryAfterMs?: number;
  /** The Qirvox build, reported in status. */
  engineVersion?: string | null;
};

const PAGE = 5000;
/**
 * A write's updated_at is its transaction's start, which can be earlier
 * than the moment it becomes visible. A sync re-reads this much before its
 * cursor and skips what it already applied, so a write that committed late
 * is not missed.
 */
const OVERLAP_SECONDS = 120;

export class CatalogIndex {
  private engine: QirvoxEngine | null = null;
  private state: IndexState = "idle";
  private reason: string | null = null;
  private origin: string | null = null;
  private retryAt = 0;
  private cursor: ChangeCursor | null = null;
  private popularity: string | null = null;
  private builtAt: string | null = null;
  private applied = new Map<string, string>();
  private loadedAt: number | null = null;
  private syncedAt: number | null = null;
  private lastSyncError: string | null = null;
  private syncing = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly log: NonNullable<CatalogIndexOptions["log"]>;

  constructor(private readonly options: CatalogIndexOptions) {
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((event, data) => console.info(event, data));
  }

  /** The engine, when ready; otherwise starts loading and returns null. */
  ready(): QirvoxEngine | null {
    if (this.state === "ready") return this.engine;
    this.start();
    return null;
  }

  /** Why the engine is not ready, for the fallback's record. */
  unavailableReason(): string {
    if (this.state === "failed") return `failed: ${this.reason ?? "unknown"}`;
    return this.state === "starting" ? "warming" : "idle";
  }

  start() {
    if (this.state === "starting" || this.state === "ready") return;
    if (this.state === "failed" && this.now() < this.retryAt) return;
    this.state = "starting";
    void this.boot().catch((error: unknown) => {
      this.state = "failed";
      this.reason = message(error);
      this.retryAt = this.now() + (this.options.retryAfterMs ?? 5 * 60_000);
      this.log("qirvox.index", { event: "failed", reason: this.reason });
    });
  }

  status(): IndexStatus {
    let documents: number | null = null;
    try {
      documents = this.engine?.stats().documents ?? null;
    } catch {
      documents = null;
    }
    return {
      state: this.state,
      reason: this.reason,
      documents,
      origin: this.origin,
      loadedAt: this.loadedAt ? new Date(this.loadedAt).toISOString() : null,
      syncedAt: this.syncedAt ? new Date(this.syncedAt).toISOString() : null,
      lastSyncError: this.lastSyncError,
      indexVersion: this.builtAt,
      sourceVersion: this.cursor?.at ?? null,
      engineVersion: this.options.engineVersion ?? null,
    };
  }

  /** Stops syncing and frees the index (tests, shutdown). */
  close() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.engine?.close();
    this.engine = null;
    this.state = "idle";
  }

  private get snapshot() {
    return join(this.options.directory, "games.qvx");
  }
  private get metaPath() {
    return join(this.options.directory, "games.json");
  }
  private get lockPath() {
    return join(this.options.directory, "build.lock");
  }

  private async boot() {
    const native = await this.options.native();
    await mkdir(this.options.directory, { recursive: true });
    const opened =
      (await this.openSnapshot(native)) ?? (await this.buildOrWait(native));
    this.engine = opened.engine;
    this.cursor = opened.meta.cursor;
    this.popularity = opened.meta.popularity;
    this.builtAt = opened.meta.builtAt;
    this.origin = opened.origin;
    this.loadedAt = this.now();
    this.state = "ready";
    this.reason = null;
    this.log("qirvox.index", {
      event: "ready",
      origin: opened.origin,
      documents: opened.engine.stats().documents,
      indexVersion: this.builtAt,
      sourceVersion: this.cursor.at,
    });
    // Caught up at once (a snapshot may be hours old), then every minute.
    await this.sync();
    this.timer = setInterval(
      () => void this.sync(),
      this.options.syncIntervalMs ?? 60_000,
    );
    this.timer.unref?.();
  }

  /** The snapshot, if it is there, recent and readable. Meta first: see writeSnapshot. */
  private async openSnapshot(native: QirvoxNative) {
    const meta = await this.readMeta();
    if (!meta) return null;
    const age = this.now() - Date.parse(meta.builtAt);
    if (!(age >= 0 && age < (this.options.maxSnapshotAgeMs ?? 24 * 3_600_000)))
      return null;
    try {
      const engine = await native.Engine.openAsync(this.snapshot);
      return { engine, meta, origin: "snapshot" };
    } catch (error) {
      this.log("qirvox.index", {
        event: "snapshot-unreadable",
        reason: message(error),
      });
      return null;
    }
  }

  private async readMeta(): Promise<Meta | null> {
    try {
      const meta = JSON.parse(await readFile(this.metaPath, "utf8")) as Meta;
      return meta.format === 1 && meta.cursor?.at && meta.builtAt ? meta : null;
    } catch {
      return null;
    }
  }

  /**
   * One worker builds; the others wait for its snapshot rather than all
   * reading the catalogue at once. A lock older than lockStaleMs belonged to
   * a worker that died mid-build and is taken over.
   */
  private async buildOrWait(native: QirvoxNative) {
    const staleMs = this.options.lockStaleMs ?? 15 * 60_000;
    for (;;) {
      const lock = await open(this.lockPath, "wx").catch(
        (error: NodeJS.ErrnoException) => {
          if (error.code === "EEXIST") return null;
          throw error;
        },
      );
      if (lock) {
        await lock.writeFile(
          `${process.pid} ${new Date(this.now()).toISOString()}\n`,
        );
        await lock.close();
        try {
          return await this.build(native);
        } finally {
          await unlink(this.lockPath).catch(() => {});
        }
      }
      const held = await stat(this.lockPath).catch(() => null);
      if (held && this.now() - held.mtimeMs > staleMs) {
        await unlink(this.lockPath).catch(() => {});
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, 5_000).unref?.());
      const opened = await this.openSnapshot(native);
      if (opened) return opened;
    }
  }

  private async build(native: QirvoxNative) {
    const started = this.now();
    const { source } = this.options;
    // Taken before the first page, so whatever changes during the build is
    // read again by the first sync.
    const cursor = { at: await source.clock(OVERLAP_SECONDS), id: "0" };
    const popularity = cursor.at;
    const builder = new native.IndexBuilder();
    let after = "0";
    for (;;) {
      const rows = await source.games(after, PAGE);
      if (!rows.length) break;
      const lines = rows
        .map((row) => gameDocument(row, row.popularity))
        .filter((document) => document !== null)
        .map((document) => JSON.stringify(document));
      if (lines.length) builder.pushNdjson(Buffer.from(lines.join("\n")));
      after = rows[rows.length - 1].id;
      // Let requests through between pages.
      await new Promise((resolve) => setImmediate(resolve));
    }
    const engine = await builder.finishAsync();
    const meta: Meta = {
      format: 1,
      cursor,
      popularity,
      builtAt: new Date(this.now()).toISOString(),
      documents: engine.stats().documents,
    };
    await this.writeSnapshot(engine, meta);
    this.log("qirvox.index", {
      event: "built",
      documents: meta.documents,
      ms: this.now() - started,
    });
    return { engine, meta, origin: "build" };
  }

  /**
   * The snapshot first (written to a temporary file and renamed by the
   * engine), then its meta (the same way). A reader reads the meta first: at
   * worst it gets an older cursor with a newer snapshot, and re-applies a
   * few changes, never the reverse.
   */
  private async writeSnapshot(engine: QirvoxEngine, meta: Meta) {
    engine.save(this.snapshot);
    const temporary = `${this.metaPath}.tmp`;
    await writeFile(temporary, JSON.stringify(meta));
    await rename(temporary, this.metaPath);
  }

  /** Applies the catalogue's changes since the cursor. Never throws. */
  async sync() {
    if (this.syncing || !this.engine || !this.cursor) return;
    this.syncing = true;
    try {
      const engine = this.engine;
      const { source } = this.options;
      let applied = 0;
      let removed = 0;
      // The first page starts OVERLAP_SECONDS before the cursor; rows already
      // applied at the same updated_at are skipped.
      let page: ChangeCursor = {
        at: new Date(
          Date.parse(this.cursor.at) - OVERLAP_SECONDS * 1000,
        ).toISOString(),
        id: "0",
      };
      for (;;) {
        const rows = await source.changed(page, 2000);
        const fresh = rows.filter(
          (row) => this.applied.get(row.id) !== row.updated_at,
        );
        const result = this.apply(engine, fresh);
        applied += result.upserted;
        removed += result.removed;
        for (const row of fresh) this.applied.set(row.id, row.updated_at);
        if (rows.length) {
          const last = rows[rows.length - 1];
          page = { at: last.updated_at, id: last.id };
          if (Date.parse(last.updated_at) > Date.parse(this.cursor.at))
            this.cursor = page;
        }
        if (rows.length < 2000) break;
      }
      if (this.popularity) {
        const { rows, latest } = await source.repopularised(this.popularity);
        applied += this.apply(engine, rows).upserted;
        this.popularity = latest;
      }
      // What lies before the overlap window can no longer be read again.
      const horizon = Date.parse(this.cursor.at) - OVERLAP_SECONDS * 1000;
      for (const [id, at] of this.applied)
        if (Date.parse(at) < horizon) this.applied.delete(id);
      this.syncedAt = this.now();
      this.lastSyncError = null;
      if (applied || removed)
        this.log("qirvox.index", {
          event: "synced",
          upserted: applied,
          removed,
        });
    } catch (error) {
      this.lastSyncError = message(error);
      this.log("qirvox.index", {
        event: "sync-failed",
        reason: this.lastSyncError,
      });
    } finally {
      this.syncing = false;
    }
  }

  private apply(engine: QirvoxEngine, rows: SourceRow[]) {
    const upserts = [];
    const removals: string[] = [];
    for (const row of rows) {
      const document = gameDocument(row, row.popularity);
      if (document) upserts.push(document);
      else removals.push(row.id);
    }
    if (upserts.length) engine.upsert(upserts);
    const removed = removals.length ? engine.remove(removals) : 0;
    return { upserted: upserts.length, removed };
  }
}

function message(error: unknown) {
  return error instanceof Error
    ? error.message.split("\n")[0].slice(0, 200)
    : String(error);
}
