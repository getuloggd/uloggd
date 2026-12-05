"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  Clapperboard,
  EyeOff,
  ImageOff,
  ImagePlus,
  Images,
  LoaderCircle,
  Trash2,
  VideoOff,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { useApi } from "@/shared/hooks/use-api";
import { api } from "@/shared/api/api-client";
import {
  FileBrowserPath,
  FolderActionsMenu,
  FolderCard,
  FolderEmpty,
  FolderGrid,
  MoveToFolderMenu,
  NewFolderButton,
  browserListClass,
  browserRowClass,
  draggableItem,
  useBrowserView,
} from "@/components/shared/file-browser";
import { folderOrderAfterMove } from "@/components/shared/folder-order";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import {
  InfiniteListFooter,
  useInfiniteList,
} from "@/components/shared/infinite-list";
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
import { RichText } from "@/components/shared/rich-text/lazy-rich-text";
import {
  MediaLightbox,
  type LightboxItem,
} from "@/features/media/components/media-lightbox";
import { SafeImage } from "@/features/media/components/safe-image";
import { getMediaUrl } from "@/features/media/media-url";
import { visibilityLabel } from "@/features/privacy/visibility";
import { ShotsWorkspaceControls } from "./shots-workspace-controls";
import { ClipDuration, clipDurationText } from "@/components/shared/clip-marks";
import { ClipHoverPreview } from "./clip-preview";
import { ReportAction } from "@/features/moderation/components/report-action";
import { StaffRemove } from "@/features/moderation/components/staff-remove";
import { ShotsBodySkeleton } from "@/components/shared/workspace-body-skeletons";
import {
  CardCaptionSkeleton,
  CardFacts,
  CardVisibilityFact,
  cardFactTimeClass,
  cardNoteClass,
  cardPictureSpaceClass,
  cardTitleLinkClass,
} from "@/components/shared/card-caption";
import { Reactions } from "@/components/shared/reactions";
import type {
  GalleryFolder,
  GalleryFolders,
  ScreenshotGalleryAnswer,
  ScreenshotPreview,
} from "@/features/screenshots/screenshot-types";
import {
  shotFrameClass,
  shotGameOption,
  shotGridClass,
  shotNoteFlowClass,
  shotThumbnail,
  shotTileClass,
} from "@/features/screenshots/screenshot-classes";
import { isClip, screenshotPath } from "@/features/screenshots/screenshot-kind";
import { useGalleryPublished } from "@/features/screenshots/upload/gallery-published";
import { useDescriptionRenderer } from "@/features/screenshots/use-description-renderer";
import type { Game } from "@/integrations/igdb/igdb";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/** Matches the page size the route answers with. */
const PAGE_SIZE = 48;

type GalleryPage = ScreenshotGalleryAnswer & { catalog: Game[] };
const NO_SHOTS: ScreenshotPreview[] = [];
/**
 * An item of a page after the first, with what that page brought for it:
 * the first page's are read from the answer, and a page the back button
 * restored has no answer left to read them from.
 */
type GalleryItem = ScreenshotPreview & {
  pageGame?: Game;
  pageLike?: GalleryPage["likes"][number];
  pageComments?: number;
};

function itemsOf(answer: GalleryPage): GalleryItem[] {
  const games = new Map(answer.catalog.map((game) => [game.id, game]));
  const likes = new Map(answer.likes.map((row) => [row.content_id, row]));
  const comments = new Map(
    answer.comments.map((row) => [row.content_id, Number(row.comment_count)]),
  );
  return answer.data.map((shot) => ({
    ...shot,
    pageGame: games.get(shot.igdb_id),
    pageLike: likes.get(shot.id),
    pageComments: comments.get(shot.id),
  }));
}

/** Tiles on their way at the end of the grid, in the tiles' own frame. */
function GalleryTilesSkeleton() {
  return (
    <div className={shotGridClass}>
      {Array.from({ length: 4 }, (_, index) => (
        <div className={shotTileClass} key={index}>
          <span
            className={cn(
              "skeleton-block aspect-video w-full rounded-10",
              cardPictureSpaceClass,
            )}
          />
          <CardCaptionSkeleton
            title="w-3/4"
            facts={["w-14"]}
            reactions
            note={["w-[86%]"]}
          />
        </div>
      ))}
    </div>
  );
}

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
      {unavailableText(clip, lang)}
    </span>
  );
}

