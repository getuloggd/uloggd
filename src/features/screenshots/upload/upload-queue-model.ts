import type { CommentScope } from "@/features/privacy/comment-scope";
import type { Visibility } from "@/features/privacy/visibility";
import {
  galleryUploadReducer,
  refusalReach,
  type GalleryFailure,
  type GalleryItem,
  type GalleryUploadAction,
} from "@/features/screenshots/components/gallery-upload-model";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import {
  bytesGoing,
  compressFraction,
  sampleEstimate,
  startEstimate,
  type GalleryTransfer,
} from "./upload-progress";

/**
 * The gallery's upload queue, apart from the work it does: which batches
 * there are, which items wait their turn and in what order, which one is on
 * its way, and what each will be sent with. A reducer, like the dialog's own
 * (`gallery-upload-model.ts`), whose item actions it applies batch by batch,
 * so every move an upload can make is an action the unit tests replay.
 *
 * A batch is what one "Publicar na galeria" dialog holds. While the dialog
 * is open it is attached, and its cards are its view. Items handed to the
 * queue (published, or pressed "Publicar" on) go on when the dialog closes:
 * the batch is then detached, and the tray shows it. Items only being
 * written leave with the dialog, which asks first.
 *
 * Items go one at a time, across batches, in the order they were queued.
 * A refusal that stands for the rest (`refusalReach`) fails them at once.
 */

export type GalleryGame = { id: number; slug: string; name: string };

/**
 * What a queued item is published with, fixed when it was queued: the
 * dialog that set it may be closed by the time it goes.
 */
export type QueuedSend = {
  visibility: Visibility;
  commentsScope: CommentScope;
  /** The reopened draft this item publishes, and whether its picture is stored with it. */
  draft: { publicId: string; imageInDraft: boolean } | null;
};

export type GalleryBatch = {
  id: string;
  game: GalleryGame;
  /**
   * The account the batch publishes as: the page's when the dialog opened.
   * Nothing goes once the page names another (`upload-runner.ts`).
   */
  viewer: string | null;
  /** A dialog shows this batch now. */
  attached: boolean;
  items: GalleryItem[];
  /**
   * The items queued since the batch was last quiet, and how many of them
   * are settled: the dialog's "Publicando 2 de 3".
   */
  run: { total: number; done: number } | null;
};

export type GalleryQueueState = {
  batches: GalleryBatch[];
  /** Item keys still to go, in the order they were queued. */
  pending: string[];
  /** The item on its way now, compressing or being sent. */
  current: string | null;
  sends: Record<string, QueuedSend>;
  transfers: Record<string, GalleryTransfer>;
  /** The most of its compressing share each clip has filled. */
  peaks: Record<string, number>;
};

export const emptyGalleryQueue: GalleryQueueState = {
  batches: [],
  pending: [],
  current: null,
  sends: {},
  transfers: {},
  peaks: {},
};

/**
 * How long "Mudar de conta" or "Sair", once agreed to, waits for the item
 * already being sent before it calls that send back and goes anyway.
 */
export const ACCOUNT_CHANGE_WAIT_MS = 60_000;

/** How an item's turn ended. */
export type GalleryOutcome =
  | { published: { id: string; kind: ScreenshotKind } }
  | { failure: GalleryFailure }
  /**
   * Called back. `requested`: its request had left this browser, so the
   * server may have it, and it stays, cancelled, saying so. Without it
   * (waiting, being compressed, a shot still being prepared) nothing was
   * sent, and it is removed.
   */
  | { aborted: true; requested?: boolean };

export type GalleryQueueAction =
  /** A dialog opened, or opened again on the batch it had. */
  | {
      type: "attach";
      batch: Pick<GalleryBatch, "id" | "game" | "viewer" | "items">;
    }
  /** The dialog closed. */
  | { type: "detach"; id: string }
  /** One of the dialog's own actions, on its batch. */
  | { type: "item"; id: string; action: GalleryUploadAction }
  /** "Publicar": these items, with what each goes out with. */
  | { type: "enqueue"; id: string; sends: Record<string, QueuedSend> }
  | { type: "begin"; key: string }
  /** Bytes of the item's request sent, at `now`. */
  | { type: "sent"; key: string; loaded: number; total: number; now: number }
  /** Every byte sent; the server is working on it. */
  | { type: "uploaded"; key: string }
  | { type: "settle"; key: string; outcome: GalleryOutcome }
  /** A failed item, or one called back while it was sent, goes again. */
  | { type: "retry"; key: string }
  /** The account is about to change: what has not started leaves the queue. */
  | { type: "cancelPending" }
  /** The browser moved to another account: what has not started fails with why. */
  | { type: "stopPending"; failure: GalleryFailure }
  /** The tray is closed: the batches it showed that have nothing left to do go. */
  | { type: "dismiss" };

