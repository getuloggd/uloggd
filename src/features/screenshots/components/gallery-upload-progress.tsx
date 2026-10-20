"use client";

import { LoaderCircle } from "lucide-react";
import type { UiLang } from "@/shared/i18n/ui-text";
import { tri } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { clipEncodeDoneText } from "@/features/media/clip-encoder/clip-encoder-text";
import {
  bytesGoing,
  itemProgress,
  type BatchProgress,
  type GalleryTransfer,
} from "@/features/screenshots/upload/upload-progress";
import {
  batchBytesText,
  batchTimeText,
  itemStageText,
  percentText,
  publishedCountText,
} from "@/features/screenshots/upload/upload-text";
import { useUploadClock } from "@/features/screenshots/upload/use-upload-clock";
import type { GalleryItem } from "./gallery-upload-model";

/**
 * How far an upload has gone, drawn the same in the dialog's cards and in
 * the tray: one bar per item across its phases, its line of words, and the
 * batch's bar over them. The numbers are `upload-progress.ts`'s.
 */

const share = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

/**
 * The server's work, which has no share to give: stripes over the track,
 * never a solid bar that reads as done. They are the look itself, so they
 * say it under reduced motion too (the site's switch or the system's);
 * with motion they also pulse.
 */
const WORKING_CLASS = cn(
  "h-full flex-none rounded-r-full",
  "bg-[image:repeating-linear-gradient(-45deg,var(--brand-blurple-bright)_0_3px,transparent_3px_6px)]",
  "animate-pulse motion-reduce:animate-none",
);

/**
 * A bar for an upload: a share, and, where the server is working on what
 * was sent (`working`, the end of the share), stripes for that part; all
 * stripes while there is no share at all (one item at the server). Its
 * value is the share; its words, which a screen reader reads instead of
 * the bare number, are what the line shows. The empty track is
 * `line-strong`, the tone of the tray's own border, which shows on the tray
 * and on a card in every theme; on the inset it had, it all but vanished
 * on the dark tray.
 */
export function UploadBar({
  value,
  working = 0,
  label,
  valueText,
  className,
}: {
  /** 0 to 1; null while there is nothing to measure. */
  value: number | null;
  /** Of `value`, the part the server is working on, drawn as stripes. */
  working?: number;
  label: string;
  valueText: string;
  className?: string;
}) {
  const reach = value === null ? 1 : share(value);
  const served = value === null ? 1 : Math.min(reach, share(working));
  // Rounded down, as the words are: never 100 before it is.
  const percent = value === null ? null : Math.floor(reach * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent ?? undefined}
      aria-valuetext={valueText}
      className={cn(
        "flex h-1.5 overflow-hidden rounded-full bg-line-strong",
        className,
      )}
      data-upload-bar={value === null ? "working" : undefined}
    >
      {value !== null && (
        <span
          className={cn(
            "block h-full flex-none bg-brand-bright transition-[width] duration-(--motion-quick) motion-reduce:transition-none",
            served === 0 && "rounded-full",
          )}
          style={{ width: `${(reach - served) * 100}%` }}
        />
      )}
      {served > 0 && (
        <span
          className={WORKING_CLASS}
          style={{ width: `${served * 100}%` }}
          data-upload-working
        />
      )}
    </div>
  );
}

/**
 * One item on its way: the stage with its numbers ("Enviando · 2,1 de
 * 6,8 MB · 30%"), the bar, and under them the rate and the time left once
 * they can be trusted, or "Aguardando a conexão" while nothing is counted.
 * "Quase lá" takes the stage's place in the last stretch. Its words are
 * hidden from a screen reader, which reads the bar's and hears the stage
 * from the card's or the tray's live region.
 */
export function GalleryItemProgress({
  item,
  transfer,
  peak,
  lang,
  now,
  className,
}: {
  item: GalleryItem;
  transfer?: GalleryTransfer | null;
  peak?: number;
  lang: UiLang;
  /** The clock of a view that keeps one (the tray's); its own otherwise. */
  now?: number | null;
  className?: string;
}) {
  const own = useUploadClock(
    now === undefined &&
      item.status.phase === "sending" &&
      bytesGoing(transfer),
  );
  const progress = itemProgress(
    item,
    transfer,
    peak,
    now === undefined ? own : now,
  );
  const { status } = item;
  const words = itemStageText(
    lang,
    item.kind,
    progress,
    status.phase === "compressing"
      ? { state: status.state, progress: status.progress }
      : undefined,
  );
  // A clip compressed on an earlier try says how small it came out.
  const ready =
    progress.stage === "waiting" && item.encoded
      ? clipEncodeDoneText(lang, item.encoded.result.blob.size)
      : null;
  return (
    <div
      className={cn("grid min-w-0 gap-1.5", className)}
      data-upload-stage={progress.stage}
      data-near={progress.near || undefined}
    >
      <span
        aria-hidden
        className={cn(
          "flex min-w-0 items-center gap-1.5 text-11 tabular-nums",
          progress.near ? "font-semibold text-success" : "text-dim",
        )}
      >
        {progress.stage !== "waiting" && (
          <LoaderCircle className="spin flex-none" size={13} aria-hidden />
        )}
        <span className="min-w-0 truncate">
          {words.line}
          {ready && <span className="text-muted"> · {ready}</span>}
        </span>
      </span>
      <UploadBar
        value={progress.fraction}
        label={words.stage}
        valueText={words.line}
      />
      {words.detail && (
        <span
          aria-hidden
          className="min-w-0 truncate text-10 text-muted tabular-nums"
          data-upload-detail
        >
          {words.detail}
        </span>
      )}
    </div>
  );
}

/**
 * The batch at the top of its view: how many went up of how many, the
 * bytes, the time left once only bytes are left to go, and one bar for all
 * of it.
 */
export function GalleryBatchProgress({
  progress,
  lang,
  bar = true,
  className,
}: {
  progress: BatchProgress;
  lang: UiLang;
  /** False where the batch's bar is already drawn (the tray's own line). */
  bar?: boolean;
  className?: string;
}) {
  const count = publishedCountText(lang, progress.published, progress.total);
  const bytes = batchBytesText(lang, progress);
  const time = batchTimeText(lang, progress);
  const facts = [bytes, time].filter(Boolean).join(" · ");
  return (
    <div className={cn("grid min-w-0 gap-1.5", className)} data-upload-batch>
      <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 tabular-nums">
        <strong className="text-12 font-semibold text-fg">{count}</strong>
        {facts && (
          <span className="min-w-0 truncate text-11 text-muted">{facts}</span>
        )}
      </div>
      {bar && (
        <UploadBar
          value={progress.fraction}
          working={progress.serving}
          label={batchBarLabel(lang)}
          valueText={batchValueText(lang, progress)}
        />
      )}
    </div>
  );
}

export function batchBarLabel(lang: UiLang) {
  return tri(
    lang,
    "Progresso do envio",
    "Upload progress",
    "Progreso del envío",
  );
}

/** What the batch's bar says to a screen reader: the count, the share, the bytes. */
export function batchValueText(lang: UiLang, progress: BatchProgress) {
  return [
    publishedCountText(lang, progress.published, progress.total),
    percentText(lang, progress.fraction),
    batchBytesText(lang, progress),
    batchTimeText(lang, progress),
  ]
    .filter(Boolean)
    .join(" · ");
}
