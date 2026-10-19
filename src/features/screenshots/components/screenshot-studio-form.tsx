"use client";

import { ImagePlus, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useReducer, useRef, useState } from "react";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import { VisibilitySelect } from "@/components/shared/visibility-select";
import { dialogActionClass } from "@/components/ui/dialog-skin";
import { SaveDraftButton } from "@/features/drafts/components/save-draft-button";
import { useComposerDraft } from "@/features/drafts/components/use-composer-draft";
import type { ComposerDraft } from "@/features/drafts/drafts";
import {
  canEncodeClips,
  encodeClip,
  isClipEncodeAbort,
  type ClipEncoderCapabilities,
} from "@/features/media/clip-encoder/clip-encoder";
import { clipNoEncoderText } from "@/features/media/clip-encoder/clip-encoder-text";
import { ClipEncodeError } from "@/features/media/clip-encoder/clip-rules";
import {
  ScreeningDialog,
  useImageScreening,
} from "@/features/media/components/image-screening";
import { isAnimatedImage } from "@/features/media/image-animation";
import { getMediaUrl } from "@/features/media/media-url";
import {
  MAX_IMAGE_SOURCE_BYTES,
  prepareImageUpload,
} from "@/features/media/prepare-image-upload";
import type { Visibility } from "@/features/privacy/visibility";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { postWithProgress } from "@/features/settings/components/image-upload-progress";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { posterForUpload } from "./clip-trim";
import { GalleryUploadItem } from "./gallery-upload-item";
import {
  GALLERY_ACCEPT,
  GALLERY_BATCH_MAX,
  batchCounts,
  clipEncodeRequest,
  clipSignature,
  draftHeir,
  editable,
  galleryFileKind,
  galleryHref,
  galleryUploadReducer,
  hasOwnAudience,
  landingAfterRun,
  newGalleryItem,
  publishable,
  readPublishAnswer,
  refusalReach,
  type GalleryFailure,
  type GalleryItem,
  type GalleryItemEdit,
  type GalleryUploadState,
} from "./gallery-upload-model";
import {
  batchSummary,
  galleryRefusalText,
  gallerySendingDiscardText,
  publishLabel,
  type GalleryRefusal,
} from "./gallery-upload-text";
import { ShotSelectField } from "./screenshot-fields";

/** What a screenshot draft keeps besides its picture, which the server holds. */
export type ScreenshotDraftPayload = {
  description: string;
  visibility: Visibility;
  spoilers: boolean;
  sensitive: boolean;
  commentsScope: CommunityScope;
};

/** The key of the item a reopened draft brings, its picture already stored. */
const DRAFT_ITEM = "draft";

function draftItem(draft: ComposerDraft<ScreenshotDraftPayload>): GalleryItem {
  const from = draft.payload;
  return {
    key: DRAFT_ITEM,
    kind: "shot",
    name: draft.title || "shot",
    file: null,
    previewUrl: getMediaUrl(draft.image_url ?? ""),
    description: from?.description ?? "",
    spoilers: from?.spoilers ?? false,
    sensitive: from?.sensitive ?? false,
    sensitiveAuto: false,
    visibility: null,
    commentsScope: null,
    clip: null,
    encoded: null,
    status: { phase: "ready" },
  };
}

