"use client";

import {
  Check,
  ChevronDown,
  Clapperboard,
  Image as ImageIcon,
  RotateCcw,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import {
  CommunityScopeSelect,
  type CommunityScope,
} from "@/components/shared/community-scope-select";
import {
  SensitiveFlagField,
  SpoilerFlagField,
} from "@/components/shared/spoiler-flag-field";
import {
  VISIBILITY_MARKS,
  VisibilitySelect,
} from "@/components/shared/visibility-select";
import {
  loadRichText,
  RichText,
} from "@/components/shared/rich-text/lazy-rich-text";
import type { SaveRef } from "@/components/shared/rich-text/notices";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { statusPillClass } from "@/components/ui/status-pill";
import { Tooltip } from "@/components/ui/tooltip";
import {
  clipEncodeDoneText,
  clipEncodeStateText,
} from "@/features/media/clip-encoder/clip-encoder-text";
import {
  visibilityLabel,
  type Visibility,
} from "@/features/privacy/visibility";
import type { GalleryTransfer } from "@/features/screenshots/upload/upload-progress";
import {
  cancelledText,
  processingText,
  publishedText,
  sendingText,
  waitingText,
} from "@/features/screenshots/upload/upload-text";
import { shotNoteFlowClass } from "@/features/screenshots/screenshot-classes";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";
import { cn } from "@/shared/utils/utils";
import { LocalClipPreview } from "./clip-preview";
import { ClipTrimEditor } from "./clip-trim-editor";
import type { ClipTrim } from "./clip-trim";
import {
  editable,
  hasOwnAudience,
  publishedHref,
  showsOwnAudience,
  type GalleryItem,
  type GalleryItemEdit,
} from "./gallery-upload-model";
import { GalleryItemProgress } from "./gallery-upload-progress";
import { commentScopeShort, galleryFailureText } from "./gallery-upload-text";
import { ShotDescriptionField, ShotSelectField } from "./screenshot-fields";

// The descriptions' renderer, asked for when the form's code is read in the
// browser: a card that is published draws its words with it, a few seconds
// on, and by then it is here.
if (typeof window !== "undefined") loadRichText().catch(() => {});

/**
 * One file of the batch, as a card: what it is, its preview (a clip's with
 * the trim editor), its own description and marks, who sees it when that
 * differs from the rest, and where it is on its way.
 *
 * Fields lock while the item is on its way and once it is published; a
 * failed item stays as it was, with the reason and a retry. While it goes,
 * its bar runs across every phase (`GalleryItemProgress`), with the bytes
 * and the time left the queue measures (`transfer`).
 *
 * The description is a rich text field, and the form saves by itself: the
 * card puts its field's checked save in `saves` under its key, which the
 * form reads when the item is published or saved as a draft.
 */
export function GalleryUploadItem({
  item,
  index,
  lang,
  shared,
  several,
  canTrim,
  transfer = null,
  peak = 0,
  saves,
  onEdit,
  onRemove,
  onRetry,
  onRead,
  onTrim,
  onRemoveAudio,
}: {
  item: GalleryItem;
  index: number;
  lang: UiLang;
  /** The batch's visibility and comments, which the item follows unless it has its own. */
  shared: { visibility: Visibility; commentsScope: CommunityScope };
  /**
   * More than one item: each may then differ from the batch. One that
   * already differs keeps showing it either way.
   */
  several: boolean;
  canTrim: boolean;
  /** The bytes of its request while it is sent. */
  transfer?: GalleryTransfer | null;
  /** The most of its compressing share a clip has filled. */
  peak?: number;
  /** Where each card's description field puts its checked save, by key. */
  saves?: RefObject<Map<string, SaveRef>>;
  onEdit: (edit: GalleryItemEdit) => void;
  onRemove: () => void;
  onRetry: () => void;
  onRead: (durationMs: number | null) => void;
  onTrim: (trim: ClipTrim, posterChosen?: boolean) => void;
  onRemoveAudio: (removeAudio: boolean) => void;
}) {
  const t = uiText(lang);
  const open = editable(item);
  const clip = item.kind === "clip";
  const { status } = item;
  const name = item.name;
  const fieldId = `gallery-item-${item.key}`;
  const save = useRef<(() => SaveResult) | null>(null);
  useEffect(() => {
    const registry = saves?.current;
    if (!registry) return;
    registry.set(item.key, save);
    return () => {
      if (registry.get(item.key) === save) registry.delete(item.key);
    };
  }, [saves, item.key]);
  // Anything not yet sent can be taken out, a clip being compressed too.
  const removable =
    status.phase !== "published" &&
    status.phase !== "sending" &&
    status.phase !== "cancelled";

  return (
    <li
      className={cn(
        // Relative, so the status's visually hidden words are placed in the
        // card and never stretch the dialog around the scrolling form.
        "relative grid min-w-0 gap-3 rounded-12 border bg-panel p-3 sm:p-4",
        status.phase === "failed"
          ? "border-danger/40"
          : status.phase === "published"
            ? "border-success/40"
            : "border-line",
      )}
      data-gallery-item={item.kind}
      data-phase={status.phase}
      aria-label={`${clip ? t.clip : t.shot} ${index + 1}: ${name}`}
    >
      <header className="flex min-w-0 items-center gap-2">
        <span className={statusPillClass({ tone: clip ? "brand" : "neutral" })}>
          {clip ? (
            <Clapperboard size={11} aria-hidden />
          ) : (
            <ImageIcon size={11} aria-hidden />
          )}
          {clip ? t.clip : t.shot}
        </span>
        <span className="min-w-0 flex-1 truncate text-12 text-dim">{name}</span>
        {removable && (
          <Tooltip label={t.remove}>
            <button
              type="button"
              data-ui
              aria-label={tri(
                lang,
                `Remover ${name}`,
                `Remove ${name}`,
                `Quitar ${name}`,
              )}
              onClick={onRemove}
              className={iconButtonClass({
                size: "sm",
                className: "-my-1 -mr-1",
              })}
            >
              <X size={15} aria-hidden />
            </button>
          </Tooltip>
        )}
      </header>

      {/* Where the item is on its way, under its name, so it is in view with
          the card rather than under a clip's long editor. A published card
          keeps it at its foot, after what it became. */}
      {status.phase !== "published" && (
        <ItemStatus
          item={item}
          lang={lang}
          transfer={transfer}
          peak={peak}
          onRetry={onRetry}
        />
      )}

      {status.phase === "published" ? (
        // Published, the card keeps what it became and the way there; its
        // editing is over.
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative aspect-video w-20 flex-none overflow-hidden rounded-6 bg-black">
            {clip ? (
              // The poster's frame, playing the cut silently under the
              // pointer, as a published clip's tile does.
              <LocalClipPreview src={item.previewUrl} cut={item.clip} />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.previewUrl}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            )}
          </span>
          {item.description.trim() && (
            <RichText
              text={item.description}
              dialect="caption"
              lang={lang}
              className={cn(
                "line-clamp-2 min-w-0 flex-1 text-12 leading-relaxed text-dim",
                shotNoteFlowClass,
              )}
            />
          )}
        </div>
      ) : clip && item.clip && item.file ? (
        <ClipTrimEditor
          lang={lang}
          url={item.previewUrl}
          clip={item.clip}
          canTrim={canTrim}
          disabled={!open}
          label={name}
          onRead={onRead}
          onTrim={onTrim}
          onRemoveAudio={onRemoveAudio}
        />
      ) : (
        // A picked file's blob address, or the draft's stored picture: the
        // optimizer cannot fetch the first, and the second is shown as it
        // will be published.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={item.previewUrl}
          alt=""
          className="block max-h-[min(52dvh,360px)] w-full rounded-10 bg-inset object-contain"
        />
      )}

      {status.phase !== "published" && (
        <>
          <ShotDescriptionField
            id={fieldId}
            label={t.description}
            value={item.description}
            disabled={!open}
            lang={lang}
            saveRef={save}
            onChange={(description) => onEdit({ description })}
            placeholder={
              clip
                ? tri(
                    lang,
                    "O que acontece neste clip?",
                    "What happens in this clip?",
                    "¿Qué pasa en este clip?",
                  )
                : tri(
                    lang,
                    "O que estava acontecendo nesse momento?",
                    "What was happening in this moment?",
                    "¿Qué estaba pasando en este momento?",
                  )
            }
          />

          <div className="grid gap-3 sm:grid-cols-2">
            <SpoilerFlagField
              lang={lang}
              kind={clip ? "clip" : "screenshot"}
              checked={item.spoilers}
              disabled={!open}
              onCheckedChange={(spoilers) => onEdit({ spoilers })}
            />
            <SensitiveFlagField
              lang={lang}
              kind={clip ? "clip" : "shot"}
              checked={item.sensitive}
              disabled={!open}
              onCheckedChange={(sensitive) =>
                // Once the author decides, the mark is theirs, not the check's.
                onEdit({ sensitive, sensitiveAuto: false })
              }
            />
          </div>

          {showsOwnAudience(item, several) && (
            <ItemAudience
              item={item}
              lang={lang}
              shared={shared}
              several={several}
              onEdit={onEdit}
            />
          )}
        </>
      )}

      {status.phase === "published" && (
        <ItemStatus item={item} lang={lang} onRetry={onRetry} />
      )}
    </li>
  );
}