/** What an item whose file cannot be shown says in its picture's place. */
function unavailableText(clip: boolean, lang: UiLang) {
  return clip
    ? tri(lang, "Clip indisponível", "Clip unavailable", "Clip no disponible")
    : tri(
        lang,
        "Imagem indisponível",
        "Image unavailable",
        "Imagen no disponible",
      );
}

/**
 * One item of the grid: the picture (a clip's poster), then the caption
 * every card about a picture wears (`card-caption.tsx`): the game, who sees
 * it (on the owner's tiles), when and how it was received, then its words.
 *
 * The picture opens the viewer, where the grid's items are stepped through
 * in its order; the item's own page, with its words and its conversation,
 * is a press away from there and from the comment button under the tile,
 * beside its like. A covered
 * item (a spoiler, or sensitive) is veiled, and its first press reveals it
 * where it is, as in the feed; only then does it open, and only then does a
 * clip preview. A spoiler's description stays on its page in any case:
 * under the tile, or as its alt text, it was the spoiler the veil hides.
 *
 * A clip shows its poster with the play mark and its length, and plays
 * silently while the pointer (or the keyboard) is on it, on a computer and
 * for a reader who has not asked for less motion (`ClipHoverPreview`, as
 * every poster of a clip on the site).
 *
 * Exported for its unit test, which draws a tile without the gallery's reads.
 */
export function GalleryTile({
  shot,
  name,
  lang,
  removal,
  tools,
  like,
  comments,
  revealed,
  gone,
  paused,
  onOpen,
  onReveal,
  onGone,
  draggable = false,
}: {
  shot: ScreenshotPreview;
  name: string;
  lang: UiLang;
  /** The owner's removal and "Mover para pasta", over the picture's corners. */
  removal: ReactNode;
  /** The owner's tile can be dragged onto a folder, with a mouse. */
  draggable?: boolean;
  /**
   * A visitor's report and the staff's removal, as icons after the like and
   * the comment (`CardFacts`), in every card's order.
   */
  tools?: ReactNode;
  like: { like_count: number; liked_by_viewer: boolean } | undefined;
  comments: number;
  revealed: boolean;
  gone: boolean;
  /** The viewer is open: no preview runs behind it. */
  paused: boolean;
  onOpen: () => void;
  onReveal: () => void;
  onGone: () => void;
}) {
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
      className={cn("screenshot-gallery-game", cardTitleLinkClass)}
      data-context-link
      data-ui
      href={`/${lang}/game/${shot.game_slug}`}
    >
      {name}
    </Link>
  );
  // A spoiler's description is the spoiler: it stays on the item's page,
  // behind its cover. Its Markdown is read (caption), in the tile's two
  // lines.
  const description = !shot.contains_spoilers && shot.description?.trim() && (
    <RichText
      text={shot.description}
      dialect="caption"
      lang={lang}
      className={cn(cardNoteClass, shotNoteFlowClass)}
    />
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
        className={cn(shotFrameClass, cardPictureSpaceClass, ringClass)}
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
          cardPictureSpaceClass,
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
      >
        <SafeImage
          src={picture.src}
          fallbackSrc={picture.fallback}
          onUnavailable={onGone}
          // Neutral when the picture is veiled: the description of a spoiler
          // is the spoiler. Its words, which the API reads on the server;
          // an answer without them (a replica on the build before) gives
          // the game's name rather than the Markdown.
          alt={(!covered && shot.description_text) || name}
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
        {/* A clip previews under a mouse or a pen, and the keyboard's
            focus, never under its veil and never behind the open viewer. */}
        {veiled ? (
          <SpoilerVeil lang={lang} sensitive={shot.sensitive} compact />
        ) : (
          clip && <ClipHoverPreview src={videoUrl} paused={paused} />
        )}
        {clip && <ClipDuration ms={shot.duration_ms} lang={lang} />}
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
      {...(draggable ? draggableItem(shot.id) : {})}
    >
      {/* The owner's removal stays beside the picture. */}
      {removal}
      {frame}
      {gameLink}
      {/* The like and the comment at the end of the facts, the review
          card's buttons at the card's size (`Reactions`): liked from the
          grid, and a press from the item's conversation. Always present,
          even at zero: a count that appears only once somebody has replied
          reads as the feature not existing rather than as nobody having
          replied yet. */}
      <CardFacts
        line
        className="screenshot-gallery-meta"
        reactions={
          <Reactions
            like={{
              on: "screenshot",
              id: shot.id,
              count: Number(like?.like_count ?? 0),
              liked: Boolean(like?.liked_by_viewer),
            }}
            comments={{ href, count: comments }}
            subject={{ kind: clip ? "clip" : "shot", name }}
            lang={lang}
          />
        }
        tools={tools}
      >
        {/* Who it is shown to, first, as a list card says it: the answer
            carries it to the owner alone, so a visitor's tiles have none.
            It was a mark over the picture's corner, and only when the item
            was not public. */}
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
      {description}
    </div>
  );
}

