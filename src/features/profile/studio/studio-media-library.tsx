"use client";

import { ImageOff, Search, Trash2, Upload, X } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type ReactNode,
} from "react";
import { LoadError } from "@/components/ui/load-error";
import {
  SpoilerVeil,
  veiledPictureClass,
} from "@/components/shared/spoiler-veil";
import { useCatalogSearch } from "@/features/catalog/use-catalog-search";
import { IMAGE_INPUT_TYPES } from "@/features/media/image-input";
import { SafeImage } from "@/features/media/components/safe-image";
import type { LayoutMediaMap } from "@/features/profile/layout/block-data";
import type { ImageSource } from "@/features/profile/layout/profile-layout";
import type { ScreenshotPreview } from "@/features/screenshots/screenshot-types";
import { shotThumbnail } from "@/features/screenshots/screenshot-classes";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import { cn } from "@/shared/utils/utils";
import { useCanvasRead } from "./canvas-data";
import {
  deleteLayoutMedia,
  layoutMediaError,
  listLayoutMedia,
  uploadLayoutMedia,
  type LayoutMediaItem,
  type LayoutMediaQuota,
  type LayoutMediaUpload,
} from "./layout-media-client";
import {
  dropPending,
  failPending,
  progressPending,
  startPending,
  uploadFailureIsSaid,
  type PendingUpload,
} from "./pending-uploads";
import { ConfirmDialog, IconButton } from "./studio-controls";
import { mediaErrorMessage, quotaText } from "./studio-media-text";
import { barButtonClass, fieldLabelClass, inputClass } from "./studio-ui";

/**
 * The pictures a layout can use, in one place: the owner's own uploads for
 * the layout (with an upload button, a drop zone, the progress of what is
 * on its way and what the quota holds), the owner's shots, and any
 * game's cover from the catalogue. The palette shows all of it under
 * "Imagens"; the image picker in the properties shows the same grids in a
 * dialog. Picking anywhere answers an `ImageSource`, never a URL.
 *
 * The uploads are kept for the session (`useMediaLibrary`) and feed the
 * canvas's `bundle.layoutMedia`, so an image is drawable the moment its
 * upload lands.
 */

export type MediaLibrary = {
  status: "idle" | "loading" | "ready" | "error";
  items: LayoutMediaItem[];
  quota: LayoutMediaQuota | null;
  pending: PendingUpload[];
  /** The uploads by id, as the canvas resolves a `media` source. */
  map: LayoutMediaMap;
  load: () => void;
  /** Uploads each file; resolves with what landed (failures are said, not thrown). */
  upload: (files: readonly File[]) => Promise<LayoutMediaUpload[]>;
  /** Stops a file on its way; its line goes and nothing is said. */
  cancel: (key: number) => void;
  /** Removes an upload; `in_use` asks for `force` before a gap is left in the layout. */
  remove: (
    id: string,
    force?: boolean,
  ) => Promise<"removed" | "in_use" | "failed">;
};

export const MediaLibraryContext = createContext<MediaLibrary | null>(null);

export function useMediaLibraryContext() {
  const library = useContext(MediaLibraryContext);
  if (!library) throw new Error("useMediaLibraryContext outside the studio");
  return library;
}

/** Up to this many files go at once; more than that queue behind them. */
const PARALLEL_UPLOADS = 2;

/**
 * The library's state for the editing session. `initial` is what the
 * owner's layout read answered (every upload by id), so the canvas draws
 * them before the list with its quota has been asked for.
 */
