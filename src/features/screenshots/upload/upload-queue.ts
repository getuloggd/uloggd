"use client";

import { useSyncExternalStore } from "react";
import type {
  GalleryFailure,
  GalleryUploadAction,
} from "@/features/screenshots/components/gallery-upload-model";
import {
  ACCOUNT_CHANGE_WAIT_MS,
  emptyGalleryQueue,
  findQueued,
  galleryQueueReducer,
  itemBeingSent,
  queueWorking,
  unsentItems,
  type GalleryBatch,
  type GalleryQueueAction,
  type GalleryQueueState,
  type QueuedSend,
} from "./upload-queue-model";

/**
 * The gallery's upload queue for the whole tab: one store, in this module,
 * outside any component, so it outlives the dialog that filled it and every
 * client-side navigation (`docs/architecture/media.md`, "The upload queue").
 * The dialog reads and edits its batch here; the tray, mounted by the locale
 * layout over every page, shows what the closed dialogs left going.
 *
 * This module holds the state and the questions. The work (compressing,
 * sending) is `upload-runner.ts`, which the dialog loads and which registers
 * itself here, so the layout's tray never carries the encoder and the
 * upload pipeline into pages that never upload.
 */

let state: GalleryQueueState = emptyGalleryQueue;
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function emit() {
  for (const listener of listeners) listener();
}

export function getGalleryQueue() {
  return state;
}

/** The blob addresses of the items that left, which nothing shows any more. */
function revokeLeft(before: GalleryQueueState, after: GalleryQueueState) {
  if (typeof URL === "undefined" || !URL.revokeObjectURL) return;
  const kept = new Set(
    after.batches.flatMap((batch) =>
      batch.items.map((item) => item.previewUrl),
    ),
  );
  for (const batch of before.batches)
    for (const item of batch.items)
      if (item.previewUrl.startsWith("blob:") && !kept.has(item.previewUrl))
        URL.revokeObjectURL(item.previewUrl);
}

export function dispatchGalleryQueue(action: GalleryQueueAction) {
  const before = state;
  const after = galleryQueueReducer(before, action);
  if (after === before) return;
  state = after;
  revokeLeft(before, after);
  emit();
}

export function useGalleryQueue() {
  return useSyncExternalStore(
    subscribe,
    getGalleryQueue,
    () => emptyGalleryQueue,
  );
}

export function useGalleryBatch(id: string) {
  return useSyncExternalStore(
    subscribe,
    () => state.batches.find((batch) => batch.id === id) ?? null,
    () => null,
  );
}

// The work in progress: the runner, and a way to call back each item.
let runner: (() => void) | null = null;
const controllers = new Map<string, AbortController>();
// Why an item was called back, when it should fail rather than vanish.
const abortReasons = new Map<string, GalleryFailure>();

/** Set once by `upload-runner.ts` when it loads. */
export function registerGalleryRunner(run: () => void) {
  runner = run;
}

/** A controller for the item about to go, through which it is called back. */
export function itemController(key: string) {
  const controller = new AbortController();
  controllers.set(key, controller);
  return controller;
}

export function releaseItemController(
  key: string,
  controller: AbortController,
) {
  if (controllers.get(key) === controller) controllers.delete(key);
}

/** Why the item was called back, once, or null when it was the member. */
export function takeAbortReason(key: string) {
  const reason = abortReasons.get(key) ?? null;
  abortReasons.delete(key);
  return reason;
}

function abortItem(key: string, reason?: GalleryFailure) {
  if (reason) abortReasons.set(key, reason);
  controllers.get(key)?.abort();
}

export function attachGalleryBatch(
  batch: Pick<GalleryBatch, "id" | "game" | "viewer" | "items">,
) {
  dispatchGalleryQueue({ type: "attach", batch });
}

export function detachGalleryBatch(id: string) {
  dispatchGalleryQueue({ type: "detach", id });
}

export function editGalleryBatch(id: string, action: GalleryUploadAction) {
  dispatchGalleryQueue({ type: "item", id, action });
}

/** "Publicar": the items join the queue, which starts if it was idle. */
export function queueGalleryItems(
  id: string,
  sends: Record<string, QueuedSend>,
) {
  leaving = false;
  dispatchGalleryQueue({ type: "enqueue", id, sends });
  runner?.();
}

export function retryGalleryItem(key: string) {
  leaving = false;
  dispatchGalleryQueue({ type: "retry", key });
  runner?.();
}

/**
 * Removes an item that has not gone: from the queue, from its compression,
 * or from its preparation. One whose request has left is called back and
 * stays, cancelled, since the server may still publish it (`settle`).
 */
export function cancelGalleryItem(key: string) {
  if (state.current === key) {
    abortItem(key);
    return;
  }
  const found = findQueued(state, key);
  if (found)
    dispatchGalleryQueue({
      type: "item",
      id: found.batch.id,
      action: { type: "remove", key },
    });
}

/** The tray closed by the member: what is finished goes. */
export function dismissGalleryUploads() {
  dispatchGalleryQueue({ type: "dismiss" });
}

