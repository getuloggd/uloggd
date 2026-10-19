"use client";

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import Image from "next/image";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Play,
  VideoOff,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  CLICK_ZOOM,
  FIT_VIEW,
  fittedSize,
  panBy,
  stepZoom,
  zoomAt,
  type LightboxBounds,
  type LightboxView,
  type StagePoint,
} from "@/features/media/lightbox-view";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

export type LightboxItem = {
  id: string;
  /** The picture: the image itself, or a video's poster frame. */
  url: string;
  alt?: string;
  label?: string;
  /**
   * A YouTube video, played in the viewer in place of the picture. Only the
   * one on screen is an iframe: a gallery of live players is a gallery of
   * pages loading at once.
   */
  youtubeId?: string;
  /**
   * A clip: the video played in the viewer, `url` being its poster. The
   * browser's own player, with its controls, so nothing zooms or pans it;
   * it waits on its poster until it is played, and stops when the viewer
   * moves on or closes.
   */
  videoUrl?: string;
  /** The video's display size, so its box is the right shape before it loads. */
  width?: number;
  height?: number;
  /**
   * The item's own page (a shot's, a clip's), linked from the header with
   * `hrefLabel` as its name. A gallery's viewer is a way through the
   * pictures; the page is where the words and the conversation are.
   */
  href?: string;
  hrefLabel?: string;
};

/** Where a YouTube video plays inside the site, without its tracking cookies. */
export function youtubeEmbedUrl(id: string) {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
}

/** The frame YouTube publishes for every video, at a size a tile can use. */
export function youtubePosterUrl(id: string) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/** The two formats a clip can be, as `canPlayType` asks about them. */
const CLIP_TYPES = {
  webm: 'video/webm; codecs="vp9"',
  mp4: 'video/mp4; codecs="avc1.640028"',
} as const;