export function useMediaLibrary({
  initial,
  lang,
  say,
  onSecondFactor,
}: {
  initial: LayoutMediaMap | undefined;
  lang: UiLang;
  say: (text: string, tone?: "info" | "error") => void;
  /** The session owes its second factor: the editor goes to the code step. */
  onSecondFactor: () => void;
}): MediaLibrary {
  const [status, setStatus] = useState<MediaLibrary["status"]>("idle");
  const [items, setItems] = useState<LayoutMediaItem[]>([]);
  const [quota, setQuota] = useState<LayoutMediaQuota | null>(null);
  const [pending, setPending] = useState<PendingUpload[]>([]);
  const [extra, setExtra] = useState<LayoutMediaMap>({});
  const next = useRef(0);
  const loading = useRef(false);
  // One controller per file on its way, by its line's key. Leaving the
  // editor stops them all, and the files still queued never start.
  const controllers = useRef(new Map<number, AbortController>());
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const live = controllers.current;
    return () => {
      alive.current = false;
      for (const controller of live.values()) controller.abort();
      live.clear();
    };
  }, []);

  const load = useCallback(() => {
    if (loading.current) return;
    loading.current = true;
    setStatus("loading");
    listLayoutMedia().then(
      (answer) => {
        loading.current = false;
        setItems(answer.items);
        setQuota(answer.quota);
        setStatus("ready");
      },
      () => {
        loading.current = false;
        setStatus("error");
      },
    );
  }, []);

  const upload = useCallback(
    async (files: readonly File[]) => {
      const landed: LayoutMediaUpload[] = [];
      const queue = [...files];
      const one = async (file: File) => {
        if (!alive.current) return;
        const key = ++next.current;
        const controller = new AbortController();
        controllers.current.set(key, controller);
        setPending((current) => startPending(current, key, file.name));
        try {
          const result = await uploadLayoutMedia(
            file,
            (progress) =>
              setPending((current) => progressPending(current, key, progress)),
            controller.signal,
          );
          landed.push(result);
          setItems((current) => [{ ...result, in_use: false }, ...current]);
          setExtra((current) => ({
            ...current,
            [result.id]: {
              url: result.url,
              width: result.width,
              height: result.height,
            },
          }));
          setQuota((current) =>
            current
              ? {
                  ...current,
                  count: current.count + 1,
                  bytes: current.bytes + result.bytes,
                }
              : current,
          );
          setPending((current) => dropPending(current, key));
        } catch (error) {
          const failure = layoutMediaError(error);
          // A cancel is the owner's own doing (or the editor closing): the
          // line goes and nothing is said, whatever the request answered.
          const kind = controller.signal.aborted ? "cancelled" : failure.kind;
          if (kind === "mfa_required") onSecondFactor();
          const message = mediaErrorMessage(lang, failure);
          setPending((current) => failPending(current, key, kind, message));
          if (uploadFailureIsSaid(kind)) {
            say(message, "error");
            // The failed line stays long enough to be read, then goes.
            window.setTimeout(
              () => setPending((current) => dropPending(current, key)),
              8_000,
            );
          }
        } finally {
          controllers.current.delete(key);
        }
      };
      const workers = Array.from(
        { length: Math.min(PARALLEL_UPLOADS, queue.length) },
        async () => {
          for (let file = queue.shift(); file; file = queue.shift())
            await one(file);
        },
      );
      await Promise.all(workers);
      return landed;
    },
    [lang, say, onSecondFactor],
  );

  const cancel = useCallback((key: number) => {
    controllers.current.get(key)?.abort();
    setPending((current) => dropPending(current, key));
  }, []);

  const remove = useCallback(
    async (id: string, force = false) => {
      try {
        await deleteLayoutMedia(id, force);
        const gone = items.find((item) => item.id === id);
        setItems((current) => current.filter((item) => item.id !== id));
        setExtra((current) => {
          const rest = { ...current };
          delete rest[id];
          return rest;
        });
        setQuota((current) =>
          current && gone
            ? {
                ...current,
                count: Math.max(0, current.count - 1),
                bytes: Math.max(0, current.bytes - gone.bytes),
              }
            : current,
        );
        say(
          tri(lang, "Imagem removida.", "Image removed.", "Imagen eliminada."),
        );
        return "removed" as const;
      } catch (error) {
        const failure = layoutMediaError(error);
        if (failure.kind === "in_use") return "in_use" as const;
        if (failure.kind === "mfa_required") onSecondFactor();
        say(mediaErrorMessage(lang, failure), "error");
        return "failed" as const;
      }
    },
    [items, lang, say, onSecondFactor],
  );

  // What the canvas resolves: the read's map, the list once it is here, and
  // whatever landed this session; a removed one is gone from all three.
  const map = useMemo(() => {
    const merged: Record<string, LayoutMediaMap[string]> = { ...initial };
    for (const item of items)
      merged[item.id] = {
        url: item.url,
        width: item.width,
        height: item.height,
      };
    Object.assign(merged, extra);
    if (status === "ready")
      for (const id of Object.keys(merged))
        if (!items.some((item) => item.id === id) && !extra[id])
          delete merged[id];
    return merged;
  }, [initial, items, extra, status]);

  return useMemo(
    () => ({
      status,
      items,
      quota,
      pending,
      map,
      load,
      upload,
      cancel,
      remove,
    }),
    [status, items, quota, pending, map, load, upload, cancel, remove],
  );
}

export type Picked = (
  source: ImageSource,
  size: { width: number; height: number } | null,
) => void;

