"use client";

import { ImageIcon, LoaderCircle, Pause, Play, VolumeX } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { FlagSwitchField } from "@/components/shared/spoiler-flag-field";
import { buttonClass } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import {
  clipEncodeErrorText,
  clipEncodeStateText,
} from "@/features/media/clip-encoder/clip-encoder-text";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  createFrameGrabber,
  releaseStill,
  type FrameGrabber,
} from "./clip-frames";
import {
  filmstripTimes,
  formatClipTime,
  formatSpan,
  movePoster,
  moveTrimEdge,
  moveTrimWindow,
  timelinePercent,
  timelineValue,
  trimKeyStep,
  trimmable,
  type ClipTrim,
} from "./clip-trim";
import type { ClipSettings } from "./gallery-upload-model";

/** Frames in the filmstrip behind the timeline. */
const FILMSTRIP_FRAMES = 8;

type Handle = "start" | "end" | "poster";

/**
 * Moves the playhead and writes the clock, on the page directly: while the
 * preview plays this runs every frame, and a render per frame would redraw
 * the whole form around it.
 */
function paintTime(
  playhead: HTMLElement | null,
  clock: HTMLElement | null,
  ms: number,
  durationMs: number | null,
  lang: UiLang,
) {
  if (playhead && durationMs)
    playhead.style.left = `${timelinePercent(ms, durationMs)}%`;
  if (clock) clock.textContent = formatClipTime(ms, lang);
}

/**
 * A clip's preview, its cut and its cover: the video over a timeline with a
 * handle at each end of the selection and the poster's mark under it, the
 * selected length, the poster as a still, and "Remover áudio".
 *
 * Every handle is a slider for the keyboard (arrows by a tenth of a second,
 * Shift by a second, Page Up and Down by five, Home and End to the ends) and
 * a 40px target for a thumb, its grip outside the selection so the two never
 * cover each other however short the cut. Dragging an edge past 60 s carries
 * the other edge along; the selection itself drags as a whole; a tap on the
 * strip shows that moment. The preview plays the selection in a loop, and
 * without sound when the audio is to be removed.
 *
 * Where the browser cannot encode (`canTrim` false) there is no cut and no
 * audio removal: the whole original goes up, and only the poster moves.
 */