/** "Pasta · 3 shots · 1 clip", what a folder holds that the reader can see. */
function folderMeta(folder: GalleryFolder, lang: UiLang) {
  const parts = [tri(lang, "Pasta", "Folder", "Carpeta")];
  if (folder.shots)
    parts.push(`${folder.shots} ${folder.shots === 1 ? "shot" : "shots"}`);
  if (folder.clips)
    parts.push(`${folder.clips} ${folder.clips === 1 ? "clip" : "clips"}`);
  if (!folder.shots && !folder.clips)
    parts.push(tri(lang, "vazia", "empty", "vacía"));
  return parts.join(" · ");
}

/**
 * One item in the list view: its small picture (an eye for a covered one,
 * which stays covered here), the game, what it is and when, then the tools.
 * The picture opens the viewer, as the tile's does; the removal stays on the
 * tile and on the item's page, where it has room to ask twice.
 */
function GalleryRow({
  shot,
  name,
  lang,
  tools,
  draggable,
  onOpen,
}: {
  shot: ScreenshotPreview;
  name: string;
  lang: UiLang;
  tools?: ReactNode;
  draggable: boolean;
  onOpen: () => void;
}) {
  const clip = isClip(shot);
  const href = screenshotPath(lang, shot);
  const picture = shotThumbnail(shot.image_url, shot.thumbnail_url);
  const covered = shot.contains_spoilers || shot.sensitive;
  // The small picture, then the whole one when it fails, as a tile does;
  // when neither loads the item is unavailable here too, and its picture
  // leads to its page rather than to a viewer with nothing to show.
  const [failed, setFailed] = useState(0);
  const src = [picture.src, picture.fallback].filter(Boolean)[failed];
  const Gone = clip ? VideoOff : ImageOff;
  const thumbClass = cn(
    "grid h-12 w-18 flex-none place-items-center overflow-hidden rounded-6 bg-inset text-muted",
    ringClass,
  );
  return (
    <li
      className={browserRowClass}
      data-kind={clip ? "clip" : "shot"}
      data-context-kind="screenshot"
      data-context-href={href}
      data-context-title={name}
      data-sensitive={shot.sensitive || undefined}
      {...(draggable ? draggableItem(shot.id) : {})}
    >
      {src ? (
        <button
          type="button"
          data-ui
          onClick={onOpen}
          aria-label={itemOf(clip, name, lang)}
          className={thumbClass}
        >
          {covered ? (
            <EyeOff size={16} aria-hidden />
          ) : (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={src}
              alt=""
              loading="lazy"
              decoding="async"
              onError={() => setFailed((now) => now + 1)}
              className="size-full object-cover"
            />
          )}
        </button>
      ) : (
        <Link
          prefetch={false}
          href={href}
          data-ui
          aria-label={`${itemOf(clip, name, lang)}: ${unavailableText(clip, lang)}`}
          className={thumbClass}
        >
          <Gone size={16} aria-hidden />
        </Link>
      )}
      <span className="grid min-w-0 flex-1 gap-0.5">
        <Link
          prefetch={false}
          href={href}
          data-context-link
          data-ui
          className="truncate text-13 font-[620] text-fg no-underline hover:underline focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
        >
          {name}
        </Link>
        <span className="flex min-w-0 flex-wrap items-center gap-x-2 text-11 text-muted">
          <span>{clip ? "Clip" : "Shot"}</span>
          {!src && (
            <>
              <span aria-hidden>·</span>
              <span>{unavailableText(clip, lang)}</span>
            </>
          )}
          {shot.visibility && (
            <>
              <span aria-hidden>·</span>
              <span>{visibilityLabel(shot.visibility, lang)}</span>
            </>
          )}
          <span aria-hidden>·</span>
          <RelativeTime value={shot.created_at} lang={lang} />
        </span>
      </span>
      {tools}
    </li>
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
 * `spoilers`, `sort`), because a filtered gallery is worth sharing and worth
 * landing on. The grid grows as the reader scrolls (`useInfiniteList`): a
 * gallery is browsed, not looked up by page, so the address names no page. `games=1` brings the catalogue entries with the rows, so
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
  const gameFilter = params.get("game")?.trim().slice(0, 100) ?? "";
  // The open folder, by the short id the address carries, or the root.
  const folderParam = params.get("folder") ?? "";
  const folder = /^[0-9A-Za-z]{8,24}$/.test(folderParam) ? folderParam : "";
  const filtered = Boolean(query || spoilers !== "all" || gameFilter);
  const [view, setView] = useBrowserView("gallery");

  const filters = new URLSearchParams({
    kind,
    q: query,
    spoilers,
    sort,
    game: gameFilter,
    games: "1",
  });
  // The root of a file manager holds its folders and what is in none of
  // them; a search or a filter there looks through every folder, so an item
  // is found wherever it is filed.
  const askedFolder = folder || (filtered ? "" : "NONE");
  if (askedFolder) filters.set("folder", askedFolder);
  const galleryPath = `/profiles/${encodeURIComponent(username)}/screenshots?${filters}`;
  const gallery = useApi<ScreenshotGalleryAnswer & { catalog: Game[] }>(
    galleryPath,
    { keepPrevious: true },
  );
  // An address from before the grid scrolled (`?page=3`) shows the gallery
  // from its start, and stops naming a page it does not show.
  const stalePage = params.has("page");
  useEffect(() => {
    if (!stalePage) return;
    const url = new URL(window.location.href);
    url.searchParams.delete("page");
    window.history.replaceState(null, "", `${url.pathname}${url.search}`);
  }, [stalePage]);
  // The folders, as this reader may see them: anybody but the owner only
  // those holding something they can see.
  const shelves = useApi<GalleryFolders>(
    `/profiles/${encodeURIComponent(username)}/screenshots/folders`,
    { keepPrevious: true },
  );
  const refresh = () => {
    gallery.reload();
    shelves.reload();
  };
  // What the upload tray publishes while the owner is here joins the
  // gallery without a reload.
  useGalleryPublished(isOwner, refresh);
  const [moveFailed, setMoveFailed] = useState(false);
  // The descriptions' renderer, asked for beside the grid's read.
  const texts = useDescriptionRenderer();

  // A replica on the build before clips answers without the per-kind counts
  // and ignores `kind`, so its page holds every item, and the Clips tab
  // filled with all of them: each tab keeps only its own kind (a missing
  // kind is a shot). Its `matching` counts every item, so it is said only
  // when nothing was left out; otherwise the heading names the tab without
  // a number, and the pager offers no pages it cannot vouch for.
  const unsorted =
    typeof gallery.payload?.shot_count !== "number" &&
    typeof gallery.payload?.clip_count !== "number";
  const answered = gallery.payload?.data ?? NO_SHOTS;
  const list = unsorted
    ? answered.filter((shot) => isClip(shot) === clips)
    : answered;
  const known =
    !unsorted || list.length === answered.length
      ? (gallery.payload?.matching ?? 0)
      : null;
  const matching = known ?? list.length;
  // The pages after the first, as the grid's end comes near. A replica that
  // cannot vouch for its count offers none, and its one page is `list`.
  const pages = useInfiniteList<GalleryItem, number>({
    key: galleryPath,
    first: gallery.payload && {
      items: answered,
      next: !unsorted && matching > PAGE_SIZE ? 2 : null,
    },
    idOf: (shot) => shot.id,
    load: async (number, signal) => {
      const asked = new URLSearchParams(filters);
      asked.set("page", String(number));
      const answer = await api.get<GalleryPage>(
        `/profiles/${encodeURIComponent(username)}/screenshots?${asked}`,
        signal,
      );
      return {
        items: itemsOf(answer),
        next: number * PAGE_SIZE < answer.matching ? number + 1 : null,
      };
    },
  });
  const shown: GalleryItem[] = unsorted ? list : pages.items;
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
  for (const shot of shown) {
    if (shot.pageGame) gamesById.set(shot.pageGame.id, shot.pageGame);
    if (shot.pageLike) likesById.set(shot.id, shot.pageLike);
    if (shot.pageComments !== undefined)
      commentsById.set(shot.id, shot.pageComments);
  }
  const nameOf = (shot: ScreenshotPreview) =>
    gamesById.get(shot.igdb_id)?.name ?? slugTitle(shot.game_slug);

  /** Keeps the other filters when one of them changes. */
  const withParams = (next: Record<string, string | undefined>) => {
    const carried = new URLSearchParams();
    const merged: Record<string, string | undefined> = {
      kind: clips ? "clips" : undefined,
      q: query,
      spoilers,
      sort,
      game: gameFilter,
      folder: folder || undefined,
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
  const viewable = shown.filter(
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
      alt: (!shot.contains_spoilers && shot.description_text) || name,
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

  const folders = shelves.payload?.data ?? [];
  const openFolder = folder
    ? folders.find((one) => one.public_id === folder)
    : undefined;
  // At the root: every folder, or under a search the ones it names; a game
  // or a spoilers filter is about items, and leaves the folders out.
  const shownFolders =
    !folder && !gameFilter && spoilers === "all"
      ? folders.filter((one) =>
          one.name.toLowerCase().includes(query.toLowerCase()),
        )
      : [];
  const folderHref = (publicId: string) =>
    withParams({
      folder: publicId,
      q: undefined,
      spoilers: undefined,
      game: undefined,
    });
  const rootHref = withParams({
    folder: undefined,
    q: undefined,
    spoilers: undefined,
    game: undefined,
  });
  /** Files an item in a folder, or at the root with null. */
  const moveItem = async (id: string, to: string | null) => {
    setMoveFailed(false);
    try {
      await api.patch(`/screenshots/${id}`, { folder_id: to });
    } catch {
      setMoveFailed(true);
    }
    refresh();
  };
  const moveFolder = async (index: number, by: -1 | 1) => {
    for (const change of folderOrderAfterMove(folders, index, by))
      await api.patch(`/screenshots/folders/${change.id}`, {
        position: change.position,
      });
    shelves.reload();
  };
  const moveMenu = (shot: ScreenshotPreview, className?: string) => (
    <MoveToFolderMenu
      lang={lang}
      folders={folders}
      value={shot.folder_id ? [shot.folder_id] : []}
      rootLabel={tri(lang, "Sem pasta", "No folder", "Sin carpeta")}
      className={className}
      onChoose={(to) => {
        if (to !== (shot.folder_id ?? null)) void moveItem(shot.id, to);
      }}
    />
  );

  // The same drawing the route's skeleton used, tabs and heading included, so
  // the hero arriving does not swap one placeholder for another. A grid with
  // words under its tiles waits for their renderer too, so no tile shows
  // its words as loading bars.
  if (
    (gallery.loading && !gallery.payload) ||
    (texts === "loading" &&
      shown.some((shot) => !shot.contains_spoilers && shot.description?.trim()))
  )
    return <ShotsBodySkeleton />;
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
      href={withParams({
        kind: clips ? undefined : "clips",
      })}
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
        lang={lang}
        state={{ game: gameFilter || "all", spoilers, order: sort, query }}
        folderName={folder ? (openFolder?.name ?? "") : null}
        view={view}
        onView={setView}
        actions={
          // The upload stays the hero's "Publicar na galeria": it asks for
          // the game first, and what it publishes lands at the root.
          isOwner && (
            <NewFolderButton
              lang={lang}
              onCreate={async (name) => {
                await api.post("/screenshots/folders", { name });
                shelves.reload();
              }}
            />
          )
        }
        games={[
          { value: "all", label: t.all },
          // Every game in the gallery, by name, with how many of its items
          // the reader can see as the menu's count badge; a game the
          // catalogue no longer knows is named from its slug rather than
          // shown as one. Games are data: no mark per row (the same picture
          // icon on every game said nothing), the filter's own in the
          // trigger.
          ...(gallery.payload?.games ?? []).map((game) => ({
            value: game.game_slug,
            ...shotGameOption(game, lang),
          })),
        ]}
      />

      <header className="mt-7 mb-3.5 max-sm:mt-5.5" data-pagination-start>
        <FileBrowserPath
          lang={lang}
          rootLabel={tri(
            lang,
            "Toda a galeria",
            "The whole gallery",
            "Toda la galería",
          )}
          rootHref={rootHref}
          onRoot={() => shallowNavigate(rootHref)}
          folder={
            folder
              ? (openFolder?.name ?? tri(lang, "Pasta", "Folder", "Carpeta"))
              : null
          }
          onDropToRoot={isOwner ? (id) => void moveItem(id, null) : undefined}
          aside={
            <h2 className="m-0 text-12 font-medium text-muted">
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
          }
        />
        {moveFailed && (
          <p role="alert" className="m-0 mt-2 text-12 text-danger">
            {tri(
              lang,
              "Não deu para mover agora. Tente de novo.",
              "That could not be moved right now. Try again.",
              "No se pudo mover ahora. Inténtalo de nuevo.",
            )}
          </p>
        )}
      </header>

      {shownFolders.length > 0 && (
        <div className="mb-5">
          <FolderGrid view={view} label={t.folders}>
            {shownFolders.map((one, index) => (
              <FolderCard
                key={one.id}
                view={view}
                name={one.name}
                meta={folderMeta(one, lang)}
                href={folderHref(one.public_id)}
                onOpen={() => shallowNavigate(folderHref(one.public_id))}
                covers={one.covers.flatMap((cover) => {
                  const src = shotThumbnail(
                    cover.image_url,
                    cover.thumbnail_url,
                  ).src;
                  return src ? [src] : [];
                })}
                onDropItem={
                  isOwner ? (id) => void moveItem(id, one.id) : undefined
                }
                actions={
                  isOwner && (
                    <FolderActionsMenu
                      lang={lang}
                      name={one.name}
                      deleteLead={tri(
                        lang,
                        "Os shots e clips dentro dela voltam para a galeria, sem pasta. Nada é apagado.",
                        "The shots and clips in it go back to the gallery, in no folder. Nothing is deleted.",
                        "Los shots y clips que hay dentro vuelven a la galería, sin carpeta. No se borra nada.",
                      )}
                      onRename={async (name) => {
                        await api.patch(`/screenshots/folders/${one.id}`, {
                          name,
                        });
                        shelves.reload();
                      }}
                      onDelete={async () => {
                        await api.delete(`/screenshots/folders/${one.id}`);
                        refresh();
                      }}
                      onMoveEarlier={
                        !query && index > 0
                          ? () => void moveFolder(index, -1)
                          : undefined
                      }
                      onMoveLater={
                        !query && index < folders.length - 1
                          ? () => void moveFolder(index, 1)
                          : undefined
                      }
                    />
                  )
                }
              />
            ))}
          </FolderGrid>
        </div>
      )}

      {shown.length === 0 &&
      (gallery.error || gallery.loading) ? null : shown.length === 0 &&
        folder &&
        !filtered ? (
        // An open folder with nothing in it, as the lists' says it.
        <FolderEmpty
          lang={lang}
          lead={
            isOwner
              ? tri(
                  lang,
                  'Use "Mover para pasta" em um shot ou clip, ou arraste um até aqui.',
                  'Use "Move to folder" on a shot or clip, or drag one here.',
                  'Usa "Mover a carpeta" en un shot o clip, o arrastra uno hasta aquí.',
                )
              : clips
                ? tri(
                    lang,
                    "Nenhum clip visível nesta pasta.",
                    "No visible clips in this folder.",
                    "Ningún clip visible en esta carpeta.",
                  )
                : tri(
                    lang,
                    "Nenhum shot visível nesta pasta.",
                    "No visible shots in this folder.",
                    "Ningún shot visible en esta carpeta.",
                  )
          }
        />
      ) : shown.length === 0 ? (
        <EmptyState
          icon={clips ? Clapperboard : Images}
          title={empty.title}
          lead={empty.lead}
          action={emptyAction}
          role="status"
        />
      ) : view === "list" ? (
        <ul
          className={cn(browserListClass, "screenshot-gallery-list")}
          data-stale={gallery.stale || undefined}
        >
          {shown.map((shot) => (
            <GalleryRow
              key={shot.id}
              shot={shot}
              name={nameOf(shot)}
              lang={lang}
              draggable={isOwner}
              onOpen={() => setOpen(shot.id)}
              tools={
                isOwner ? (
                  moveMenu(shot)
                ) : (
                  <ReportAction
                    kind="SCREENSHOT"
                    id={shot.id}
                    username={username}
                    media={isClip(shot) ? "clip" : "shot"}
                    lang={lang}
                    card
                  />
                )
              }
            />
          ))}
        </ul>
      ) : (
        <div
          // `screenshot-gallery-grid` and the tile classes below stay as the
          // specs' hooks; the look is the shared classes the skeleton draws.
          className={cn("screenshot-gallery-grid", shotGridClass)}
          // The previous filter's items stay while the new ones load, dimmed,
          // rather than a skeleton flashing in between every click.
          data-stale={gallery.stale || undefined}
        >
          {shown.map((shot) => (
            <GalleryTile
              key={shot.id}
              shot={shot}
              name={nameOf(shot)}
              lang={lang}
              // The owner's removal over the picture's right corner, and
              // "Mover para pasta" over its left one, as on a list's cover:
              // in the facts row it left a phone's tile no room for when.
              removal={
                isOwner && (
                  <>
                    <DeleteShot
                      id={shot.id}
                      clip={isClip(shot)}
                      lang={lang}
                      onGone={() => gallery.reload()}
                    />
                    {moveMenu(
                      shot,
                      "absolute top-2 left-2 z-3 border border-white/22 bg-black/60 text-white/90 backdrop-blur-[6px] hover:bg-black/80 hover:text-white",
                    )}
                  </>
                )
              }
              draggable={isOwner}
              // Somebody else's gallery: the report and, for staff, the
              // removal, in the tile's row as on every card. The removal
              // was a pill over the picture's corner until 2026-10-22.
              tools={
                !isOwner && (
                  <>
                    <ReportAction
                      kind="SCREENSHOT"
                      id={shot.id}
                      username={username}
                      media={isClip(shot) ? "clip" : "shot"}
                      lang={lang}
                      card
                    />
                    <StaffRemove
                      kind="SCREENSHOT"
                      id={shot.id}
                      lang={lang}
                      onRemoved={() => gallery.reload()}
                      icon
                    />
                  </>
                )
              }
              like={likesById.get(shot.id)}
              comments={commentsById.get(shot.id) ?? 0}
              revealed={revealed.has(shot.id)}
              gone={gone.has(shot.id)}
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

      {shown.length > 0 && !gallery.stale && (
        <InfiniteListFooter
          list={pages}
          lang={lang}
          skeleton={<GalleryTilesSkeleton />}
        />
      )}
    </>
  );
}
