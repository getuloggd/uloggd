import type {
  LayoutMediaErrorKind,
  LayoutMediaProgress,
} from "./layout-media-client";

/**
 * The lines the media library shows for the files on their way, as plain
 * functions over the list so the order of events (progress after a cancel,
 * a cancel after the answer) can be tested apart from the component.
 */

export type PendingUpload = {
  key: number;
  name: string;
  progress: LayoutMediaProgress | null;
  error: string | null;
};

/** A file starts on its way: a line at the end, with nothing sent yet. */
export function startPending(
  list: readonly PendingUpload[],
  key: number,
  name: string,
): PendingUpload[] {
  return [...list, { key, name, progress: null, error: null }];
}

/**
 * How far a file has gone. Only a line that is still there moves: one that
 * was cancelled or has landed never comes back from a late progress event.
 */
export function progressPending(
  list: readonly PendingUpload[],
  key: number,
  progress: LayoutMediaProgress,
): PendingUpload[] {
  return list.map((entry) =>
    entry.key === key && !entry.error ? { ...entry, progress } : entry,
  );
}

/** A line goes: the file landed, was cancelled, or its failure was read. */
export function dropPending(
  list: readonly PendingUpload[],
  key: number,
): PendingUpload[] {
  return list.filter((entry) => entry.key !== key);
}

/**
 * How an upload that did not land ends, for its line. A cancel goes at once
 * and says nothing: the owner asked for it. It is offered only while the
 * file is being sent; once the server is processing it, the server records
 * it whatever the browser does, so the editor no longer offers to cancel
 * (and closing the editor then leaves it in the gallery, where it can be
 * removed). Any other failure keeps its line with the reason, to be
 * read, until `dropPending` takes it away.
 */
export function failPending(
  list: readonly PendingUpload[],
  key: number,
  kind: LayoutMediaErrorKind,
  message: string,
): PendingUpload[] {
  if (kind === "cancelled") return dropPending(list, key);
  return list.map((entry) =>
    entry.key === key ? { ...entry, error: message } : entry,
  );
}

/** Whether a failure is said aloud: everything but a cancel. */
export function uploadFailureIsSaid(kind: LayoutMediaErrorKind) {
  return kind !== "cancelled";
}
