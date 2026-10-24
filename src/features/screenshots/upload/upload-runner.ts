"use client";

import {
  canEncodeClips,
  encodeClip,
  isClipEncodeAbort,
} from "@/features/media/clip-encoder/clip-encoder";
import { ClipEncodeError } from "@/features/media/clip-encoder/clip-rules";
import { prepareImageUpload } from "@/features/media/prepare-image-upload";
import { requestMineralCheck } from "@/features/wallet/mineral-check";
import { posterForUpload } from "@/features/screenshots/components/clip-trim";
import {
  clipEncodeRequest,
  clipSignature,
  readPublishAnswer,
  type GalleryFailure,
  type GalleryItem,
  type GalleryItemStatus,
} from "@/features/screenshots/components/gallery-upload-model";
import { postWithProgress } from "@/features/settings/components/image-upload-progress";
import { api, settle } from "@/shared/api/api-client";
import { pageViewer } from "@/shared/api/viewer-header";
import { announceGalleryPublished } from "./gallery-published";
import {
  dispatchGalleryQueue,
  editGalleryBatch,
  getGalleryQueue,
  itemController,
  queueGalleryItems,
  registerGalleryRunner,
  releaseItemController,
  takeAbortReason,
} from "./upload-queue";
import {
  findQueued,
  type GalleryBatch,
  type GalleryOutcome,
  type QueuedSend,
} from "./upload-queue-model";

/**
 * The upload queue's work: each item in turn, the way the dialog used to
 * publish its own (`docs/architecture/media.md`). A clip is compressed in
 * this browser first (one at a time, never before its turn, since every
 * change to its cut would throw a compression away), a shot is prepared,
 * and the item goes to `POST /api/screenshots` with its byte counts read
 * as it goes. The queue's reducer decides what a refusal means for the rest.
 *
 * Loaded by the dialog; it registers itself with the queue when it loads.
 */

/** The code a failed preparation or send stands for. */
export function failureOf(reason: unknown): GalleryFailure {
  if (reason instanceof ClipEncodeError) return { code: reason.code };
  const message = reason instanceof Error ? reason.message : "";
  if (message === "network" || message === "timeout")
    return { code: "network" };
  if (
    message === "animated_image_unsupported" ||
    message === "transport_too_large"
  )
    return { code: message };
  // The picture could not be decoded or re-encoded in this browser.
  if (
    message === "encode_failed" ||
    message === "canvas_unavailable" ||
    (reason instanceof DOMException && reason.name === "EncodingError")
  )
    return { code: "invalid_image" };
  return { code: "unknown" };
}

/** Byte counts arrive in bursts; a tenth of a second apart is enough to draw. */
const SENT_EVERY_MS = 100;

let running = false;

async function runQueue() {
  if (running) return;
  running = true;
  let published = 0;
  try {
    for (;;) {
      const key = getGalleryQueue().pending[0];
      if (key === undefined) break;
      dispatchGalleryQueue({ type: "begin", key });
      const queue = getGalleryQueue();
      if (queue.current !== key) continue;
      const found = findQueued(queue, key);
      const send = queue.sends[key];
      if (!found || !send) {
        dispatchGalleryQueue({
          type: "settle",
          key,
          outcome: { aborted: true },
        });
        continue;
      }
      const outcome = await publishOne(found.batch, found.item, send);
      dispatchGalleryQueue({ type: "settle", key, outcome });
      if ("published" in outcome) {
        published += 1;
        announceGalleryPublished({
          ...outcome.published,
          game: { id: found.batch.game.id, slug: found.batch.game.slug },
          viewer: found.batch.viewer,
        });
      }
    }
  } finally {
    running = false;
    if (published > 0) requestMineralCheck();
  }
}

registerGalleryRunner(() => void runQueue());

/**
 * "Publicar" from the dialog: the items join the queue with what each goes
 * out with. Through here rather than the store, so the dialog loads the
 * runner, and the queue has its work before anything is queued.
 *
 * `descriptions` are the items' words as each field checked them
 * (`checkedDescription`), collected by the dialog before anything starts:
 * the description is Markdown, and only the editor's save is sure to read
 * back as what the author sees. They are written into the items first, so
 * the send, and a retry from the dialog or the tray, carries them; the
 * fields are locked from then until the item fails or is published.
 */
export function publishGalleryItems(
  batch: string,
  sends: Record<string, QueuedSend>,
  descriptions: Record<string, string>,
) {
  for (const [key, description] of Object.entries(descriptions))
    editGalleryBatch(batch, { type: "edit", key, edit: { description } });
  queueGalleryItems(batch, sends);
}

/**
 * Whether the page still speaks for the batch's account. A layout drawn
 * again for another account (a sign-in elsewhere, then a refresh) names it
 * from then on, and every write would carry that one; the batch stops
 * instead of publishing under it.
 */