/**
 * Who sees this one and who may comment, when the batch holds several or
 * this item has its own (`showsOwnAudience`): a line saying what applies,
 * which opens onto the two selects. A value set here is the item's own;
 * "Igualar aos outros" hands it back to the batch.
 */
function ItemAudience({
  item,
  lang,
  shared,
  several,
  onEdit,
}: {
  item: GalleryItem;
  lang: UiLang;
  shared: { visibility: Visibility; commentsScope: CommunityScope };
  /** Whether other items are listed, for what handing it back is called. */
  several: boolean;
  onEdit: (edit: GalleryItemEdit) => void;
}) {
  const t = uiText(lang);
  const [expanded, setExpanded] = useState(false);
  const own = hasOwnAudience(item);
  const visibility = item.visibility ?? shared.visibility;
  const commentsScope = item.commentsScope ?? shared.commentsScope;
  const Mark = VISIBILITY_MARKS[visibility];
  const open = editable(item);
  const panelId = `gallery-audience-${item.key}`;

  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button
          type="button"
          data-ui
          aria-expanded={expanded}
          aria-controls={panelId}
          disabled={!open}
          onClick={() => setExpanded((value) => !value)}
          className={buttonClass({
            tone: "quiet",
            size: "sm",
            className: "-ml-2.5 min-w-0 justify-start",
          })}
        >
          <Mark size={13} aria-hidden />
          <span className="min-w-0 truncate">
            {visibilityLabel(visibility, lang)} ·{" "}
            {commentScopeShort(lang, commentsScope)}
          </span>
          <ChevronDown
            size={13}
            aria-hidden
            className={cn(
              "flex-none transition-transform duration-(--motion-quick) motion-reduce:transition-none",
              expanded && "rotate-180",
            )}
          />
        </button>
        <span className={statusPillClass({ tone: own ? "brand" : "neutral" })}>
          {own
            ? tri(lang, "Só deste item", "This item only", "Solo de este")
            : tri(
                lang,
                "Igual aos outros",
                "Same as the rest",
                "Igual que el resto",
              )}
        </span>
      </div>
      {expanded && (
        // Disabled as a group while the item is on its way: the selects
        // take no `disabled` of their own, and the fieldset turns off their
        // buttons natively.
        <fieldset
          id={panelId}
          disabled={!open}
          className="m-0 grid min-w-0 gap-3 border-0 p-0 sm:grid-cols-2 sm:items-end"
        >
          <ShotSelectField label={t.visibility}>
            <VisibilitySelect
              value={visibility}
              onChange={(next) => onEdit({ visibility: next })}
              lang={lang}
            />
          </ShotSelectField>
          <ShotSelectField label={t.comments}>
            <CommunityScopeSelect
              value={commentsScope}
              onChange={(next) => onEdit({ commentsScope: next })}
              lang={lang}
            />
          </ShotSelectField>
          {own && (
            <button
              type="button"
              data-ui
              disabled={!open}
              onClick={() => onEdit({ visibility: null, commentsScope: null })}
              className={buttonClass({
                tone: "quiet",
                size: "sm",
                className: "justify-self-start sm:col-span-2",
              })}
            >
              {several
                ? tri(
                    lang,
                    "Igualar aos outros",
                    "Match the rest",
                    "Igualar al resto",
                  )
                : // The others were removed; the batch's settings, under
                  // "Para todos os itens", are still there to follow.
                  tri(
                    lang,
                    "Usar os de todos os itens",
                    "Use the settings for every item",
                    "Usar los de todos los elementos",
                  )}
            </button>
          )}
        </fieldset>
      )}
    </div>
  );
}