/** Whether an item was handed to the queue: anything but still being written. */
export function handedOver(item: GalleryItem) {
  return item.status.phase !== "ready";
}

/** Waiting, compressing or being sent. */
export function underWay(item: GalleryItem) {
  const { phase } = item.status;
  return phase === "waiting" || phase === "compressing" || phase === "sending";
}

/** The batch an item is in, and the item. */
export function findQueued(state: GalleryQueueState, key: string) {
  for (const batch of state.batches) {
    const item = batch.items.find((candidate) => candidate.key === key);
    if (item) return { batch, item };
  }
  return null;
}

/** Whether anything is waiting, compressing or being sent. */
export function queueWorking(state: GalleryQueueState) {
  return state.current !== null || state.pending.length > 0;
}

/**
 * What an account change would leave behind: items on their way, and
 * failed ones that would be retried as the next account.
 */
export function unsentItems(state: GalleryQueueState) {
  return state.batches.flatMap((batch) =>
    batch.items.filter(
      (item) => underWay(item) || item.status.phase === "failed",
    ),
  );
}

/** The item on its way now, once it is being sent (not compressed). */
export function itemBeingSent(state: GalleryQueueState) {
  const current = state.current ? findQueued(state, state.current) : null;
  return current?.item.status.phase === "sending" ? current.item : null;
}

/**
 * What an account change does to the queue, for its question: what has not
 * started (waiting, or being compressed) is cancelled, the item being sent
 * is waited for, and what failed is dropped with the page.
 */
export function accountChangeLoad(state: GalleryQueueState) {
  const sending = itemBeingSent(state);
  let cancelled = 0;
  let failed = 0;
  for (const item of unsentItems(state)) {
    if (item.status.phase === "failed") failed += 1;
    else if (item.key !== sending?.key) cancelled += 1;
  }
  return { cancelled, sending: sending?.kind ?? null, failed };
}

/** Whether an item's bytes are going out now: the screen's clock runs. */
export function queueSending(state: GalleryQueueState) {
  return state.current !== null && bytesGoing(state.transfers[state.current]);
}

/** The batches the tray shows: closed dialogs with items handed over. */
export function trayBatches(state: GalleryQueueState) {
  return state.batches.filter(
    (batch) => !batch.attached && batch.items.some(handedOver),
  );
}

/** A batch the tray has nothing more to say about. */
function settledQuietly(batch: GalleryBatch) {
  return batch.items.every(
    (item) =>
      item.status.phase === "published" || item.status.phase === "cancelled",
  );
}

function omit<T>(record: Record<string, T>, key: string) {
  if (!(key in record)) return record;
  const rest = { ...record };
  delete rest[key];
  return rest;
}

function withBatch(
  state: GalleryQueueState,
  id: string,
  change: (batch: GalleryBatch) => GalleryBatch | null,
): GalleryQueueState {
  let changed = false;
  const batches: GalleryBatch[] = [];
  for (const batch of state.batches) {
    if (batch.id !== id) {
      batches.push(batch);
      continue;
    }
    const next = change(batch);
    if (next !== batch) changed = true;
    if (next) batches.push(next);
  }
  return changed ? { ...state, batches } : state;
}

function batchOfKey(state: GalleryQueueState, key: string) {
  return state.batches.find((batch) =>
    batch.items.some((item) => item.key === key),
  );
}

function setStatus(
  state: GalleryQueueState,
  key: string,
  status: GalleryItem["status"],
) {
  const batch = batchOfKey(state, key);
  if (!batch) return state;
  return withBatch(state, batch.id, (current) => {
    const items = galleryUploadReducer(current, {
      type: "status",
      key,
      status,
    }).items;
    return items === current.items ? current : { ...current, items };
  });
}

/** Forgets what was kept for items no longer in any batch. */
function prune(state: GalleryQueueState): GalleryQueueState {
  const keys = new Set(
    state.batches.flatMap((batch) => batch.items.map((item) => item.key)),
  );
  const keep = <T>(record: Record<string, T>) => {
    const entries = Object.entries(record);
    const kept = entries.filter(([key]) => keys.has(key));
    return kept.length === entries.length ? record : Object.fromEntries(kept);
  };
  const pending = state.pending.filter((key) => keys.has(key));
  const current =
    state.current !== null && keys.has(state.current) ? state.current : null;
  const sends = keep(state.sends);
  const transfers = keep(state.transfers);
  const peaks = keep(state.peaks);
  if (
    pending.length === state.pending.length &&
    current === state.current &&
    sends === state.sends &&
    transfers === state.transfers &&
    peaks === state.peaks
  )
    return state;
  return { ...state, pending, current, sends, transfers, peaks };
}

/**
 * Ends a batch's run once none of its items is waiting or on its way, and
 * takes out of its count what left the queue without settling.
 */
