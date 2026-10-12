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

/**
 * The present corrected without a step of its own: what follows from an
 * edit rather than being one (a text's box brought to the height of its
 * lines, a frame to its picture's proportions). Undo then takes the edit
 * back together with it, and redo stays as it was.
 */
export function amend(
  history: LayoutHistory,
  next: ProfileLayout,
): LayoutHistory {
  if (next === history.present) return history;
  return { ...history, present: next };
}

/** What the editor knows about its own corrections in this session. */
export type Corrections = {
  /** The owner has made an edit since the editor opened (or since it adopted the server's copy). */
  edited: boolean;
  /**
   * The published copy as corrections alone have left it, as a key: the
   * document on screen counts as published while it is exactly that.
   */
  corrected: string | null;
};

export const NO_CORRECTIONS: Corrections = { edited: false, corrected: null };

/**
 * A correction (`amend`), by what came before it: once the owner has made
 * an edit it is saved like one, since the session is saving anyway and
 * must not leave a stale height behind when it ends; before that it is not
 * saved (opening the editor saves nothing), and when nothing but
 * corrections stands between the document and the published copy it
 * still counts as published. Keys are `layoutKey`s.
 */
export function afterCorrection(
  state: Corrections,
  keys: { before: string; after: string; published: string },
): { corrections: Corrections; save: boolean } {
  if (state.edited) return { corrections: state, save: true };
  const pristine =
    keys.before === keys.published || keys.before === state.corrected;
  return {
    corrections: pristine ? { ...state, corrected: keys.after } : state,
    save: false,
  };
}

/**
 * Whether the document on screen differs from what visitors see, by keys:
 * corrections alone (`corrected`) are not a difference.
 */
export function differsFromPublished(
  current: string,
  published: string,
  corrected: string | null,
) {
  return current !== published && current !== corrected;
}

/** After a publish, what was corrected is what went live: nothing is left to count as published. */
export function afterPublish(state: Corrections): Corrections {
  return { ...state, corrected: null };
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