function accountGone(batch: GalleryBatch): GalleryFailure | null {
  const viewer = pageViewer();
  if (viewer === batch.viewer) return null;
  return { code: viewer ? "account_changed" : "unauthorized" };
}

/** Compresses (a clip) or prepares (a shot) one item, then sends it. */
async function publishOne(
  batch: GalleryBatch,
  item: GalleryItem,
  send: QueuedSend,
): Promise<GalleryOutcome> {
  const controller = itemController(item.key);
  const { signal } = controller;
  const status = (next: GalleryItemStatus) =>
    dispatchGalleryQueue({
      type: "item",
      id: batch.id,
      action: { type: "status", key: item.key, status: next },
    });
  // Whether the request has left: called back before it, nothing was sent;
  // after, the server may have it (`GalleryOutcome`).
  let requested = false;
  const called = (): GalleryOutcome => {
    const reason = takeAbortReason(item.key);
    return reason ? { failure: reason } : { aborted: true, requested };
  };
  try {
    const gone = accountGone(batch);
    if (gone) return { failure: gone };
    const body = new FormData();
    // The draft's item sends the draft, whose picture is already stored;
    // a new file sent alongside still wins.
    if (send.draft) body.set("draft", send.draft.publicId);
    body.set("gameId", String(batch.game.id));
    body.set("gameSlug", batch.game.slug);
    // The checked text `publishGalleryItems` wrote into the item.
    body.set("description", item.description);
    body.set("visibility", send.visibility);
    body.set("commentsScope", send.commentsScope);
    body.set("spoilers", String(item.spoilers));
    body.set("sensitive", String(item.sensitive));
    body.set("sensitiveAuto", String(item.sensitiveAuto));

    if (item.kind === "clip" && item.clip && item.file) {
      const capabilities = await canEncodeClips().catch(() => null);
      if (signal.aborted) return called();
      const trims = capabilities?.canEncode !== false;
      const signature = clipSignature(item.clip, trims);
      let encoded = item.encoded?.signature === signature ? item.encoded : null;
      if (!encoded) {
        status({ phase: "compressing", state: "reading", progress: 0 });
        const result = await encodeClip(item.file, {
          ...clipEncodeRequest(item.clip, trims),
          signal,
          onProgress: (progress, state) =>
            status({ phase: "compressing", state, progress }),
        });
        encoded = { result, signature, posterMs: item.clip.posterMs };
        dispatchGalleryQueue({
          type: "item",
          id: batch.id,
          action: { type: "encoded", key: item.key, encoded },
        });
      }
      const { result } = encoded;
      const type =
        result.blob.type ||
        (result.container === "webm" ? "video/webm" : "video/mp4");
      body.set(
        "video",
        new File([result.blob], `clip.${result.container}`, { type }),
      );
      body.set(
        "posterMs",
        String(posterForUpload(result, encoded.posterMs, item.clip.posterMs)),
      );
    } else if (item.file && !send.draft?.imageInDraft) {
      status({ phase: "sending", progress: 0 });
      body.set(
        "image",
        await prepareImageUpload(item.file, { name: "screenshot.webp" }),
      );
    }
    if (signal.aborted) return called();
    // Compressing a clip takes a while: the account is asked again before
    // anything leaves.
    const left = accountGone(batch);
    if (left) return { failure: left };

    status({ phase: "sending", progress: 0 });
    let last = 0;
    requested = true;
    const { ok, json } = await postWithProgress(
      "/api/screenshots",
      body,
      (_percent, loaded, total) => {
        const now = Date.now();
        if (loaded < total && now - last < SENT_EVERY_MS) return;
        last = now;
        dispatchGalleryQueue({
          type: "sent",
          key: item.key,
          loaded,
          total,
          now,
        });
      },
      () => dispatchGalleryQueue({ type: "uploaded", key: item.key }),
      undefined,
      signal,
    );
    const answer = readPublishAnswer(ok, json, item.kind);
    if ("failure" in answer) return { failure: answer.failure };
    // Publishing with the draft clears it on the server; publishing a new
    // file leaves a draft behind, so it is cleared here. Best effort: a
    // leftover draft is a nuisance, not a loss.
    if (send.draft && !send.draft.imageInDraft)
      void settle(api.delete(`/drafts/${send.draft.publicId}`));
    return { published: answer.published };
  } catch (reason) {
    // Called back: removed, cancelled, or stopped for the account.
    if (
      signal.aborted ||
      isClipEncodeAbort(reason) ||
      (reason instanceof Error && reason.message === "cancelled")
    )
      return called();
    return { failure: failureOf(reason) };
  } finally {
    releaseItemController(item.key, controller);
  }
}
