"use client";

import {
  Check,
  FastForward,
  LoaderCircle,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  Rewind,
  RotateCcw,
  Settings,
  Volume1,
  Volume2,
  VolumeOff,
  VolumeX,
} from "lucide-react";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type FocusEvent as ReactFocusEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from "react";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import { Tooltip } from "@/components/ui/tooltip";
import { ClipDuration } from "@/components/shared/clip-marks";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { ClipFailed } from "./clip-failed";
import {
  DOUBLE_TAP_MS,
  HIDE_CONTROLS_AFTER_MS,
  PLAYBACK_RATES,
  SEEK_STEP,
  VOLUME_STEP,
  bufferedEnd,
  clampTime,
  clampVolume,
  clipFailure,
  formatTime,
  fractionAt,
  hasAudioTrack,
  playerKeyAction,
  rateLabel,
  readVolume,
  shouldHideControls,
  tapZone,
  timeFraction,
  timeText,
  timeValueText,
  writeVolume,
  type ClipContainer,
  type PlayerKeyAction,
  type TapZone,
  type VideoFailure,
} from "./video-player-model";

export type VideoPlayerHandle = {
  /** Stops it where it is: the viewer moving on, a cover closing over it. */
  pause: () => void;
};

type WebkitDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitFullscreenEnabled?: boolean;
  webkitExitFullscreen?: () => void;
};
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type WebkitVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

const subscribeNever = () => () => {};
const canPictureInPicture = () => document.pictureInPictureEnabled === true;
// An element of the page can fill the screen almost everywhere; an iPhone
// only lets the video itself, in its own player.
const canFullscreen = () => {
  const page = document as WebkitDocument;
  return Boolean(
    page.fullscreenEnabled ||
    page.webkitFullscreenEnabled ||
    typeof (HTMLVideoElement.prototype as WebkitVideo).webkitEnterFullscreen ===
      "function",
  );
};

function fullscreenElement() {
  const page = document as WebkitDocument;
  return page.fullscreenElement ?? page.webkitFullscreenElement ?? null;
}

function localStore() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * The controls' buttons: white glyphs over the video's scrim, a soft disc
 * under the pointer, 40px and 44px under a finger. The ring is drawn tight
 * around them, inside the frame, which clips anything outside it.
 */
const controlButtonClass = cn(
  "grid size-10 flex-none cursor-pointer place-items-center rounded-full bg-transparent p-0 text-white pointer-coarse:size-11",
  "transition-colors duration-(--motion-quick) hover:bg-white/15",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-bright",
  "disabled:cursor-default disabled:opacity-50",
);

function ControlButton({
  label,
  portal,
  className,
  children,
  ...props
}: Omit<ComponentProps<"button">, "aria-label"> & {
  label: string;
  portal: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    <Tooltip label={label} container={portal}>
      <button
        type="button"
        data-ui
        aria-label={label}
        className={cn(controlButtonClass, className)}
        {...props}
      >
        {children}
      </button>
    </Tooltip>
  );
}

/**
 * uloggd's video player, for a clip wherever one is watched: its page, the
 * gallery's and the feed's viewer, a moderation case. The browser's own
 * controls looked different in every browser and could not say "Sem áudio";
 * this is one look, after X's: the video in a dark frame on its poster, a
 * large round play button until it is first played, then the controls over
 * a soft scrim at the foot (the bar, which grows under the pointer, shows
 * what is loaded and what is played in the accent, and the time under the
 * pointer; play, the time, the volume, the speed, picture-in-picture and
 * full screen). They go after 2.5s without movement while it plays, and
 * never while it is paused, the pointer is on them, the bar is held, the
 * speed menu is open or a control has the keyboard.
 *
 * Nothing plays until a person presses play (`preload="metadata"` reads only
 * the length and the first frame); `playsInline` keeps it on the page on a
 * phone. The volume and mute are the viewer's, kept in this browser for the
 * next clip, with sound on until they say otherwise. With the player
 * focused it takes the keys every player does (`playerKeyAction`), J, K
 * and L only where the page has no use for them (`jklKeys`); a tap shows
 * or hides the controls and a double tap on either side moves 5s.
 * Full screen is the frame, so these controls come with it, and on an
 * iPhone, which only lets the video itself fill the screen, the system's.
 *
 * A file that will not load is asked why (`clipFailure`, also when it
 * failed before the page hydrated) and handed to `onFailure`, or drawn
 * here (`ClipFailed`) when nobody takes it. Sized by the caller (`className`,
 * `style`); the video is contained in whatever box it is given.
 *
 * One player per file: a new `src` in the same place (a moderation case
 * keeps its player while the moderator walks from clip to clip) is a new
 * player, so nothing of the last clip carries over, not its playing, its
 * end, nor a file found gone that made the next one read as gone too. The
 * browser's own player started over on a new source the same way.
 */
