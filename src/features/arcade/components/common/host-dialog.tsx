"use client";

import { useEffect, useState } from "react";
import { cn } from "@/shared/utils/utils";

/**
 * How uloggd asks something while a game is on the page (`arcade.md` 4.6).
 *
 * The game owns every pixel of its frame and can draw anything there,
 * including a copy of a uloggd dialog. What it can never paint over is the
 * player bar above it, so the host's dialogs hang from the bar: they open
 * straight under it, joined to its lower edge in the accent colour, while
 * the bar marks that a request is open. A dialog drawn inside the frame
 * cannot reproduce that join, and the frame is made inert while one is open.
 *
 * The skin's header, title, description, footer and buttons are used inside
 * (`components/ui/dialog-skin.ts`); only the position and the edge differ. The
 * popup is portalled into the player itself, so it stays visible when the
 * player is fullscreen, and it reads the bar's height from
 * `--arcade-bar-bottom`, which the player measures.
 */
export function hostDialogPopupClass(className?: string) {
  return cn(
    "fixed inset-x-0 top-(--arcade-bar-bottom,0px) z-(--layer-dialog) flex flex-col gap-4",
    "max-h-[calc(100dvh-var(--arcade-bar-bottom,0px)-8px)] overflow-y-auto overscroll-contain",
    "rounded-b-16 border border-t-2 border-brand/50 border-t-brand bg-panel text-fg outline-none",
    "px-4.5 pt-5 pb-[max(20px,env(safe-area-inset-bottom))]",
    "shadow-[0_28px_80px_var(--shadow-modal)]",
    "transition-[opacity,translate] duration-(--motion-normal) ease-(--ease-out)",
    "data-[ending-style]:-translate-y-2 data-[ending-style]:opacity-0",
    "data-[starting-style]:-translate-y-2 data-[starting-style]:opacity-0",
    "sm:right-auto sm:left-1/2 sm:w-[min(540px,calc(100vw-32px))] sm:-translate-x-1/2 sm:p-6",
    "sm:data-[ending-style]:-translate-x-1/2 sm:data-[starting-style]:-translate-x-1/2",
    className,
  );
}

/**
 * The backdrop under a host dialog: it dims the game, never the bar the
 * dialog hangs from.
 */
export function hostDialogBackdropClass(className?: string) {
  return cn(
    "fixed inset-x-0 top-(--arcade-bar-bottom,0px) bottom-0 z-(--layer-dialog-backdrop) bg-black/60",
    "transition-opacity duration-(--motion-normal) ease-(--ease-out)",
    "data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
    className,
  );
}

/** One second, in which a press on the dialog's action counts for nothing. */
export const HOST_DIALOG_ARM_MS = 1000;

/**
 * Whether the dialog's action may be pressed yet.
 *
 * A game can time a dialog to open under a click or a tap the player was
 * already making, so the action ignores presses for a second after it
 * appears, and the second starts again whenever the window gains or loses
 * focus or the tab is hidden or shown. Cancelar is never held back.
 */
export function useArmedAction(open: boolean) {
  const [armed, setArmed] = useState(false);
  const [openSeen, setOpenSeen] = useState(open);
  // Disarmed on the render that opens it, before anything can be pressed.
  if (open !== openSeen) {
    setOpenSeen(open);
    setArmed(false);
  }

  useEffect(() => {
    if (!open) return;
    let timer = window.setTimeout(() => setArmed(true), HOST_DIALOG_ARM_MS);
    const restart = () => {
      setArmed(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setArmed(true), HOST_DIALOG_ARM_MS);
    };
    window.addEventListener("focus", restart);
    window.addEventListener("blur", restart);
    document.addEventListener("visibilitychange", restart);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", restart);
      window.removeEventListener("blur", restart);
      document.removeEventListener("visibilitychange", restart);
    };
  }, [open]);

  return armed;
}

/**
 * Whether a dialog may open now: never while the tab is hidden (nobody is
 * there to read it) and never while this page holds the pointer (the player
 * cannot reach the buttons, and a dialog behind a locked pointer is one they
 * would answer blind).
 *
 * A lock the game takes is not seen here: it belongs to the frame's own
 * document, and the host's `pointerLockElement` stays null. The player
 * covers that case itself, by opening a game's request only from a click in
 * its bar when the game may lock the pointer (`player/consent-wait.ts`).
 */
export function hostDialogMayOpen() {
  return !document.hidden && !document.pointerLockElement;
}

/**
 * Resolves once a dialog may open, waiting for the tab to be shown and this
 * page's pointer lock to be released. Rejects when `signal` aborts first.
 */
export function whenHostDialogMayOpen(signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    if (hostDialogMayOpen()) return resolve();
    const check = () => {
      if (!hostDialogMayOpen()) return;
      stop();
      resolve();
    };
    const abort = () => {
      stop();
      reject(signal?.reason ?? new Error("aborted"));
    };
    function stop() {
      document.removeEventListener("visibilitychange", check);
      document.removeEventListener("pointerlockchange", check);
      signal?.removeEventListener("abort", abort);
    }
    document.addEventListener("visibilitychange", check);
    document.addEventListener("pointerlockchange", check);
    signal?.addEventListener("abort", abort, { once: true });
  });
}
