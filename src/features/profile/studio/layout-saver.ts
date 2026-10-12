import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";
import type { LayoutIssue } from "@/features/profile/layout/layout-validation";
import { ApiError } from "@/shared/api/api-client";

/**
 * The editor's autosave, without React.
 *
 * Edits arrive as whole layouts; the saver waits for a pause, sends the latest
 * one with the version it was based on, and only says "saved" once the server
 * has answered and nothing newer is waiting. One request at a time: an edit
 * made while a save is in flight is sent after it, with the version that save
 * returned, so an older request can never land after a newer one.
 *
 * Failures are told apart because they need different things from the owner:
 * - the network or the server failed: keep the edit and retry, backing off;
 * - the server refused the document: say why, and wait for the next edit;
 * - somebody else saved first (another tab, another device): stop, and let
 *   the owner choose between reloading theirs and keeping this one;
 * - the session ended: stop, and say so.
 * In none of them is the edit thrown away.
 */

export type SaveResult = { version: number; updated_at: string | null };
export type SaveFn = (
  layout: ProfileLayout,
  version: number,
) => Promise<SaveResult>;

export type SaveStatus =
  | { state: "saved"; at: string | null }
  | { state: "pending" }
  | { state: "saving" }
  | { state: "retrying"; attempt: number; delay: number }
  | { state: "invalid"; issues: LayoutIssue[]; message: string }
  | { state: "conflict"; serverVersion: number }
  | { state: "denied" };

type Timers = {
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (handle: unknown) => void;
};

export const AUTOSAVE_DELAY = 1_500;
export const RETRY_DELAYS = [2_000, 5_000, 15_000, 30_000] as const;

export class LayoutSaver {
  private version: number;
  private pending: ProfileLayout | null = null;
  private inFlight: Promise<void> | null = null;
  private timer: unknown = null;
  private attempt = 0;
  private halted: "invalid" | "conflict" | "denied" | null = null;
  private current: SaveStatus;
  private readonly save: SaveFn;
  private readonly onStatus: (status: SaveStatus) => void;
  private readonly delay: number;
  private readonly timers: Timers;