/** A clip's format, from its file's address (`clips/<owner>/<uuid>.webm`). */
export function clipContainer(url: string) {
  const extension = /\.(webm|mp4)(?:[?#]|$)/i.exec(url)?.[1]?.toLowerCase();
  return extension === "webm" || extension === "mp4" ? extension : null;
}

/**
 * Why a clip's video would not load: its file is gone, or this browser
 * cannot play its format. A browser without the clip's codec answers like a
 * missing file; asking it which it is keeps "no longer available" for a
 * clip that really is gone. Shared by the clip's page and the viewer, so
 * both say the same thing about the same file.
 */
export function clipFailure(
  video: Pick<HTMLVideoElement, "canPlayType">,
  container: "webm" | "mp4" | null | undefined,
): "gone" | "unplayable" {
  const known = container ? CLIP_TYPES[container] : null;
  return known && video.canPlayType(known) === "" ? "unplayable" : "gone";
}

/**
 * What a clip that cannot be played says in its player's place: no longer
 * available (with the clip page's mark), or not playable in this browser,
 * since the clip is there. Over the whole of its frame, in the page's
 * colours.
 */
export function ClipFailed({
  why,
  lang,
}: {
  why: "gone" | "unplayable";
  lang: UiLang;
}) {
  return (
    <div
      className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-6 text-center text-12 text-muted"
      data-clip-failed={why}
    >
      {why === "gone" && <VideoOff size={22} aria-hidden />}
      <p className="m-0 max-w-80">
        {why === "gone"
          ? tri(
              lang,
              "Este clip não está mais disponível.",
              "This clip is no longer available.",
              "Este clip ya no está disponible.",
            )
          : tri(
              lang,
              "Este navegador não consegue tocar este clip. Tente em outro navegador ou atualize este.",
              "This browser cannot play this clip. Try another browser, or update this one.",
              "Este navegador no puede reproducir este clip. Prueba otro navegador o actualiza este.",
            )}
      </p>
    </div>
  );
}

/**
 * The header's buttons sit on the theme's raised surface, so they take the
 * theme's colours: the image's dark control here was a black button on a light
 * header in the light theme.
 */
const headerButtonClass = cn(
  "grid size-10 flex-none place-items-center rounded-10 border border-control bg-inset text-dim pointer-coarse:size-11",
  "transition-colors duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg",
  "aria-pressed:border-brand aria-pressed:text-brand-bright",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

/** Over the picture: the image's own dark control and light glyph, in any theme. */
const overImageButtonClass = cn(
  "absolute top-1/2 z-3 grid size-10 -translate-y-1/2 place-items-center rounded-10 border border-(--image-control-strong) bg-(--image-control) text-(--image-foreground) pointer-coarse:size-11",
  "transition-colors duration-(--motion-quick) hover:border-brand-bright hover:text-brand-bright",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
);

/**
 * Shared cinematic viewer for game media, the Galeria's shots and clips,
 * covers and profile pictures.
 *
 * A clip plays in the browser's own player, keyed by the item, so a set of
 * shots and clips steps through both with the same arrows and strip; the
 * arrows step the set unless the player itself has the keyboard.
 *
 * A picture can be looked into: a click or a tap zooms in where it lands, a
 * drag (or the wheel, or two fingers) moves around it, a pinch or Ctrl and
 * the wheel zooms about the fingers or the pointer, and + / - / 0 zoom in,
 * out and back to the whole picture from the keyboard. The old zoom only
 * scaled the middle of the picture by 1.75 and could not move, so anything
 * near an edge was out of reach.
 */
export function MediaLightbox({
  items,
  active,
  onActiveChange,
  lang,
  title,
  subtitle,
  unoptimized = false,
}: {
  items: LightboxItem[];
  active: number | null;
  onActiveChange: (active: number | null) => void;
  lang: UiLang;
  title: string;
  subtitle?: string;
  unoptimized?: boolean;
}) {
  const t = uiText(lang);
  const subtitleId = useId();
  const current = active === null ? null : items[active];
  const [view, setView] = useState<LightboxView>(FIT_VIEW);
  const [natural, setNatural] = useState<{
    width: number;
    height: number;
  } | null>(null);
  // While a finger or the mouse is moving the picture it follows them
  // without easing; easing is for the steps (a click, a key, a button).
  const [moving, setMoving] = useState(false);
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  // The wheel listener lives outside React's render and has to decide at
  // once whether to cancel the scroll, so it reads the view from here.
  const viewRef = useRef(view);
  useEffect(() => {
    viewRef.current = view;
  }, [view]);
  const pointers = useRef(new Map<number, StagePoint>());
  const gesture = useRef<
    | { kind: "pan"; start: StagePoint; view: LightboxView; moved: boolean }
    | {
        kind: "pinch";
        distance: number;
        from: StagePoint;
        view: LightboxView;
      }
    | null
  >(null);
  const zoomed = view.scale > 1;
  // The clip on screen, paused by hand when the viewer moves on or closes:
  // the dialog's closing transition keeps it mounted, and playing, for a
  // moment after it has been dismissed.
  const player = useRef<HTMLVideoElement>(null);
  // A clip whose file would not load, by its id: its stage says so, in the
  // clip page's words, rather than opening a dead player on the poster. The
  // viewer only renders in the browser, so the player's own error is heard.
  const [failedClip, setFailedClip] = useState<{
    id: string;
    why: "gone" | "unplayable";
  } | null>(null);
  const clipFailed =
    current?.videoUrl && failedClip?.id === current.id ? failedClip.why : null;
  // A set that mixes pictures and videos is walked as "media"; one of
  // pictures only keeps the words it always had.
  const mixed = items.some((item) => item.youtubeId || item.videoUrl);
  const picture = current && !current.youtubeId && !current.videoUrl;
  // The footer says what the header does not: where you are in a set, or a
  // caption that is not the title again. With a single picture captioned
  // with the title, it repeated it under the picture.
  const caption = current?.label ?? current?.alt ?? "";
  const ownCaption =
    caption !== "" && caption !== title && caption !== subtitle;
  const footer = items.length > 1 || ownCaption;

  function reset() {
    setView(FIT_VIEW);
    setMoving(false);
    pointers.current.clear();
    gesture.current = null;
  }
  const move = (direction: number) => {
    if (active === null || items.length < 2) return;
    player.current?.pause();
    reset();
    setNatural(null);
    onActiveChange((active + direction + items.length) % items.length);
  };

  /** The stage, the picture fitted in it, and a pointer measured from its middle. */
  function measure(clientX?: number, clientY?: number) {
    const rect = stage?.getBoundingClientRect();
    if (!rect) return null;
    const content = fittedSize(rect, natural);
    const bounds: LightboxBounds = {
      width: rect.width,
      height: rect.height,
      contentWidth: content.width,
      contentHeight: content.height,
    };
    const point: StagePoint =
      clientX === undefined || clientY === undefined
        ? { x: 0, y: 0 }
        : {
            x: clientX - (rect.left + rect.width / 2),
            y: clientY - (rect.top + rect.height / 2),
          };
    return { bounds, point };
  }

  function toggleZoom(clientX?: number, clientY?: number) {
    const measured = measure(clientX, clientY);
    if (!measured) return;
    setView((now) =>
      now.scale > 1
        ? FIT_VIEW
        : zoomAt(now, CLICK_ZOOM, measured.point, measured.bounds),
    );
  }

  function step(direction: 1 | -1) {
    const measured = measure();
    if (!measured) return;
    setView((now) => stepZoom(now, direction, measured.bounds));
  }

  // The wheel needs a listener that may cancel it: React's is passive, and a
  // Ctrl+wheel (what a trackpad pinch sends) that is not cancelled zooms the
  // whole page instead of the picture.
  useEffect(() => {
    if (!stage || !picture) return;
    function wheel(event: WheelEvent) {
      const rect = stage!.getBoundingClientRect();
      const content = fittedSize(rect, natural);
      const bounds = {
        width: rect.width,
        height: rect.height,
        contentWidth: content.width,
        contentHeight: content.height,
      };
      if (event.ctrlKey) {
        event.preventDefault();
        const point = {
          x: event.clientX - (rect.left + rect.width / 2),
          y: event.clientY - (rect.top + rect.height / 2),
        };
        setView((now) =>
          zoomAt(
            now,
            now.scale * Math.exp(-event.deltaY * 0.01),
            point,
            bounds,
          ),
        );
        return;
      }
      // At the whole picture there is nothing to move, and the wheel is
      // left alone.
      if (viewRef.current.scale === 1) return;
      event.preventDefault();
      setView((now) => panBy(now, -event.deltaX, -event.deltaY, bounds));
    }
    stage.addEventListener("wheel", wheel, { passive: false });
    return () => stage.removeEventListener("wheel", wheel);
  }, [stage, picture, natural]);

  function pointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    // The right button is the site's context menu, which has its own
    // actions for the picture.
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const measured = measure(event.clientX, event.clientY);
    if (!measured) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, measured.point);
    const points = [...pointers.current.values()];
    if (points.length === 1)
      gesture.current = {
        kind: "pan",
        start: measured.point,
        view,
        moved: false,
      };
    else if (points.length === 2) {
      const [a, b] = points;
      gesture.current = {
        kind: "pinch",
        distance: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        from: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        view,
      };
      setMoving(true);
    }
  }

  function pointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    const measured = measure(event.clientX, event.clientY);
    const now = gesture.current;
    if (!measured || !now) return;
    pointers.current.set(event.pointerId, measured.point);
    if (now.kind === "pinch") {
      const [a, b] = [...pointers.current.values()];
      if (!a || !b) return;
      const distance = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      setView(
        zoomAt(
          now.view,
          (now.view.scale * distance) / now.distance,
          { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          measured.bounds,
          now.from,
        ),
      );
      return;
    }
    const dx = measured.point.x - now.start.x;
    const dy = measured.point.y - now.start.y;
    // A few pixels of wobble is still a click.
    if (!now.moved && Math.hypot(dx, dy) < 5) return;
    if (!now.moved) {
      now.moved = true;
      setMoving(true);
    }
    if (now.view.scale > 1) setView(panBy(now.view, dx, dy, measured.bounds));
  }

  function pointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!pointers.current.has(event.pointerId)) return;
    const now = gesture.current;
    pointers.current.delete(event.pointerId);
    const left = [...pointers.current.values()];
    if (now?.kind === "pinch") {
      // One finger stays down: it carries on as a drag from where it is.
      gesture.current = left[0]
        ? { kind: "pan", start: left[0], view, moved: true }
        : null;
      if (!left[0]) setMoving(false);
      return;
    }
    gesture.current = null;
    setMoving(false);
    if (now && !now.moved && event.type === "pointerup")
      toggleZoom(event.clientX, event.clientY);
  }

  return (
    <Dialog.Root
      open={Boolean(current)}
      onOpenChange={(open) => {
        if (!open) {
          player.current?.pause();
          reset();
          setNatural(null);
          onActiveChange(null);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={cn(
            "fixed inset-0 z-(--layer-dialog-backdrop) bg-black/90 backdrop-blur-[10px]",
            "transition-opacity duration-(--motion-normal) ease-(--ease-out) data-[ending-style]:opacity-0 data-[starting-style]:opacity-0",
            rootVeilClass("viewer"),
          )}
        />
        <Dialog.Content
          className={cn(
            // Edge to edge on a phone; a framed stage with a margin of the
            // page around it from 621px.
            "fixed inset-0 z-(--layer-dialog) grid grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden bg-page text-fg outline-none",
            "sm:inset-5 sm:rounded-16 sm:border sm:border-control",
            "transition-[opacity,scale,translate] duration-(--motion-normal) ease-(--ease-out)",
            "data-[starting-style]:translate-y-1.5 data-[starting-style]:scale-[0.99] data-[starting-style]:opacity-0",
            "data-[ending-style]:translate-y-1 data-[ending-style]:scale-[0.995] data-[ending-style]:opacity-0",
          )}
          aria-describedby={subtitle ? subtitleId : undefined}
          onKeyDown={(event) => {
            // A clip's player has the keyboard while it has focus: there
            // the arrows seek it and the space plays it, as in any player.
            if (event.target instanceof HTMLVideoElement) return;
            if (event.key === "ArrowLeft") move(-1);
            else if (event.key === "ArrowRight") move(1);
            else if (!picture || event.ctrlKey || event.metaKey || event.altKey)
              return;
            else if (event.key === "+" || event.key === "=") step(1);
            else if (event.key === "-" || event.key === "_") step(-1);
            else if (event.key === "0") reset();
            else return;
            event.preventDefault();
          }}
        >
          <header className="z-2 flex min-h-17 min-w-0 items-center justify-between gap-4 border-b border-line bg-raised px-3 py-3 sm:px-4.5">
            <div className="min-w-0">
              <Dialog.Title className="m-0 truncate text-15 font-[650] text-fg">
                {title}
              </Dialog.Title>
              {subtitle && (
                <Dialog.Description
                  id={subtitleId}
                  className="m-0 mt-0.75 truncate text-12 text-muted"
                >
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <div className="flex flex-none gap-2">
              {current?.href && (
                <Link
                  href={current.href}
                  prefetch={false}
                  data-ui
                  className={headerButtonClass}
                  aria-label={current.hrefLabel ?? title}
                  onClick={() => {
                    player.current?.pause();
                    onActiveChange(null);
                  }}
                >
                  <ArrowUpRight size={18} aria-hidden />
                </Link>
              )}
              {current?.youtubeId ? (
                <a
                  href={`https://www.youtube.com/watch?v=${current.youtubeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-ui
                  className={headerButtonClass}
                  aria-label={tri(
                    lang,
                    "Abrir vídeo no YouTube",
                    "Open video on YouTube",
                    "Abrir vídeo en YouTube",
                  )}
                >
                  <ExternalLink size={18} aria-hidden />
                </a>
              ) : current && !current.videoUrl ? (
                <>
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-ui
                    className={headerButtonClass}
                    aria-label={tri(
                      lang,
                      "Abrir imagem original",
                      "Open original image",
                      "Abrir imagen original",
                    )}
                  >
                    <ExternalLink size={18} aria-hidden />
                  </a>
                  <button
                    type="button"
                    data-ui
                    className={headerButtonClass}
                    onClick={() => toggleZoom()}
                    aria-label={
                      zoomed
                        ? tri(
                            lang,
                            "Reduzir imagem",
                            "Zoom out",
                            "Alejar imagen",
                          )
                        : tri(
                            lang,
                            "Ampliar imagem",
                            "Zoom in",
                            "Ampliar imagen",
                          )
                    }
                    aria-pressed={zoomed}
                    aria-keyshortcuts="+ - 0"
                  >
                    {zoomed ? (
                      <ZoomOut size={18} aria-hidden />
                    ) : (
                      <ZoomIn size={18} aria-hidden />
                    )}
                  </button>
                </>
              ) : null}
              <Dialog.Close
                data-ui
                className={headerButtonClass}
                aria-label={t.close}
              >
                <X size={20} aria-hidden />
              </Dialog.Close>
            </div>
          </header>
          {current?.youtubeId ? (
            <div
              className="media-lightbox-stage relative min-h-0 overflow-hidden bg-[radial-gradient(circle,var(--console-inset),var(--console-black))] outline-none"
              tabIndex={-1}
            >
              {/* Keyed by the video, so walking to the next item stops this
                  one instead of leaving it playing behind the new one. */}
              <iframe
                key={current.youtubeId}
                className="absolute inset-0 size-full border-0"
                src={youtubeEmbedUrl(current.youtubeId)}
                title={current.label ?? current.alt ?? title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : current?.videoUrl ? (
            <div
              className="media-lightbox-stage relative min-h-0 overflow-hidden bg-[radial-gradient(circle,var(--console-inset),var(--console-black))] outline-none"
              data-media="video"
              tabIndex={-1}
            >
              {/* Keyed by the item, so walking on unmounts this one (which
                  stops it) instead of handing the next clip a player that
                  is still running. No autoplay: the viewer opens on the
                  poster, and the reader plays it. */}
              {clipFailed ? (
                <ClipFailed why={clipFailed} lang={lang} />
              ) : (
                <video
                  key={current.id}
                  ref={player}
                  className="absolute inset-0 size-full bg-transparent object-contain"
                  src={current.videoUrl}
                  poster={current.url}
                  width={current.width}
                  height={current.height}
                  controls
                  playsInline
                  preload="metadata"
                  aria-label={current.alt ?? title}
                  onError={(event) =>
                    setFailedClip({
                      id: current.id,
                      why: clipFailure(
                        event.currentTarget,
                        clipContainer(current.videoUrl ?? ""),
                      ),
                    })
                  }
                />
              )}
            </div>
          ) : (
            <div
              ref={setStage}
              // Kept as a hook: the context menu and media specs find the
              // stage and its picture by it.
              className={cn(
                "media-lightbox-stage relative min-h-0 touch-none overflow-hidden bg-[radial-gradient(circle,var(--console-inset),var(--console-black))] outline-none select-none",
                zoomed
                  ? moving
                    ? "cursor-grabbing"
                    : "cursor-grab"
                  : "cursor-zoom-in",
              )}
              data-context-kind="image"
              data-context-title={current?.alt || title}
              data-context-href={current?.url}
              tabIndex={-1}
              data-zoomed={zoomed || undefined}
              onPointerDown={pointerDown}
              onPointerMove={pointerMove}
              onPointerUp={pointerUp}
              onPointerCancel={pointerUp}
            >
              {current && (
                <Image
                  key={current.id}
                  src={current.url}
                  alt={current.alt ?? title}
                  fill
                  sizes="100vw"
                  priority
                  unoptimized={unoptimized}
                  draggable={false}
                  onLoad={(event) =>
                    setNatural({
                      width: event.currentTarget.naturalWidth,
                      height: event.currentTarget.naturalHeight,
                    })
                  }
                  className={cn(
                    "object-contain",
                    moving
                      ? "transition-none"
                      : "transition-transform duration-(--motion-quick) ease-(--ease-out)",
                    zoomed && "will-change-transform",
                  )}
                  style={{
                    transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
                  }}
                />
              )}
            </div>
          )}
          {items.length > 1 && active !== null && (
            <>
              <button
                className={cn(overImageButtonClass, "left-3")}
                type="button"
                data-ui
                aria-label={
                  mixed
                    ? tri(
                        lang,
                        "Mídia anterior",
                        "Previous item",
                        "Elemento anterior",
                      )
                    : tri(
                        lang,
                        "Imagem anterior",
                        "Previous image",
                        "Imagen anterior",
                      )
                }
                onClick={() => move(-1)}
              >
                <ChevronLeft size={24} aria-hidden />
              </button>
              <button
                className={cn(overImageButtonClass, "right-3")}
                type="button"
                data-ui
                aria-label={
                  mixed
                    ? tri(
                        lang,
                        "Próxima mídia",
                        "Next item",
                        "Elemento siguiente",
                      )
                    : tri(
                        lang,
                        "Próxima imagem",
                        "Next image",
                        "Imagen siguiente",
                      )
                }
                onClick={() => move(1)}
              >
                <ChevronRight size={24} aria-hidden />
              </button>
            </>
          )}
          {footer && (
            <footer className="z-2 min-w-0 border-t border-line bg-raised px-3 py-3 sm:px-4">
              {/* Announced as it changes, so walking the set with the arrow
                  keys says where you are without moving focus. */}
              <div
                className="media-lightbox-caption flex min-w-0 justify-between gap-3 text-13 text-fg"
                aria-live="polite"
              >
                <strong className="min-w-0 truncate font-semibold">
                  {ownCaption ? caption : title}
                </strong>
                {items.length > 1 && active !== null && (
                  <span className="flex-none text-muted tabular-nums">
                    {active + 1} / {items.length}
                  </span>
                )}
              </div>
              {items.length > 1 && (
                <div
                  className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-color:var(--shell-line-strong)_transparent] [scrollbar-width:thin]"
                  aria-label={
                    mixed
                      ? tri(
                          lang,
                          "Escolher mídia",
                          "Choose item",
                          "Elegir elemento",
                        )
                      : tri(
                          lang,
                          "Escolher imagem",
                          "Choose image",
                          "Elegir imagen",
                        )
                  }
                >
                  {items.map((item, index) => (
                    <button
                      key={item.id}
                      type="button"
                      data-ui
                      className={cn(
                        "relative h-10.5 w-16 flex-none overflow-hidden rounded-5 border border-transparent bg-inset p-0 text-white opacity-58",
                        "transition-[opacity,border-color] duration-(--motion-quick) hover:border-white/54 hover:opacity-100 aria-[current=true]:border-white/54 aria-[current=true]:opacity-100",
                        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                      )}
                      aria-label={
                        item.youtubeId || item.videoUrl
                          ? `${tri(lang, "Ver vídeo", "Watch video", "Ver vídeo")}: ${item.label ?? item.alt ?? index + 1}`
                          : `${tri(lang, "Ver imagem", "View image", "Ver imagen")} ${index + 1}`
                      }
                      aria-current={active === index ? "true" : undefined}
                      onClick={() => {
                        if (index !== active) player.current?.pause();
                        reset();
                        if (index !== active) setNatural(null);
                        onActiveChange(index);
                      }}
                    >
                      <Image
                        src={item.url}
                        alt=""
                        fill
                        sizes="64px"
                        unoptimized={unoptimized || Boolean(item.youtubeId)}
                        className="object-cover"
                      />
                      {(item.youtubeId || item.videoUrl) && (
                        <Play
                          size={14}
                          fill="currentColor"
                          aria-hidden
                          className="absolute top-1/2 left-1/2 z-1 -translate-1/2 text-white drop-shadow-sm"
                        />
                      )}
                      <span className="absolute right-0.75 bottom-0.75 z-1 grid h-4.25 min-w-4.25 place-items-center rounded-4 bg-black/78 px-0.75 text-10 font-[650] tabular-nums">
                        {index + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </footer>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
