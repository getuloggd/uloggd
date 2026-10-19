"use client";

import {
  Check,
  ChevronDown,
  Clapperboard,
  Image as ImageIcon,
  LoaderCircle,
  RotateCcw,
  X,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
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
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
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
import { commentScopeShort, galleryFailureText } from "./gallery-upload-text";
import { ShotDescriptionField, ShotSelectField } from "./screenshot-fields";

/**
 * One file of the batch, as a card: what it is, its preview (a clip's with
 * the trim editor), its own description and marks, who sees it when that
 * differs from the rest, and where it is on its way.
 *
 * Fields lock while the item is on its way and once it is published; a
 * failed item stays as it was, with the reason and a retry.
 */
export function GalleryUploadItem({
  item,
  index,
  lang,
  shared,
  several,
  canTrim,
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
  const removable = status.phase !== "published" && status.phase !== "sending";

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
        <ItemStatus item={item} lang={lang} onRetry={onRetry} />
      )}

      {status.phase === "published" ? (
        // Published, the card keeps what it became and the way there; its
        // editing is over.
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative aspect-video w-20 flex-none overflow-hidden rounded-6 bg-black">
            {clip ? (
              <video
                // A media fragment opens the preview on the poster's frame.
                src={`${item.previewUrl}#t=${(item.clip?.posterMs ?? 0) / 1000}`}
                muted
                playsInline
                preload="metadata"
                aria-hidden
                tabIndex={-1}
                className="absolute inset-0 size-full object-cover"
              />
            ) : (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={item.previewUrl}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            )}
          </span>
          {item.description && (
            <p className="m-0 line-clamp-2 min-w-0 flex-1 text-12 leading-relaxed text-dim">
              {item.description}
            </p>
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

/** A bar for what the item is doing: a share, or a pulse while there is none. */
function ProgressBar({
  value,
  label,
}: {
  /** 0 to 1; null while there is nothing to measure. */
  value: number | null;
  label: string;
}) {
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={value === null ? undefined : Math.round(value * 100)}
      className="h-1.5 overflow-hidden rounded-full bg-inset"
    >
      <span
        className={cn(
          "block h-full rounded-full bg-brand-bright transition-[width] duration-(--motion-quick) motion-reduce:transition-none",
          value === null && "animate-pulse motion-reduce:animate-none",
        )}
        style={{ width: `${value === null ? 100 : Math.round(value * 100)}%` }}
      />
    </div>
  );
}

/**
 * Where the item is on its way. The words a screen reader hears are the
 * stage, without the percentage, in a polite live region: one that changed
 * with every percent would talk over everything else.
 */
function ItemStatus({
  item,
  lang,
  onRetry,
}: {
  item: GalleryItem;
  lang: UiLang;
  onRetry: () => void;
}) {
  const { status } = item;
  const clip = item.kind === "clip";
  const size = item.encoded?.result.blob.size;
  const done =
    size !== undefined && status.phase !== "compressing"
      ? clipEncodeDoneText(lang, size)
      : null;

  let stage: string | null = null;
  let shown: string | null = null;
  let bar: number | null | undefined;
  switch (status.phase) {
    case "waiting":
      stage = tri(lang, "Na fila", "Waiting", "En espera");
      break;
    case "compressing":
      stage = clipEncodeStateText(lang, status.state);
      shown =
        status.state === "reading" || status.state === "checking"
          ? stage
          : clipEncodeStateText(lang, status.state, status.progress);
      bar =
        status.state === "reading" || status.state === "checking"
          ? null
          : status.progress;
      break;
    case "sending":
      if (status.progress === null) {
        stage = clip
          ? tri(
              lang,
              "Processando o clip",
              "Processing the clip",
              "Procesando el clip",
            )
          : tri(
              lang,
              "Processando o shot",
              "Processing the shot",
              "Procesando el shot",
            );
        bar = null;
      } else {
        stage = tri(lang, "Enviando", "Uploading", "Subiendo");
        shown =
          status.progress > 0
            ? `${stage} ${Math.round(status.progress)}%`
            : stage;
        bar = status.progress / 100;
      }
      break;
    case "published":
      stage = clip
        ? tri(lang, "Clip publicado", "Clip posted", "Clip publicado")
        : tri(lang, "Shot publicado", "Shot posted", "Shot publicado");
      break;
    case "failed":
      stage = galleryFailureText(lang, item.kind, status.failure);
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
    <div className="grid min-w-0 gap-1.5" data-gallery-status={status.phase}>
      {live}
      <span
        aria-hidden
        className="flex min-w-0 items-center gap-1.5 text-11 text-dim tabular-nums"
      >
        {status.phase !== "waiting" && (
          <LoaderCircle className="spin flex-none" size={13} aria-hidden />
        )}
        <span className="min-w-0 truncate">
          {shown ?? stage}
          {done && <span className="text-muted"> · {done}</span>}
        </span>
      </span>
      {bar !== undefined && <ProgressBar value={bar} label={stage ?? ""} />}
    </div>
  );
}
