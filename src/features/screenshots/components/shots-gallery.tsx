"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Clapperboard,
  Heart,
  ImageOff,
  ImagePlus,
  Images,
  Layers3,
  LoaderCircle,
  MessageCircle,
  Trash2,
  VideoOff,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { useApi } from "@/shared/hooks/use-api";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { Pagination } from "@/components/shared/pagination";
import { ShallowLink, shallowNavigate } from "@/components/shared/shallow-link";
import { LoadError } from "@/components/ui/load-error";
import { buttonClass } from "@/components/ui/button";
import { RelativeTime } from "@/components/shared/relative-time";
import { EmptyState } from "@/components/shared/empty-state";
import { primaryActionClass } from "@/components/shared/page-sections";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { VISIBILITY_MARKS } from "@/components/shared/visibility-select";
import {
  MediaLightbox,
  type LightboxItem,
} from "@/features/media/components/media-lightbox";
import { SafeImage } from "@/features/media/components/safe-image";
import { getMediaUrl } from "@/features/media/media-url";
import { visibilityLabel } from "@/features/privacy/visibility";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { ShotsWorkspaceControls } from "./shots-workspace-controls";
import {
  ClipDuration,
  ClipPlayMark,
  clipDurationText,
} from "@/components/shared/clip-marks";
import { ClipPreview, useClipPreviews } from "./clip-preview";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ShotsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import type {
  ScreenshotGalleryAnswer,
  ScreenshotPreview,
} from "@/features/screenshots/screenshot-types";
import {
  shotFrameClass,
  shotGameOption,
  shotGridClass,
  shotThumbnail,
  shotTileClass,
} from "@/features/screenshots/screenshot-classes";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import type { Game } from "@/integrations/igdb/igdb";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/** Matches the page size the route answers with. */
const PAGE_SIZE = 48;

/** The ring every link on a tile draws for the keyboard. */
const ringClass =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/** The Galeria's two tabs, as the address names them (`?kind=clips`). */
type GalleryKind = "shots" | "clips";
type SpoilerScope = "all" | "safe" | "spoilers";
type Sort = "new" | "old";

/** "Shot de Celeste" or "Clip de Celeste": what an item is, by its game. */
function itemOf(clip: boolean, name: string, lang: UiLang) {
  return clip
    ? tri(lang, `Clip de ${name}`, `Clip from ${name}`, `Clip de ${name}`)
    : tri(lang, `Shot de ${name}`, `Shot from ${name}`, `Shot de ${name}`);
}

/**
 * Taking one item down from the grid.
 *
 * Two presses, like everywhere else a post is removed: the first arms it and
 * says so, and it disarms itself after four seconds, so a misplaced click on a
 * grid of pictures cannot delete one. Over the picture, in the picture's own
 * black and white (the staff control's corner), in every theme. A clip goes
 * the same way as a shot: one row, one route.
 */