/** The code a failed preparation or send stands for. */
function failureOf(reason: unknown): GalleryFailure {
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

/**
 * "Publicar na galeria": shots and clips of one game, several at a time.
 *
 * Files come in the ways a screenshot or a recording is at hand: picked
 * (several at once), dropped anywhere on the form, or pasted (the system's
 * capture tool puts a picture on the clipboard). A paste into a text field is
 * the field's. Each file becomes a card with its own description and marks;
 * visibility and comments are set once for the batch, and any card can keep
 * its own. A batch holds up to ten, said under the picker.
 *
 * A picture goes as it always has: checked in the browser when picked
 * (`useImageScreening`), re-encoded by `prepareImageUpload` when sent, and a
 * single picture can be saved as a draft. A video is trimmed, given a poster
 * and compressed in this browser by the clip encoder, one at a time and only
 * when publishing, since every change to the cut would throw an earlier
 * compression away; a failed send keeps the compressed clip for the retry.
 *
 * Publishing sends the items one after another, each showing where it is. A
 * failure stays on its card with the reason and a retry, and the rest carry
 * on, except where the reason stands for them too (the hourly limit, the
 * clip quotas), which fail at once rather than being compressed for nothing.
 * One item published goes to its page; several stay listed with their links.
 */
export function ScreenshotStudioForm({
  game,
  lang,
  onCancel,
  onDirtyChange,
  onDiscardTextChange,
  draft = null,
}: {
  game: { id: number; slug: string; name: string };
  lang: UiLang;
  onCancel: () => void;
  /**
   * Whether anything here would be lost by closing: an item not yet
   * published. The dialog asks before closing while it is.
   */
  onDirtyChange?: (dirty: boolean) => void;
  /**
   * What that question should say instead of its usual words, while an item
   * is being sent (`gallerySendingDiscardText`): closing stops the browser's
   * side only, and the server may still publish it. Null for the usual words.
   */
  onDiscardTextChange?: (text: string | null) => void;
  draft?: ComposerDraft<ScreenshotDraftPayload> | null;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const from = draft?.payload;
  const [state, dispatch] = useReducer(
    galleryUploadReducer,
    draft,
    (initial): GalleryUploadState => ({
      items: initial?.image_url ? [draftItem(initial)] : [],
    }),
  );
  const { items } = state;
  const [visibility, setVisibility] = useState<Visibility>(
    from?.visibility ?? "PUBLIC",
  );
  const [commentsScope, setCommentsScope] = useState<CommunityScope>(
    from?.commentsScope ?? "EVERYONE",
  );
  const screening = useImageScreening();
  const drafts = useComposerDraft<ScreenshotDraftPayload>({
    kind: "screenshot",
    game,
    initial: draft,
  });
  // The item the draft holds, and whether its picture is stored with it.
  const [draftKey, setDraftKey] = useState<string | null>(
    draft?.image_url ? DRAFT_ITEM : null,
  );
  const [imageInDraft, setImageInDraft] = useState(Boolean(draft?.image_url));
  const [draftImageFailed, setDraftImageFailed] = useState(false);
  const [refusals, setRefusals] = useState<GalleryRefusal[]>([]);
  const [dragging, setDragging] = useState(false);
  const [encoder, setEncoder] = useState<ClipEncoderCapabilities | null>(null);
  const [run, setRun] = useState<{ total: number; done: number } | null>(null);

  // The async publishing loop reads the latest items and settings from here.
  const itemsRef = useRef(items);
  const settingsRef = useRef({ visibility, commentsScope });
  const draftRef = useRef({ draft: drafts.draft, draftKey, imageInDraft });
  // How many items are listed or about to be: a second drop before the
  // first has rendered still counts the first.
  const countRef = useRef(items.length);
  const queueRef = useRef<string[]>([]);
  const runningRef = useRef(false);
  const finishedRef = useRef(false);
  const publishedInRun = useRef(0);
  const controllers = useRef(new Map<string, AbortController>());
  const addresses = useRef(new Set<string>());
  const unmounted = useRef(false);
  const encoderAsked = useRef(false);
  // A draft with no picture in the batch waits for the first shot added,
  // which then belongs to it: one saved before its picture could go up, whose
  // words that shot takes, or one whose picture was removed here.
  const draftWaits = useRef<Partial<ScreenshotDraftPayload> | null>(
    draft && !draft.image_url ? (draft.payload ?? null) : null,
  );
  // Files being taken in, from their arrival until the browser's check on
  // them has ended.
  const taking = useRef(false);
  useEffect(() => {
    itemsRef.current = items;
    countRef.current = items.length;
    settingsRef.current = { visibility, commentsScope };
    draftRef.current = { draft: drafts.draft, draftKey, imageInDraft };
  });

  // Closing takes every compression and upload with it; the picked files'
  // addresses go too.
  useEffect(() => {
    const running = controllers.current;
    const made = addresses.current;
    unmounted.current = false;
    return () => {
      unmounted.current = true;
      for (const controller of running.values()) controller.abort();
      running.clear();
      for (const address of made) URL.revokeObjectURL(address);
      made.clear();
    };
  }, []);

  // Read through a ref, so a caller's inline function does not re-run these.
  const dirtyChange = useRef(onDirtyChange);
  useEffect(() => {
    dirtyChange.current = onDirtyChange;
  });
  const dirty = items.some((item) => item.status.phase !== "published");
  useEffect(() => {
    dirtyChange.current?.(dirty);
  }, [dirty]);
  useEffect(() => () => dirtyChange.current?.(false), []);

  const discardTextChange = useRef(onDiscardTextChange);
  useEffect(() => {
    discardTextChange.current = onDiscardTextChange;
  });
  const sending = items.find((item) => item.status.phase === "sending");
  const discardText = gallerySendingDiscardText(
    lang,
    sending?.kind ?? null,
    items.some((item) => item !== sending && item.status.phase !== "published"),
  );
  useEffect(() => {
    discardTextChange.current?.(discardText);
  }, [discardText]);
  useEffect(() => () => discardTextChange.current?.(null), []);

  // A run that has ended: one item published goes to its page.
  useEffect(() => {
    if (run || !finishedRef.current) return;
    finishedRef.current = false;
    const landing = landingAfterRun(items, lang);
    if (landing) router.push(landing);
  }, [run, items, lang, router]);

  const hasClips = items.some((item) => item.kind === "clip");
  // Until the browser has said, a clip can be cut; where it cannot, the
  // editor turns the cut and the audio removal off.
  const canTrim = encoder?.canEncode !== false;

  function askEncoder() {
    if (encoderAsked.current) return;
    encoderAsked.current = true;
    canEncodeClips().then(
      (answer) => {
        if (!unmounted.current) setEncoder(answer);
      },
      () => {
        encoderAsked.current = false;
      },
    );
  }

  /**
   * Whether files arriving now are turned away: while others are still being
   * taken in, or the check's dialog is up. A paste or a drop reaches the
   * form behind that dialog (a portal's events bubble to the form), and a
   * second batch would start a second check on the one dialog, which then
   * closes when the first ends, leaving the second publishable before its
   * own check has marked anything.
   */
  function refusingFiles() {
    return taking.current || screening.state.status !== "idle";
  }

  /** Takes files however they arrived: picked, dropped or pasted. */
  async function addFiles(files: File[]) {
    if (!files.length || refusingFiles()) return;
    taking.current = true;
    try {
      await takeFiles(files);
    } finally {
      taking.current = false;
    }
  }

  async function takeFiles(files: File[]) {
    const refused: GalleryRefusal[] = [];
    const candidates: { file: File; kind: "shot" | "clip" }[] = [];
    for (const file of files) {
      const kind = galleryFileKind(file);
      if (!kind) {
        refused.push({ reason: "type", name: file.name || "?" });
        continue;
      }
      if (kind === "shot") {
        if (file.size > MAX_IMAGE_SOURCE_BYTES) {
          refused.push({ reason: "size", name: file.name });
          continue;
        }
        // An animated WebP or AVIF is refused at publish; said now, before
        // the author writes a description for a picture that cannot go up.
        if (await isAnimatedImage(file)) {
          refused.push({ reason: "animated", name: file.name });
          continue;
        }
      }
      candidates.push({ file, kind });
    }
    if (unmounted.current) return;
    const room = Math.max(0, GALLERY_BATCH_MAX - countRef.current);
    const taken = candidates.slice(0, room);
    if (candidates.length > room)
      refused.push({ reason: "full", count: candidates.length - room });
    setRefusals(refused);
    if (!taken.length) return;
    countRef.current += taken.length;
    const added = taken.map(({ file, kind }) => {
      const address = URL.createObjectURL(file);
      addresses.current.add(address);
      const item = newGalleryItem(file, kind, address);
      const words = draftWaits.current;
      if (!words || kind !== "shot") return item;
      draftWaits.current = null;
      setDraftKey(item.key);
      return {
        ...item,
        description: words.description ?? "",
        spoilers: words.spoilers ?? false,
        sensitive: words.sensitive ?? false,
      };
    });
    dispatch({ type: "add", items: added });
    drafts.touched();
    if (added.some((item) => item.kind === "clip")) askEncoder();
    // Checked in this browser, before anything is uploaded. A failure
    // reports itself rather than passing silently, so nobody is told their
    // picture is fine when nothing looked.
    const shots = added.filter((item) => item.kind === "shot");
    if (shots.length) {
      const results = await screening.screenAll(
        shots.map((item) => item.file as File),
      );
      results.forEach((result, index) => {
        if (result.sensitive)
          dispatch({
            type: "screened",
            key: shots[index].key,
            sensitive: true,
          });
      });
    }
  }

  // The paste listener is the document's, so a picture pasted right after
  // the dialog opens (focus on its first control, not in a field) still
  // arrives; it reads the latest `addFiles` from here rather than being
  // added again on every render.
  const addRef = useRef(addFiles);
  useEffect(() => {
    addRef.current = addFiles;
  });
  useEffect(() => {
    function paste(event: ClipboardEvent) {
      const target = event.target as Element | null;
      // Text pasted into the description, or any other field, is text.
      if (
        target?.closest?.(
          'textarea, input:not([type="file"]), [contenteditable=""], [contenteditable="true"]',
        )
      )
        return;
      const files = [...(event.clipboardData?.items ?? [])]
        .filter((item) => item.kind === "file")
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (!files.length) return;
      event.preventDefault();
      void addRef.current(files);
    }
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, []);

  function remove(key: string) {
    const item = itemsRef.current.find((candidate) => candidate.key === key);
    if (!item || item.status.phase === "sending") return;
    controllers.current.get(key)?.abort();
    controllers.current.delete(key);
    queueRef.current = queueRef.current.filter((queued) => queued !== key);
    if (addresses.current.delete(item.previewUrl))
      URL.revokeObjectURL(item.previewUrl);
    // The draft's own picture removed: the draft stays, without it, for the
    // first shot still listed, or else the next one added. That shot is
    // saved or published with the draft as a swapped picture always was, its
    // own file going up, and publishing it clears the draft rather than
    // leaving it behind with the picture taken out here.
    if (key === draftKey) {
      const heir = draftHeir(itemsRef.current, key);
      setDraftKey(heir);
      setImageInDraft(false);
      draftWaits.current = heir ? null : {};
    }
    dispatch({ type: "remove", key });
  }

  function edit(key: string, change: GalleryItemEdit) {
    dispatch({ type: "edit", key, edit: change });
    drafts.touched();
  }

  /**
   * Saves the single picture's fields, then the picture if it has not gone
   * yet. The picture is uploaded to the draft by the same pipeline
   * publishing uses, so a draft reopened on another device has it, already
   * checked.
   */
  async function saveDraft() {
    const [item] = itemsRef.current;
    if (!item || item.kind !== "shot" || itemsRef.current.length !== 1) return;
    setDraftImageFailed(false);
    const saved = await drafts.save(
      item.description.trim().slice(0, 80) || game.name,
      {
        description: item.description,
        visibility: item.visibility ?? visibility,
        spoilers: item.spoilers,
        sensitive: item.sensitive,
        commentsScope: item.commentsScope ?? commentsScope,
      },
    );
    if (!saved) return;
    // The draft is this picture's from now on, its file stored or not.
    const sameItem = draftKey === item.key;
    setDraftKey(item.key);
    if (!item.file || (imageInDraft && sameItem)) return;
    setImageInDraft(false);
    try {
      const body = new FormData();
      body.set(
        "image",
        await prepareImageUpload(item.file, { name: "screenshot.webp" }),
      );
      const response = await viewerFetch(
        `/api/drafts/${saved.public_id}/image`,
        { method: "POST", body },
      );
      if (!response.ok) throw new Error("upload");
      setImageInDraft(true);
    } catch {
      setDraftImageFailed(true);
    }
  }

  /** Queues items and starts the loop if it is not already going. */
  function publish(keys: string[]) {
    const fresh = keys.filter((key) => !queueRef.current.includes(key));
    if (!fresh.length) return;
    dispatch({ type: "queue", keys: fresh });
    queueRef.current.push(...fresh);
    setRun((current) =>
      current
        ? { ...current, total: current.total + fresh.length }
        : { total: fresh.length, done: 0 },
    );
    if (!runningRef.current) void runQueue();
  }

  async function runQueue() {
    runningRef.current = true;
    try {
      while (queueRef.current.length && !unmounted.current) {
        const key = queueRef.current.shift() as string;
        const item = itemsRef.current.find(
          (candidate) => candidate.key === key,
        );
        if (item && item.status.phase !== "published") {
          const failure = await publishOne(item);
          if (unmounted.current) return;
          const reach = failure ? refusalReach(failure) : null;
          if (failure && reach) {
            // The same refusal would meet the rest; they fail now, with it.
            const left = queueRef.current;
            queueRef.current = [];
            for (const other of left) {
              const queued = itemsRef.current.find(
                (candidate) => candidate.key === other,
              );
              if (reach === "clips" && queued?.kind !== "clip") {
                queueRef.current.push(other);
                continue;
              }
              dispatch({
                type: "status",
                key: other,
                status: { phase: "failed", failure },
              });
              setRun((current) =>
                current ? { ...current, done: current.done + 1 } : current,
              );
            }
          }
        }
        setRun((current) =>
          current ? { ...current, done: current.done + 1 } : current,
        );
      }
    } finally {
      runningRef.current = false;
      if (!unmounted.current) {
        finishedRef.current = true;
        setRun(null);
      }
      if (publishedInRun.current > 0) requestXpRefresh();
      publishedInRun.current = 0;
    }
  }

  /** Sends one item; answers the failure, or null when it went up. */
  async function publishOne(item: GalleryItem): Promise<GalleryFailure | null> {
    const controller = new AbortController();
    controllers.current.set(item.key, controller);
    const { signal } = controller;
    const settings = settingsRef.current;
    const kept = draftRef.current;
    const fromDraft = Boolean(kept.draft && kept.draftKey === item.key);
    try {
      const body = new FormData();
      // The draft's item sends the draft, whose picture is already stored;
      // a new file sent alongside still wins.
      if (fromDraft && kept.draft) body.set("draft", kept.draft.public_id);
      body.set("gameId", String(game.id));
      body.set("gameSlug", game.slug);
      body.set("description", item.description);
      body.set("visibility", item.visibility ?? settings.visibility);
      body.set("commentsScope", item.commentsScope ?? settings.commentsScope);
      body.set("spoilers", String(item.spoilers));
      body.set("sensitive", String(item.sensitive));
      body.set("sensitiveAuto", String(item.sensitiveAuto));

      if (item.kind === "clip" && item.clip && item.file) {
        const capabilities = await canEncodeClips().catch(() => null);
        if (signal.aborted) return null;
        const trims = capabilities?.canEncode !== false;
        const signature = clipSignature(item.clip, trims);
        let encoded =
          item.encoded?.signature === signature ? item.encoded : null;
        if (!encoded) {
          dispatch({
            type: "status",
            key: item.key,
            status: { phase: "compressing", state: "reading", progress: 0 },
          });
          const result = await encodeClip(item.file, {
            ...clipEncodeRequest(item.clip, trims),
            signal,
            onProgress: (progress, state) =>
              dispatch({
                type: "status",
                key: item.key,
                status: { phase: "compressing", state, progress },
              }),
          });
          encoded = { result, signature, posterMs: item.clip.posterMs };
          dispatch({ type: "encoded", key: item.key, encoded });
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
      } else if (item.file && !(fromDraft && kept.imageInDraft)) {
        dispatch({
          type: "status",
          key: item.key,
          status: { phase: "sending", progress: 0 },
        });
        body.set(
          "image",
          await prepareImageUpload(item.file, { name: "screenshot.webp" }),
        );
      }
      if (signal.aborted) return null;

      dispatch({
        type: "status",
        key: item.key,
        status: { phase: "sending", progress: 0 },
      });
      const { ok, json } = await postWithProgress(
        "/api/screenshots",
        body,
        (percent) =>
          dispatch({
            type: "status",
            key: item.key,
            status: { phase: "sending", progress: percent },
          }),
        () =>
          dispatch({
            type: "status",
            key: item.key,
            status: { phase: "sending", progress: null },
          }),
        undefined,
        signal,
      );
      const answer = readPublishAnswer(ok, json, item.kind);
      if ("failure" in answer) {
        dispatch({
          type: "status",
          key: item.key,
          status: { phase: "failed", failure: answer.failure },
        });
        return answer.failure;
      }
      dispatch({
        type: "status",
        key: item.key,
        status: { phase: "published", ...answer.published },
      });
      publishedInRun.current += 1;
      // Publishing with the draft clears it on the server; publishing a new
      // file leaves a draft behind, so it is cleared here.
      if (fromDraft && !kept.imageInDraft) void drafts.clear();
      return null;
    } catch (reason) {
      // Removed, or the dialog closed: nothing is left to tell.
      if (
        signal.aborted ||
        isClipEncodeAbort(reason) ||
        (reason instanceof Error && reason.message === "cancelled")
      )
        return null;
      const failure = failureOf(reason);
      dispatch({
        type: "status",
        key: item.key,
        status: { phase: "failed", failure },
      });
      return failure;
    } finally {
      if (controllers.current.get(item.key) === controller)
        controllers.current.delete(item.key);
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    publish(publishable(itemsRef.current));
  }

  const counts = batchCounts(items);
  const waiting = publishable(items);
  const busy = run !== null;
  const published = items.filter(
    (item) => item.status.phase === "published",
  ).length;
  const everyFailed =
    waiting.length > 0 &&
    waiting.every(
      (key) =>
        items.find((item) => item.key === key)?.status.phase === "failed",
    );
  const gallery = galleryHref(items, lang);
  const full = items.length >= GALLERY_BATCH_MAX;
  const single =
    items.length === 1 && items[0].kind === "shot" && editable(items[0]);
  const footerButton = "max-sm:flex-1";
  // The batch's settings are named as the batch's once a card can differ
  // from them: several items, or one that kept its own after the others
  // were removed.
  const perItem = items.length > 1 || items.some(hasOwnAudience);

  const pickerText = (
    <>
      {/* Dragging and pasting are a computer's ways in; a phone picks from
          its gallery. */}
      <span className="hidden text-11 text-muted pointer-fine:inline">
        {tri(
          lang,
          "Arraste imagens e vídeos para cá, ou cole uma imagem copiada",
          "Drag pictures and videos here, or paste a copied picture",
          "Arrastra imágenes y videos aquí, o pega una imagen copiada",
        )}
      </span>
    </>
  );

  return (
    <form
      // Relative: an absolutely placed descendant (a visually hidden live
      // line, a select's hidden input) is held by the scrolling form, not by
      // the dialog, which it would otherwise make scroll with the header.
      className="group/upload relative grid min-h-0 content-start gap-4 overflow-y-auto p-3 sm:p-5"
      onSubmit={submit}
      data-gallery-upload
      data-dragging={dragging || undefined}
      // A file dropped anywhere on the form is taken (a full batch says so),
      // never left to the browser, which would open it in place of the page.
      // While files are refused (`refusingFiles`), a drop is not offered.
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        if (!refusingFiles()) setDragging(true);
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        const refusing = refusingFiles();
        event.dataTransfer.dropEffect = refusing ? "none" : "copy";
        setDragging(!refusing);
      }}
      onDragLeave={(event) => {
        // Leaving for a child of the form is still over the form.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDragging(false);
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes("Files")) return;
        event.preventDefault();
        setDragging(false);
        void addFiles([...event.dataTransfer.files]);
      }}
    >
      {!full && (
        <label
          className={cn(
            "relative grid cursor-pointer place-items-center overflow-hidden rounded-12 border border-dashed border-field bg-inset text-dim",
            "transition-colors duration-(--motion-quick) hover:border-field-hover hover:bg-hover",
            "has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand",
            "group-data-dragging/upload:border-solid group-data-dragging/upload:border-brand group-data-dragging/upload:bg-brand-wash",
            items.length ? "min-h-16" : "min-h-60 sm:min-h-75",
          )}
          data-gallery-picker
        >
          {items.length ? (
            <span className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
              <ImagePlus
                size={18}
                aria-hidden
                className="flex-none text-brand-bright"
              />
              <strong className="text-13 font-semibold text-fg">
                {dragging
                  ? tri(
                      lang,
                      "Solte para adicionar",
                      "Drop to add",
                      "Suelta para añadir",
                    )
                  : tri(lang, "Adicionar mais", "Add more", "Añadir más")}
              </strong>
              <span className="text-11 text-muted tabular-nums">
                {tri(
                  lang,
                  `${items.length} de ${GALLERY_BATCH_MAX}`,
                  `${items.length} of ${GALLERY_BATCH_MAX}`,
                  `${items.length} de ${GALLERY_BATCH_MAX}`,
                )}
              </span>
              <span className="min-w-0 basis-full">{pickerText}</span>
            </span>
          ) : (
            <span className="grid justify-items-center gap-2 p-4 text-center">
              <ImagePlus size={28} aria-hidden className="text-brand-bright" />
              <strong className="text-13 font-semibold text-fg">
                {dragging
                  ? tri(
                      lang,
                      "Solte para adicionar",
                      "Drop to add",
                      "Suelta para añadir",
                    )
                  : tri(
                      lang,
                      "Escolher shots e clips",
                      "Choose shots and clips",
                      "Elegir shots y clips",
                    )}
              </strong>
              {pickerText}
              <small className="text-10 text-muted">
                {tri(
                  lang,
                  "Shots: JPG, PNG, WebP ou AVIF, até 15 MB. Clips: MP4, MOV, WebM ou MKV, até 60 s depois do corte.",
                  "Shots: JPG, PNG, WebP or AVIF, up to 15 MB. Clips: MP4, MOV, WebM or MKV, up to 60 s after trimming.",
                  "Shots: JPG, PNG, WebP o AVIF, hasta 15 MB. Clips: MP4, MOV, WebM o MKV, hasta 60 s después del recorte.",
                )}
              </small>
              <small className="text-10 text-muted">
                {tri(
                  lang,
                  `Até ${GALLERY_BATCH_MAX} por vez`,
                  `Up to ${GALLERY_BATCH_MAX} at a time`,
                  `Hasta ${GALLERY_BATCH_MAX} a la vez`,
                )}
              </small>
            </span>
          )}
          <input
            type="file"
            multiple
            className="sr-only"
            accept={GALLERY_ACCEPT}
            aria-label={
              items.length
                ? tri(
                    lang,
                    "Adicionar mais shots e clips",
                    "Add more shots and clips",
                    "Añadir más shots y clips",
                  )
                : tri(
                    lang,
                    "Escolher shots e clips",
                    "Choose shots and clips",
                    "Elegir shots y clips",
                  )
            }
            onChange={(event) => {
              const input = event.currentTarget;
              const files = [...(input.files ?? [])];
              // Cleared at once, so the same file can be picked again.
              input.value = "";
              void addFiles(files);
            }}
          />
        </label>
      )}

      {refusals.length > 0 && (
        <ul className="m-0 grid list-none gap-1 p-0" role="alert">
          {refusals.map((refusal, index) => (
            <li key={index} className="text-12 leading-relaxed text-danger">
              {galleryRefusalText(lang, refusal)}
            </li>
          ))}
        </ul>
      )}

      {hasClips && encoder?.canEncode === false && (
        <p className="m-0 rounded-10 border border-control bg-inset p-3 text-12 leading-relaxed text-dim">
          {clipNoEncoderText(lang)}
        </p>
      )}

      {items.length > 0 && (
        <ol className="m-0 grid list-none gap-3 p-0" data-gallery-items>
          {items.map((item, index) => (
            <GalleryUploadItem
              key={item.key}
              item={item}
              index={index}
              lang={lang}
              shared={{ visibility, commentsScope }}
              several={items.length > 1}
              canTrim={canTrim}
              onEdit={(change) => edit(item.key, change)}
              onRemove={() => remove(item.key)}
              onRetry={() => publish([item.key])}
              onRead={(durationMs) =>
                dispatch({ type: "clipRead", key: item.key, durationMs })
              }
              onTrim={(trim, posterChosen) =>
                dispatch({ type: "trim", key: item.key, trim, posterChosen })
              }
              onRemoveAudio={(removeAudio) =>
                dispatch({ type: "removeAudio", key: item.key, removeAudio })
              }
            />
          ))}
        </ol>
      )}

      {/* Once everything listed is published there is nothing left for
          them to apply to. */}
      {(waiting.length > 0 || busy) && (
        <section
          className="grid min-w-0 gap-3"
          aria-label={
            perItem
              ? tri(
                  lang,
                  "Para todos os itens",
                  "For every item",
                  "Para todos los elementos",
                )
              : undefined
          }
        >
          {perItem && (
            <header className="grid gap-0.5">
              <strong className="text-12 font-semibold text-fg">
                {tri(
                  lang,
                  "Para todos os itens",
                  "For every item",
                  "Para todos los elementos",
                )}
              </strong>
              <span className="text-11 text-muted">
                {tri(
                  lang,
                  "Cada item pode ter os seus, no próprio card.",
                  "Each item can have its own, on its card.",
                  "Cada elemento puede tener los suyos, en su tarjeta.",
                )}
              </span>
            </header>
          )}
          {/* Held while items are sent: the loop reads them per item, so a
              change mid-run would reach only the items not sent yet, and
              the batch would go out mixed under one value. The selects take
              no `disabled` of their own; the fieldset turns their buttons
              off natively. */}
          <fieldset
            disabled={busy}
            className="m-0 grid min-w-0 gap-3 border-0 p-0 sm:grid-cols-2 sm:items-end"
            data-gallery-shared
          >
            <ShotSelectField label={t.visibility}>
              <VisibilitySelect
                value={visibility}
                onChange={(next) => {
                  setVisibility(next);
                  drafts.touched();
                }}
                lang={lang}
              />
            </ShotSelectField>
            <ShotSelectField label={t.comments}>
              <CommunityScopeSelect
                value={commentsScope}
                onChange={(next) => {
                  setCommentsScope(next);
                  drafts.touched();
                }}
                lang={lang}
              />
            </ShotSelectField>
          </fieldset>
        </section>
      )}

      <ScreeningDialog
        state={screening.state}
        lang={lang}
        outcome="marks"
        onClose={screening.reset}
      />

      {draftImageFailed && (
        <p className="m-0 text-12 text-danger" role="alert">
          {tri(
            lang,
            "O texto do rascunho foi salvo, mas a imagem não. Tente salvar de novo.",
            "The draft's text was saved but its image was not. Try saving again.",
            "El texto del borrador se guardó, pero la imagen no. Intenta guardar de nuevo.",
          )}
        </p>
      )}

      {/* Pinned to the dialog's foot while the form scrolls, reaching its
          edges through the form's own padding. */}
      <footer className="sticky -bottom-3 z-4 -mx-3 -mb-3 flex flex-wrap items-center justify-end gap-2 border-t border-line bg-raised px-3 pt-3 pb-[calc(12px+env(safe-area-inset-bottom))] sm:-bottom-5 sm:-mx-5 sm:-mb-5 sm:px-5">
        {items.length > 0 && (
          <p
            className="m-0 mr-auto min-w-0 truncate text-11 text-muted tabular-nums max-sm:basis-full"
            aria-live="polite"
            data-gallery-summary
          >
            {run
              ? tri(
                  lang,
                  `Publicando ${Math.min(run.done + 1, run.total)} de ${run.total}…`,
                  `Posting ${Math.min(run.done + 1, run.total)} of ${run.total}…`,
                  `Publicando ${Math.min(run.done + 1, run.total)} de ${run.total}…`,
                )
              : published > 0
                ? tri(
                    lang,
                    `${published} de ${items.length} publicados`,
                    `${published} of ${items.length} posted`,
                    `${published} de ${items.length} publicados`,
                  )
                : batchSummary(lang, counts.shots, counts.clips)}
          </p>
        )}
        <button
          type="button"
          onClick={onCancel}
          data-ui
          className={dialogActionClass({
            tone: "neutral",
            className: footerButton,
          })}
        >
          {published > 0 || busy ? t.close : t.cancel}
        </button>
        {single && !busy && (
          <SaveDraftButton
            lang={lang}
            state={drafts.state}
            onSave={() => void saveDraft()}
            className={dialogActionClass({ tone: "neutral" })}
          />
        )}
        {gallery && items.length > 1 && (
          <Link
            href={gallery}
            data-ui
            className={dialogActionClass({
              tone: waiting.length || busy ? "neutral" : "primary",
              className: footerButton,
            })}
          >
            {tri(lang, "Ver na galeria", "See in gallery", "Ver en la galería")}
          </Link>
        )}
        {(waiting.length > 0 || busy || items.length === 0) && (
          <button
            type="submit"
            disabled={busy || waiting.length === 0}
            aria-busy={busy || undefined}
            data-ui
            className={dialogActionClass({
              tone: "primary",
              className: footerButton,
            })}
          >
            {busy && <LoaderCircle className="spin" size={15} aria-hidden />}
            {busy
              ? tri(lang, "Publicando…", "Posting…", "Publicando…")
              : everyFailed
                ? waiting.length > 1
                  ? tri(
                      lang,
                      `Tentar de novo (${waiting.length})`,
                      `Try again (${waiting.length})`,
                      `Reintentar (${waiting.length})`,
                    )
                  : tri(lang, "Tentar de novo", "Try again", "Reintentar")
                : publishLabel(
                    lang,
                    waiting.length,
                    waiting.length === 1
                      ? (items.find((item) => item.key === waiting[0])?.kind ??
                          null)
                      : null,
                  )}
          </button>
        )}
      </footer>
    </form>
  );
}
