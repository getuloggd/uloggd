"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ClipPlayMark } from "@/components/shared/clip-marks";
import type { CommentGif } from "@/features/comments/comment-types";
import { useStill } from "@/shared/hooks/use-still";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** Where a GIF is drawn: under a comment's words, or attached in a form. */
export type CommentGifSize = "thread" | "attachment";

/**
 * The largest box a GIF takes, in CSS pixels: under a comment 240 wide or
 * tall on a phone and 300 from 621px; attached in a form, a preview of 160
 * by 120.
 */
const BOX: Record<
  CommentGifSize,
  { phone: number; wide: number; tall: number }
> = {
  thread: { phone: 240, wide: 300, tall: 1 },
  attachment: { phone: 160, wide: 160, tall: 0.75 },
};

/**
 * A box no wider than `cap` and no taller than `cap * tall`, in the GIF's
 * own proportions, so the space it takes is known before anything loads.
 */
function boxWidth(gif: CommentGif, cap: number, tall: number) {
  return Math.round(Math.min(cap, (cap * tall * gif.width) / gif.height));
}

/** The GIF's name for a screen reader: KLIPY's title, after "GIF". */
export function commentGifLabel(gif: CommentGif) {
  return gif.title ? `GIF: ${gif.title}` : "GIF";
}

/**
 * A comment's GIF (docs/architecture/frontend-styling.md, "Comment
 * threads"), loaded from KLIPY as KLIPY returned it, never through the
 * site: the still (KLIPY's JPG) with no referrer sent, and over it the MP4,
 * muted and looping, which plays only while the GIF is on screen and is
 * fetched only once it first is (`preload="none"` and no source until
 * then). A `<video>` cannot refuse a referrer of its own, so the MP4's
 * request carries the page's policy, the site's origin alone.
 *
 * For a reader who asked for less motion (the system's setting or the
 * site's switch, `useStill`) it stays the still, with a play mark that
 * starts it and stops it. The box is sized from the GIF's width and
 * height, so nothing moves as it loads, and it says what the GIF is from
 * KLIPY's title. A GIF that KLIPY no longer has is a quiet box saying so.
 * KLIPY's watermark sits in the GIF's bottom-left corner, as KLIPY's
 * attribution guideline recommends for a sent GIF.
 *
 * Inside a comment it goes in `CommentArticle`'s `media`, so it waits
 * behind the spoiler cover with the words; a removed comment has none.
 * `data-comment-gif` is the specs' hook.
 */
export function CommentGifView({
  gif,
  lang,
  size = "thread",
  className,
}: {
  gif: CommentGif;
  lang: UiLang;
  size?: CommentGifSize;
  className?: string;
}) {
  const still = useStill();
  const box = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const [onScreen, setOnScreen] = useState(false);
  // Started by hand while still; on screen again it plays again.
  const [asked, setAsked] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [broken, setBroken] = useState(false);
  const run = onScreen && !broken && (!still || asked);
  const label = commentGifLabel(gif);
  const cap = BOX[size];

  useEffect(() => {
    const node = box.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    // A quarter in view: inside a closed spoiler cover it has no box at all,
    // so it waits there until the cover is opened.
    const observer = new IntersectionObserver(
      ([entry]) => setOnScreen(Boolean(entry?.isIntersecting)),
      { threshold: 0.25 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const node = video.current;
    if (!node) return;
    if (!run) {
      node.pause();
      return;
    }
    // The address exactly as KLIPY gave it, set the first time it plays.
    if (node.getAttribute("src") !== gif.mp4) node.src = gif.mp4;
    node.muted = true;
    void node.play().catch(() => {
      // Refused (a browser that blocks even muted playback) or cut short by
      // scrolling away: the still stays, which is the GIF not moving, not
      // an error.
    });
  }, [run, gif.mp4]);

  return (
    <div
      ref={box}
      data-comment-gif=""
      data-playing={playing || undefined}
      className={cn(
        "relative w-(--gif-w) max-w-full overflow-hidden rounded-10 bg-inset sm:w-(--gif-w-sm)",
        size === "thread" && "mt-2",
        className,
      )}
      style={
        {
          aspectRatio: `${gif.width} / ${gif.height}`,
          "--gif-w": `${boxWidth(gif, cap.phone, cap.tall)}px`,
          "--gif-w-sm": `${boxWidth(gif, cap.wide, cap.tall)}px`,
        } as CSSProperties
      }
    >
      {broken ? (
        <span
          role="img"
          aria-label={label}
          className="absolute inset-0 grid place-items-center p-2 text-center text-11 text-muted"
        >
          {tri(
            lang,
            "GIF indisponível",
            "GIF unavailable",
            "GIF no disponible",
          )}
        </span>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- KLIPY's still, loaded from KLIPY as its terms require, never through the site */}
          <img
            src={gif.poster}
            alt={label}
            width={gif.width}
            height={gif.height}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            draggable={false}
            onError={() => setBroken(true)}
            className="absolute inset-0 size-full object-cover"
          />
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
            onPlaying={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEmptied={() => setPlaying(false)}
            onError={() => setPlaying(false)}
            className={cn(
              "pointer-events-none absolute inset-0 size-full object-cover opacity-0 transition-opacity duration-(--motion-quick)",
              playing && "opacity-100",
            )}
          />
          {/* KLIPY's word, white and see-through as KLIPY drew it, over the
              still and the clip alike; inside the box, so it waits behind a
              spoiler cover with the GIF. Decoration: the GIF's name is what
              a screen reader hears. A GIF narrower than the word (about
              46px with its offset) draws it smaller rather than cut. */}
          <Image
            src="/klipy/klipy-watermark.svg"
            alt=""
            aria-hidden
            width={375}
            height={103}
            draggable={false}
            data-klipy-watermark=""
            className="pointer-events-none absolute bottom-1.5 left-1.5 h-2.75 w-auto max-w-[calc(100%-0.75rem)] object-contain object-left select-none"
          />
          {still && (
            <button
              type="button"
              data-ui
              aria-pressed={asked}
              aria-label={
                asked
                  ? tri(lang, "Pausar GIF", "Pause GIF", "Pausar GIF")
                  : tri(lang, "Reproduzir GIF", "Play GIF", "Reproducir GIF")
              }
              onClick={() => setAsked((now) => !now)}
              className="absolute inset-0 z-2 cursor-pointer rounded-10 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
            >
              {!playing && <ClipPlayMark size="sm" />}
            </button>
          )}
        </>
      )}
    </div>
  );
}