/**
 * Set once an account change the member agreed to is about to happen: the
 * page is about to load again, and must not ask a second time. Cleared when
 * that change fails (`galleryAccountChangeFailed`), since the page stays.
 */
let leaving = false;

/** Whether closing or reloading the tab now should ask first. */
export function galleryUploadsHoldPage() {
  return queueWorking(state) && !leaving;
}

/**
 * The switch or sign-out agreed to did not happen (refused, rate limited,
 * no network): the page stays as this account, so the next change asks
 * again and closing the tab while something goes warns again.
 */
export function galleryAccountChangeFailed() {
  if (!leaving) return;
  leaving = false;
  emit();
}

/**
 * Stops what has not started, as the account is about to change: what
 * waits leaves the queue, and a clip being compressed (none of it sent) is
 * called back with it. The item being sent is left alone; the change waits
 * for it (`confirmGalleryAccountChange`).
 */
function stopForAccountChange() {
  dispatchGalleryQueue({ type: "cancelPending" });
  const current = state.current ? findQueued(state, state.current) : null;
  if (current && current.item.status.phase !== "sending")
    abortItem(current.item.key);
}

/**
 * Another tab moved the browser to another account, and this one is about
 * to follow: nothing more goes from here, and what was waiting says why.
 */
export function stopGalleryUploadsForAccount() {
  const failure: GalleryFailure = { code: "account_changed" };
  dispatchGalleryQueue({ type: "stopPending", failure });
  const current = state.current ? findQueued(state, state.current) : null;
  if (current && current.item.status.phase !== "sending")
    abortItem(current.item.key, failure);
}

export type GalleryAccountQuestion = {
  kind: "switch" | "signout";
  /**
   * "asking", the question itself. "finishing", agreed to: what had not
   * started is cancelled, and the change waits for the item being sent.
   */
  stage: "asking" | "finishing";
  /** While finishing, the key of the item the change waits for. */
  sending: string | null;
  /**
   * Asking, yes or no. Finishing, yes is "Mudar agora" (that send is called
   * back and the change goes) and no stays on this account.
   */
  answer: (go: boolean) => void;
};

let question: GalleryAccountQuestion | null = null;

/** The question waiting for its answer, or null. */
export function getGalleryAccountQuestion() {
  return question;
}

export function useGalleryAccountQuestion() {
  return useSyncExternalStore(subscribe, getGalleryAccountQuestion, () => null);
}

/** Whether "Mudar de conta" or "Sair" would ask first now. */
function accountChangeAsks() {
  return !leaving && unsentItems(state).length > 0;
}

/**
 * For a menu row that stays open while it works ("Sair" shows its spinner
 * in place): it closes instead when the question is coming, which opens
 * over the page rather than under the menu.
 */
export function useGalleryAccountChangeAsks() {
  return useSyncExternalStore(subscribe, accountChangeAsks, () => false);
}

/**
 * Asked by "Mudar de conta" and "Sair" before they act; resolves true when
 * the change may go. The session cookie decides whose gallery a request
 * lands in, and the change ends in a full load that takes the queue with
 * it, so nothing queued may be left behind unawares. With nothing unsent it
 * answers yes at once; otherwise the tray asks, saying what happens to each
 * item.
 *
 * A yes cancels what has not started. An item already being sent would be
 * cut off by the load (the server gets part of its body and publishes
 * nothing), so the change waits for it to be published or to fail, for at
 * most `ACCOUNT_CHANGE_WAIT_MS`. Past that, or on "Mudar agora", the send
 * is called back on purpose and the change goes; one whose every byte had
 * reached the server may still be published. "Ficar nesta conta" keeps it
 * going and the account as it is.
 */
export function confirmGalleryAccountChange(
  kind: GalleryAccountQuestion["kind"],
): Promise<boolean> {
  if (!accountChangeAsks()) return Promise.resolve(true);
  question?.answer(false);
  return new Promise((resolve) => {
    let ended = false;
    let waitingFor: string | null = null;
    let stopWaiting = () => {};
    const end = (go: boolean) => {
      if (ended) return;
      ended = true;
      stopWaiting();
      question = null;
      if (go) leaving = true;
      emit();
      resolve(go);
    };
    const show = (stage: GalleryAccountQuestion["stage"]) => {
      question = { kind, stage, sending: waitingFor, answer };
      emit();
    };
    function answer(go: boolean) {
      if (ended) return;
      if (!go) return end(false);
      if (waitingFor) {
        abortItem(waitingFor);
        return end(true);
      }
      stopForAccountChange();
      const sending = itemBeingSent(state);
      if (!sending) return end(true);
      waitingFor = sending.key;
      show("finishing");
      const timer = setTimeout(() => answer(true), ACCOUNT_CHANGE_WAIT_MS);
      // Settled (published, failed, or called back): it is no longer the
      // item on its way.
      const unsubscribe = subscribe(() => {
        if (state.current !== sending.key) queueMicrotask(() => end(true));
      });
      stopWaiting = () => {
        clearTimeout(timer);
        unsubscribe();
      };
    }
    show("asking");
  });
}
