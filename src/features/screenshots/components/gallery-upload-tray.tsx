"use client";

import {
  Check,
  ChevronUp,
  Clapperboard,
  CloudUpload,
  LoaderCircle,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { buttonClass, iconButtonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { leavingWithoutAsking } from "@/components/ui/unsaved-changes";
import { ConfirmDialog } from "@/features/library/components/confirm-dialog";
import {
  batchProgress,
  itemProgress,
  type BatchProgress,
} from "@/features/screenshots/upload/upload-progress";
import {
  cancelGalleryItem,
  dismissGalleryUploads,
  galleryUploadsHoldPage,
  retryGalleryItem,
  stopGalleryUploadsForAccount,
  useGalleryAccountQuestion,
  useGalleryQueue,
} from "@/features/screenshots/upload/upload-queue";
import {
  accountChangeLoad,
  findQueued,
  handedOver,
  queueSending,
  queueWorking,
  trayBatches,
  type GalleryQueueState,
} from "@/features/screenshots/upload/upload-queue-model";
import {
  accountChangeText,
  accountFinishingText,
  cancelItemText,
  itemStageText,
  publishedText,
  trayDoneAnnouncement,
  trayHeadline,
  trayKeepsGoingText,
  trayLabel,
  uploadAgainText,
} from "@/features/screenshots/upload/upload-text";
import { useUploadClock } from "@/features/screenshots/upload/use-upload-clock";
import { ACCOUNT_SWITCHED_EVENT } from "@/shared/api/account-change";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  galleryHref,
  publishedHref,
  type GalleryItem,
} from "./gallery-upload-model";
import {
  GalleryBatchProgress,
  GalleryItemProgress,
  UploadBar,
  batchBarLabel,
  batchValueText,
} from "./gallery-upload-progress";
import { galleryFailureText } from "./gallery-upload-text";

/**
 * The gallery's uploads once their dialog is closed, in the corner of the
 * eye, on every page of the tab (`docs/architecture/media.md`, "The tray").
 *
 * Mounted once by the locale layout, so it outlives every client-side
 * navigation, as the queue it reads does. It shows only what a closed
 * dialog left: one line (what is happening, how far, the time left) that
 * opens onto the items, each with its picture, its stage, its bar and what
 * can be done with it. It is never in the page as it loads (the queue is
 * empty then); it slides in when the member closes a dialog with uploads
 * going, which is their own doing, and stays still under reduced motion.
 *
 * It also keeps the tab honest about the work living in it: closing or
 * reloading the tab while something goes asks first, and the account
 * changing elsewhere stops what has not started.
 */
export function GalleryUploadTray({ lang }: { lang: UiLang }) {
  const queue = useGalleryQueue();
  const working = queueWorking(queue);

  useEffect(() => {
    window.addEventListener(
      ACCOUNT_SWITCHED_EVENT,
      stopGalleryUploadsForAccount,
    );
    return () =>
      window.removeEventListener(
        ACCOUNT_SWITCHED_EVENT,
        stopGalleryUploadsForAccount,
      );
  }, []);

  // Closing or reloading the tab while something goes asks first. Only
  // then is the listener there, as `UnsavedChangesGuard` does: a page with
  // one is kept out of Firefox's back/forward cache, and this layout is on
  // every page, for every visitor.
  useEffect(() => {
    if (!working) return;
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (galleryUploadsHoldPage() && !leavingWithoutAsking())
        event.preventDefault();
    };
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [working]);

  const items = trayBatches(queue).flatMap((batch) =>
    batch.items.filter(handedOver),
  );
  // Ticks only while bytes go, so a stall is noticed (`transferQuiet`).
  const now = useUploadClock(queueSending(queue));
  const progress = batchProgress(items, queue.transfers, queue.peaks, now);
  const announcement = useAnnouncement(lang, items, queue, progress);

  return (
    <>
      {/* Always in the page, so what it says is announced: a live region
          that arrives with its words is often not read. Stages and the
          end, never a percentage. */}
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {items.length > 0 && (
        <Tray
          lang={lang}
          items={items}
          queue={queue}
          progress={progress}
          now={now}
        />
      )}
      <AccountQuestion lang={lang} queue={queue} />
    </>
  );
}

/**
 * What the live region says: each item's new stage as it changes, and the
 * end of the whole. Kept as the last stages heard, so a render that changed
 * only a percentage says nothing new.
 */
function useAnnouncement(
  lang: UiLang,
  items: GalleryItem[],
  queue: GalleryQueueState,
  progress: BatchProgress,
) {
  const stages = items.map(
    (item) =>
      [
        item,
        itemProgress(item, queue.transfers[item.key], queue.peaks[item.key])
          .stage,
      ] as const,
  );
  const signature = stages
    .map(([item, stage]) => `${item.key}=${stage}`)
    .join("|");
  const [heard, setHeard] = useState({ signature: "", text: "" });
  if (heard.signature !== signature) {
    const before = new Map(
      heard.signature
        ? heard.signature
            .split("|")
            .map((part) => part.split("=") as [string, string])
        : [],
    );
    const said: string[] = [];
    for (const [item, stage] of stages) {
      const was = before.get(item.key);
      if (was === undefined || was === stage) continue;
      const words =
        item.status.phase === "failed"
          ? galleryFailureText(lang, item.kind, item.status.failure)
          : itemStageText(
              lang,
              item.kind,
              itemProgress(item, queue.transfers[item.key]),
            ).stage;
      said.push(`${item.name}: ${words}`);
    }
    const wasGoing = [...before.values()].some(
      (stage) =>
        stage === "waiting" ||
        stage === "compressing" ||
        stage === "sending" ||
        stage === "processing",
    );
    if (wasGoing && items.length > 0 && progress.inFlight === 0)
      said.push(trayDoneAnnouncement(lang, progress));
    setHeard({ signature, text: said.length ? said.join(" ") : heard.text });
  }
  return heard.text;
}

/**
 * How much of the bottom edge the tray covers, for what else is pinned
 * there: the mineral notice, which shares its corner and its layer, sits
 * above it (`mineral-notices.tsx`). Measured, as the cookie notice measures itself
 * (`--bottom-notice`), since the tray is taller while it works and much
 * taller opened, and its offset moves with the notice and the play bar.
 */
const TRAY_EDGE = "--bottom-upload-tray";

const trayFrameClass = cn(
  "fixed z-(--layer-toast) grid min-w-0 overflow-hidden rounded-12 border border-control bg-overlay text-fg",
  "shadow-[0_16px_42px_var(--overlay-shadow)]",
  // A bar along a phone's bottom edge, above the home indicator and the
  // cookie notice; a card in the bottom right corner from 621px, 24px from
  // both edges as the mineral notice that shares the corner is
  // (`mineral-notices.tsx`), so the two line up.
  "inset-x-3 bottom-[calc(12px+var(--bottom-notice,env(safe-area-inset-bottom)))]",
  "sm:inset-x-auto sm:right-6 sm:bottom-[calc(24px+var(--bottom-notice,env(safe-area-inset-bottom)))] sm:w-90",
  // Where an open play session's bar runs edge to edge (900px and under),
  // it sits over that bar, and steps aside while the bar is opened.
  "max-[900px]:[body:has(.play-bar)_&]:bottom-[calc(84px+var(--bottom-notice,env(safe-area-inset-bottom)))]",
  "max-[900px]:[body:has(.play-bar[data-open])_&]:hidden",
  // From 901px the bar is a 430px card beside the sidebar (sessions.css:
  // its left edge is the sidebar's width and 18px). The tray keeps to the
  // room left between it and its own 24px, 12px clear of the bar: the
  // sidebar dragged wide (up to 30% of the window) leaves less than 360px
  // around 1100 to 1200px.
  "min-[901px]:[body:has(.play-bar)_&]:w-[min(360px,calc(100%-var(--sidebar-width)-484px))]",
  // In Profile Studio: over the bottom toolbar below lg, and over the
  // canvas, between the side panels, from lg.
  "max-lg:[body:has([data-studio])_&]:bottom-[calc(72px+var(--bottom-notice,env(safe-area-inset-bottom)))]",
  "lg:[body:has([data-studio])_&]:right-1/2 lg:[body:has([data-studio])_&]:translate-x-1/2",
  // Arriving, only ever because a dialog was closed.
  "transition-[opacity,translate] duration-(--motion-normal) ease-(--ease-out) starting:translate-y-2 starting:opacity-0",
);

function Tray({
  lang,
  items,
  queue,
  progress,
  now,
}: {
  lang: UiLang;
  items: GalleryItem[];
  queue: GalleryQueueState;
  progress: BatchProgress;
  now: number | null;
}) {
  const t = uiText(lang);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const working = progress.inFlight > 0;
  const headline = trayHeadline(
    lang,
    progress,
    items.length === 1 ? items[0].kind : null,
  );
  const gallery = working ? null : galleryHref(items, lang);

  const frame = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);

  const measure = useCallback(() => {
    const element = frame.current;
    if (!element) return;
    const root = document.documentElement;
    const height = element.offsetHeight;
    // Its resting place: its offset from the bottom edge and its height,
    // not where its entrance draws it this frame. Nothing while it is
    // hidden (over an opened play bar).
    const value = height
      ? `${Math.round(height + (Number.parseFloat(getComputedStyle(element).bottom) || 0))}px`
      : "";
    if (root.style.getPropertyValue(TRAY_EDGE) === value) return;
    if (value) root.style.setProperty(TRAY_EDGE, value);
    else root.style.removeProperty(TRAY_EDGE);
  }, []);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    window.addEventListener("resize", measure);
    return () => {
      watch.disconnect();
      window.removeEventListener("resize", measure);
      document.documentElement.style.removeProperty(TRAY_EDGE);
    };
  }, [measure]);
  // The run ending is when a mineral notice may come
  // (`requestMineralCheck`): measured again then, in case the edge under
  // the tray moved meanwhile.
  useEffect(() => measure(), [measure, working]);

  // An action that disappears under the keyboard's focus (an item retried,
  // sent again, cancelled, or handed to the server) would drop it on the
  // page: it goes to that item's next action, or to the tray's own line.
  const focused = useRef<{ element: HTMLElement; key: string | null } | null>(
    null,
  );
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || last.element.isConnected) return;
    focused.current = null;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    const row = last.key
      ? [
          ...(frame.current?.querySelectorAll<HTMLElement>(
            "[data-upload-key]",
          ) ?? []),
        ].find((one) => one.dataset.uploadKey === last.key)
      : null;
    (
      row?.querySelector<HTMLElement>("button, a[href]") ?? toggle.current
    )?.focus();
  });

  return (
    <section
      ref={frame}
      className={trayFrameClass}
      aria-label={trayLabel(lang)}
      data-upload-tray
      data-state={headline.tone}
      onFocus={(event) => {
        const element = event.target;
        focused.current = {
          element,
          key:
            element.closest<HTMLElement>("[data-upload-key]")?.dataset
              .uploadKey ?? null,
        };
      }}
      onBlur={(event) => {
        // Moved on by the member, the element still in the page: nothing
        // to put back. One taken out of the page is left for the effect.
        const element = event.target;
        queueMicrotask(() => {
          if (
            focused.current?.element === element &&
            element.isConnected &&
            document.activeElement !== element
          )
            focused.current = null;
        });
      }}
    >
      <div className="flex min-w-0 items-center gap-1 p-1.5">
        <button
          ref={toggle}
          type="button"
          data-ui
          aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}
          onClick={() => setExpanded((open) => !open)}
          className={cn(
            "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-8 px-2 text-left",
            "transition-colors duration-(--motion-quick) hover:bg-hover",
            "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
          )}
          data-upload-toggle
        >
          <span
            className={cn(
              "grid size-7 flex-none place-items-center rounded-full",
              headline.tone === "failed"
                ? "bg-danger/10 text-danger"
                : headline.tone === "done"
                  ? "bg-success/10 text-success"
                  : "bg-brand-wash text-brand-bright",
            )}
            aria-hidden
          >
            {headline.tone === "failed" ? (
              <TriangleAlert size={14} />
            ) : headline.tone === "done" ? (
              <Check size={15} />
            ) : (
              <LoaderCircle className="spin" size={15} />
            )}
          </span>
          <span className="grid min-w-0 flex-1">
            <strong
              className={cn(
                "truncate text-12 font-semibold tabular-nums",
                working && progress.near ? "text-success" : "text-fg",
              )}
              data-upload-headline
            >
              {headline.title}
            </strong>
            {headline.detail && (
              <span
                className={cn(
                  "truncate text-11 tabular-nums",
                  headline.tone === "failed" ? "text-danger" : "text-muted",
                )}
                data-upload-time={working || undefined}
              >
                {headline.detail}
              </span>
            )}
          </span>
          <ChevronUp
            size={16}
            aria-hidden
            className={cn(
              "flex-none text-muted transition-transform duration-(--motion-quick) motion-reduce:transition-none",
              expanded && "rotate-180",
            )}
          />
        </button>
        {gallery && (
          <Link href={gallery} data-ui className={buttonClass({ size: "sm" })}>
            {tri(lang, "Ver na galeria", "See in gallery", "Ver en la galería")}
          </Link>
        )}
        {!working && (
          <Tooltip label={t.close}>
            <button
              type="button"
              data-ui
              aria-label={t.close}
              onClick={dismissGalleryUploads}
              className={iconButtonClass({ size: "sm" })}
            >
              <X size={15} aria-hidden />
            </button>
          </Tooltip>
        )}
      </div>
      {working && (
        <div className="px-3.5 pb-3">
          <UploadBar
            value={progress.fraction}
            working={progress.serving}
            label={batchBarLabel(lang)}
            valueText={batchValueText(lang, progress)}
          />
        </div>
      )}
      {expanded && (
        <div
          id={panelId}
          className="grid max-h-[min(60dvh,480px)] min-h-0 gap-3 overflow-y-auto overscroll-contain border-t border-line p-3"
          data-upload-panel
        >
          {/* While it works: the count and the bytes, and where the work
              lives. Once done, the line above says it all. */}
          {working && (
            <>
              <GalleryBatchProgress
                progress={progress}
                lang={lang}
                bar={false}
              />
              <p className="m-0 text-11 leading-relaxed text-muted">
                {trayKeepsGoingText(lang)}
              </p>
            </>
          )}
          <ul className="m-0 grid list-none gap-2 p-0">
            {items.map((item) => (
              <TrayItem
                key={item.key}
                item={item}
                queue={queue}
                lang={lang}
                now={now}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** One item in the tray: its picture, its name, where it is, what to do. */
function TrayItem({
  item,
  queue,
  lang,
  now,
}: {
  item: GalleryItem;
  queue: GalleryQueueState;
  lang: UiLang;
  now: number | null;
}) {
  const { status } = item;
  const transfer = queue.transfers[item.key] ?? null;
  const progress = itemProgress(item, transfer, queue.peaks[item.key]);
  const clip = item.kind === "clip";
  // Called back while it waits or is compressed, or mid-send; once every
  // byte is with the server there is nothing left to call back.
  const cancellable =
    progress.stage === "waiting" ||
    progress.stage === "compressing" ||
    progress.stage === "sending";
  const cancelLabel = cancelItemText(
    lang,
    item.name,
    progress.stage === "sending",
  );

  return (
    <li
      className="grid min-w-0 grid-cols-[64px_minmax(0,1fr)] items-start gap-3 rounded-9 border border-line bg-panel p-2"
      data-upload-item={item.kind}
      data-upload-key={item.key}
      data-phase={status.phase}
    >
      <span className="relative aspect-video w-16 overflow-hidden rounded-6 bg-black">
        {clip ? (
          <>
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
            {/* A phone may draw no frame until the video is played: the
                mark still says it is a clip. */}
            <Clapperboard
              size={11}
              aria-hidden
              className="absolute bottom-1 left-1 text-white drop-shadow-[0_1px_2px_rgb(0_0_0/80%)]"
            />
          </>
        ) : (
          // A picked file's blob address, which the optimizer cannot fetch.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={item.previewUrl}
            alt=""
            className="absolute inset-0 size-full object-cover"
          />
        )}
      </span>
      <div className="grid min-w-0 gap-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-12 font-medium text-fg">
            {item.name}
          </span>
          {cancellable && (
            <Tooltip
              label={
                progress.stage === "sending"
                  ? tri(
                      lang,
                      "Cancelar o envio",
                      "Cancel upload",
                      "Cancelar el envío",
                    )
                  : uiText(lang).cancel
              }
            >
              <button
                type="button"
                data-ui
                aria-label={cancelLabel}
                onClick={() => cancelGalleryItem(item.key)}
                className={iconButtonClass({
                  size: "sm",
                  className: "-my-1 -mr-1",
                })}
              >
                <X size={15} aria-hidden />
              </button>
            </Tooltip>
          )}
        </div>
        {status.phase === "published" ? (
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
            <span className="flex min-w-0 flex-1 items-center gap-1.5 text-11 font-semibold text-success">
              <Check size={13} aria-hidden className="flex-none" />
              <span className="min-w-0 truncate">
                {publishedText(lang, item.kind)}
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
        ) : status.phase === "failed" || status.phase === "cancelled" ? (
          <div className="grid min-w-0 justify-items-start gap-1.5">
            <p
              className={cn(
                "m-0 text-11 leading-relaxed",
                status.phase === "failed" ? "text-danger" : "text-dim",
              )}
            >
              {status.phase === "failed"
                ? galleryFailureText(lang, item.kind, status.failure)
                : itemStageText(lang, item.kind, progress).line}
            </p>
            <button
              type="button"
              data-ui
              onClick={() => retryGalleryItem(item.key)}
              className={buttonClass({ size: "sm" })}
            >
              <RotateCcw size={13} aria-hidden />
              {status.phase === "failed"
                ? tri(lang, "Tentar de novo", "Try again", "Reintentar")
                : uploadAgainText(lang)}
            </button>
          </div>
        ) : (
          <GalleryItemProgress
            item={item}
            transfer={transfer}
            peak={queue.peaks[item.key]}
            lang={lang}
            now={now}
          />
        )}
      </div>
    </li>
  );
}

type QuestionWords = ReturnType<typeof accountChangeText>;

/**
 * "Mudar de conta" or "Sair" while items are still to go: the uploads
 * belong to this account, so the question says what happens to each (what
 * has not started is cancelled, the item being sent finishes first, what
 * failed is dropped), and once agreed to, it stays up with that item's bar
 * until it is done. Its words stay while it closes.
 */
function AccountQuestion({
  lang,
  queue,
}: {
  lang: UiLang;
  queue: GalleryQueueState;
}) {
  const question = useGalleryAccountQuestion();
  const waited =
    question?.stage === "finishing" && question.sending
      ? (findQueued(queue, question.sending)?.item ?? null)
      : null;
  const words: QuestionWords | null = !question
    ? null
    : waited
      ? accountFinishingText(lang, question.kind, waited.kind)
      : accountChangeText(lang, question.kind, accountChangeLoad(queue));
  const [shown, setShown] = useState<{
    words: QuestionWords | null;
    item: GalleryItem | null;
  }>({ words: null, item: null });
  if (
    words &&
    (shown.item !== waited ||
      shown.words?.title !== words.title ||
      shown.words.description !== words.description ||
      shown.words.confirm !== words.confirm ||
      shown.words.stay !== words.stay)
  )
    setShown({ words, item: waited });
  const item = shown.item;
  return (
    <ConfirmDialog
      open={question !== null}
      onOpenChange={(open) => {
        if (!open) question?.answer(false);
      }}
      lang={lang}
      icon={<CloudUpload size={20} />}
      title={shown.words?.title ?? ""}
      description={shown.words?.description ?? ""}
      cancelLabel={shown.words?.stay}
      confirmLabel={shown.words?.confirm ?? ""}
      onConfirm={() => question?.answer(true)}
    >
      {item && (
        <div
          className="mt-3 grid min-w-0 gap-1.5 rounded-9 border border-line bg-panel p-2.5"
          data-upload-waiting
        >
          <span className="min-w-0 truncate text-12 font-medium text-fg">
            {item.name}
          </span>
          <GalleryItemProgress
            item={item}
            transfer={queue.transfers[item.key]}
            peak={queue.peaks[item.key]}
            lang={lang}
          />
        </div>
      )}
    </ConfirmDialog>
  );
}