export function ClipTrimEditor({
  lang,
  url,
  clip,
  canTrim,
  disabled,
  label,
  onRead,
  onTrim,
  onRemoveAudio,
}: {
  lang: UiLang;
  /** The picked file's blob address. */
  url: string;
  clip: ClipSettings;
  canTrim: boolean;
  disabled: boolean;
  /** The item's name, for the controls' accessible names. */
  label: string;
  /** The video's length once the browser has read it, null when it cannot show it. */
  onRead: (durationMs: number | null) => void;
  onTrim: (trim: ClipTrim, posterChosen?: boolean) => void;
  onRemoveAudio: (removeAudio: boolean) => void;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLSpanElement>(null);
  const clockRef = useRef<HTMLSpanElement>(null);
  const grabberRef = useRef<FrameGrabber | null>(null);
  const clipRef = useRef(clip);
  const [playing, setPlaying] = useState(false);
  const [dragging, setDragging] = useState<Handle | "window" | null>(null);
  const [frames, setFrames] = useState<(string | null)[]>([]);
  const [still, setStill] = useState<string | null>(null);
  const drag = useRef<{
    handle: Handle | "window";
    pointer: number;
    originX: number;
    origin: ClipTrim;
    width: number;
    left: number;
    moved: boolean;
  } | null>(null);
  const seekFrame = useRef<number | null>(null);
  const pendingSeek = useRef<number | null>(null);
  // A WebM written by a recorder declares no length: the player reports it
  // as infinite until it is asked to seek past the end.
  const probingLength = useRef(false);

  useEffect(() => {
    clipRef.current = clip;
  });

  const duration = clip.durationMs;
  const known = duration !== null;
  const trim: ClipTrim = {
    startMs: clip.startMs,
    endMs: clip.endMs,
    posterMs: clip.posterMs,
  };
  const span = canTrim ? clip.endMs - clip.startMs : (duration ?? 0);
  const tooShort = known && !trimmable(duration);
  const editableTrim = known && canTrim && !disabled && !tooShort;
  const editablePoster = known && !disabled && !tooShort;

  // The filmstrip, once the length is known; the grabber stays for the
  // poster's stills and goes with the editor.
  useEffect(() => {
    if (duration === null) return;
    const grabber = createFrameGrabber(url);
    grabberRef.current = grabber;
    let active = true;
    void grabber.strip(
      filmstripTimes(duration, FILMSTRIP_FRAMES),
      160,
      (index, made) => {
        if (!active) return;
        setFrames((current) => {
          const next = current.length
            ? [...current]
            : Array<string | null>(FILMSTRIP_FRAMES).fill(null);
          next[index] = made;
          return next;
        });
      },
    );
    return () => {
      active = false;
      grabberRef.current = null;
      grabber.dispose();
      setFrames([]);
    };
  }, [url, duration]);

  // The poster as a still, taken again a moment after it stops moving.
  useEffect(() => {
    if (duration === null || dragging) return;
    let active = true;
    const timer = setTimeout(() => {
      const grabber = grabberRef.current;
      if (!grabber) return;
      void grabber.grab(clip.posterMs, 320).then((made) => {
        if (active) setStill(made);
        else releaseStill(made);
      });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [clip.posterMs, duration, dragging]);

  // While playing, the playhead and the clock follow the video, written to
  // the page directly rather than through a render per frame, and the
  // selection loops.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    const tick = () => {
      const video = videoRef.current;
      if (!video) return;
      const current = clipRef.current;
      let ms = video.currentTime * 1000;
      if (canTrim && ms >= current.endMs) {
        video.currentTime = current.startMs / 1000;
        ms = current.startMs;
      }
      paintTime(
        playheadRef.current,
        clockRef.current,
        ms,
        current.durationMs,
        lang,
      );
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, canTrim, lang]);

  // React does not keep `muted` in step after the first render.
  const muted = canTrim && clip.removeAudio;
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  useEffect(
    () => () => {
      if (seekFrame.current !== null) cancelAnimationFrame(seekFrame.current);
    },
    [],
  );
  useEffect(() => () => releaseStill(still), [still]);

  /** Shows a moment in the preview, at most once a frame while a handle moves. */
  function seek(ms: number) {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) video.pause();
    pendingSeek.current = ms;
    paintTime(
      playheadRef.current,
      clockRef.current,
      ms,
      clipRef.current.durationMs,
      lang,
    );
    if (seekFrame.current !== null) return;
    seekFrame.current = requestAnimationFrame(() => {
      seekFrame.current = null;
      const target = pendingSeek.current;
      if (target === null || !videoRef.current) return;
      videoRef.current.currentTime = target / 1000;
    });
  }

  function readLength(video: HTMLVideoElement) {
    if (clipRef.current.durationMs !== null) return;
    if (Number.isFinite(video.duration) && video.duration > 0) {
      if (probingLength.current) {
        probingLength.current = false;
        video.currentTime = 0;
      }
      onRead(video.duration * 1000);
    } else if (video.duration === Infinity && !probingLength.current) {
      probingLength.current = true;
      video.currentTime = 1e7;
    }
  }

  function apply(handle: Handle, valueMs: number, from: ClipTrim = trim) {
    if (duration === null) return;
    if (handle === "poster") {
      // Without a cut the whole video goes up, and the poster may be
      // anywhere in it.
      const range = canTrim ? from : { ...from, startMs: 0, endMs: duration };
      const { posterMs } = movePoster(range, valueMs);
      onTrim({ ...from, posterMs }, true);
      seek(posterMs);
      return;
    }
    const next = moveTrimEdge(
      from,
      handle,
      valueMs,
      duration,
      clip.posterChosen,
    );
    onTrim(next);
    seek(handle === "start" ? next.startMs : next.endMs);
  }

  function begin(handle: Handle | "window", event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || duration === null) return;
    if (handle === "poster" ? !editablePoster : !editableTrim) return;
    const track = trackRef.current?.getBoundingClientRect();
    if (!track) return;
    event.preventDefault();
    event.stopPropagation();
    // Held by the pointer, and focused, so the arrows carry on from there.
    if (handle !== "window") event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      handle,
      pointer: event.pointerId,
      originX: event.clientX,
      origin: trim,
      width: track.width,
      left: track.left,
      moved: false,
    };
    setDragging(handle);
  }

  function move(event: PointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId || duration === null)
      return;
    if (Math.abs(event.clientX - current.originX) > 3) current.moved = true;
    if (current.handle === "window") {
      if (!current.moved) return;
      const delta =
        ((event.clientX - current.originX) / current.width) * duration;
      const next = moveTrimWindow(
        current.origin,
        delta,
        duration,
        clipRef.current.posterChosen,
      );
      onTrim(next);
      seek(next.startMs);
      return;
    }
    apply(
      current.handle,
      timelineValue((event.clientX - current.left) / current.width, duration),
      clipRef.current,
    );
  }

  function end(event: PointerEvent<HTMLElement>) {
    const current = drag.current;
    if (!current || current.pointer !== event.pointerId) return;
    drag.current = null;
    setDragging(null);
    // A tap on the selection, without a drag, shows that moment.
    if (current.handle === "window" && !current.moved && duration !== null)
      seek(
        timelineValue((event.clientX - current.left) / current.width, duration),
      );
  }

  /** A tap on the strip outside the selection shows that moment. */
  function tapTrack(event: PointerEvent<HTMLDivElement>) {
    if (
      event.button !== 0 ||
      duration === null ||
      event.target !== event.currentTarget
    )
      return;
    const track = event.currentTarget.getBoundingClientRect();
    seek(timelineValue((event.clientX - track.left) / track.width, duration));
  }

  function key(handle: Handle, event: KeyboardEvent<HTMLElement>) {
    if (duration === null) return;
    const value =
      handle === "start"
        ? trim.startMs
        : handle === "end"
          ? trim.endMs
          : trim.posterMs;
    const step = trimKeyStep(event.key, event.shiftKey);
    const target =
      step !== null
        ? value + step
        : event.key === "Home"
          ? handle === "poster"
            ? startAt
            : 0
          : event.key === "End"
            ? handle === "poster"
              ? endAt
              : duration
            : null;
    if (target === null) return;
    event.preventDefault();
    apply(handle, target);
  }

  function toggle() {
    const video = videoRef.current;
    if (!video) return;
    if (!video.paused) {
      video.pause();
      return;
    }
    const ms = video.currentTime * 1000;
    if (canTrim && known && (ms < clip.startMs || ms >= clip.endMs - 50))
      video.currentTime = clip.startMs / 1000;
    void video.play().catch(() => {});
  }

  function useCurrentFrame() {
    const video = videoRef.current;
    if (!video || duration === null) return;
    apply("poster", video.currentTime * 1000);
  }

  const startAt = canTrim ? clip.startMs : 0;
  const endAt = canTrim ? clip.endMs : (duration ?? 0);
  const percent = (ms: number) => timelinePercent(ms, duration ?? 0);
  const playLabel = playing
    ? tri(lang, "Pausar", "Pause", "Pausar")
    : canTrim
      ? tri(
          lang,
          "Reproduzir o trecho",
          "Play the selection",
          "Reproducir el tramo",
        )
      : tri(lang, "Reproduzir", "Play", "Reproducir");
  const handleClass = cn(
    "absolute inset-y-0 z-2 w-10 touch-none outline-none",
    editableTrim ? "cursor-ew-resize" : "pointer-events-none",
    "focus-visible:[&>span]:outline-solid focus-visible:[&>span]:outline-2 focus-visible:[&>span]:outline-offset-2 focus-visible:[&>span]:outline-brand-bright",
  );

  return (
    <div className="grid min-w-0 gap-3" data-clip-editor>
      {/* No taller than half the window, so the timeline under it stays in
          view on a laptop's short screen; the video letterboxes inside. */}
      <div className="relative aspect-video max-h-[50dvh] overflow-hidden rounded-10 bg-black">
        <video
          ref={videoRef}
          src={url}
          playsInline
          preload="metadata"
          muted={muted}
          className="absolute inset-0 size-full object-contain"
          aria-label={label}
          onLoadedMetadata={(event) => readLength(event.currentTarget)}
          onDurationChange={(event) => readLength(event.currentTarget)}
          onError={() => {
            if (clipRef.current.durationMs === null) onRead(null);
          }}
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onEnded={() => setPlaying(false)}
          onClick={toggle}
        />
        {clip.unplayable ? (
          <p className="absolute inset-0 m-0 grid place-items-center p-4 text-center text-12 leading-relaxed text-white/80">
            {tri(
              lang,
              "Este navegador não mostra a prévia deste vídeo. Ele ainda pode ser comprimido: o clip fica com os primeiros 30 s.",
              "This browser cannot preview this video. It can still be compressed: the clip keeps the first 30 s.",
              "Este navegador no muestra la vista previa de este video. Aún se puede comprimir: el clip conserva los primeros 30 s.",
            )}
          </p>
        ) : (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 flex items-end justify-between gap-2">
            <Tooltip label={playLabel}>
              <button
                type="button"
                data-ui
                aria-label={playLabel}
                onClick={toggle}
                className="pointer-events-auto grid size-10 cursor-pointer place-items-center rounded-full border border-white/20 bg-black/60 text-white transition-colors duration-(--motion-quick) hover:bg-black/80 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed disabled:opacity-60"
              >
                {playing ? (
                  <Pause size={16} aria-hidden />
                ) : (
                  <Play size={16} aria-hidden className="translate-x-px" />
                )}
              </button>
            </Tooltip>
            <span
              ref={clockRef}
              aria-hidden
              className="rounded-6 bg-black/60 px-1.5 py-0.5 text-11 text-white tabular-nums"
            >
              {formatClipTime(startAt, lang)}
            </span>
          </div>
        )}
        {!known && !clip.unplayable && (
          // A phone's browser may read nothing of a video until it is
          // played: the play button stays usable under this, and playing
          // brings the length and the timeline.
          <span className="pointer-events-none absolute inset-0 grid place-items-center text-white/80">
            <LoaderCircle className="spin" size={22} aria-hidden />
            <span className="sr-only">
              {clipEncodeStateText(lang, "reading")}
            </span>
          </span>
        )}
      </div>

      {known && (
        <div className="grid gap-1 px-7" data-clip-timeline>
          <div
            ref={trackRef}
            role="group"
            aria-label={tri(
              lang,
              `Linha do tempo de ${label}`,
              `Timeline of ${label}`,
              `Línea de tiempo de ${label}`,
            )}
            className="relative h-12 touch-pan-y rounded-8 bg-inset select-none pointer-coarse:h-14"
            onPointerDown={tapTrack}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-0 flex overflow-hidden rounded-8"
            >
              {frames.map((frame, index) =>
                frame ? (
                  // Stills drawn here from the picked file: blob addresses
                  // the image optimizer cannot fetch.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={index}
                    src={frame}
                    alt=""
                    className="h-full min-w-0 flex-1 object-cover"
                  />
                ) : (
                  <span key={index} className="h-full min-w-0 flex-1" />
                ),
              )}
            </span>
            {canTrim && (
              <>
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 left-0 rounded-l-8 bg-black/60"
                  style={{ width: `${percent(clip.startMs)}%` }}
                />
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-y-0 right-0 rounded-r-8 bg-black/60"
                  style={{ width: `${100 - percent(clip.endMs)}%` }}
                />
                <span
                  aria-hidden
                  data-clip-selection
                  className={cn(
                    "absolute inset-y-0 z-1 touch-none border-y-2 border-brand-bright",
                    editableTrim
                      ? dragging === "window"
                        ? "cursor-grabbing"
                        : "cursor-grab"
                      : "pointer-events-none",
                  )}
                  style={{
                    left: `${percent(clip.startMs)}%`,
                    width: `${percent(clip.endMs) - percent(clip.startMs)}%`,
                  }}
                  onPointerDown={(event) => begin("window", event)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                />
                <span
                  role="slider"
                  tabIndex={editableTrim ? 0 : -1}
                  aria-label={tri(
                    lang,
                    "Início do trecho",
                    "Start of the selection",
                    "Inicio del tramo",
                  )}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={clip.startMs}
                  aria-valuetext={formatClipTime(clip.startMs, lang)}
                  aria-disabled={!editableTrim || undefined}
                  data-clip-handle="start"
                  className={cn(handleClass, "-translate-x-7")}
                  style={{ left: `${percent(clip.startMs)}%` }}
                  onPointerDown={(event) => begin("start", event)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onKeyDown={(event) => key("start", event)}
                >
                  <span className="absolute inset-y-0 left-3.5 grid w-3.5 place-items-center rounded-l-6 bg-brand-bright">
                    <span className="h-4 w-0.5 rounded-full bg-white/80" />
                  </span>
                </span>
                <span
                  role="slider"
                  tabIndex={editableTrim ? 0 : -1}
                  aria-label={tri(
                    lang,
                    "Fim do trecho",
                    "End of the selection",
                    "Fin del tramo",
                  )}
                  aria-valuemin={0}
                  aria-valuemax={Math.round(duration)}
                  aria-valuenow={clip.endMs}
                  aria-valuetext={formatClipTime(clip.endMs, lang)}
                  aria-disabled={!editableTrim || undefined}
                  data-clip-handle="end"
                  className={cn(handleClass, "-translate-x-3")}
                  style={{ left: `${percent(clip.endMs)}%` }}
                  onPointerDown={(event) => begin("end", event)}
                  onPointerMove={move}
                  onPointerUp={end}
                  onPointerCancel={end}
                  onKeyDown={(event) => key("end", event)}
                >
                  <span className="absolute inset-y-0 left-3 grid w-3.5 place-items-center rounded-r-6 bg-brand-bright">
                    <span className="h-4 w-0.5 rounded-full bg-white/80" />
                  </span>
                </span>
              </>
            )}
            {/* The poster's mark across the strip. */}
            <span
              aria-hidden
              className="pointer-events-none absolute -inset-y-1 z-3 w-0.5 -translate-x-1/2 rounded-full bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.45)]"
              style={{ left: `${percent(clip.posterMs)}%` }}
            />
            <span
              ref={playheadRef}
              aria-hidden
              className="pointer-events-none absolute inset-y-0 z-3 w-px -translate-x-1/2 bg-white/70"
              style={{ left: `${percent(startAt)}%` }}
            />
          </div>
          {/* The poster's own lane, under the strip, so its handle never
              sits on an edge's. */}
          <div className="relative h-8">
            <span
              role="slider"
              tabIndex={editablePoster ? 0 : -1}
              aria-label={tri(
                lang,
                "Capa do clip",
                "Clip cover",
                "Portada del clip",
              )}
              aria-valuemin={startAt}
              aria-valuemax={endAt}
              aria-valuenow={clip.posterMs}
              aria-valuetext={formatClipTime(clip.posterMs, lang)}
              aria-disabled={!editablePoster || undefined}
              data-clip-handle="poster"
              className={cn(
                "absolute top-0 grid h-8 w-10 -translate-x-1/2 touch-none place-items-center outline-none",
                editablePoster
                  ? "cursor-ew-resize"
                  : "pointer-events-none opacity-60",
                "focus-visible:[&>span]:outline-solid focus-visible:[&>span]:outline-2 focus-visible:[&>span]:outline-offset-2 focus-visible:[&>span]:outline-brand-bright",
              )}
              style={{ left: `${percent(clip.posterMs)}%` }}
              onPointerDown={(event) => begin("poster", event)}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
              onKeyDown={(event) => key("poster", event)}
            >
              <span className="grid size-6 place-items-center rounded-full border border-control bg-raised text-fg shadow-(--shadow-raised)">
                <ImageIcon size={12} aria-hidden />
              </span>
            </span>
          </div>
        </div>
      )}

      {tooShort ? (
        <p className="m-0 text-12 text-danger" role="alert">
          {clipEncodeErrorText(lang, "clip_duration")}
        </p>
      ) : (
        known && (
          <p className="m-0 flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-11 text-muted tabular-nums">
            <span>
              {canTrim
                ? tri(
                    lang,
                    `${formatClipTime(clip.startMs, lang)} a ${formatClipTime(clip.endMs, lang)}`,
                    `${formatClipTime(clip.startMs, lang)} to ${formatClipTime(clip.endMs, lang)}`,
                    `${formatClipTime(clip.startMs, lang)} a ${formatClipTime(clip.endMs, lang)}`,
                  )
                : tri(
                    lang,
                    "Sem corte neste navegador: o vídeo vai inteiro.",
                    "No trimming in this browser: the whole video goes up.",
                    "Sin recorte en este navegador: el video se sube entero.",
                  )}
            </span>
            <span data-clip-length>
              <strong className="font-semibold text-fg">
                {formatSpan(span, lang)}
              </strong>{" "}
              {tri(lang, "de até 60 s", "of 60 s at most", "de hasta 60 s")}
            </span>
          </p>
        )
      )}

      {known && !tooShort && (
        <div
          className="flex min-w-0 flex-wrap items-center gap-3 rounded-10 border border-control bg-inset p-2.5"
          data-clip-poster
        >
          <span className="relative aspect-video w-24 flex-none overflow-hidden rounded-6 bg-black">
            {still && (
              // A still drawn from the picked file, a blob address.
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={still}
                alt=""
                className="absolute inset-0 size-full object-cover"
              />
            )}
          </span>
          <span className="grid min-w-40 flex-1 gap-0.5">
            <span className="text-12 font-[620] text-fg">
              {tri(lang, "Capa", "Cover", "Portada")}{" "}
              <span className="font-normal text-muted tabular-nums">
                {formatClipTime(clip.posterMs, lang)}
              </span>
            </span>
            <span className="text-11 leading-[1.45] text-muted">
              {tri(
                lang,
                "Arraste a marca da capa ou use o quadro que está na tela.",
                "Drag the cover's mark or use the frame on screen.",
                "Arrastra la marca de la portada o usa el cuadro en pantalla.",
              )}
            </span>
          </span>
          <button
            type="button"
            data-ui
            disabled={!editablePoster}
            onClick={useCurrentFrame}
            // Under the still and its words on a phone, beside them wider.
            className={buttonClass({ size: "sm", className: "max-sm:w-full" })}
          >
            {tri(
              lang,
              "Usar este quadro",
              "Use this frame",
              "Usar este cuadro",
            )}
          </button>
        </div>
      )}

      {canTrim && (
        <FlagSwitchField
          icon={VolumeX}
          title={tri(lang, "Remover áudio", "Remove audio", "Quitar audio")}
          hint={tri(
            lang,
            "O clip vai sem som.",
            "The clip goes up without sound.",
            "El clip se sube sin sonido.",
          )}
          checked={clip.removeAudio}
          disabled={disabled}
          onCheckedChange={onRemoveAudio}
        />
      )}
    </div>
  );
}