function DeleteShot({
  id,
  clip,
  lang,
  onGone,
}: {
  id: string;
  clip: boolean;
  lang: UiLang;
  onGone: () => void;
}) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  return (
    <>
      <button
        type="button"
        data-ui
        className={cn(
          // `screenshot-gallery-delete` stays as the specs' hook.
          "screenshot-gallery-delete absolute top-2 right-2 z-3 inline-flex min-h-7 items-center gap-1.5 rounded-8 border border-white/22 bg-black/65 px-2 text-10 font-[620] text-white/86 backdrop-blur-[6px] pointer-coarse:min-h-10",
          "opacity-0 transition-[opacity,background-color,border-color] duration-(--motion-quick) group-hover/shot:opacity-100 focus-visible:opacity-100 data-armed:opacity-100 [@media(hover:none)]:opacity-100",
          "hover:border-danger hover:bg-black/80 hover:text-white data-armed:border-danger data-armed:bg-black/80 data-armed:text-white",
          "disabled:cursor-progress",
          ringClass,
        )}
        data-context-action="delete"
        data-armed={armed || undefined}
        disabled={pending}
        aria-label={
          clip
            ? tri(lang, "Remover clip", "Remove clip", "Quitar clip")
            : tri(lang, "Remover shot", "Remove shot", "Quitar shot")
        }
        onClick={async () => {
          if (pending) return;
          if (!armed) {
            setArmed(true);
            window.setTimeout(() => setArmed(false), 4000);
            return;
          }
          setPending(true);
          setFailed(false);
          try {
            const answer = await viewerFetch(
              `/api/screenshots?id=${encodeURIComponent(id)}`,
              { method: "DELETE" },
            );
            if (!answer.ok) throw new Error("delete failed");
            // An item of the gallery is worth XP, so taking one down moves
            // the meter, as it does from the item's own page.
            requestXpRefresh(false);
            onGone();
          } catch {
            setFailed(true);
          } finally {
            setPending(false);
            setArmed(false);
          }
        }}
      >
        {pending ? (
          <LoaderCircle className="spin" size={13} aria-hidden />
        ) : (
          <Trash2 size={13} aria-hidden />
        )}
        {armed && tri(lang, "Remover mesmo?", "Really remove?", "¿Quitar?")}
      </button>
      {failed && (
        <p role="alert" className="m-0 text-10 leading-[1.45] text-danger">
          {clip
            ? tri(
                lang,
                "Não foi possível remover o clip. Tente novamente.",
                "Could not remove the clip. Try again.",
                "No se pudo quitar el clip. Intenta de nuevo.",
              )
            : tri(
                lang,
                "Não foi possível remover o shot. Tente novamente.",
                "Could not remove the shot. Try again.",
                "No se pudo quitar el shot. Intenta de nuevo.",
              )}
        </p>
      )}
    </>
  );
}

/**
 * Who an item is shown to, on the owner's own tiles, when it is not
 * everybody: a public item is what a gallery is, and a mark on every tile
 * would say nothing. Over the picture, in its black and white, in the corner
 * a clip's length leaves free.
 */
function VisibilityMark({
  shot,
  lang,
}: {
  shot: ScreenshotPreview;
  lang: UiLang;
}) {
  if (!shot.visibility || shot.visibility === "PUBLIC") return null;
  const Mark = VISIBILITY_MARKS[shot.visibility];
  return (
    <span className="absolute bottom-2 left-2 z-2 inline-flex max-w-[calc(100%-64px)] items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-10 font-semibold text-white backdrop-blur-[6px]">
      <Mark size={11} aria-hidden className="flex-none" />
      <span className="truncate">{visibilityLabel(shot.visibility, lang)}</span>
    </span>
  );
}

/**
 * What a tile shows in its picture's place when the file is gone: the row
 * has no picture at all, or neither the small WebP nor the whole picture
 * could be loaded (for a clip, its poster). `frame` places it: the tile's
 * own frame, or the whole of the link's.
 */
function ShotGone({
  lang,
  frame,
  clip,
}: {
  lang: UiLang;
  frame: string;
  clip: boolean;
}) {
  const Icon = clip ? VideoOff : ImageOff;
  return (
    <span
      className={cn(
        frame,
        "grid place-content-center justify-items-center gap-1.5 p-2 text-center text-11 font-semibold text-muted",
      )}
    >
      <Icon size={16} aria-hidden />
      {clip
        ? tri(
            lang,
            "Clip indisponível",
            "Clip unavailable",
            "Clip no disponible",
          )
        : tri(
            lang,
            "Imagem indisponível",
            "Image unavailable",
            "Imagen no disponible",
          )}
    </span>
  );
}

/**
 * One item of the grid: the picture (a clip's poster), what it is of, then
 * when and how it was received.
 *
 * The picture opens the viewer, where the grid's items are stepped through
 * in its order; the item's own page, with its words and its conversation,
 * is a press away from there and from the counts under the tile. A covered
 * item (a spoiler, or sensitive) is veiled, and its first press reveals it
 * where it is, as in the feed; only then does it open, and only then does a
 * clip preview. A spoiler's description stays on its page in any case:
 * under the tile, or as its alt text, it was the spoiler the veil hides.
 *
 * A clip shows its poster with the play mark and its length, and plays
 * silently while the pointer (or the keyboard) is on it, on a computer and
 * for a reader who has not asked for less motion (`ClipPreview`).
 */
