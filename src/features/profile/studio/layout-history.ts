import type { ProfileLayout } from "@/features/profile/layout/layout-blocks";

/**
 * Undo and redo for the editor, as plain data.
 *
 * Every entry is a whole layout: the operations never mutate, so keeping the
 * previous document costs a reference, and undoing is putting it back. The
 * history is bounded, and a run of edits to the same thing (typing a title,
 * dragging a divider across several twelfths) becomes one step when the edits
 * share a key and arrive close together, so undo takes back what somebody
 * did rather than every keystroke.
 *
 * Undo only changes the editor's document. It goes to the server through the
 * same save as any other edit, validated and version-checked like one.
 */

export const HISTORY_LIMIT = 100;
/** Edits with the same key closer together than this are one step. */
export const COALESCE_MS = 1_200;

export type LayoutHistory = {
  past: ProfileLayout[];
  present: ProfileLayout;
  future: ProfileLayout[];
  /** What the last step changed and when, for coalescing. */
  last: { key: string; at: number } | null;
};

export function startHistory(present: ProfileLayout): LayoutHistory {
  return { past: [], present, future: [], last: null };
}

export function record(
  history: LayoutHistory,
  next: ProfileLayout,
  options: { key?: string; at: number },
): LayoutHistory {
  if (next === history.present) return history;
  const { key, at } = options;
  const coalesce =
    key !== undefined &&
    history.last?.key === key &&
    at - history.last.at < COALESCE_MS &&
    history.past.length > 0;
  return {
    past: coalesce
      ? history.past
      : [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: [],
    last: key === undefined ? null : { key, at },
  };
}

export function undo(history: LayoutHistory): LayoutHistory {
  const previous = history.past.at(-1);
  if (!previous) return history;
  return {
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
    last: null,
  };
}

export function redo(history: LayoutHistory): LayoutHistory {
  const [next, ...rest] = history.future;
  if (!next) return history;
  return {
    past: [...history.past, history.present].slice(-HISTORY_LIMIT),
    present: next,
    future: rest,
    last: null,
  };
}

/** Replaces the document without a step, e.g. after reloading from the server. */
export function resetHistory(present: ProfileLayout): LayoutHistory {
  return startHistory(present);
}
