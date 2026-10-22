"use client";

import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { ClipPlayMark } from "@/components/shared/clip-marks";
import { useStill } from "@/shared/hooks/use-still";
import { cn } from "@/shared/utils/utils";

/**
 * A device that can point at a tile without pressing it: a mouse or a
 * trackpad. A phone's or a tablet's finger has no hover, and its first
 * touch would start a preview it then cannot leave.
 */
const HOVER_QUERY = "(hover: hover) and (pointer: fine)";

function subscribe(change: () => void) {
  const query = window.matchMedia(HOVER_QUERY);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
}

/**
 * Whether this reader gets a clip's preview under the pointer: a pointer
 * that hovers, and no ask for less motion (the site's switch or the
 * system's, `useStill`). False on the server and on the first render, so
 * a page's first paint is the posters alone either way.
 */
export function useClipPreviews() {
  const still = useStill();
  const hovers = useSyncExternalStore(
    subscribe,
    () => window.matchMedia(HOVER_QUERY).matches,
    () => false,
  );
  return hovers && !still;
}

/** Long enough that sweeping the pointer across a grid starts nothing. */
const PREVIEW_DELAY_MS = 140;

/**
 * Whether the pointer or the keyboard is on the frame a preview sits in:
 * the link or the button around it (what opens the clip), or the box it
 * sits in when there is neither (the upload tray's thumbnail). A mouse or a
 * pen, and the keyboard's visible focus; a finger's touch is a press, never
 * a hover.
 *
 * Listened for on the frame itself rather than handed down by it, so a
 * frame drawn on the server (a profile's block, a run's moments) previews
 * as the gallery's own tile does, with nothing of the frame in the browser
 * but this.
 */
function useFramePointed(inside: RefObject<HTMLElement | null>) {
  const [pointed, setPointed] = useState(false);
  useEffect(() => {
    const box = inside.current?.parentElement;
    const frame = box?.closest<HTMLElement>("a, button") ?? box;
    if (!frame) return;
    const enter = (event: PointerEvent) => {
      if (event.pointerType !== "touch") setPointed(true);
    };
    const focus = () => {
      if (frame.matches(":focus-visible")) setPointed(true);
    };
    const leave = () => setPointed(false);
    // Already under the pointer or the keyboard when it appears: a veil the
    // click or the key just lifted. The preview starts there, as it would
    // have had the clip been uncovered all along.
    const already = window.requestAnimationFrame(() => {
      if (frame.matches(":hover, :focus-visible")) setPointed(true);
    });
    frame.addEventListener("pointerenter", enter);
    frame.addEventListener("pointerleave", leave);
    frame.addEventListener("focus", focus);
    frame.addEventListener("blur", leave);
    return () => {
      window.cancelAnimationFrame(already);
      frame.removeEventListener("pointerenter", enter);
      frame.removeEventListener("pointerleave", leave);
      frame.removeEventListener("focus", focus);
      frame.removeEventListener("blur", leave);
    };
  }, [inside]);
  return pointed;
}

/**
 * A clip playing silently over its poster while the pointer is on its frame
 * (or the keyboard is). Nothing is fetched before then: the element has no
 * source and `preload="none"` until the preview starts, and when it ends the
 * source is taken away again and the element emptied, so a grid of clips
 * holds no video in memory and nothing keeps downloading behind it. It
 * shows only once it is playing, so a slow start leaves the poster in place
 * rather than a black frame.
 *
 * Muted, looping, without controls, out of the tab order and hidden from
 * screen readers: the frame's own link or button is what a reader uses, and
 * opens the clip with its sound and its controls.
 */