function GalleryTile({
  shot,
  name,
  lang,
  removal,
  like,
  comments,
  revealed,
  gone,
  previews,
  paused,
  onOpen,
  onReveal,
  onGone,
}: {
  shot: ScreenshotPreview;
  name: string;
  lang: UiLang;
  /** The owner's removal, or staff's, over the picture's corner. */
  removal: ReactNode;
  like: { like_count: number; liked_by_viewer: boolean } | undefined;
  comments: number;
  revealed: boolean;
  gone: boolean;
  /** Whether this reader gets previews at all (`useClipPreviews`). */
  previews: boolean;
  /** The viewer is open: no preview runs behind it. */
  paused: boolean;
  onOpen: () => void;
  onReveal: () => void;
  onGone: () => void;
}) {
  const [pointed, setPointed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const clip = isClip(shot);
  const href = screenshotPath(lang, shot);
  const picture = shotThumbnail(shot.image_url, shot.thumbnail_url);
  const covered = shot.contains_spoilers || shot.sensitive;
  const veiled = covered && !revealed;
  const videoUrl = clip ? getMediaUrl(shot.video_url) : null;
  const duration = clip ? clipDurationText(shot.duration_ms) : "";
  const length = duration
    ? tri(
        lang,
        `, duração ${duration}`,
        `, duration ${duration}`,
        `, duración ${duration}`,
      )
    : "";
  const visibility =
    shot.visibility && shot.visibility !== "PUBLIC"
      ? ` (${visibilityLabel(shot.visibility, lang)})`
      : "";

  const gameLink = (
    <Link
      prefetch={false}
      className={cn(
        "screenshot-gallery-game min-w-0 truncate rounded-4 text-12 font-[620] text-fg transition-colors duration-(--motion-quick) hover:text-brand-bright",
        ringClass,
      )}
      data-context-link
      data-ui
      href={`/${lang}/game/${shot.game_slug}`}
    >
      {name}
    </Link>
  );
  // A spoiler's description is the spoiler: it stays on the item's page,
  // behind its cover.
  const description = !shot.contains_spoilers && shot.description && (
    <p className="m-0 line-clamp-2 text-10 leading-[1.45] text-muted">
      {shot.description}
    </p>
  );
  // A row whose picture cannot be resolved, or whose files could not be
  // loaded, is shown as unavailable rather than skipped: dropping it makes
  // the counts above disagree with the grid, which reads as the page being
  // broken instead of the file being gone. Its page still has the author,
  // the words and the thread, so the frame leads there.
  const frame =
    !picture.src || gone ? (
      <Link
        prefetch={false}
        href={href}
        className={cn(shotFrameClass, ringClass)}
        data-context-link
        data-ui
        aria-label={`${tri(
          lang,
          `Abrir ${clip ? "clip" : "shot"} de ${name}`,
          `Open ${clip ? "clip" : "shot"} from ${name}`,
          `Abrir ${clip ? "clip" : "shot"} de ${name}`,
        )}${visibility}`}
      >
        <ShotGone lang={lang} frame="absolute inset-0" clip={clip} />
        <VisibilityMark shot={shot} lang={lang} />
      </Link>
    ) : (
      <button
        type="button"
        data-ui
        // The context menu's "Ver" runs this button, as on the item's page.
        data-context-action="image"
        aria-haspopup={veiled ? undefined : "dialog"}
        className={cn(
          shotFrameClass,
          "w-full cursor-pointer p-0 text-left",
          !veiled && (clip ? "cursor-pointer" : "cursor-zoom-in"),
          ringClass,
        )}
        // The clip's length too: the label replaces what the button holds,
        // so the pill's "Duração 0:42" was never read out.
        aria-label={`${
          veiled
            ? shot.sensitive
              ? clip
                ? tri(
                    lang,
                    "Revelar clip sensível",
                    "Reveal sensitive clip",
                    "Revelar clip sensible",
                  )
                : tri(
                    lang,
                    "Revelar shot sensível",
                    "Reveal sensitive shot",
                    "Revelar shot sensible",
                  )
              : clip
                ? tri(
                    lang,
                    "Revelar clip com spoiler",
                    "Reveal spoiler clip",
                    "Revelar clip con spoiler",
                  )
                : tri(
                    lang,
                    "Revelar shot com spoiler",
                    "Reveal spoiler shot",
                    "Revelar shot con spoiler",
                  )
            : clip
              ? tri(
                  lang,
                  `Assistir ao clip de ${name}`,
                  `Watch clip from ${name}`,
                  `Ver el clip de ${name}`,
                )
              : tri(
                  lang,
                  `Ver shot de ${name} em tela cheia`,
                  `View shot from ${name} full screen`,
                  `Ver shot de ${name} a pantalla completa`,
                )
        }${length}${visibility}`}
        onClick={() => (veiled ? onReveal() : onOpen())}
        // A preview follows a mouse or a pen, and the keyboard's focus; a
        // finger's touch is a press, never a hover.
        onPointerEnter={(event) => {
          if (event.pointerType !== "touch") setPointed(true);
        }}
        onPointerLeave={() => setPointed(false)}
        onFocus={(event) => {
          if (event.currentTarget.matches(":focus-visible")) setPointed(true);
        }}
        onBlur={() => setPointed(false)}
      >
        <SafeImage
          src={picture.src}
          fallbackSrc={picture.fallback}
          onUnavailable={onGone}
          // Neutral when the picture is veiled: the description of a spoiler
          // is the spoiler.
          alt={(!covered && shot.description) || name}
          fill
          sizes="(max-width: 767px) 50vw, (max-width: 1279px) 33vw, 25vw"
          unoptimized
          // The context menu's "Ver imagem" opens the whole picture, not the
          // tile's small one.
          data-context-src={getMediaUrl(shot.image_url) || undefined}
          className={cn(
            "object-cover transition-transform duration-(--motion-enter) ease-(--ease-out) motion-reduce:transition-none",
            veiled ? veiledPictureClass : "group-hover/shot:scale-[1.025]",
          )}
        />
        {clip && videoUrl && previews && !veiled && (
          <ClipPreview
            src={videoUrl}
            active={pointed && !paused}
            onPlayingChange={setPlaying}
          />
        )}
        {veiled ? (
          <SpoilerVeil lang={lang} sensitive={shot.sensitive} compact />
        ) : (
          clip && (
            <ClipPlayMark
              // Out of the way while the clip is playing under it.
              className={cn(
                "transition-opacity duration-(--motion-quick)",
                playing && "opacity-0",
              )}
            />
          )
        )}
        {clip && <ClipDuration ms={shot.duration_ms} lang={lang} />}
        <VisibilityMark shot={shot} lang={lang} />
      </button>
    );

  return (
    <div
      className={cn("screenshot-gallery-slot group/shot", shotTileClass)}
      data-kind={clip ? "clip" : "shot"}
      data-context-kind="screenshot"
      // The item's page, for the context menu's "Abrir" and "Copiar link":
      // the picture is the viewer's button, not a link.
      data-context-href={href}
      data-context-title={name}
      data-spoilers={shot.contains_spoilers || undefined}
      // The site's context menu offers "Ver imagem" on a picture, except one
      // marked like this; a sensitive item was offered in the clear.
      data-sensitive={shot.sensitive || undefined}
    >
      {/* The removal control stays beside the picture. */}
      {removal}
      {frame}
      {gameLink}
      {description}
      {/* Quiet, and always present even at zero: a count that appears only
          once somebody has replied reads as the feature not existing rather
          than as nobody having replied yet. */}
      <div className="screenshot-gallery-meta mt-auto flex min-w-0 items-center gap-2.5 pt-0.5 text-10 font-semibold text-muted">
        <RelativeTime
          value={shot.created_at}
          lang={lang}
          className="mr-auto min-w-0 truncate font-medium"
        />
        <Link
          prefetch={false}
          href={href}
          data-ui
          data-mine={like?.liked_by_viewer || undefined}
          className={cn(
            "inline-flex flex-none items-center gap-1 rounded-4 transition-colors duration-(--motion-quick) hover:text-brand-bright data-mine:text-liked",
            ringClass,
          )}
          aria-label={tri(
            lang,
            `Ver ${like?.like_count ?? 0} curtidas`,
            `View ${like?.like_count ?? 0} likes`,
            `Ver ${like?.like_count ?? 0} me gusta`,
          )}
        >
          <Heart
            size={11}
            aria-hidden
            fill={like?.liked_by_viewer ? "currentColor" : "none"}
          />
          {Number(like?.like_count ?? 0).toLocaleString(lang)}
        </Link>
        <Link
          prefetch={false}
          href={`${href}#content-comments-title`}
          data-ui
          className={cn(
            "inline-flex flex-none items-center gap-1 rounded-4 transition-colors duration-(--motion-quick) hover:text-brand-bright",
            ringClass,
          )}
          aria-label={tri(
            lang,
            `Ver ${comments} comentários`,
            `View ${comments} comments`,
            `Ver ${comments} comentarios`,
          )}
        >
          <MessageCircle size={11} aria-hidden />
          {comments.toLocaleString(lang)}
        </Link>
      </div>
    </div>
  );
}

/**
 * Somebody's Galeria, read by the browser: the Shots and Clips tabs, the
 * filters, the grid and the viewer.
 *
 * The page used to read the gallery on the server, then hydrate every game in
 * it from IGDB, and only then answer: the route's skeleton sat there for both,
 * and every filter was a round trip for a page that is otherwise identical. The
 * hero above this is known from the profile alone and goes out first.
 *
 * The tab and the filters stay in the URL (`?kind=clips`, `q`, `game`,
 * `spoilers`, `sort`, `page`), because a filtered gallery is worth sharing and
 * worth landing on. `games=1` brings the catalogue entries with the rows, so
 * one read draws the grid rather than two that cannot overlap. A replica on
 * the build before clips answers without the kind, its counts or any clip:
 * a tab then shows no number, its items read as shots, and the Clips tab
 * keeps none of them.
 *
 * Each tile draws the item's small WebP (the whole picture when it has none,
 * or when the small one fails to load, and the unavailable state when
 * neither does); the viewer draws the whole picture, or plays the clip.
 */
export function ShotsGallery({
  username,
  lang,
  base,
  isOwner,
}: {
  username: string;
  lang: UiLang;
  /** Where the filters point, which is this page. */
  base: string;
  isOwner: boolean;
}) {
  const t = uiText(lang);
  const params = useSearchParams();
  const previews = useClipPreviews();
  // The item open in the viewer, by id, so a reload of the page under it
  // (a removal elsewhere) does not move the viewer to another item.
  const [open, setOpen] = useState<string | null>(null);
  // What the reader has revealed, and which files would not load. Both by
  // id, and both forgotten on a reload of the page: nothing is remembered.
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());

  const kind: GalleryKind = params.get("kind") === "clips" ? "clips" : "shots";
  const clips = kind === "clips";
  const query = (params.get("q") ?? "").trim().slice(0, 60);
  const spoilers: SpoilerScope =
    params.get("spoilers") === "safe" || params.get("spoilers") === "spoilers"
      ? (params.get("spoilers") as SpoilerScope)
      : "all";
  const sort: Sort = params.get("sort") === "old" ? "old" : "new";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const gameFilter = params.get("game")?.trim().slice(0, 100) ?? "";

  const filters = new URLSearchParams({
    kind,
    q: query,
    spoilers,
    sort,
    page: String(page),
    game: gameFilter,
    games: "1",
  });
  const gallery = useApi<ScreenshotGalleryAnswer & { catalog: Game[] }>(
    `/profiles/${encodeURIComponent(username)}/screenshots?${filters}`,
    { keepPrevious: true },
  );

  // A replica on the build before clips answers without the per-kind counts
  // and ignores `kind`, so its page holds every item, and the Clips tab
  // filled with all of them: each tab keeps only its own kind (a missing
  // kind is a shot). Its `matching` counts every item, so it is said only
  // when nothing was left out; otherwise the heading names the tab without
  // a number, and the pager offers no pages it cannot vouch for.
  const unsorted =
    typeof gallery.payload?.shot_count !== "number" &&
    typeof gallery.payload?.clip_count !== "number";
  const answered = gallery.payload?.data ?? [];
  const list = unsorted
    ? answered.filter((shot) => isClip(shot) === clips)
    : answered;
  const known =
    !unsorted || list.length === answered.length
      ? (gallery.payload?.matching ?? 0)
      : null;
  const matching = known ?? list.length;
  const gamesById = new Map(
    (gallery.payload?.catalog ?? []).map((game) => [game.id, game]),
  );
  const likesById = new Map(
    (gallery.payload?.likes ?? []).map((row) => [row.content_id, row]),
  );
  const commentsById = new Map(
    (gallery.payload?.comments ?? []).map((row) => [
      row.content_id,
      Number(row.comment_count),
    ]),
  );
  const nameOf = (shot: ScreenshotPreview) =>
    gamesById.get(shot.igdb_id)?.name ?? slugTitle(shot.game_slug);
  const filtered = Boolean(query || spoilers !== "all" || gameFilter);
  const pageCount = Math.max(1, Math.ceil(matching / PAGE_SIZE));

  /** Keeps the other filters when one of them changes. */
  const withParams = (next: Record<string, string | undefined>) => {
    const carried = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      kind: clips ? "clips" : undefined,
      q: query,
      spoilers,
      sort,
      game: gameFilter,
      page: page > 1 ? String(page) : undefined,
      ...next,
    };
    for (const [key, value] of Object.entries(merged))
      if (value && value !== "all" && value !== "new") carried.set(key, value);
    const search = carried.toString();
    return search ? `${base}?${search}` : base;
  };

  // The tabs' numbers are the gallery's, whatever the filters: how many
  // shots and how many clips there are to see. An older replica sends
  // neither, and the tab goes without a number rather than saying 0.
  const counts = {
    shots: gallery.payload?.shot_count,
    clips: gallery.payload?.clip_count,
  };
  const tabs = [
    {
      value: "shots" as const,
      label: t.shots,
      icon: <Images size={14} aria-hidden />,
    },
    {
      value: "clips" as const,
      label: t.clips,
      icon: <Clapperboard size={14} aria-hidden />,
    },
  ];
  const other = clips ? counts.shots : counts.clips;

  // The viewer walks what the grid shows, in its order: every item with a
  // picture that loads, and of the covered ones only those the reader has
  // revealed, so stepping never lands on a picture nobody asked to see.
  const viewable = list.filter(
    (shot) =>
      shotThumbnail(shot.image_url, shot.thumbnail_url).src &&
      !gone.has(shot.id) &&
      (!(shot.contains_spoilers || shot.sensitive) || revealed.has(shot.id)),
  );
  const items: LightboxItem[] = viewable.map((shot) => {
    const clip = isClip(shot);
    const name = nameOf(shot);
    return {
      id: shot.id,
      // The whole picture, or the clip's poster.
      url: getMediaUrl(shot.image_url),
      alt: (!shot.contains_spoilers && shot.description) || name,
      videoUrl: clip ? getMediaUrl(shot.video_url) || undefined : undefined,
      durationMs: clip ? shot.duration_ms : undefined,
      audio:
        clip && shot.audio_codec !== undefined
          ? shot.audio_codec !== null
          : undefined,
      width: shot.width,
      height: shot.height,
      href: screenshotPath(lang, shot),
      hrefLabel: clip
        ? tri(
            lang,
            "Abrir a página do clip",
            "Open the clip's page",
            "Abrir la página del clip",
          )
        : tri(
            lang,
            "Abrir a página do shot",
            "Open the shot's page",
            "Abrir la página del shot",
          ),
    };
  });
  const activeIndex = open ? items.findIndex((item) => item.id === open) : -1;
  const activeShot = activeIndex >= 0 ? viewable[activeIndex] : null;

  // The same drawing the route's skeleton used, tabs and heading included, so
  // the hero arriving does not swap one placeholder for another.
  if (gallery.loading && !gallery.payload) return <ShotsBodySkeleton />;
  // Failed is not empty: this used to fall through to "nothing here yet".
  if (gallery.error && !gallery.payload)
    return (
      <LoadError
        lang={lang}
        onRetry={gallery.reload}
        what={tri(lang, "a galeria", "the gallery", "la galería")}
      />
    );

  const empty = filtered
    ? {
        title: tri(
          lang,
          "Nada com esse filtro",
          "Nothing with this filter",
          "Nada con este filtro",
        ),
        lead: clips
          ? tri(
              lang,
              "Nenhum clip corresponde a esse filtro.",
              "No clip matches this filter.",
              "Ningún clip coincide con este filtro.",
            )
          : tri(
              lang,
              "Nenhum shot corresponde a esse filtro.",
              "No shot matches this filter.",
              "Ningún shot coincide con este filtro.",
            ),
      }
    : clips
      ? {
          title: tri(
            lang,
            "Nenhum clip ainda",
            "No clips yet",
            "Aún no hay clips",
          ),
          lead: isOwner
            ? tri(
                lang,
                "Você ainda não publicou clips. Escolha o jogo e envie um vídeo de até 60 segundos.",
                "You have not posted any clips yet. Choose the game and upload a video of up to 60 seconds.",
                "Aún no has publicado clips. Elige el juego y sube un vídeo de hasta 60 segundos.",
              )
            : tri(
                lang,
                "Esta pessoa ainda não publicou clips.",
                "This person has not posted any clips yet.",
                "Esta persona aún no ha publicado clips.",
              ),
        }
      : {
          title: tri(
            lang,
            "Nenhum shot ainda",
            "No shots yet",
            "Aún no hay shots",
          ),
          lead: isOwner
            ? tri(
                lang,
                "Você ainda não publicou shots. Escolha o jogo e envie o primeiro.",
                "You have not posted any shots yet. Choose the game and upload the first one.",
                "Aún no has publicado shots. Elige el juego y sube el primero.",
              )
            : tri(
                lang,
                "Esta pessoa ainda não publicou shots.",
                "This person has not posted any shots yet.",
                "Esta persona aún no ha publicado shots.",
              ),
        };
  // One way forward: out of the filter; for the owner, publishing (where the
  // header's "+" goes: pick the game, then the files); for a visitor whose
  // tab is empty while the other is not, the other tab.
  const emptyAction = filtered ? (
    <ShallowLink
      href={withParams({
        q: undefined,
        spoilers: undefined,
        sort: undefined,
        game: undefined,
        page: undefined,
      })}
      data-ui
      className={buttonClass({ tone: "neutral" })}
    >
      {t.clearFilters}
    </ShallowLink>
  ) : isOwner ? (
    <Link
      href={`/${lang}/search?create=screenshot`}
      data-ui
      className={primaryActionClass}
    >
      <ImagePlus size={16} aria-hidden />
      {tri(
        lang,
        "Publicar na galeria",
        "Post to gallery",
        "Publicar en la galería",
      )}
    </Link>
  ) : other ? (
    <ShallowLink
      href={withParams({ kind: clips ? undefined : "clips", page: undefined })}
      data-ui
      className={buttonClass({ tone: "neutral" })}
    >
      {clips ? (
        <Images size={15} aria-hidden />
      ) : (
        <Clapperboard size={15} aria-hidden />
      )}
      {clips
        ? tri(lang, "Ver os shots", "See the shots", "Ver los shots")
        : tri(lang, "Ver os clips", "See the clips", "Ver los clips")}
    </ShallowLink>
  ) : null;

  return (
    <>
      {gallery.error != null && (
        <LoadError
          lang={lang}
          onRetry={gallery.reload}
          what={tri(lang, "a galeria", "the gallery", "la galería")}
        />
      )}
      <nav
        className={tabBarClass({ className: "mb-3.5" })}
        aria-label={tri(
          lang,
          "Shots e clips",
          "Shots and clips",
          "Shots y clips",
        )}
      >
        {tabs.map((tab) => {
          const count = counts[tab.value];
          return (
            <ShallowLink
              key={tab.value}
              href={withParams({
                kind: tab.value === "clips" ? "clips" : undefined,
                page: undefined,
              })}
              aria-current={kind === tab.value ? "page" : undefined}
              className={tabClass()}
              data-ui
            >
              {tab.icon}
              {tab.label}
              {typeof count === "number" && (
                <>
                  {" "}
                  <span className={tabCountClass({ count })}>
                    {count.toLocaleString(lang)}
                  </span>
                </>
              )}
            </ShallowLink>
          );
        })}
      </nav>

      <ShotsWorkspaceControls
        key={query}
        lang={lang}
        state={{ game: gameFilter || "all", spoilers, order: sort, query }}
        games={[
          { value: "all", label: t.all, icon: <Layers3 size={14} /> },
          // Every game in the gallery, by name, with how many of its items
          // the reader can see as the menu's count badge; a game the
          // catalogue no longer knows is named from its slug rather than
          // shown as one.
          ...(gallery.payload?.games ?? []).map((game) => ({
            value: game.game_slug,
            ...shotGameOption(game, lang),
            icon: <Images size={14} />,
          })),
        ]}
      />

      <header
        className="mt-7 mb-3.5 flex items-end justify-between gap-6 max-sm:mt-5.5"
        data-pagination-start
      >
        <h2 className="m-0 text-17 font-[630] tracking-[-0.03em] text-fg sm:text-19">
          {known === null
            ? clips
              ? t.clips
              : t.shots
            : clips
              ? tri(
                  lang,
                  `${matching} ${matching === 1 ? "clip encontrado" : "clips encontrados"}`,
                  `${matching} ${matching === 1 ? "clip found" : "clips found"}`,
                  `${matching} ${matching === 1 ? "clip encontrado" : "clips encontrados"}`,
                )
              : tri(
                  lang,
                  `${matching} ${matching === 1 ? "shot encontrado" : "shots encontrados"}`,
                  `${matching} ${matching === 1 ? "shot found" : "shots found"}`,
                  `${matching} ${matching === 1 ? "shot encontrado" : "shots encontrados"}`,
                )}
        </h2>
        <p className="m-0 hidden max-w-110 text-right text-10 leading-[1.55] text-muted md:block">
          {clips
            ? tri(
                lang,
                "Cada clip toca em tela cheia; a página dele traz o jogo, a descrição e os comentários.",
                "Each clip plays full screen; its page has the game, the description and the comments.",
                "Cada clip se reproduce a pantalla completa; su página tiene el juego, la descripción y los comentarios.",
              )
            : tri(
                lang,
                "Cada shot abre em tela cheia; a página dele traz o jogo, a descrição e os comentários.",
                "Each shot opens full screen; its page has the game, the description and the comments.",
                "Cada shot se abre a pantalla completa; su página tiene el juego, la descripción y los comentarios.",
              )}
        </p>
      </header>

      {list.length === 0 &&
      (gallery.error || gallery.loading) ? null : list.length === 0 ? (
        <EmptyState
          icon={clips ? Clapperboard : Images}
          title={empty.title}
          lead={empty.lead}
          action={emptyAction}
          role="status"
        />
      ) : (
        <div
          // `screenshot-gallery-grid` and the tile classes below stay as the
          // specs' hooks; the look is the shared classes the skeleton draws.
          className={cn("screenshot-gallery-grid", shotGridClass)}
          // The previous filter's items stay while the new ones load, dimmed,
          // rather than a skeleton flashing in between every click.
          data-stale={gallery.stale || undefined}
        >
          {list.map((shot) => (
            <GalleryTile
              key={shot.id}
              shot={shot}
              name={nameOf(shot)}
              lang={lang}
              removal={
                isOwner ? (
                  <DeleteShot
                    id={shot.id}
                    clip={isClip(shot)}
                    lang={lang}
                    onGone={() => gallery.reload()}
                  />
                ) : (
                  <StaffRemove
                    kind="SCREENSHOT"
                    id={shot.id}
                    lang={lang}
                    onRemoved={() => gallery.reload()}
                    compact
                    overlay="always"
                  />
                )
              }
              like={likesById.get(shot.id)}
              comments={commentsById.get(shot.id) ?? 0}
              revealed={revealed.has(shot.id)}
              gone={gone.has(shot.id)}
              previews={previews}
              paused={open !== null}
              onOpen={() => setOpen(shot.id)}
              onReveal={() => setRevealed((now) => new Set(now).add(shot.id))}
              onGone={() => setGone((now) => new Set(now).add(shot.id))}
            />
          ))}
        </div>
      )}

      <MediaLightbox
        items={items}
        active={activeIndex >= 0 ? activeIndex : null}
        onActiveChange={(index) =>
          setOpen(index === null ? null : (items[index]?.id ?? null))
        }
        lang={lang}
        // What is on screen, by its game: the set is the grid's, and an
        // item's kind is the one thing the picture itself may not say.
        title={
          activeShot
            ? itemOf(isClip(activeShot), nameOf(activeShot), lang)
            : t.gallery
        }
        unoptimized
      />

      {/* The numbered pager the library and the catalogue use. The page is
          in the address, so a page of a filtered gallery can be shared. */}
      <Pagination
        page={Math.min(page, pageCount)}
        totalPages={pageCount}
        lang={lang}
        pending={gallery.stale}
        onGo={(next) =>
          shallowNavigate(
            withParams({ page: next > 1 ? String(next) : undefined }),
          )
        }
      />
    </>
  );
}