function quietRuns(state: GalleryQueueState): GalleryQueueState {
  let changed = false;
  const batches = state.batches.map((batch) => {
    if (!batch.run) return batch;
    const busy = batch.items.some(
      (item) => state.pending.includes(item.key) || state.current === item.key,
    );
    if (busy) return batch;
    changed = true;
    return { ...batch, run: null };
  });
  return changed ? { ...state, batches } : state;
}

function countDone(
  state: GalleryQueueState,
  keys: string[],
): GalleryQueueState {
  let next = state;
  for (const key of keys) {
    const batch = batchOfKey(next, key);
    if (!batch?.run) continue;
    next = withBatch(next, batch.id, (current) =>
      current.run
        ? { ...current, run: { ...current.run, done: current.run.done + 1 } }
        : current,
    );
  }
  return next;
}

function countLeft(
  state: GalleryQueueState,
  keys: string[],
): GalleryQueueState {
  let next = state;
  for (const key of keys) {
    const batch = batchOfKey(next, key);
    if (!batch?.run) continue;
    next = withBatch(next, batch.id, (current) =>
      current.run
        ? {
            ...current,
            run: {
              ...current.run,
              total: Math.max(current.run.done, current.run.total - 1),
            },
          }
        : current,
    );
  }
  return next;
}

/** Removes items from their batches; a detached batch left with nothing goes too. */
function removeItems(
  state: GalleryQueueState,
  keys: string[],
): GalleryQueueState {
  if (!keys.length) return state;
  const gone = new Set(keys);
  let next = countLeft(state, keys);
  next = {
    ...next,
    batches: next.batches.flatMap((batch) => {
      const items = batch.items.filter((item) => !gone.has(item.key));
      if (items.length === batch.items.length) return [batch];
      if (!items.length && !batch.attached) return [];
      return [{ ...batch, items }];
    }),
  };
  return prune(next);
}

/** The pending items a refusal stands for, failed with it. */
function failReached(
  state: GalleryQueueState,
  failure: GalleryFailure,
): GalleryQueueState {
  const reach = refusalReach(failure);
  if (!reach) return state;
  const reached = state.pending.filter(
    (key) => reach === "all" || findQueued(state, key)?.item.kind === "clip",
  );
  if (!reached.length) return state;
  let next: GalleryQueueState = {
    ...state,
    pending: state.pending.filter((key) => !reached.includes(key)),
  };
  for (const key of reached)
    next = setStatus(next, key, { phase: "failed", failure });
  return countDone(next, reached);
}