  constructor(options: {
    version: number;
    savedAt?: string | null;
    save: SaveFn;
    onStatus: (status: SaveStatus) => void;
    delay?: number;
    timers?: Timers;
  }) {
    this.version = options.version;
    this.save = options.save;
    this.onStatus = options.onStatus;
    this.delay = options.delay ?? AUTOSAVE_DELAY;
    this.timers = options.timers ?? {
      setTimeout: (run, ms) => globalThis.setTimeout(run, ms),
      clearTimeout: (handle) =>
        globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    this.current = { state: "saved", at: options.savedAt ?? null };
  }

  get status() {
    return this.current;
  }

  /** The version the next save will be based on. */
  get baseVersion() {
    return this.version;
  }

  /** Whether leaving now would lose something. */
  get unsaved() {
    return this.pending !== null || this.inFlight !== null;
  }

  private emit(status: SaveStatus) {
    this.current = status;
    this.onStatus(status);
  }

  private schedule(ms: number) {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = this.timers.setTimeout(() => {
      this.timer = null;
      void this.run();
    }, ms);
  }

  /** A new document from the editor. */
  change(layout: ProfileLayout) {
    this.pending = layout;
    // A conflict or an ended session still stands after another edit; a
    // refusal does not, because the edit may be the fix.
    if (this.halted === "conflict" || this.halted === "denied") return;
    this.halted = null;
    this.attempt = 0;
    this.emit({ state: "pending" });
    this.schedule(this.delay);
  }

  private async run() {
    if (this.inFlight || !this.pending || this.halted) return;
    const layout = this.pending;
    this.pending = null;
    this.emit({ state: "saving" });
    let settle!: () => void;
    this.inFlight = new Promise<void>((resolve) => (settle = resolve));
    try {
      const result = await this.save(layout, this.version);
      this.version = result.version;
      this.attempt = 0;
      // An edit made during the flight already has its pause timer running:
      // keep it, or continuous editing would save once per round trip.
      if (this.pending) {
        if (this.timer === null) this.schedule(0);
      } else this.emit({ state: "saved", at: result.updated_at });
    } catch (error) {
      // Put the unsent document back unless a newer one replaced it meanwhile.
      this.pending ??= layout;
      this.fail(error);
    } finally {
      this.inFlight = null;
      settle();
    }
  }

  private fail(error: unknown) {
    if (error instanceof ApiError && error.status === 409) {
      this.halted = "conflict";
      const serverVersion = Number(error.extra.version);
      this.emit({
        state: "conflict",
        serverVersion: Number.isInteger(serverVersion) ? serverVersion : -1,
      });
      return;
    }
    if (error instanceof ApiError && error.status === 400) {
      this.halted = "invalid";
      const issues = Array.isArray(error.extra.issues)
        ? (error.extra.issues as LayoutIssue[])
        : [];
      this.emit({ state: "invalid", issues, message: error.message });
      return;
    }
    if (
      error instanceof ApiError &&
      (error.status === 401 || error.status === 403)
    ) {
      this.halted = "denied";
      this.emit({ state: "denied" });
      return;
    }
    // The network, a server error or a rate limit: the edit is fine, try again.
    const retryAfter =
      error instanceof ApiError && error.status === 429
        ? Number(error.extra.retry_after) * 1000
        : NaN;
    const delay = Number.isFinite(retryAfter)
      ? Math.max(retryAfter, RETRY_DELAYS[0])
      : RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)];
    this.attempt++;
    this.emit({ state: "retrying", attempt: this.attempt, delay });
    this.schedule(delay);
  }

  /** Try a failed save now, e.g. when the browser comes back online. */
  retry() {
    if (this.halted || !this.pending || this.inFlight) return;
    this.schedule(0);
  }

  /**
   * Sends anything waiting and resolves once nothing is: true when the server
   * has everything, false when a save is stopped on a problem. Publishing
   * waits on this so it never publishes an older draft than the one on screen.
   */
  async flush(): Promise<boolean> {
    if (this.timer !== null) {
      this.timers.clearTimeout(this.timer);
      this.timer = null;
    }
    for (;;) {
      if (this.inFlight) await this.inFlight;
      if (this.halted) return false;
      if (!this.pending) return this.current.state === "saved";
      await this.run();
      // A failure that will be retried later fails the flush now rather than
      // spinning: the retry is already scheduled.
      if (this.current.state === "retrying") return false;
    }
  }

  /** After a conflict: keep this editor's document, based on the server's version. */
  overwrite(serverVersion: number) {
    if (this.halted !== "conflict") return;
    this.halted = null;
    this.version = serverVersion;
    this.attempt = 0;
    if (this.pending) this.schedule(0);
    else this.emit({ state: "saved", at: null });
  }

  /**
   * After the session ended and the owner signed in again (in another tab,
   * since leaving this one would lose the edit): try the save again. If the
   * session is still gone the save is refused again and says so.
   */
  resume() {
    if (this.halted !== "denied") return;
    this.halted = null;
    this.attempt = 0;
    if (this.pending) {
      this.emit({ state: "pending" });
      this.schedule(0);
    } else this.emit({ state: "saved", at: null });
  }

  /** After a reload or a reset: the server's document is the editor's again. */
  rebase(version: number, savedAt: string | null = null) {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
    this.pending = null;
    this.halted = null;
    this.attempt = 0;
    this.version = version;
    this.emit({ state: "saved", at: savedAt });
  }

  dispose() {
    if (this.timer !== null) this.timers.clearTimeout(this.timer);
    this.timer = null;
  }
}

/**
 * Publishing what is on screen, without React. The document on screen is
 * handed to the saver first, every time: the editor's own corrections (a
 * box brought to its content's height, a frame to its picture's
 * proportions) are not saved by themselves, so the stored draft may lag
 * behind what the owner sees, and publishing it as stored would put that
 * older copy live while the editor says it is published. Then the saver is
 * flushed until the server holds exactly that (an edit made meanwhile is
 * sent after it, so the document is read again after each flush), and only
 * then is the saved version published. Answers what went live and the
 * server's answer, or null when the draft could not be saved; the publish
 * request's own failure (a conflict) is the caller's to read.
 */
export async function publishPresent<Answer>(
  saver: Pick<LayoutSaver, "change" | "flush" | "unsaved" | "baseVersion">,
  present: () => ProfileLayout,
  post: (version: number) => Promise<Answer>,
): Promise<{ layout: ProfileLayout; answer: Answer } | null> {
  saver.change(present());
  // Edits made while a save is in flight are sent after it; keep flushing
  // until the server holds exactly what is on screen.
  for (let attempt = 0; attempt < 3; attempt++) {
    if (!(await saver.flush())) return null;
    if (!saver.unsaved) break;
  }
  if (saver.unsaved || saver.baseVersion === 0) return null;
  const layout = present();
  return { layout, answer: await post(saver.baseVersion) };
}
