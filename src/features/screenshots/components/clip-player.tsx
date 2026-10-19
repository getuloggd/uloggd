"use client";

import Image from "next/image";
import { Eye } from "lucide-react";
import { useRef, useState } from "react";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { ShotCover, useShotReveal } from "./shot-reveal";
import { ShotUnavailable } from "./screenshot-lightbox";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** The two formats a clip can be, as `canPlayType` asks about them. */
const PLAYABLE = {
  webm: 'video/webm; codecs="vp9"',
  mp4: 'video/mp4; codecs="avc1.640028"',
} as const;

/**
 * The player at the top of a clip's page: the clip in a 16:9 frame (a
 * vertical clip stands in the middle of it), on its poster, with the
 * browser's own controls. Nothing plays until the reader presses play, and
 * only the clip's length and first frame are read before then
 * (`preload="metadata"`); `playsInline` keeps it on the page on a phone
 * rather than taking the whole screen the moment it starts.
 *
 * A sensitive clip's cover is the page's, around this (`gated`): until it is
 * opened there is no player at all, so neither the poster nor the video is
 * fetched behind it. A spoiler is veiled here, as a shot's is: the poster
 * blurred in the frame under the veil that says what it covers, and the
 * player in its place once revealed, so the reveal moves nothing; "Ocultar
 * spoilers" pauses it and covers it again. Inside the page's
 * `ShotRevealScope` the reveal is the page's, and the description in the
 * card comes and goes with the player.
 *
 * A video that cannot be loaded is the page's "no longer available" state;
 * one this browser cannot play says so instead, since the clip is there.
 */
export function ClipPlayer({
  url,
  poster,
  width,
  height,
  container,
  alt,
  lang,
  spoilers = false,
  gated = false,
}: {
  url: string;
  /** The poster, the clip's frame its author chose. */
  poster: string | null;
  width: number;
  height: number;
  /** The clip's container, to tell a missing file from an unplayable one. */
  container?: "webm" | "mp4" | null;
  /** What the clip is, read out in its place. */
  alt: string;
  lang: UiLang;
  spoilers?: boolean;
  /** Behind the sensitive cover: the player waits for it to open. */
  gated?: boolean;
}) {
  const scope = useShotReveal();
  const [own, setOwn] = useState(false);
  const revealed = scope ? scope.revealed : own;
  const setRevealed = scope ? scope.setRevealed : setOwn;
  const [failed, setFailed] = useState<"gone" | "unplayable" | null>(null);
  const veil = useRef<HTMLButtonElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const veiled = spoilers && !revealed;
  const waiting = gated && !revealed;

  if (failed === "gone") {
    const gone = <ShotUnavailable lang={lang} clip />;
    // The row starts closed and tells the page so, whatever the veil said.
    return spoilers ? (
      <ShotCover sensitive={false} spoilers clip lang={lang}>
        {gone}
      </ShotCover>
    ) : (
      gone
    );
  }

  return (
    <div
      className="relative aspect-video w-full overflow-hidden bg-page"
      data-clip-player
    >
      {veiled ? (
        <button
          ref={veil}
          type="button"
          data-ui
          data-spoilers
          onClick={() => setRevealed(true)}
          aria-label={tri(
            lang,
            "Revelar clip com spoiler",
            "Reveal spoiler clip",
            "Revelar clip con spoiler",
          )}
          // The ring is drawn inside: the frame clips anything outside it.
          className="group absolute inset-0 block size-full cursor-pointer overflow-hidden p-0 focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand-bright"
        >
          {poster && (
            <Image
              src={poster}
              alt={alt}
              fill
              sizes="(max-width: 880px) 100vw, (max-width: 1100px) 880px, 1020px"
              priority
              unoptimized
              className={cn("object-contain", veiledPictureClass)}
            />
          )}
          <SpoilerVeil
            lang={lang}
            title={tri(
              lang,
              "Este clip contém spoilers",
              "This clip contains spoilers",
              "Este clip contiene spoilers",
            )}
          />
        </button>
      ) : waiting ? null : failed === "unplayable" ? (
        <div className="absolute inset-0 grid place-content-center justify-items-center gap-2 p-6 text-center text-12 text-muted">
          <p className="m-0 max-w-80">
            {tri(
              lang,
              "Este navegador não consegue tocar este clip. Tente em outro navegador ou atualize este.",
              "This browser cannot play this clip. Try another browser, or update this one.",
              "Este navegador no puede reproducir este clip. Prueba otro navegador o actualiza este.",
            )}
          </p>
        </div>
      ) : (
        <video
          ref={player}
          className="absolute inset-0 size-full object-contain"
          src={url}
          poster={poster ?? undefined}
          width={width || undefined}
          height={height || undefined}
          controls
          playsInline
          preload="metadata"
          aria-label={alt}
          onError={(event) => {
            // A browser without the clip's codec answers like a missing
            // file; asking it which it is keeps "no longer available" for
            // a clip that really is gone.
            const known = container ? PLAYABLE[container] : null;
            setFailed(
              known && event.currentTarget.canPlayType(known) === ""
                ? "unplayable"
                : "gone",
            );
          }}
        />
      )}
      {spoilers && revealed && (
        <button
          type="button"
          data-ui
          onClick={() => {
            player.current?.pause();
            setRevealed(false);
            // The button goes with the cover; the keyboard returns to the
            // veil once it is back, rather than to the top of the page.
            requestAnimationFrame(() => veil.current?.focus());
          }}
          className="absolute top-2 left-2 z-2 inline-flex min-h-8 items-center gap-1.5 rounded-8 border border-(--image-control-strong) bg-(--image-control) px-2.5 text-11 font-semibold text-(--image-foreground) transition-colors duration-(--motion-quick) hover:border-brand-bright hover:text-brand-bright focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10"
        >
          <Eye size={13} aria-hidden />
          {tri(lang, "Ocultar spoilers", "Hide spoilers", "Ocultar spoilers")}
        </button>
      )}
    </div>
  );
}