function reduce(
  state: GalleryQueueState,
  action: GalleryQueueAction,
): GalleryQueueState {
  switch (action.type) {
    case "attach": {
      if (state.batches.some((batch) => batch.id === action.batch.id))
        return withBatch(state, action.batch.id, (batch) =>
          batch.attached ? batch : { ...batch, attached: true },
        );
      return {
        ...state,
        batches: [
          ...state.batches,
          { ...action.batch, attached: true, run: null },
        ],
      };
    }
    case "detach": {
      const batch = state.batches.find((one) => one.id === action.id);
      if (!batch) return state;
      // What was only being written leaves with the dialog. What the dialog
      // already showed settled is not news for the tray.
      const items = batch.items.filter(handedOver);
      const keep = items.some(
        (item) => underWay(item) || item.status.phase === "failed",
      );
      const batches = state.batches.flatMap((one) => {
        if (one.id === action.id)
          return keep ? [{ ...one, items, attached: false }] : [];
        // A batch the tray finished with makes room for this one.
        if (keep && !one.attached && settledQuietly(one)) return [];
        return [one];
      });
      return prune({ ...state, batches });
    }
    case "item": {
      const { action: inner } = action;
      if (inner.type === "remove") {
        // The item on its way is called back by the runner, whose answer
        // removes it (`settle`).
        if (state.current === inner.key) return state;
        const found = findQueued(state, inner.key);
        if (!found || found.batch.id !== action.id) return state;
        const left = galleryUploadReducer(found.batch, inner);
        if (left.items === found.batch.items) return state;
        return removeItems(state, [inner.key]);
      }
      let next = withBatch(state, action.id, (batch) => {
        const items = galleryUploadReducer(batch, inner).items;
        return items === batch.items ? batch : { ...batch, items };
      });
      if (
        inner.type === "status" &&
        inner.status.phase === "compressing" &&
        next !== state
      ) {
        const peak = Math.max(
          next.peaks[inner.key] ?? 0,
          compressFraction(inner.status.state, inner.status.progress),
        );
        next = { ...next, peaks: { ...next.peaks, [inner.key]: peak } };
      }
      return next;
    }
    case "enqueue": {
      const batch = state.batches.find((one) => one.id === action.id);
      if (!batch) return state;
      const fresh = Object.keys(action.sends).filter(
        (key) =>
          !state.pending.includes(key) &&
          state.current !== key &&
          batch.items.some(
            (item) =>
              item.key === key &&
              (item.status.phase === "ready" || item.status.phase === "failed"),
          ),
      );
      if (!fresh.length) return state;
      const queued = galleryUploadReducer(batch, {
        type: "queue",
        keys: fresh,
      }).items;
      const sends = { ...state.sends };
      for (const key of fresh) sends[key] = action.sends[key];
      return withBatch(
        { ...state, pending: [...state.pending, ...fresh], sends },
        action.id,
        (current) => ({
          ...current,
          items: queued,
          run: {
            total: (current.run?.total ?? 0) + fresh.length,
            done: current.run?.done ?? 0,
          },
        }),
      );
    }
    case "begin": {
      if (state.current !== null || state.pending[0] !== action.key)
        return state;
      const pending = state.pending.slice(1);
      const found = findQueued(state, action.key);
      return {
        ...state,
        pending,
        current: found ? action.key : null,
      };
    }
    case "sent": {
      if (state.current !== action.key) return state;
      const found = findQueued(state, action.key);
      if (found?.item.status.phase !== "sending") return state;
      const before = state.transfers[action.key];
      const estimate = sampleEstimate(
        before && before.total === action.total
          ? before.estimate
          : // The first report is where the count starts: the bytes before
            // it went in a time nobody measured.
            startEstimate(action.now, action.loaded),
        action.now,
        action.loaded,
        action.total,
      );
      const transfer: GalleryTransfer = {
        loaded: action.loaded,
        total: action.total,
        processing: false,
        estimate,
      };
      const next = {
        ...state,
        transfers: { ...state.transfers, [action.key]: transfer },
      };
      return setStatus(next, action.key, {
        phase: "sending",
        progress: Math.min(
          100,
          Math.floor((action.loaded / Math.max(1, action.total)) * 100),
        ),
      });
    }
    case "uploaded": {
      if (state.current !== action.key) return state;
      const transfer = state.transfers[action.key];
      const next = transfer
        ? {
            ...state,
            transfers: {
              ...state.transfers,
              [action.key]: { ...transfer, processing: true },
            },
          }
        : state;
      return setStatus(next, action.key, { phase: "sending", progress: null });
    }
    case "settle": {
      const found = findQueued(state, action.key);
      let next: GalleryQueueState =
        state.current === action.key ? { ...state, current: null } : state;
      if (!found) return next;
      const { outcome } = action;
      next = { ...next, peaks: omit(next.peaks, action.key) };
      if ("published" in outcome) {
        next = setStatus(next, action.key, {
          phase: "published",
          ...outcome.published,
        });
        return countDone(next, [action.key]);
      }
      if ("failure" in outcome) {
        next = setStatus(
          { ...next, transfers: omit(next.transfers, action.key) },
          action.key,
          { phase: "failed", failure: outcome.failure },
        );
        next = countDone(next, [action.key]);
        return failReached(next, outcome.failure);
      }
      // Called back. Its request had left, so the server may have it: it
      // stays, said so. Before that nothing left this browser.
      if (outcome.requested && found.item.status.phase === "sending") {
        next = setStatus(
          { ...next, transfers: omit(next.transfers, action.key) },
          action.key,
          { phase: "cancelled" },
        );
        return countDone(next, [action.key]);
      }
      return removeItems(next, [action.key]);
    }
    case "retry": {
      const found = findQueued(state, action.key);
      const send = state.sends[action.key];
      if (!found || !send) return state;
      const { phase } = found.item.status;
      if (phase !== "failed" && phase !== "cancelled") return state;
      const ready =
        phase === "cancelled"
          ? setStatus(state, action.key, { phase: "ready" })
          : state;
      return reduce(ready, {
        type: "enqueue",
        id: found.batch.id,
        sends: { [action.key]: send },
      });
    }
    case "cancelPending":
      if (!state.pending.length) return state;
      return removeItems({ ...state, pending: [] }, state.pending);
    case "stopPending": {
      if (!state.pending.length) return state;
      const stopped = state.pending;
      let next: GalleryQueueState = { ...state, pending: [] };
      for (const key of stopped)
        next = setStatus(next, key, {
          phase: "failed",
          failure: action.failure,
        });
      return countDone(next, stopped);
    }
    case "dismiss": {
      const batches = state.batches.filter(
        (batch) => batch.attached || batch.items.some(underWay),
      );
      if (batches.length === state.batches.length) return state;
      return prune({ ...state, batches });
    }
  }
}

export function galleryQueueReducer(
  state: GalleryQueueState,
  action: GalleryQueueAction,
): GalleryQueueState {
  return quietRuns(reduce(state, action));
}
