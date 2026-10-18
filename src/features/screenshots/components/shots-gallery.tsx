"use client";

import { tabBarClass, tabClass, tabCountClass } from "@/components/ui/tabs";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  EyeOff,
  Heart,
  ImageOff,
  ImagePlus,
  Images,
  Layers3,
  LoaderCircle,
  MessageCircle,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { useApi } from "@/shared/hooks/use-api";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { Pagination } from "@/components/shared/pagination";
import { ShallowLink, shallowNavigate } from "@/components/shared/shallow-link";
import { LoadError } from "@/components/ui/load-error";
import { RelativeTime } from "@/components/shared/relative-time";
import {
  IconTile,
  primaryActionClass,
} from "@/components/shared/page-sections";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { VISIBILITY_MARKS } from "@/components/shared/visibility-select";
import { SafeImage } from "@/features/media/components/safe-image";
import { getMediaUrl } from "@/features/media/media-url";
import { visibilityLabel } from "@/features/privacy/visibility";
import { requestXpRefresh } from "@/features/profile/xp-feedback";
import { ShotsWorkspaceControls } from "./shots-workspace-controls";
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
import type { Game } from "@/integrations/igdb/igdb";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";

/** Matches the page size the route answers with. */
const PAGE_SIZE = 48;

/** The ring every link on a tile draws for the keyboard. */
const ringClass =
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright";

/**
 * Taking one screenshot down from the grid.
 *
 * Two presses, like everywhere else a post is removed: the first arms it and
 * says so, and it disarms itself after four seconds, so a misplaced click on a
 * grid of pictures cannot delete one. Over the picture, in the picture's own
 * black and white (the staff control's corner), in every theme.
 */
function DeleteShot({
  id,
  lang,
  onGone,
}: {
  id: string;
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
        aria-label={tri(
          lang,
          "Remover captura",
          "Remove screenshot",
          "Quitar captura",
        )}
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
            // A capture is worth XP, so taking one down moves the meter, as
            // it does from the capture's own page.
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
          {tri(
            lang,
            "Não foi possível remover a captura. Tente novamente.",
            "Could not remove the screenshot. Try again.",
            "No se pudo quitar la captura. Intenta de nuevo.",
          )}
        </p>
      )}
    </>
  );
}

/**
 * Who a capture is shown to, on the owner's own tiles, when it is not
 * everybody: a public capture is what a gallery is, and a mark on every tile
 * would say nothing. Over the picture, in its black and white.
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
    <span className="absolute bottom-2 left-2 z-2 inline-flex max-w-[calc(100%-16px)] items-center gap-1 rounded-full bg-black/65 px-2 py-0.5 text-10 font-semibold text-white backdrop-blur-[6px]">
      <Mark size={11} aria-hidden className="flex-none" />
      <span className="truncate">{visibilityLabel(shot.visibility, lang)}</span>
    </span>
  );
}

/**
 * What a tile shows in its picture's place when the file is gone: the row
 * has no picture at all, or neither the small WebP nor the whole picture
 * could be loaded. `frame` places it: the tile's own frame, or the whole of
 * the link's.
 */
function ShotGone({ lang, frame }: { lang: UiLang; frame: string }) {
  return (
    <span
      className={cn(
        frame,
        "grid place-content-center justify-items-center gap-1.5 p-2 text-center text-11 font-semibold text-muted",
      )}
    >
      <ImageOff size={16} aria-hidden />
      {tri(
        lang,
        "Imagem indisponível",
        "Image unavailable",
        "Imagen no disponible",
      )}
    </span>
  );
}

/**
 * A tile's picture: the small WebP, then the whole picture, then the state a
 * capture with no file shows. Left to the browser, a file gone from storage
 * was its broken-image glyph with the alt text (the description) spilling
 * over the tile. A veil over a picture that is not there hides nothing, so it
 * goes with the picture.
 */