/**
 * Where the item is on its way. The words a screen reader hears are the
 * stage, without the numbers, in a polite live region: one that changed
 * with every percent would talk over everything else.
 */
function ItemStatus({
  item,
  lang,
  transfer = null,
  peak = 0,
  onRetry,
}: {
  item: GalleryItem;
  lang: UiLang;
  transfer?: GalleryTransfer | null;
  peak?: number;
  onRetry: () => void;
}) {
  const { status } = item;
  const clip = item.kind === "clip";
  const size = item.encoded?.result.blob.size;
  const done =
    size !== undefined && status.phase === "published"
      ? clipEncodeDoneText(lang, size)
      : null;

  let stage: string | null = null;
  switch (status.phase) {
    case "waiting":
      stage = waitingText(lang);
      break;
    case "compressing":
      stage = clipEncodeStateText(lang, status.state);
      break;
    case "sending":
      stage =
        status.progress === null ? processingText(lang) : sendingText(lang);
      break;
    case "published":
      stage = publishedText(lang, item.kind);
      break;
    case "failed":
      stage = galleryFailureText(lang, item.kind, status.failure);
      break;
    case "cancelled":
      stage = cancelledText(lang, item.kind);
      break;
    default:
      break;
  }

  const live = (
    <span className="sr-only" role="status" aria-live="polite">
      {stage ?? ""}
    </span>
  );
  if (status.phase === "ready") return live;

  if (status.phase === "failed")
    return (
      <div
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
        data-gallery-status="failed"
      >
        <p
          className="m-0 min-w-0 flex-1 basis-60 text-12 leading-relaxed text-danger"
          role="alert"
        >
          {stage}
        </p>
        <button
          type="button"
          data-ui
          onClick={onRetry}
          className={buttonClass({ size: "sm" })}
        >
          <RotateCcw size={13} aria-hidden />
          {tri(lang, "Tentar de novo", "Try again", "Reintentar")}
        </button>
      </div>
    );

  if (status.phase === "cancelled")
    return (
      <p
        className="m-0 text-12 leading-relaxed text-dim"
        data-gallery-status="cancelled"
        role="status"
      >
        {stage}
      </p>
    );

  if (status.phase === "published")
    return (
      <div
        className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
        data-gallery-status="published"
      >
        {live}
        <span className="flex min-w-0 flex-1 items-center gap-1.5 text-12 font-semibold text-success">
          <Check size={14} aria-hidden className="flex-none" />
          <span className="min-w-0 truncate">
            {stage}
            {done && <span className="font-normal text-muted"> · {done}</span>}
          </span>
        </span>
        <Link
          href={publishedHref(lang, status)}
          data-ui
          className={buttonClass({ size: "sm" })}
        >
          {clip
            ? tri(lang, "Abrir o clip", "Open the clip", "Abrir el clip")
            : tri(lang, "Abrir o shot", "Open the shot", "Abrir el shot")}
        </Link>
      </div>
    );

  return (
    <div className="grid min-w-0" data-gallery-status={status.phase}>
      {live}
      <GalleryItemProgress
        item={item}
        transfer={transfer}
        peak={peak}
        lang={lang}
      />
    </div>
  );
}
