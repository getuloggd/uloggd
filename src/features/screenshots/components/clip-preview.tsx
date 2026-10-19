"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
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
 * the gallery's first paint is the posters alone either way.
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
 * A clip playing silently over its poster while the pointer is on its tile
 * (or the keyboard is). Nothing is fetched before then: the element has no
 * source and `preload="none"` until the preview starts, and when it ends the
 * source is taken away again and the element emptied, so a grid of clips
 * holds no video in memory and nothing keeps downloading behind it. It
 * shows only once it is playing, so a slow start leaves the poster in place
 * rather than a black frame.
 *
 * Muted, looping, without controls, out of the tab order and hidden from
 * screen readers: the tile's own button is what a reader uses, and opens
 * the clip with its sound and its controls.
 */
export function ClipPreview({
  src,
  active,
  onPlayingChange,
  className,
}: {
  src: string;
  /** The pointer or the keyboard is on the tile, and nothing covers it. */
  active: boolean;
  /** Told when the preview is on screen and when it is gone again. */
  onPlayingChange?: (playing: boolean) => void;
  className?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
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