function TilePicture({
  shot,
  picture,
  alt,
  veiled,
  lang,
}: {
  shot: ScreenshotPreview;
  picture: { src: string; fallback?: string };
  alt: string;
  veiled: boolean;
  lang: UiLang;
}) {
  const [gone, setGone] = useState(false);
  if (gone) return <ShotGone lang={lang} frame="absolute inset-0" />;
  return (
    <>
      <SafeImage
        src={picture.src}
        fallbackSrc={picture.fallback}
        onUnavailable={() => setGone(true)}
        alt={alt}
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
      {veiled && <SpoilerVeil lang={lang} sensitive={shot.sensitive} compact />}
    </>
  );
}

type SpoilerScope = "all" | "safe" | "spoilers";
type Sort = "new" | "old";

/**
 * Somebody's screenshots, read by the browser.
 *
 * The page used to read the gallery on the server, then hydrate every game in
 * it from IGDB, and only then answer: the route's skeleton sat there for both,
 * and every filter was a round trip for a page that is otherwise identical. The
 * hero above this is known from the profile alone and goes out first.
 *
 * The filters stay in the URL, because a filtered gallery is worth sharing and
 * worth landing on. `games=1` brings the catalogue entries with the rows, so
 * one read draws the grid rather than two that cannot overlap.
 *
 * Each tile draws the capture's small WebP (the whole picture when it has
 * none, or when the small one fails to load, and "Imagem indisponível" when
 * neither does); its page and the viewer there draw the whole picture. A
 * spoiler or a sensitive capture is veiled, and a spoiler's description stays
 * on its page, behind its cover: under a veiled tile, or as its alt text, it
 * was the spoiler the veil was hiding.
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

  const query = (params.get("q") ?? "").trim().slice(0, 60);
  const spoilers: SpoilerScope =
    params.get("spoilers") === "safe" || params.get("spoilers") === "spoilers"
      ? (params.get("spoilers") as SpoilerScope)
      : "all";
  const sort: Sort = params.get("sort") === "old" ? "old" : "new";
  const page = Math.max(1, Number(params.get("page")) || 1);
  const gameFilter = params.get("game")?.trim().slice(0, 100) ?? "";

  const filters = new URLSearchParams({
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

  const list = gallery.payload?.data ?? [];
  const total = gallery.payload?.total ?? 0;
  const safeCount = gallery.payload?.safe_count ?? 0;
  const spoilerCount = gallery.payload?.spoiler_count ?? 0;
  const matching = gallery.payload?.matching ?? 0;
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
  const filtered = Boolean(query || spoilers !== "all" || gameFilter);
  const pageCount = Math.max(1, Math.ceil(matching / PAGE_SIZE));

  /** Keeps the other filters when one of them changes. */
  const withParams = (next: Record<string, string | undefined>) => {
    const carried = new URLSearchParams();
    const merged = {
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

  const scopes = [
    {
      value: "all" as const,
      label: tri(lang, "Tudo", "All", "Todo"),
      icon: <Layers3 size={14} aria-hidden />,
      count: total,
    },
    {
      value: "safe" as const,
      label: tri(lang, "Sem spoiler", "Spoiler-free", "Sin spoiler"),
      icon: <Images size={14} aria-hidden />,
      count: safeCount,
    },
    {
      value: "spoilers" as const,
      label: tri(lang, "Com spoiler", "Spoilers", "Con spoiler"),
      icon: <EyeOff size={14} aria-hidden />,
      count: spoilerCount,
    },
  ];

  // The same drawing the route's skeleton used, tabs and heading included, so
  // the hero arriving does not swap one placeholder for another.
  if (gallery.loading && !gallery.payload) return <ShotsBodySkeleton />;
  // Failed is not empty: this used to fall through to "no screenshots yet".
  if (gallery.error && !gallery.payload)
    return (
      <LoadError
        lang={lang}
        onRetry={gallery.reload}
        what={tri(lang, "as capturas", "the screenshots", "las capturas")}
      />
    );

  return (
    <>
      {gallery.error != null && (
        <LoadError
          lang={lang}
          onRetry={gallery.reload}
          what={tri(lang, "as capturas", "the screenshots", "las capturas")}
        />
      )}
      <nav
        className={tabBarClass({ className: "mb-3.5" })}
        aria-label={tri(
          lang,
          "Filtrar capturas",
          "Filter screenshots",
          "Filtrar capturas",
        )}
      >
        {scopes.map((scope) => (
          <ShallowLink
            key={scope.value}
            href={withParams({ spoilers: scope.value, page: undefined })}
            aria-current={spoilers === scope.value ? "page" : undefined}
            className={tabClass()}
            data-ui
          >
            {scope.icon}
            {scope.label}{" "}
            <span
              className={tabCountClass({
                count: gallery.payload ? scope.count : undefined,
              })}
            >
              {scope.count}
            </span>
          </ShallowLink>
        ))}
      </nav>

      <ShotsWorkspaceControls
        key={query}
        lang={lang}
        state={{ game: gameFilter || "all", spoilers, order: sort, query }}
        games={[
          { value: "all", label: t.all, icon: <Layers3 size={14} /> },
          // Every game in the gallery, by name, with how many captures of it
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
          {tri(
            lang,
            `${matching} ${matching === 1 ? "captura encontrada" : "capturas encontradas"}`,
            `${matching} ${matching === 1 ? "screenshot found" : "screenshots found"}`,
            `${matching} ${matching === 1 ? "captura encontrada" : "capturas encontradas"}`,
          )}
        </h2>
        <p className="m-0 hidden max-w-110 text-right text-10 leading-[1.55] text-muted md:block">
          {tri(
            lang,
            "Cada captura abre em sua própria página, com o jogo, a descrição e os comentários.",
            "Each screenshot opens on its own page, with the game, the description and the comments.",
            "Cada captura se abre en su propia página, con el juego, la descripción y los comentarios.",
          )}
        </p>
      </header>

      {list.length === 0 &&
      (gallery.error || gallery.loading) ? null : list.length === 0 ? (
        <section className="grid justify-items-center gap-1.5 rounded-12 border border-dashed border-line-strong px-5 py-13.5 text-center">
          <IconTile icon={Images} className="mb-2" />
          <h2 className="m-0 text-15 font-semibold text-fg">
            {filtered
              ? tri(
                  lang,
                  "Nada com esse filtro",
                  "Nothing with this filter",
                  "Nada con este filtro",
                )
              : tri(
                  lang,
                  "Nenhuma captura ainda",
                  "No screenshots yet",
                  "Aún no hay capturas",
                )}
          </h2>
          <p className="m-0 max-w-105 text-11 leading-[1.55] text-muted">
            {filtered
              ? tri(
                  lang,
                  "Nenhuma captura corresponde a esse filtro.",
                  "No screenshot matches this filter.",
                  "Ninguna captura coincide con este filtro.",
                )
              : isOwner
                ? tri(
                    lang,
                    "Você ainda não publicou capturas. Escolha o jogo e envie a primeira.",
                    "You have not published any screenshots yet. Choose the game and upload the first one.",
                    "Aún no has publicado capturas. Elige el juego y sube la primera.",
                  )
                : tri(
                    lang,
                    "Esta pessoa ainda não publicou capturas.",
                    "This person has not published any screenshots yet.",
                    "Esta persona aún no ha publicado capturas.",
                  )}
          </p>
          {filtered ? (
            <ShallowLink
              href={base}
              data-ui
              className={cn(
                "mt-3 inline-flex min-h-8 items-center rounded-full border border-edge px-4 text-12 font-[560] text-fg transition-colors duration-(--motion-quick) hover:border-brand hover:bg-brand-wash hover:text-brand-bright pointer-coarse:min-h-10",
                ringClass,
              )}
            >
              {t.clearFilters}
            </ShallowLink>
          ) : (
            isOwner && (
              <Link
                // Where the header's "+" publishes one from: pick the game,
                // then the picture.
                href={`/${lang}/search?create=screenshot`}
                data-ui
                className={cn(primaryActionClass, "mt-3")}
              >
                <ImagePlus size={16} aria-hidden />
                {tri(
                  lang,
                  "Publicar captura",
                  "Publish screenshot",
                  "Publicar captura",
                )}
              </Link>
            )
          )}
        </section>
      ) : (
        <div
          // `screenshot-gallery-grid` and the tile classes below stay as the
          // specs' hooks; the look is the shared classes the skeleton draws.
          className={cn("screenshot-gallery-grid", shotGridClass)}
          // The previous filter's shots stay while the new ones load, dimmed,
          // rather than a skeleton flashing in between every click.
          data-stale={gallery.stale || undefined}
        >
          {list.map((shot) => {
            const picture = shotThumbnail(shot.image_url, shot.thumbnail_url);
            const name =
              gamesById.get(shot.igdb_id)?.name ?? slugTitle(shot.game_slug);
            const like = likesById.get(shot.id);
            const veiled = shot.contains_spoilers || shot.sensitive;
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
            // A spoiler's description is the spoiler: it stays on the
            // capture's page, behind its cover.
            const description = !shot.contains_spoilers && shot.description && (
              <p className="m-0 line-clamp-2 text-10 leading-[1.45] text-muted">
                {shot.description}
              </p>
            );
            // A row whose image cannot be resolved is shown as unavailable
            // rather than skipped. Dropping it silently makes the counts
            // above disagree with the grid, which reads as the page being
            // broken instead of the image being gone.
            if (!picture.src)
              return (
                <div key={shot.id} className={shotTileClass}>
                  <ShotGone lang={lang} frame={shotFrameClass} />
                  {gameLink}
                  {description}
                </div>
              );
            return (
              <div
                className={cn(
                  "screenshot-gallery-slot group/shot",
                  shotTileClass,
                )}
                key={shot.id}
                data-context-kind="screenshot"
                data-context-title={name}
                data-spoilers={shot.contains_spoilers || undefined}
                // The site's context menu offers "Ver imagem" on a picture,
                // except one marked like this; a sensitive capture was
                // offered in the clear.
                data-sensitive={shot.sensitive || undefined}
              >
                {/* The removal control stays beside the image link. */}
                {isOwner ? (
                  <DeleteShot
                    id={shot.id}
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
                )}
                <Link
                  prefetch={false}
                  href={`/${lang}/shot/${shot.public_id}`}
                  className={cn(shotFrameClass, ringClass)}
                  data-context-link
                  data-ui
                  aria-label={`${tri(
                    lang,
                    `Abrir captura de ${name}`,
                    `Open screenshot from ${name}`,
                    `Abrir captura de ${name}`,
                  )}${
                    shot.visibility && shot.visibility !== "PUBLIC"
                      ? ` (${visibilityLabel(shot.visibility, lang)})`
                      : ""
                  }`}
                >
                  <TilePicture
                    shot={shot}
                    picture={{ src: picture.src, fallback: picture.fallback }}
                    // Neutral when the picture is veiled: the description of
                    // a spoiler is the spoiler.
                    alt={(!veiled && shot.description) || name}
                    veiled={veiled}
                    lang={lang}
                  />
                  <VisibilityMark shot={shot} lang={lang} />
                </Link>
                {gameLink}
                {description}
                {/* Quiet, and always present even at zero: a count that
                    appears only once somebody has replied reads as the
                    feature not existing rather than as nobody having replied
                    yet. */}
                <div className="screenshot-gallery-meta mt-auto flex min-w-0 items-center gap-2.5 pt-0.5 text-10 font-semibold text-muted">
                  <RelativeTime
                    value={shot.created_at}
                    lang={lang}
                    className="mr-auto min-w-0 truncate font-medium"
                  />
                  <Link
                    prefetch={false}
                    href={`/${lang}/shot/${shot.public_id}`}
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
                    href={`/${lang}/shot/${shot.public_id}#content-comments-title`}
                    data-ui
                    className={cn(
                      "inline-flex flex-none items-center gap-1 rounded-4 transition-colors duration-(--motion-quick) hover:text-brand-bright",
                      ringClass,
                    )}
                    aria-label={tri(
                      lang,
                      `Ver ${commentsById.get(shot.id) ?? 0} comentários`,
                      `View ${commentsById.get(shot.id) ?? 0} comments`,
                      `Ver ${commentsById.get(shot.id) ?? 0} comentarios`,
                    )}
                  >
                    <MessageCircle size={11} aria-hidden />
                    {(commentsById.get(shot.id) ?? 0).toLocaleString(lang)}
                  </Link>
                </div>
              </div>
            );
          })}
        </div>
      )}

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