// The server's own list, so the file dialog offers exactly what it takes.
const ACCEPT = IMAGE_INPUT_TYPES.join(",");

/** The upload button, with the drop zone around `children` (or by itself). */
export function UploadControls({
  lang,
  compact,
  children,
}: {
  lang: UiLang;
  /** Only the button, for a dialog's header. */
  compact?: boolean;
  children?: ReactNode;
}) {
  const library = useMediaLibraryContext();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const send = (list: FileList | null) => {
    const files = Array.from(list ?? []).filter((file) =>
      file.type.startsWith("image/"),
    );
    if (files.length) void library.upload(files);
  };
  const drop = (event: DragEvent<HTMLElement>) => {
    event.preventDefault();
    setOver(false);
    send(event.dataTransfer.files);
  };
  const button = (
    <>
      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        multiple
        className="sr-only"
        aria-label={tri(
          lang,
          "Enviar imagens",
          "Upload images",
          "Subir imágenes",
        )}
        onChange={(event) => {
          send(event.target.files);
          event.target.value = "";
        }}
      />
      <button
        type="button"
        data-ui
        data-studio-upload
        onClick={() => input.current?.click()}
        className={barButtonClass}
      >
        <Upload size={14} aria-hidden />
        {tri(lang, "Enviar imagem", "Upload image", "Subir imagen")}
      </button>
    </>
  );
  if (compact) return <span className="inline-flex">{button}</span>;
  return (
    <div
      data-studio-drop-zone
      onDragOver={(event) => {
        if (Array.from(event.dataTransfer.types).includes("Files")) {
          event.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={drop}
      className={cn(
        "flex flex-col gap-2 rounded-10 border border-dashed p-3 transition-colors duration-(--motion-quick)",
        over ? "border-brand/60 bg-brand-wash" : "border-line-strong",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        {button}
        <span className="text-11 text-muted">
          {tri(
            lang,
            "ou solte arquivos aqui",
            "or drop files here",
            "o suelta archivos aquí",
          )}
        </span>
      </div>
      {children}
    </div>
  );
}

/** What is on its way, and the quota line. */
export function UploadStatus({ lang }: { lang: UiLang }) {
  const library = useMediaLibraryContext();
  return (
    <div className="flex flex-col gap-1.5">
      {library.pending.map((entry) => (
        <div
          key={entry.key}
          className="flex min-w-0 flex-col gap-1 rounded-8 border border-line bg-inset px-2.5 py-1.5"
        >
          <div className="flex min-w-0 items-center gap-2 text-11">
            <span className="min-w-0 flex-1 truncate text-fg">
              {entry.name}
            </span>
            <span className="flex-none text-muted tabular-nums">
              {entry.error
                ? uiText(lang).couldNotSave
                : entry.progress?.phase === "processing"
                  ? tri(lang, "Processando…", "Processing…", "Procesando…")
                  : `${entry.progress?.percent ?? 0}%`}
            </span>
            {/* Only while the file is still on its way: once the server is
                processing it, it screens, stores and records it whatever the
                browser does, so a cancel would hide an image that then comes
                back in the gallery. */}
            {!entry.error && entry.progress?.phase !== "processing" && (
              <IconButton
                label={tri(
                  lang,
                  "Cancelar envio",
                  "Cancel upload",
                  "Cancelar envío",
                )}
                aria-label={tri(
                  lang,
                  `Cancelar envio de ${entry.name}`,
                  `Cancel uploading ${entry.name}`,
                  `Cancelar envío de ${entry.name}`,
                )}
                data-studio-upload-cancel
                onClick={() => library.cancel(entry.key)}
                className="-my-1.5 -mr-1.5 size-7 rounded-6 pointer-coarse:size-10"
              >
                <X size={13} aria-hidden />
              </IconButton>
            )}
          </div>
          {entry.error ? (
            <p className="text-11 leading-normal text-danger">{entry.error}</p>
          ) : (
            <div
              role="progressbar"
              aria-label={entry.name}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                entry.progress?.phase === "sending"
                  ? entry.progress.percent
                  : undefined
              }
              className="h-1 overflow-hidden rounded-full bg-raised"
            >
              <span
                className={cn(
                  "block h-full rounded-full bg-brand-bright transition-[width] duration-(--motion-quick)",
                  entry.progress?.phase === "processing" && "animate-pulse",
                )}
                style={{
                  width:
                    entry.progress?.phase === "sending"
                      ? `${entry.progress.percent}%`
                      : entry.progress?.phase === "processing"
                        ? "100%"
                        : "0%",
                }}
              />
            </div>
          )}
        </div>
      ))}
      {library.quota && (
        <p className="text-11 text-muted tabular-nums" data-studio-quota>
          {quotaText(lang, library.quota)}
        </p>
      )}
    </div>
  );
}

function Thumb({
  src,
  fallbackSrc,
  width,
  height,
  className,
}: {
  src: string;
  fallbackSrc?: string;
  width: number;
  height: number;
  className?: string;
}) {
  return (
    <SafeImage
      src={src}
      fallbackSrc={fallbackSrc}
      alt=""
      width={width || 640}
      height={height || 360}
      unoptimized
      className={cn("size-full rounded-7 object-cover", className)}
    />
  );
}

const tileClass =
  "relative block aspect-video w-full cursor-pointer overflow-hidden rounded-8 bg-raised outline-2 outline-offset-1 outline-transparent transition-[outline-color] duration-(--motion-quick) hover:outline-line-strong focus-visible:outline-brand-bright aria-pressed:outline-brand-bright";

/** The owner's uploads, newest first, each with its removal. */
export function UploadsGrid({
  lang,
  current,
  onPick,
}: {
  lang: UiLang;
  /** The id picked already, marked. */
  current?: string | null;
  onPick: Picked;
}) {
  const library = useMediaLibraryContext();
  const [askForce, setAskForce] = useState<string | null>(null);
  useEffect(() => {
    if (library.status === "idle") library.load();
  }, [library]);
  if (library.status === "loading" || library.status === "idle")
    return (
      <div className="grid grid-cols-3 gap-1.5" aria-hidden>
        {Array.from({ length: 3 }, (_, index) => (
          <span key={index} className="skeleton-block aspect-video rounded-8" />
        ))}
      </div>
    );
  if (library.status === "error")
    return (
      <LoadError
        lang={lang}
        what={tri(lang, "suas imagens", "your images", "tus imágenes")}
        onRetry={library.load}
      />
    );
  if (!library.items.length)
    return (
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "Nenhuma imagem enviada ainda. Envie uma e ela aparece aqui para usar em qualquer lugar do layout.",
          "No images uploaded yet. Upload one and it shows up here to use anywhere in the layout.",
          "Todavía no hay imágenes subidas. Sube una y aparecerá aquí para usarla en cualquier parte del diseño.",
        )}
      </p>
    );
  return (
    <>
      <ul className="grid grid-cols-3 gap-1.5" data-studio-uploads>
        {library.items.map((item) => (
          <li key={item.id} className="group/upload relative">
            <button
              type="button"
              data-ui
              data-media-id={item.id}
              aria-pressed={current === item.id}
              aria-label={tri(
                lang,
                `Usar imagem ${item.width} por ${item.height}${item.in_use ? ", em uso" : ""}`,
                `Use image ${item.width} by ${item.height}${item.in_use ? ", in use" : ""}`,
                `Usar imagen ${item.width} por ${item.height}${item.in_use ? ", en uso" : ""}`,
              )}
              onClick={() =>
                onPick(
                  { kind: "media", id: item.id },
                  { width: item.width, height: item.height },
                )
              }
              className={tileClass}
            >
              <Thumb src={item.url} width={item.width} height={item.height} />
            </button>
            <IconButton
              label={tri(
                lang,
                "Remover imagem",
                "Remove image",
                "Eliminar imagen",
              )}
              tone="danger"
              onClick={() => {
                void library.remove(item.id).then((result) => {
                  if (result === "in_use") setAskForce(item.id);
                });
              }}
              className="absolute top-1 right-1 size-7 rounded-6 border border-line bg-overlay opacity-0 shadow-[0_2px_8px_var(--shadow-soft)] group-hover/upload:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
            >
              <Trash2 size={13} aria-hidden />
            </IconButton>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={askForce !== null}
        onOpenChange={(open) => {
          if (!open) setAskForce(null);
        }}
        lang={lang}
        title={tri(
          lang,
          "Remover uma imagem em uso?",
          "Remove an image in use?",
          "¿Eliminar una imagen en uso?",
        )}
        description={tri(
          lang,
          "Seu layout ainda usa essa imagem. Removida, o lugar dela fica vazio no rascunho e no perfil publicado, até você escolher outra.",
          "Your layout still uses this image. Removed, its place goes empty in the draft and on the published profile, until you pick another.",
          "Tu diseño todavía usa esta imagen. Eliminada, su lugar queda vacío en el borrador y en el perfil publicado, hasta que elijas otra.",
        )}
        confirm={tri(
          lang,
          "Remover mesmo assim",
          "Remove anyway",
          "Eliminar de todos modos",
        )}
        icon={<Trash2 size={20} aria-hidden />}
        onConfirm={() => {
          if (askForce) void library.remove(askForce, true);
        }}
      />
    </>
  );
}

type Gallery = { data: ScreenshotPreview[] };

/**
 * The owner's latest shots, read once per editing session: selecting
 * another image, or the same one again, asks nothing new.
 *
 * Shots alone: a layout's image is a picture, and a clip is a video. The
 * read asks for shots, and the clips are dropped here too, since a replica
 * on the build before the kinds ignores the parameter and answers both.
 */
export function useOwnScreenshots(username: string) {
  const read = useCanvasRead<Gallery>({
    path: `/profiles/${encodeURIComponent(username)}/screenshots?kind=shots`,
    base: "v1",
  });
  return {
    status: read.status,
    shots:
      read.status === "ready"
        ? read.value.data.filter((shot) => shot.kind !== "clip")
        : [],
    retry: read.status === "error" ? read.retry : () => undefined,
  };
}

export function ShotThumb({
  shot,
  className,
}: {
  shot: ScreenshotPreview;
  className?: string;
}) {
  // The small WebP when the shot has one: a picker of 24 tiles has no use
  // for 24 whole pictures.
  const picture = shotThumbnail(shot.image_url, shot.thumbnail_url);
  if (!picture.src)
    return (
      <span
        className={cn(
          "grid place-items-center rounded-7 bg-raised text-muted",
          className,
        )}
      >
        <ImageOff size={16} aria-hidden />
      </span>
    );
  return (
    <Thumb
      src={picture.src}
      fallbackSrc={picture.fallback}
      width={shot.thumbnail_width ?? shot.width}
      height={shot.thumbnail_height ?? shot.height}
      className={cn(
        (shot.contains_spoilers || shot.sensitive) && veiledPictureClass,
        className,
      )}
    />
  );
}

export function ScreenshotsGrid({
  lang,
  username,
  current,
  onPick,
}: {
  lang: UiLang;
  username: string;
  current?: string | null;
  onPick: Picked;
}) {
  const gallery = useOwnScreenshots(username);
  if (gallery.status === "loading")
    return (
      <div className="grid grid-cols-3 gap-1.5" aria-hidden>
        {Array.from({ length: 6 }, (_, index) => (
          <span key={index} className="skeleton-block aspect-video rounded-8" />
        ))}
      </div>
    );
  if (gallery.status === "error")
    return (
      <LoadError
        lang={lang}
        what={tri(lang, "seus shots", "your shots", "tus shots")}
        onRetry={gallery.retry}
      />
    );
  if (!gallery.shots.length)
    return (
      <p className="text-11 leading-normal text-muted">
        {tri(
          lang,
          "Você ainda não tem shots. Publique um e ele aparece aqui para escolher.",
          "You have no shots yet. Publish one and it shows up here to pick.",
          "Todavía no tienes shots. Publica uno y aparecerá aquí para elegir.",
        )}
      </p>
    );
  return (
    <ul className="grid grid-cols-3 gap-1.5" data-studio-screenshots>
      {gallery.shots.slice(0, 24).map((shot) => (
        <li key={shot.id}>
          <button
            type="button"
            data-ui
            data-screenshot-id={shot.public_id}
            aria-pressed={shot.public_id === current}
            aria-label={
              // A spoiler's description is the spoiler, here too; and
              // its words, which the API reads, never its Markdown.
              (!shot.contains_spoilers && shot.description_text) ||
              tri(
                lang,
                `Shot de ${slugTitle(shot.game_slug)}`,
                `Shot from ${slugTitle(shot.game_slug)}`,
                `Shot de ${slugTitle(shot.game_slug)}`,
              )
            }
            onClick={() =>
              onPick(
                { kind: "screenshot", id: shot.public_id },
                { width: shot.width, height: shot.height },
              )
            }
            className={tileClass}
          >
            <ShotThumb shot={shot} />
            {(shot.contains_spoilers || shot.sensitive) && (
              <SpoilerVeil lang={lang} sensitive={shot.sensitive} compact />
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** The catalogue's covers, by search. */
export function CoverSearch({
  lang,
  current,
  onPick,
}: {
  lang: UiLang;
  current?: string | null;
  onPick: Picked;
}) {
  const [query, setQuery] = useState("");
  const search = useCatalogSearch(query);
  return (
    <div className="flex flex-col gap-2">
      <label className="relative flex items-center">
        <Search
          size={15}
          aria-hidden
          className="pointer-events-none absolute left-3 text-muted"
        />
        <input
          type="search"
          data-studio-cover-search
          className={cn(inputClass, "pl-9")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={tri(
            lang,
            "Buscar um jogo",
            "Search a game",
            "Buscar un juego",
          )}
          aria-label={tri(
            lang,
            "Buscar capa de jogo",
            "Search a game cover",
            "Buscar portada de juego",
          )}
        />
      </label>
      {query.trim().length < 2 ? (
        <p className="text-11 leading-normal text-muted">
          {tri(
            lang,
            "Digite pelo menos duas letras para buscar a capa de um jogo.",
            "Type at least two letters to find a game's cover.",
            "Escribe al menos dos letras para buscar la portada de un juego.",
          )}
        </p>
      ) : search.error ? (
        <p className="text-11 text-muted">
          {uiText(lang).couldNotLoad}{" "}
          <button
            type="button"
            data-ui
            onClick={search.reload}
            className="cursor-pointer font-semibold text-brand-bright underline"
          >
            {uiText(lang).tryAgain}
          </button>
        </p>
      ) : search.loading ? (
        <ul className="grid grid-cols-4 gap-1.5" aria-hidden>
          {Array.from({ length: 4 }, (_, index) => (
            <li key={index} className="skeleton-block aspect-[3/4] rounded-8" />
          ))}
        </ul>
      ) : search.results.length === 0 ? (
        <p className="text-11 text-muted">
          {tri(
            lang,
            "Nenhum jogo encontrado.",
            "No games found.",
            "No se encontraron juegos.",
          )}
        </p>
      ) : (
        <ul className="grid grid-cols-4 gap-1.5" data-studio-covers>
          {search.results.slice(0, 12).map((game) => (
            <li key={game.igdbId}>
              <button
                type="button"
                data-ui
                data-cover-slug={game.slug}
                aria-pressed={game.slug === current}
                aria-label={`${uiText(lang).coverOf} ${game.name}`}
                disabled={!game.coverUrl}
                onClick={() =>
                  onPick(
                    { kind: "cover", slug: game.slug },
                    { width: 3, height: 4 },
                  )
                }
                className={cn(
                  tileClass,
                  "aspect-[3/4] disabled:cursor-not-allowed disabled:opacity-50",
                )}
              >
                {game.coverUrl ? (
                  <Thumb src={game.coverUrl} width={264} height={352} />
                ) : (
                  <span className="grid size-full place-items-center text-muted">
                    <ImageOff size={16} aria-hidden />
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * The palette's "Imagens": everything above, inline. Picking places the
 * image as an image block, through `onPick`.
 */
export function MediaLibraryPanel({
  lang,
  username,
  onPick,
}: {
  lang: UiLang;
  username: string;
  onPick: Picked;
}) {
  return (
    <div className="flex flex-col gap-4">
      <UploadControls lang={lang}>
        <UploadStatus lang={lang} />
      </UploadControls>
      <div className="flex flex-col gap-2">
        <span className={fieldLabelClass}>
          {tri(lang, "Suas imagens", "Your images", "Tus imágenes")}
        </span>
        <UploadsGrid lang={lang} onPick={onPick} />
      </div>
      <div className="flex flex-col gap-2">
        <span className={fieldLabelClass}>{uiText(lang).shots}</span>
        <ScreenshotsGrid lang={lang} username={username} onPick={onPick} />
      </div>
      <div className="flex flex-col gap-2">
        <span className={fieldLabelClass}>
          {tri(
            lang,
            "Capa de um jogo",
            "A game's cover",
            "Portada de un juego",
          )}
        </span>
        <CoverSearch lang={lang} onPick={onPick} />
      </div>
    </div>
  );
}

/** The current source, said in words, for a picker's summary line. */
export function sourceLabel(lang: UiLang, source: ImageSource | null) {
  if (!source) return tri(lang, "Nenhuma imagem", "No image", "Ninguna imagen");
  if (source.kind === "media")
    return tri(lang, "Imagem enviada", "Uploaded image", "Imagen subida");
  if (source.kind === "screenshot") return uiText(lang).shot;
  return `${uiText(lang).coverOf} ${slugTitle(source.slug)}`;
}