export function ClipPreview({
  src,
  paused = false,
  onPlayingChange,
  className,
}: {
  src: string;
  /** A viewer is open over the page: nothing plays behind it. */
  paused?: boolean;
  /** Told when the preview is on screen and when it is gone again. */
  onPlayingChange?: (playing: boolean) => void;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const pointed = useFramePointed(video);
  const active = pointed && !paused;
  const [playing, setPlaying] = useState(false);
  const show = (now: boolean) => {
    setPlaying(now);
    onPlayingChange?.(now);
  };

  useEffect(() => {
    const node = video.current;
    if (!node || !active) return;
    const start = window.setTimeout(() => {
      node.muted = true;
      node.src = src;
      void node.play().catch(() => {
        // Refused (a browser that blocks even muted playback) or cut short
        // by the pointer leaving: the poster stays, which is the preview
        // not happening, not an error.
      });
    }, PREVIEW_DELAY_MS);
    return () => {
      window.clearTimeout(start);
      node.pause();
      if (node.hasAttribute("src")) {
        node.removeAttribute("src");
        // Emptying it drops what was buffered and ends the download.
        node.load();
      }
    };
  }, [active, src]);

  return (
    <video
      ref={video}
      muted
      loop
      playsInline
      preload="none"
      disablePictureInPicture
      disableRemotePlayback
      aria-hidden
      tabIndex={-1}
      data-clip-preview={playing ? "playing" : "idle"}
      onPlaying={() => show(true)}
      // `emptied` when the source is taken away; `pause` covers a browser
      // that pauses it on its own (a tab put in the background).
      onEmptied={() => show(false)}
      onPause={() => show(false)}
      className={cn(
        "pointer-events-none absolute inset-0 z-1 size-full object-cover opacity-0 transition-opacity duration-(--motion-quick)",
        playing && "opacity-100",
        className,
      )}
    />
  );
}

/**
 * A clip's poster wherever it is drawn: the play mark, and the clip playing
 * silently in the poster's place while the pointer or the keyboard is on it
 * (`ClipPreview`), for a reader who gets previews (`useClipPreviews`). The
 * mark steps aside while the clip plays. The owner (2026-10-21): "todo lugar
 * que aparecer video ao passar o mouse tem que ir a previa, igual faz na
 * pagina de galeria".
 *
 * Goes inside the frame that opens the clip (a link or a button, `relative`
 * and `overflow-hidden`), after the picture and before the length pill, in
 * the place a bare `ClipPlayMark` would take; and only where the picture is
 * not veiled, so a spoiler or a sensitive clip never plays under its cover.
 * A plain prop list, so a page drawn on the server puts it in its own frame.
 */
export function ClipHoverPreview({
  src,
  paused = false,
  mark = "md",
  className,
}: {
  /** The clip's video; none (a replica that does not send it) is the poster alone. */
  src: string | null | undefined;
  /** A viewer is open over the page: nothing plays behind it. */
  paused?: boolean;
  /** The play mark's size, or none where the frame says it is a clip in words. */
  mark?: "sm" | "md" | "lg" | null;
  /** For the video: `object-contain` where the picture is contained. */
  className?: string;
}) {
  const previews = useClipPreviews();
  const [playing, setPlaying] = useState(false);
  const preview = previews && Boolean(src);
  return (
    <>
      {preview && src && (
        <ClipPreview
          src={src}
          paused={paused}
          onPlayingChange={setPlaying}
          className={className}
        />
      )}
      {mark && (
        <ClipPlayMark
          size={mark}
          // Out of the way while the clip is playing under it.
          className={cn(
            "transition-opacity duration-(--motion-quick)",
            preview && playing && "opacity-0",
          )}
        />
      )}
    </>
  );
}

/**
 * A picked clip in the upload tray, still a file on this computer. Its own
 * frame at the poster's time stands for the poster, which does not exist
 * yet, and it plays silently from the start of the cut while the pointer is
 * on it, around the part that will be published, then goes back to the
 * poster's frame. Unlike `ClipPreview` it keeps its source: the file is
 * already here, nothing downloads, and without one there is no poster.
 */
export function LocalClipPreview({
  src,
  cut,
  className,
}: {
  /** The file's blob address. */
  src: string;
  /** The cut and the poster on the file's timeline; none is the whole file. */
  cut: { startMs: number; endMs: number; posterMs: number } | null;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const previews = useClipPreviews();
  const pointed = useFramePointed(video);
  const active = previews && pointed;
  const from = (cut?.startMs ?? 0) / 1000;
  const to = cut && cut.endMs > cut.startMs ? cut.endMs / 1000 : Infinity;
  const poster = (cut?.posterMs ?? 0) / 1000;

  useEffect(() => {
    const node = video.current;
    if (!node || !active) return;
    // Back to the cut's start at its end, and from the file's start when
    // `loop` brings it there.
    const keep = () => {
      if (node.currentTime >= to || node.currentTime < from)
        node.currentTime = from;
    };
    const start = window.setTimeout(() => {
      node.muted = true;
      node.currentTime = from;
      void node.play().catch(() => {
        // Refused or cut short: the poster's frame stays.
      });
    }, PREVIEW_DELAY_MS);
    node.addEventListener("timeupdate", keep);
    return () => {
      window.clearTimeout(start);
      node.removeEventListener("timeupdate", keep);
      node.pause();
      node.currentTime = poster;
    };
  }, [active, from, to, poster]);

  return (
    <video
      ref={video}
      // A media fragment opens it on the poster's frame.
      src={`${src}#t=${poster}`}
      muted
      loop
      playsInline
      preload="metadata"
      disablePictureInPicture
      disableRemotePlayback
      aria-hidden
      tabIndex={-1}
      className={cn("absolute inset-0 size-full object-cover", className)}
    />
  );
}