export function VideoPlayer(props: VideoPlayerProps) {
  return <SourcePlayer key={props.src} {...props} />;
}

type VideoPlayerProps = {
  src: string;
  poster?: string | null;
  width?: number | null;
  height?: number | null;
  /** The clip's length from the API, shown before its metadata loads. */
  durationMs?: number | null;
  /** False for a clip without sound; unknown asks the browser once it plays. */
  audio?: boolean | null;
  /** The clip's format, to tell a missing file from an unplayable one. */
  container?: ClipContainer | null;
  /** What the clip is: the player is named by it, and the video read as it. */
  label: string;
  lang: UiLang;
  onFailure?: (why: VideoFailure) => void;
  /**
   * J, K and L play, pause and seek (on by default). Off where the page
   * answers to those letters itself: the moderation queue walks its cases
   * with j and k, and the player must not stop the walk once played.
   */
  jklKeys?: boolean;
  className?: string;
  style?: CSSProperties;
  ref?: Ref<VideoPlayerHandle>;
} & { [attribute: `data-${string}`]: string | boolean | undefined };

/** The player of one file; `VideoPlayer` starts a new one for each. */
function SourcePlayer({
  src,
  poster,
  width,
  height,
  durationMs,
  audio,
  container,
  label,
  lang,
  onFailure,
  jklKeys = true,
  className,
  style,
  ref,
  ...data
}: VideoPlayerProps) {
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const volumeBar = useRef<HTMLDivElement>(null);
  // The frame twice: in state for what renders from it (where the menus
  // are drawn in full screen), and in a ref for what writes to it.
  const frameRef = useRef<HTMLDivElement | null>(null);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const attachFrame = useCallback((node: HTMLDivElement | null) => {
    frameRef.current = node;
    setFrame(node);
  }, []);
  const still = useStill();

  const [started, setStarted] = useState(false);
  const [paused, setPaused] = useState(true);
  const [ended, setEnded] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [loaded, setLoaded] = useState<number | null>(null);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [rate, setRate] = useState(1);
  const [heardAudio, setHeardAudio] = useState<boolean | null>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [pictureInPicture, setPictureInPicture] = useState(false);
  const [failed, setFailed] = useState<VideoFailure | null>(null);

  const [idle, setIdle] = useState(false);
  const [overControls, setOverControls] = useState(false);
  const [scrubbing, setScrubbing] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [keyboardFocus, setKeyboardFocus] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const [pulse, setPulse] = useState<{
    id: number;
    kind: "play" | "pause" | "back" | "forward";
  } | null>(null);
  const [seekHint, setSeekHint] = useState<{
    id: number;
    zone: Exclude<TapZone, "middle">;
    seconds: number;
  } | null>(null);

  const supportsPictureInPicture = useSyncExternalStore(
    subscribeNever,
    canPictureInPicture,
    () => false,
  );
  const supportsFullscreen = useSyncExternalStore(
    subscribeNever,
    canFullscreen,
    () => true,
  );

  const idleTimer = useRef<number | undefined>(undefined);
  const hintTimer = useRef<number | undefined>(undefined);
  const tapTimer = useRef<number | undefined>(undefined);
  const lastTap = useRef<{ at: number; zone: TapZone } | null>(null);
  const pointerKind = useRef("mouse");
  const scrub = useRef<{ pointer: number } | null>(null);
  const failureHandler = useRef(onFailure);
  const pulseCount = useRef(0);

  // The length the API gave until the file says its own.
  const duration = loaded ?? (durationMs ? durationMs / 1000 : 0);
  const silent = audio === false || (audio == null && heardAudio === false);
  const playing = !paused && !ended;
  const hidden =
    started &&
    shouldHideControls({
      playing,
      idle,
      scrubbing,
      overControls,
      menuOpen,
      keyboardFocus,
    });
  // Tooltips and the speed menu are drawn in the body, which the screen does
  // not show while the frame fills it: they come into the frame then.
  const portal = fullscreen ? frame : null;
  const level = muted ? 0 : volume;
  const shownTime = scrubbing && hover !== null ? hover * duration : time;

  useImperativeHandle(ref, () => ({ pause: () => video.current?.pause() }), []);

  useEffect(() => {
    failureHandler.current = onFailure;
  }, [onFailure]);

  function fail(element: HTMLVideoElement) {
    const why = clipFailure(element, container);
    if (failureHandler.current) failureHandler.current(why);
    else setFailed(why);
  }

  // The player the server drew starts loading before the page hydrates, and
  // React does not replay a media error that fired before it was listening:
  // a shared link whose file is gone kept a dead player on the poster. So
  // the video there at mount is asked once how it went, and a failure it
  // already had takes the same turn as one heard later. A video the browser
  // has only just been given (the viewer's, one behind a veil) says
  // NETWORK_NO_SOURCE until it starts choosing its source a moment later,
  // which read as gone: that half is asked once that moment has passed.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const report = () => {
      const why = clipFailure(element, container);
      if (failureHandler.current) failureHandler.current(why);
      else setFailed(why);
    };
    if (element.error) {
      report();
      return;
    }
    const later = window.setTimeout(() => {
      if (element.error || element.networkState === element.NETWORK_NO_SOURCE)
        report();
    });
    return () => window.clearTimeout(later);
  }, [container]);

  // The same for what went well: a `loadedmetadata` that fired before the
  // page hydrated is not replayed either, and the API's length stood in for
  // the file's own (with nothing at all when the API had none).
  useEffect(() => {
    const element = video.current;
    if (!element || element.readyState < element.HAVE_METADATA) return;
    const length = element.duration;
    if (Number.isFinite(length) && length > 0) setLoaded(length);
    if (audio == null) setHeardAudio(hasAudioTrack(element));
  }, [audio]);

  // The viewer's volume, as they left the last clip.
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const saved = readVolume(localStore());
    element.volume = saved.volume;
    element.muted = saved.muted;
  }, []);

  // While it plays, the bar follows every frame rather than the four
  // `timeupdate`s a second, which made it step.
  useEffect(() => {
    if (!playing || scrubbing) return;
    let request = 0;
    const follow = () => {
      const element = video.current;
      if (element)
        frameRef.current?.style.setProperty(
          "--played",
          String(
            timeFraction(element.currentTime, element.duration || duration),
          ),
        );
      request = requestAnimationFrame(follow);
    };
    request = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(request);
  }, [playing, scrubbing, duration]);

  useEffect(() => {
    const changed = () => setFullscreen(fullscreenElement() === frame);
    document.addEventListener("fullscreenchange", changed);
    document.addEventListener("webkitfullscreenchange", changed);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      document.removeEventListener("webkitfullscreenchange", changed);
    };
  }, [frame]);

  useEffect(() => {
    const element = video.current;
    if (!element) return;
    const enter = () => setPictureInPicture(true);
    const leave = () => setPictureInPicture(false);
    element.addEventListener("enterpictureinpicture", enter);
    element.addEventListener("leavepictureinpicture", leave);
    return () => {
      element.removeEventListener("enterpictureinpicture", enter);
      element.removeEventListener("leavepictureinpicture", leave);
    };
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(idleTimer.current);
      window.clearTimeout(hintTimer.current);
      window.clearTimeout(tapTimer.current);
    },
    [],
  );

  /** Something moved: the controls come back and the wait starts again. */
  function wake() {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(
      () => setIdle(true),
      HIDE_CONTROLS_AFTER_MS,
    );
  }

  function rest() {
    window.clearTimeout(idleTimer.current);
    setIdle(true);
  }

  function showPulse(kind: "play" | "pause" | "back" | "forward") {
    if (still) return;
    pulseCount.current += 1;
    setPulse({ id: pulseCount.current, kind });
  }

  function lengthNow() {
    const element = video.current;
    return element && Number.isFinite(element.duration) && element.duration > 0
      ? element.duration
      : duration;
  }

  function play() {
    const element = video.current;
    if (!element) return;
    if (element.ended) element.currentTime = 0;
    // A play the browser refuses (a file that is not there yet) stays paused.
    element.play().catch(() => {});
  }

  function toggle(withPulse = false) {
    const element = video.current;
    if (!element) return;
    if (element.paused || element.ended) {
      play();
      if (withPulse) showPulse("play");
    } else {
      element.pause();
      if (withPulse) showPulse("pause");
    }
  }

  function seekTo(seconds: number, quick = false) {
    const element = video.current;
    if (!element) return;
    const target = clampTime(seconds, lengthNow());
    if (quick && typeof element.fastSeek === "function")
      element.fastSeek(target);
    else element.currentTime = target;
    setTime(target);
    frameRef.current?.style.setProperty(
      "--played",
      String(timeFraction(target, lengthNow())),
    );
  }

  function seekBy(seconds: number) {
    const element = video.current;
    if (!element) return;
    seekTo(element.currentTime + seconds);
  }

  function setLevel(next: number) {
    const element = video.current;
    if (!element) return;
    const value = clampVolume(next);
    element.volume = value;
    element.muted = value === 0;
  }

  function toggleMute() {
    const element = video.current;
    if (!element || silent) return;
    if (element.muted || element.volume === 0) {
      element.muted = false;
      if (element.volume === 0) element.volume = 0.5;
    } else element.muted = true;
  }

  function toggleFullscreen() {
    const page = document as WebkitDocument;
    if (fullscreenElement()) {
      const leave = page.exitFullscreen ?? page.webkitExitFullscreen;
      Promise.resolve(leave?.call(page)).catch(() => {});
      return;
    }
    const element = frame as WebkitElement | null;
    if (element && (page.fullscreenEnabled || page.webkitFullscreenEnabled)) {
      const enter =
        element.requestFullscreen ?? element.webkitRequestFullscreen;
      Promise.resolve(enter?.call(element)).catch(() => {});
      return;
    }
    // An iPhone: the video alone, in the system's own player. It refuses
    // (InvalidStateError) until the video has its metadata, which an "f"
    // pressed on a hardware keyboard before play can reach.
    try {
      (video.current as WebkitVideo | null)?.webkitEnterFullscreen?.();
    } catch {
      // Nothing to fill the screen with yet; the next press can.
    }
  }

  function togglePictureInPicture() {
    const element = video.current;
    if (!element) return;
    if (document.pictureInPictureElement)
      document.exitPictureInPicture().catch(() => {});
    else element.requestPictureInPicture().catch(() => {});
  }

  function run(action: PlayerKeyAction) {
    switch (action.type) {
      case "toggle":
        return toggle(true);
      case "seek-by":
        showPulse(action.seconds < 0 ? "back" : "forward");
        return seekBy(action.seconds);
      case "seek-to":
        return seekTo(action.fraction * lengthNow());
      case "volume-by":
        return setLevel(level + action.delta);
      case "mute":
        return toggleMute();
      case "fullscreen":
        return toggleFullscreen();
    }
  }

  function keyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    // The speed menu is drawn elsewhere in the page but answers to this
    // player in React's tree: its arrows move through it, and must not
    // step the viewer around the player too.
    if (!frameRef.current?.contains(target)) {
      if (event.key !== "Escape" && event.key !== "Tab")
        event.stopPropagation();
      return;
    }
    const action = playerKeyAction(event, { jklKeys });
    if (!action) return;
    // A focused button presses itself with Space.
    if (event.key === " " && target !== frame && target.closest("button"))
      return;
    event.preventDefault();
    event.stopPropagation();
    wake();
    run(action);
  }

  function focusIn(event: ReactFocusEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement;
    wake();
    // A control reached by the keyboard holds the controls up; one a click
    // focused, or the frame itself, does not.
    setKeyboardFocus(
      target !== event.currentTarget &&
        target.matches(":focus-visible") &&
        document.documentElement.dataset.input !== "pointer",
    );
  }

  function focusOut(event: ReactFocusEvent<HTMLDivElement>) {
    const next = event.relatedTarget as Node | null;
    if (
      !next ||
      next === event.currentTarget ||
      !frameRef.current?.contains(next)
    )
      setKeyboardFocus(false);
  }

  function framePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse") wake();
  }

  function framePointerLeave(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    setOverControls(false);
    if (!scrub.current) setHover(null);
    if (playing) rest();
  }

  /**
   * A tap on the picture shows the controls, or puts them away while it
   * plays; two quick taps on its left or right third go back or on by 5s,
   * and every further tap there by 5s more. The single tap waits for a
   * second one only on the sides, where a second one means something.
   */
  function tap(event: ReactMouseEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const zone = tapZone(event.clientX - rect.left, rect.width);
    const now = event.timeStamp;
    const previous = lastTap.current;
    lastTap.current = { at: now, zone };
    if (
      zone !== "middle" &&
      previous?.zone === zone &&
      now - previous.at < DOUBLE_TAP_MS
    ) {
      window.clearTimeout(tapTimer.current);
      const seconds = zone === "back" ? -SEEK_STEP : SEEK_STEP;
      seekBy(seconds);
      pulseCount.current += 1;
      setSeekHint((hint) => ({
        id: pulseCount.current,
        zone,
        seconds:
          hint && hint.zone === zone ? hint.seconds + SEEK_STEP : SEEK_STEP,
      }));
      window.clearTimeout(hintTimer.current);
      hintTimer.current = window.setTimeout(() => setSeekHint(null), 700);
      return;
    }
    window.clearTimeout(tapTimer.current);
    const showOrHide = () => {
      if (hidden || !playing) wake();
      else rest();
    };
    if (zone === "middle") showOrHide();
    else tapTimer.current = window.setTimeout(showOrHide, DOUBLE_TAP_MS);
  }

  function surfaceClick(event: ReactMouseEvent<HTMLDivElement>) {
    if (!started || ended) {
      play();
      return;
    }
    if (pointerKind.current === "touch") tap(event);
    else {
      wake();
      toggle(true);
    }
  }

  function barFraction(clientX: number) {
    const rect = bar.current?.getBoundingClientRect();
    return rect ? fractionAt(clientX, rect) : 0;
  }

  function barDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    scrub.current = { pointer: event.pointerId };
    setScrubbing(true);
    const fraction = barFraction(event.clientX);
    setHover(fraction);
    seekTo(fraction * lengthNow(), true);
  }

  function barMove(event: ReactPointerEvent<HTMLDivElement>) {
    const fraction = barFraction(event.clientX);
    if (scrub.current?.pointer === event.pointerId) {
      setHover(fraction);
      seekTo(fraction * lengthNow(), true);
    } else if (event.pointerType === "mouse") setHover(fraction);
  }

  function barUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (scrub.current?.pointer !== event.pointerId) return;
    scrub.current = null;
    setScrubbing(false);
    if (event.type === "pointerup")
      seekTo(barFraction(event.clientX) * lengthNow());
    if (event.pointerType !== "mouse") setHover(null);
    wake();
  }

  function volumeFrom(clientX: number) {
    const rect = volumeBar.current?.getBoundingClientRect();
    if (rect) setLevel(fractionAt(clientX, rect));
  }

  function volumeKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowLeft: -VOLUME_STEP,
      ArrowDown: -VOLUME_STEP,
      ArrowRight: VOLUME_STEP,
      ArrowUp: VOLUME_STEP,
    };
    if (event.key in steps) setLevel(level + steps[event.key]);
    else if (event.key === "Home") setLevel(0);
    else if (event.key === "End") setLevel(1);
    else return;
    event.preventDefault();
    event.stopPropagation();
    wake();
  }

  const words = {
    player: tri(
      lang,
      "Player de vídeo",
      "Video player",
      "Reproductor de vídeo",
    ),
    play: tri(lang, "Reproduzir", "Play", "Reproducir"),
    pause: tri(lang, "Pausar", "Pause", "Pausar"),
    replay: tri(lang, "Assistir de novo", "Replay", "Volver a ver"),
    mute: tri(lang, "Silenciar", "Mute", "Silenciar"),
    unmute: tri(lang, "Ativar som", "Unmute", "Activar sonido"),
    volume: tri(lang, "Volume", "Volume", "Volumen"),
    silent: tri(lang, "Sem áudio", "No audio", "Sin audio"),
    settings: tri(lang, "Configurações", "Settings", "Configuración"),
    speed: tri(
      lang,
      "Velocidade de reprodução",
      "Playback speed",
      "Velocidad de reproducción",
    ),
    progress: tri(
      lang,
      "Progresso do vídeo",
      "Video progress",
      "Progreso del vídeo",
    ),
    fullscreen: fullscreen
      ? tri(
          lang,
          "Sair da tela cheia",
          "Exit full screen",
          "Salir de pantalla completa",
        )
      : tri(lang, "Tela cheia", "Full screen", "Pantalla completa"),
    pictureInPicture: pictureInPicture
      ? tri(
          lang,
          "Sair da janela flutuante",
          "Exit picture-in-picture",
          "Salir de la ventana flotante",
        )
      : tri(lang, "Janela flutuante", "Picture-in-picture", "Ventana flotante"),
    seconds: (seconds: number) =>
      tri(lang, `${seconds} s`, `${seconds}s`, `${seconds} s`),
  };

  if (failed)
    return (
      <div
        className={cn("relative overflow-hidden bg-page", className)}
        style={style}
        {...data}
      >
        <ClipFailed why={failed} lang={lang} />
      </div>
    );

  const VolumeIcon = level === 0 ? VolumeX : level < 0.5 ? Volume1 : Volume2;
  const played = timeFraction(shownTime, duration);
  const loadedTo = timeFraction(buffered, duration);

  return (
    <div
      ref={attachFrame}
      role="region"
      aria-label={`${words.player}: ${label}`}
      tabIndex={0}
      data-video-player
      data-state={ended ? "ended" : paused ? "paused" : "playing"}
      data-controls={!started ? "idle" : hidden ? "hidden" : "shown"}
      aria-busy={(started && waiting) || undefined}
      className={cn(
        // Its own stacking context: what is drawn over the frame around it
        // (a page's "Ocultar spoilers") stays over every layer in here.
        "group/player @container/player relative isolate overflow-hidden bg-black text-white outline-none select-none",
        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright",
        hidden && fullscreen && "cursor-none",
        className,
        // The screen's own edges in full screen, whatever corners it had.
        "[&:fullscreen]:rounded-none",
      )}
      style={{ ...style, "--played": played } as CSSProperties}
      onKeyDown={keyDown}
      onFocus={focusIn}
      onBlur={focusOut}
      onPointerMove={framePointerMove}
      onPointerLeave={framePointerLeave}
      {...data}
    >
      <video
        ref={video}
        className="absolute inset-0 size-full bg-transparent object-contain"
        src={src}
        poster={poster ?? undefined}
        width={width || undefined}
        height={height || undefined}
        playsInline
        preload="metadata"
        aria-label={label}
        onError={(event) => fail(event.currentTarget)}
        onPlay={() => {
          setStarted(true);
          setPaused(false);
          setEnded(false);
          wake();
        }}
        onPause={() => setPaused(true)}
        onEnded={() => {
          setEnded(true);
          setPaused(true);
          setWaiting(false);
        }}
        onWaiting={() => setWaiting(true)}
        onPlaying={() => setWaiting(false)}
        onCanPlay={() => setWaiting(false)}
        onSeeked={(event) => {
          setWaiting(false);
          setEnded(event.currentTarget.ended);
        }}
        onLoadedMetadata={(event) => {
          const element = event.currentTarget;
          if (Number.isFinite(element.duration) && element.duration > 0)
            setLoaded(element.duration);
          if (audio == null) setHeardAudio(hasAudioTrack(element));
        }}
        onDurationChange={(event) => {
          const element = event.currentTarget;
          if (Number.isFinite(element.duration) && element.duration > 0)
            setLoaded(element.duration);
        }}
        onTimeUpdate={(event) => {
          const element = event.currentTarget;
          if (!scrub.current) setTime(element.currentTime);
          setBuffered(bufferedEnd(element.buffered, element.currentTime));
          if (audio == null && heardAudio === null)
            setHeardAudio(hasAudioTrack(element));
        }}
        onProgress={(event) =>
          setBuffered(
            bufferedEnd(
              event.currentTarget.buffered,
              event.currentTarget.currentTime,
            ),
          )
        }
        onVolumeChange={(event) => {
          const element = event.currentTarget;
          setVolume(element.volume);
          setMuted(element.muted);
          writeVolume(localStore(), {
            volume: element.volume,
            muted: element.muted,
          });
        }}
        onRateChange={(event) => setRate(event.currentTarget.playbackRate)}
      />

      {/* The picture itself: a click plays and pauses, a double click fills
          the screen, and a finger shows the controls or moves 5s. A pointer
          shortcut for what the buttons do, so it is not one itself. */}
      <div
        aria-hidden
        data-video-surface
        className={cn(
          "absolute inset-0 z-1 cursor-pointer touch-manipulation",
          // The pointer is always over this while the controls are away
          // (they let it through then), so the cursor hides here.
          hidden && fullscreen && "cursor-none",
        )}
        onPointerDown={(event) => {
          pointerKind.current = event.pointerType;
        }}
        onClick={surfaceClick}
        onDoubleClick={() => {
          if (pointerKind.current !== "touch") toggleFullscreen();
        }}
      />

      {(!started || ended) && (
        <Tooltip label={ended ? words.replay : words.play} container={portal}>
          <button
            type="button"
            data-ui
            data-video-start
            aria-label={ended ? words.replay : words.play}
            onClick={() => {
              play();
              // The button goes once it plays; the keyboard stays with
              // the player rather than falling to the top of the page.
              frameRef.current?.focus({ preventScroll: true });
            }}
            className={cn(
              "absolute top-1/2 left-1/2 z-2 grid size-12 -translate-1/2 cursor-pointer place-items-center rounded-full bg-black/65 p-0 text-white ring-1 ring-white/25 @2xs/player:size-16",
              "transition-colors duration-(--motion-quick) hover:bg-brand hover:ring-transparent",
              "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
            )}
          >
            {ended ? (
              <RotateCcw size={26} aria-hidden />
            ) : (
              // Nudged right by its own weight, as the tiles' play mark is.
              <Play
                size={28}
                fill="currentColor"
                aria-hidden
                className="translate-x-0.5"
              />
            )}
          </button>
        </Tooltip>
      )}
      {!started && (
        <ClipDuration ms={duration * 1000} lang={lang} className="z-2" />
      )}

      {started && waiting && !paused && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 z-2 grid place-items-center"
        >
          <LoaderCircle
            size={40}
            className="animate-spin text-white drop-shadow-md"
          />
        </span>
      )}

      {pulse && (
        <span
          key={pulse.id}
          aria-hidden
          data-video-pulse={pulse.kind}
          className={cn(
            "pointer-events-none absolute top-1/2 left-1/2 z-2 grid size-14 -translate-1/2 place-items-center rounded-full bg-black/55 text-white",
            "scale-125 opacity-0 transition-[opacity,scale] duration-(--motion-slow) ease-(--ease-out) starting:scale-90 starting:opacity-100",
          )}
          onTransitionEnd={() => setPulse(null)}
        >
          {pulse.kind === "play" ? (
            <Play size={24} fill="currentColor" className="translate-x-px" />
          ) : pulse.kind === "pause" ? (
            <Pause size={24} fill="currentColor" />
          ) : pulse.kind === "back" ? (
            <Rewind size={24} fill="currentColor" />
          ) : (
            <FastForward size={24} fill="currentColor" />
          )}
        </span>
      )}

      {seekHint && (
        <span
          aria-hidden
          data-video-seek-hint={seekHint.zone}
          className={cn(
            "pointer-events-none absolute top-1/2 z-2 inline-flex -translate-y-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-12 font-semibold text-white tabular-nums",
            seekHint.zone === "back" ? "left-[12%]" : "right-[12%]",
          )}
        >
          {seekHint.zone === "back" ? (
            <Rewind size={14} fill="currentColor" />
          ) : null}
          {words.seconds(seekHint.seconds)}
          {seekHint.zone === "forward" ? (
            <FastForward size={14} fill="currentColor" />
          ) : null}
        </span>
      )}

      {/* Drawn from the start but out of the way until it is first played,
          when the poster has only the large button and its length. */}
      <div
        data-video-controls
        className={cn(
          "absolute inset-x-0 bottom-0 z-3 transition-opacity duration-(--motion-normal) ease-(--ease-out)",
          !started && "hidden",
          hidden && "pointer-events-none opacity-0",
        )}
        // A finger on a control is the reader there: the wait restarts.
        onPointerDown={wake}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse") setOverControls(true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse") setOverControls(false);
        }}
      >
        {/* The scrim the controls read on, over any picture: black in
              every theme, as everything drawn over media is. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-linear-to-t from-black/75 via-black/35 to-transparent"
        />

        <div className="relative px-3 @md/player:px-4">
          <div
            ref={bar}
            role="slider"
            tabIndex={0}
            aria-label={words.progress}
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.min(
              Math.round(shownTime),
              Math.round(duration),
            )}
            aria-valuetext={timeValueText(shownTime, duration, lang)}
            aria-keyshortcuts="ArrowLeft ArrowRight Home End"
            data-video-progress
            data-scrubbing={scrubbing || undefined}
            className={cn(
              // 20px to aim at under a mouse and 44px under a finger, for
              // a line of 4px that grows to 6px.
              "group/bar relative flex h-5 cursor-pointer touch-none items-center rounded-6 outline-none pointer-coarse:-my-3 pointer-coarse:h-11",
              "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-bright",
            )}
            onPointerDown={barDown}
            onPointerMove={barMove}
            onPointerUp={barUp}
            onPointerCancel={barUp}
            // A capture the browser drops without either of those ends the
            // drag too, or plain moves would go on seeking.
            onLostPointerCapture={barUp}
            onPointerLeave={() => {
              if (!scrub.current) setHover(null);
            }}
          >
            <div
              className={cn(
                "relative h-1 w-full overflow-hidden rounded-full bg-white/25 transition-[height] duration-(--motion-quick)",
                "group-hover/bar:h-1.5 group-focus-visible/bar:h-1.5 group-data-scrubbing/bar:h-1.5",
              )}
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 bg-white/40"
                style={{ width: `${loadedTo * 100}%` }}
              />
              {hover !== null && !scrubbing && (
                <span
                  aria-hidden
                  className="absolute inset-y-0 left-0 bg-white/25"
                  style={{ width: `${hover * 100}%` }}
                />
              )}
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-[calc(var(--played)*100%)] bg-brand"
              />
            </div>
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute top-1/2 left-[calc(var(--played)*100%)] size-3.5 -translate-1/2 scale-0 rounded-full bg-brand shadow-[0_0_0_2px_rgb(0_0_0/25%)] transition-[scale] duration-(--motion-quick)",
                "group-hover/bar:scale-100 group-focus-visible/bar:scale-100 group-data-scrubbing/bar:scale-100",
              )}
            />
            {hover !== null && (
              <span
                aria-hidden
                data-video-bubble
                className="pointer-events-none absolute bottom-full mb-1.5 -translate-x-1/2 rounded-6 bg-black/85 px-1.5 py-0.5 text-11 font-semibold text-white tabular-nums pointer-coarse:mb-0"
                style={{
                  left: `clamp(1.25rem, ${hover * 100}%, calc(100% - 1.25rem))`,
                }}
              >
                {formatTime(hover * duration)}
              </span>
            )}
          </div>
        </div>

        <div className="relative flex items-center gap-0.5 px-1.5 pb-1 @md/player:px-2.5 @md/player:pb-1.5">
          <ControlButton
            label={playing ? words.pause : ended ? words.replay : words.play}
            portal={portal}
            aria-keyshortcuts={jklKeys ? "k" : undefined}
            onClick={() => toggle()}
          >
            {playing ? (
              <Pause size={20} fill="currentColor" aria-hidden />
            ) : ended ? (
              <RotateCcw size={19} aria-hidden />
            ) : (
              <Play
                size={20}
                fill="currentColor"
                aria-hidden
                className="translate-x-px"
              />
            )}
          </ControlButton>
          <span
            data-video-time
            className="ml-1 hidden min-w-0 truncate text-12 font-medium text-white tabular-nums @3xs/player:inline"
          >
            {timeText(shownTime, duration)}
          </span>

          <span className="min-w-0 flex-1" />

          {silent ? (
            // A clip recorded without sound: nothing to turn up, said
            // where the volume would be (in words where there is room).
            <Tooltip label={words.silent} container={portal}>
              <button
                type="button"
                data-ui
                data-video-silent
                aria-label={words.silent}
                aria-disabled
                className="hidden h-10 flex-none cursor-default items-center gap-1.5 rounded-full bg-transparent px-2.5 text-white/60 outline-none @3xs/player:inline-flex focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-bright pointer-coarse:h-11"
              >
                <VolumeOff size={19} aria-hidden />
                <span className="hidden text-11 font-semibold @md/player:inline">
                  {words.silent}
                </span>
              </button>
            </Tooltip>
          ) : (
            <div className="group/volume hidden items-center @3xs/player:flex">
              <ControlButton
                label={level === 0 ? words.unmute : words.mute}
                portal={portal}
                aria-keyshortcuts="m"
                onClick={toggleMute}
              >
                <VolumeIcon size={20} aria-hidden />
              </ControlButton>
              {/* Under the pointer or the keyboard only: a finger has the
                    device's own buttons, and an iPhone ignores a page's
                    volume anyway. */}
              <div className="hidden w-0 overflow-hidden opacity-0 transition-[width,opacity] duration-(--motion-quick) group-focus-within/volume:w-18 group-focus-within/volume:opacity-100 group-hover/volume:w-18 group-hover/volume:opacity-100 pointer-fine:flex">
                <div
                  ref={volumeBar}
                  role="slider"
                  tabIndex={0}
                  aria-label={words.volume}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(level * 100)}
                  aria-valuetext={`${Math.round(level * 100)}%`}
                  data-video-volume
                  className="relative mx-2 flex h-10 w-14 flex-none cursor-pointer touch-none items-center outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-brand-bright"
                  onKeyDown={volumeKey}
                  onPointerDown={(event) => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    volumeFrom(event.clientX);
                  }}
                  onPointerMove={(event) => {
                    if (event.currentTarget.hasPointerCapture(event.pointerId))
                      volumeFrom(event.clientX);
                  }}
                >
                  <span className="relative h-1 w-full overflow-hidden rounded-full bg-white/30">
                    <span
                      className="absolute inset-y-0 left-0 bg-white"
                      style={{ width: `${level * 100}%` }}
                    />
                  </span>
                  <span
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 size-3 -translate-1/2 rounded-full bg-white"
                    style={{ left: `${level * 100}%` }}
                  />
                </div>
              </div>
            </div>
          )}

          <DropdownMenu.Root open={menuOpen} onOpenChange={setMenuOpen}>
            <Tooltip label={words.settings} container={portal}>
              <DropdownMenu.Trigger asChild>
                <button
                  type="button"
                  data-ui
                  data-video-settings
                  aria-label={words.settings}
                  className={cn(
                    controlButtonClass,
                    "hidden @2xs/player:grid",
                    "[&>svg]:transition-transform [&>svg]:duration-(--motion-normal) data-popup-open:[&>svg]:rotate-45",
                  )}
                >
                  <Settings size={19} aria-hidden />
                </button>
              </DropdownMenu.Trigger>
            </Tooltip>
            <DropdownMenu.Portal container={portal ?? undefined}>
              <DropdownMenu.Content
                side="top"
                align="end"
                sideOffset={6}
                collisionPadding={8}
                className="min-w-44"
              >
                <DropdownMenu.Label>{words.speed}</DropdownMenu.Label>
                <DropdownMenu.RadioGroup
                  value={rate}
                  onValueChange={(value: number) => {
                    if (video.current) video.current.playbackRate = value;
                  }}
                >
                  {PLAYBACK_RATES.map((option) => (
                    <DropdownMenu.RadioItem
                      key={option}
                      value={option}
                      closeOnClick
                      className="tabular-nums"
                    >
                      {/* In a span, so the tick is the row's last element
                          and the menu's rule puts it at the end. */}
                      <span>{rateLabel(option, lang)}</span>
                      {option === rate && (
                        <Check
                          size={15}
                          aria-hidden
                          className="text-brand-bright"
                        />
                      )}
                    </DropdownMenu.RadioItem>
                  ))}
                </DropdownMenu.RadioGroup>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>

          {supportsPictureInPicture && (
            <ControlButton
              label={words.pictureInPicture}
              portal={portal}
              aria-pressed={pictureInPicture}
              className="hidden @xs/player:grid"
              onClick={togglePictureInPicture}
            >
              <PictureInPicture2 size={19} aria-hidden />
            </ControlButton>
          )}
          {supportsFullscreen && (
            <ControlButton
              label={words.fullscreen}
              portal={portal}
              aria-keyshortcuts="f"
              onClick={toggleFullscreen}
            >
              {fullscreen ? (
                <Minimize size={19} aria-hidden />
              ) : (
                <Maximize size={19} aria-hidden />
              )}
            </ControlButton>
          )}
        </div>
      </div>
    </div>
  );
}
