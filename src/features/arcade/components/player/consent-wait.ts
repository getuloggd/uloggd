import { whenHostDialogMayOpen } from "../common/host-dialog";

export type ConsentWait = {
  /** What the bar shows meanwhile: Responder, or only a note. */
  waiting: "click" | "tab";
  /** Resolves when the dialog may open; rejects when the request is dropped. */
  ready: Promise<void>;
  /** The bar's Responder, for a game that may hold the pointer. */
  answer: (() => void) | null;
};

/**
 * When a game's request may open its dialog: never over a hidden tab or a
 * locked pointer (`arcade.md` 4.6). The host cannot see a lock the game
 * takes, since it belongs to the frame's document. So a game that may lock
 * the pointer never has the dialog opened for it: the player opens it with
 * Responder in the bar, which only a free pointer can click, on a tab that
 * is shown. Any other game waits only for the tab to be shown.
 */
export function consentWait(
  capabilities: readonly string[],
  signal: AbortSignal,
): ConsentWait {
  if (!capabilities.includes("pointer-lock"))
    return {
      waiting: "tab",
      ready: whenHostDialogMayOpen(signal),
      answer: null,
    };
  let answer: () => void = () => {};
  const ready = new Promise<void>((resolve, reject) => {
    answer = resolve;
    if (signal.aborted) return reject(signal.reason);
    signal.addEventListener("abort", () => reject(signal.reason), {
      once: true,
    });
  });
  return { waiting: "click", ready, answer };
}
