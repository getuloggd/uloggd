import Image from "next/image";
import Link from "next/link";
import {
  CardFacts,
  CardVisibilityFact,
  cardFactTimeClass,
  cardLineGapClass,
  cardNoteClass,
  cardPictureSpaceClass,
  cardTitleLinkClass,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import { ClipDuration } from "@/components/shared/clip-marks";
import { RelativeTime } from "@/components/shared/relative-time";
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { SafeImage } from "@/features/media/components/safe-image";
import { getMediaUrl } from "@/features/media/media-url";
import { visibilityLabel } from "@/features/privacy/visibility";
import { ClipHoverPreview } from "@/features/screenshots/components/clip-preview";
import {
  shotNoteFlowClass,
  shotThumbnail,
} from "@/features/screenshots/screenshot-classes";
import { tri, uiText } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import type { BlockViewProps } from "../block-types";
import { ALIGNED_ROW, UNALIGNED } from "../layout-grid";
import { BlockTitle, titleOr } from "./block-parts";

/**
 * The gallery block's two shapes, a grid or a strip that slides sideways,
 * and a tile in each: the block and its placeholder (`BlockSkeleton`) both
 * draw them.
 */
export function galleryBlockListClass(strip: boolean) {
  return cn(
    strip
      ? "flex snap-x snap-mandatory gap-3 overflow-x-auto [scrollbar-width:none]"
      : "grid grid-cols-2 gap-3 @xl/block:grid-cols-[repeat(var(--block-fill,auto-fill),minmax(12rem,var(--block-track,1fr)))]",
    ALIGNED_ROW,
    UNALIGNED,
  );
}

export function galleryBlockTileClass(strip: boolean) {
  return cn(
    "flex min-w-0 flex-col",
    cardLineGapClass,
    strip && "w-60 flex-none snap-start",
  );
}

/**
 * The latest of the gallery, shots and clips together, as a grid or a strip
 * that slides sideways. A clip is its poster with the play mark and its
 * length, plays silently under the pointer as the gallery's tiles do
 * (`ClipHoverPreview`), and with its sound on its own page: a profile never
 * starts a video by itself. A spoiler (or an item marked sensitive) stays
 * veiled on the profile, and never previews; its own page is where it is
 * revealed.
 *
 * Under each picture, the caption the Galeria's tiles wear
 * (`card-caption.tsx`): the game, who sees it (when the reader is the
 * owner, the one reader the answer tells), when, the like and the comment
 * buttons, then its words, their Markdown read (caption) as on its page.
 * No byline: every item is the profile's own. Drawn by the server and by
 * the Studio's canvas in the browser, so the words come through the lazy
 * `RichText`, and the picture's `alt` is the words the API read for it.
 */
export function ScreenshotsBlock({
  block,
  data,
  bundle,
  lang,
}: BlockViewProps<"screenshots">) {
  const t = uiText(lang);
  const strip = block.config.variant === "strip";
  return (
    <section className="min-w-0">
      <BlockTitle
        title={titleOr(block.config.title, t.gallery)}
        action={
          <Link
            className="profile-lists-all"
            href={`/${lang}/gallery/${bundle.profile.username}`}
          >
            {tri(lang, "Ver tudo", "View all", "Ver todo")}
          </Link>
        }
      />
      <ul className={cn("min-w-0", galleryBlockListClass(strip))}>
        {data.map((shot) => {
          const game = shot.game_name ?? slugTitle(shot.game_slug);
          // "safe" leaves spoilers out of the read, and "all" veils them; a
          // sensitive one is veiled either way, never shown in the clear.
          const veiled = shot.contains_spoilers || shot.sensitive;
          // A clip's picture is its poster. A replica on the build before
          // clips answers without a kind: a shot, as everything was then.
          const clip = shot.kind === "clip";
          const picture = shotThumbnail(shot.image_url, shot.thumbnail_url);
          const href = `/${lang}/${clip ? "clip" : "shot"}/${shot.public_id}`;
          return (
            <li key={shot.id} className={galleryBlockTileClass(strip)}>
              <Link
                prefetch={false}
                href={href}
                data-ui
                aria-label={
                  clip
                    ? tri(
                        lang,
                        `Abrir clip de ${game}`,
                        `Open clip from ${game}`,
                        `Abrir clip de ${game}`,
                      )
                    : tri(
                        lang,
                        `Abrir shot de ${game}`,
                        `Open shot from ${game}`,
                        `Abrir shot de ${game}`,
                      )
                }
                className={cn(
                  "group relative block aspect-video overflow-hidden rounded-10 border border-line bg-raised focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
                  cardPictureSpaceClass,
                )}
              >
                <SafeImage
                  // The small WebP when it has one; the whole picture is its
                  // page's, and the fallback here.
                  src={picture.src ?? ""}
                  fallbackSrc={picture.fallback}
                  // A spoiler's description is the spoiler: it stays on its
                  // own page, behind its cover. Otherwise its words, never
                  // its Markdown (an answer without them gives the game).
                  alt={
                    shot.contains_spoilers
                      ? game
                      : shot.description_text || game
                  }
                  fill
                  sizes="(max-width: 620px) 50vw, 280px"
                  unoptimized
                  className={cn(
                    "object-cover transition-transform duration-(--motion-quick) motion-reduce:transition-none",
                    veiled ? veiledPictureClass : "group-hover:scale-[1.02]",
                  )}
                />
                {veiled && (
                  <SpoilerVeil lang={lang} sensitive={shot.sensitive} />
                )}
                {clip && (
                  <>
                    {!veiled && (
                      <ClipHoverPreview src={getMediaUrl(shot.video_url)} />
                    )}
                    <ClipDuration ms={shot.duration_ms} lang={lang} />
                  </>
                )}
              </Link>
              <Link
                prefetch={false}
                href={`/${lang}/game/${shot.game_slug}`}
                data-ui
                className={cardTitleLinkClass}
              >
                {game}
              </Link>
              {/* The like and the comment at the end of the facts, as under
                  the Galeria's tiles: liked from the profile, and a press
                  from the conversation. */}
              <CardFacts
                line
                reactions={
                  <Reactions
                    like={{
                      on: "screenshot",
                      id: shot.id,
                      count: shot.like_count,
                      liked: shot.liked_by_viewer,
                      canLike: Boolean(bundle.viewerId),
                    }}
                    comments={{ href, count: shot.comment_count }}
                    subject={{ kind: clip ? "clip" : "shot", name: game }}
                    lang={lang}
                  />
                }
              >
                {shot.visibility && (
                  <CardVisibilityFact
                    visibility={shot.visibility}
                    label={visibilityLabel(shot.visibility, lang)}
                    line
                  />
                )}
                <RelativeTime
                  value={shot.created_at}
                  lang={lang}
                  className={cardFactTimeClass}
                />
              </CardFacts>
              {/* A spoiler's words are the spoiler: they stay on its page. */}
              {!shot.contains_spoilers && shot.description?.trim() && (
                <RichText
                  text={shot.description}
                  dialect="caption"
                  lang={lang}
                  className={cn(cardNoteClass, shotNoteFlowClass)}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const ASPECT = {
  "16/9": "aspect-video",
  "4/3": "aspect-4/3",
  "1/1": "aspect-square",
  "21/9": "aspect-21/9",
} as const;

/**
 * One of the owner's images, featured: a layout media, a shot (linking to
 * its page) or a game's cover (linking to the game). The loader only hands
 * over a source that resolved to a picture.
 */
export function ImageBlock({ block, data, lang }: BlockViewProps<"image">) {
  const { aspect, fit, caption } = block.config;
  // The picture is the block's own edge, so it takes the corners the owner
  // chose for the block (`--block-radius`, set by the frame), 12px if none.
  const frame = cn(
    "relative block overflow-hidden rounded-[var(--block-radius,var(--radius-12))] bg-raised",
    aspect !== "auto" && ASPECT[aspect],
  );
  const picture = (
    <>
      {aspect === "auto" ? (
        // A picture of any shape at its own proportions: the width is the
        // block's and the height follows, set here because the base style
        // would otherwise keep the file's own size. A cover's size is not
        // known; 3:4 is the catalogue's shape.
        <Image
          src={data.url}
          alt={data.alt}
          width={data.width || (data.source.kind === "cover" ? 600 : 1600)}
          height={data.height || (data.source.kind === "cover" ? 800 : 900)}
          sizes="(max-width: 620px) 100vw, 60vw"
          unoptimized
          className={cn(
            "block h-auto w-full",
            data.veiled && veiledPictureClass,
          )}
        />
      ) : (
        <Image
          src={data.url}
          alt={data.alt}
          fill
          sizes="(max-width: 620px) 100vw, 60vw"
          unoptimized
          className={cn(
            fit === "cover" ? "object-cover" : "object-contain",
            data.veiled && veiledPictureClass,
          )}
        />
      )}
      {data.veiled && <SpoilerVeil lang={lang} sensitive={data.sensitive} />}
    </>
  );
  return (
    <figure className="flex min-w-0 flex-col gap-2">
      {data.href ? (
        <Link
          prefetch={false}
          href={`/${lang}${data.href}`}
          data-ui
          className={cn(
            frame,
            "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
          )}
        >
          {picture}
        </Link>
      ) : (
        <span className={frame}>{picture}</span>
      )}
      {caption.trim() && (
        <figcaption className="text-11 leading-normal text-muted">
          {caption}
        </figcaption>
      )}
    </figure>
  );
}
