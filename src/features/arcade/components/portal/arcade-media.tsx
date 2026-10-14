"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { ImageUp, LoaderCircle, Trash2 } from "lucide-react";
import {
  MEDIA_SLOTS,
  type ArcadeMedia as Media,
  type ArcadeMediaKind,
  type ArcadeOwnerView,
  type MediaDeleteResponse,
  type MediaResponse,
} from "@/features/arcade/contracts";
import {
  formError,
  portalCard,
  portalSecondary,
} from "@/features/developers/components/portal/portal-ui";
import { getMediaUrl } from "@/features/media/media-url";
import { arcadeMediaRefusal } from "@/features/arcade/refusal-messages";
import { ApiError, api } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  arcadePath,
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import { listingSource } from "./portal-rules";

/**
 * The store page's images: the icon and the tile (square, the avatar
 * preset), the cover and up to six screenshots (wide, static). Each goes up
 * on its own and lands in the draft, so it is reviewed with the rest of the
 * page. The slots show the revision the editor shows; when there is no draft
 * yet, the first change makes one from it, images included. Only a game
 * with no store page at all has nothing to attach them to.
 */

type Slot = { kind: ArcadeMediaKind; position: number };

const SQUARE_TYPES = "image/png,image/jpeg,image/webp,image/gif,image/avif";
const WIDE_TYPES = "image/png,image/jpeg,image/webp,image/avif";

function slotLabel(slot: Slot, lang: UiLang) {
  switch (slot.kind) {
    case "icon":
      return tri(lang, "Ícone", "Icon", "Ícono");
    case "tile":
      return tri(lang, "Miniatura", "Tile", "Miniatura");
    case "cover":
      return tri(lang, "Capa", "Cover", "Portada");
    default:
      return tri(
        lang,
        `Captura ${slot.position + 1}`,
        `Screenshot ${slot.position + 1}`,
        `Captura ${slot.position + 1}`,
      );
  }
}

function MediaSlot({
  lang,
  slot,
  media,
  busy,
  onUpload,
  onRemove,
}: {
  lang: UiLang;
  slot: Slot;
  media: Media | undefined;
  busy: boolean;
  onUpload: (file: File) => void;
  onRemove: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const square = slot.kind === "icon" || slot.kind === "tile";
  const label = slotLabel(slot, lang);
  return (
    <div
      className="flex min-w-0 flex-col gap-2"
      data-media-slot={`${slot.kind}-${slot.position}`}
    >
      <span className="text-12 font-semibold text-dim">{label}</span>
      <div
        className={cn(
          "relative grid w-full place-items-center overflow-hidden rounded-12 border border-dashed border-line-strong bg-inset",
          square ? "aspect-square max-w-36" : "aspect-video",
          media && "border-solid border-line",
        )}
      >
        {media ? (
          <Image
            src={getMediaUrl(media.image_url)}
            alt=""
            fill
            sizes={square ? "144px" : "(min-width: 1024px) 320px, 90vw"}
            className="size-full object-cover"
          />
        ) : (
          <ImageUp size={20} className="text-muted" aria-hidden />
        )}
        {busy && (
          <span className="absolute inset-0 grid place-items-center bg-overlay/60">
            <LoaderCircle className="spin text-fg" size={18} />
          </span>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={square ? SQUARE_TYPES : WIDE_TYPES}
        className="sr-only"
        tabIndex={-1}
        aria-label={tri(
          lang,
          `Escolher ${label}`,
          `Choose ${label}`,
          `Elegir ${label}`,
        )}
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) onUpload(file);
          event.target.value = "";
        }}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={cn(portalSecondary, "min-h-9 px-3")}
          disabled={busy}
          data-ui
          onClick={() => input.current?.click()}
        >
          <ImageUp size={14} aria-hidden />
          {media
            ? tri(lang, "Trocar", "Replace", "Cambiar")
            : tri(lang, "Enviar", "Upload", "Subir")}
        </button>
        {media && (
          <button
            type="button"
            className={cn(portalSecondary, "min-h-9 px-3")}
            disabled={busy}
            aria-label={tri(
              lang,
              `Remover ${label}`,
              `Remove ${label}`,
              `Quitar ${label}`,
            )}
            data-ui
            onClick={onRemove}
          >
            <Trash2 size={14} aria-hidden />
          </button>
        )}
      </div>
    </div>
  );
}

export function ArcadeMedia({
  lang,
  app,
}: {
  lang: UiLang;
  app: ArcadeOwnerView;
}) {
  const { appId, storeMedia, refresh } = useArcadePortal();
  // Slots go up one by one but may overlap: each keeps its own spinner.
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const source = listingSource(app);
  const media = source?.media ?? [];
  const find = (slot: Slot) =>
    media.find(
      (one) => one.kind === slot.kind && one.position === slot.position,
    );
  const key = (slot: Slot) => `${slot.kind}-${slot.position}`;
  const hold = (slot: Slot, on: boolean) =>
    setBusy((current) => {
      const next = new Set(current);
      if (on) next.add(key(slot));
      else next.delete(key(slot));
      return next;
    });

  /**
   * One slot changed, on the newest copy of the draft, so an upload that
   * finishes after another keeps both. The first change makes the draft,
   * which only a read can bring.
   */
  function replace(slot: Slot, next: Media | null) {
    if (!storeMedia(slot, next)) void refresh();
  }

  /** A refusal, with the image's own reason when the route gave one. */
  function refused(error: unknown) {
    const failed = portalFailure(error, lang);
    const detail = error instanceof ApiError ? error.extra.detail : undefined;
    const said = arcadeMediaRefusal(
      failed.reason,
      typeof detail === "string" ? detail : null,
      lang,
    );
    setFailure(said ? { ...failed, message: said } : failed);
  }

  async function upload(slot: Slot, file: File) {
    hold(slot, true);
    setFailure(null);
    const form = new FormData();
    form.set("kind", slot.kind);
    form.set("position", String(slot.position));
    form.set("file", file);
    try {
      const { data } = await api.post<MediaResponse>(
        arcadePath(appId, "/media"),
        form,
      );
      replace(slot, data);
    } catch (error) {
      refused(error);
    } finally {
      hold(slot, false);
    }
  }

  async function remove(slot: Slot) {
    hold(slot, true);
    setFailure(null);
    try {
      await api.delete<MediaDeleteResponse>(
        arcadePath(appId, `/media?kind=${slot.kind}&position=${slot.position}`),
      );
      replace(slot, null);
    } catch (error) {
      refused(error);
    } finally {
      hold(slot, false);
    }
  }

  const square: Slot[] = [
    { kind: "icon", position: 0 },
    { kind: "tile", position: 0 },
  ];
  const wide: Slot[] = [
    { kind: "cover", position: 0 },
    ...Array.from({ length: MEDIA_SLOTS.screenshot }, (_, position) => ({
      kind: "screenshot" as const,
      position,
    })),
  ];

  return (
    <section
      className={cn(portalCard, "flex flex-col gap-5 p-5 sm:p-6")}
      aria-labelledby="arcade-media"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="arcade-media" className="text-17 font-semibold text-fg">
          {tri(lang, "Imagens", "Images", "Imágenes")}
        </h2>
        <p className="text-13 leading-relaxed text-dim">
          {tri(
            lang,
            "O ícone e a miniatura são quadrados; a capa e as capturas, horizontais. Elas entram no rascunho e são revisadas com ele.",
            "The icon and the tile are square; the cover and the screenshots, wide. They go into the draft and are reviewed with it.",
            "El ícono y la miniatura son cuadrados; la portada y las capturas, horizontales. Entran en el borrador y se revisan con él.",
          )}
        </p>
      </div>
      {!source ? (
        <p className="rounded-12 border border-dashed border-line-strong px-4 py-6 text-center text-13 text-muted">
          {tri(
            lang,
            "Salve o rascunho para enviar imagens.",
            "Save the draft to upload images.",
            "Guarda el borrador para subir imágenes.",
          )}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:max-w-96">
            {square.map((slot) => (
              <MediaSlot
                key={key(slot)}
                lang={lang}
                slot={slot}
                media={find(slot)}
                busy={busy.has(key(slot))}
                onUpload={(file) => void upload(slot, file)}
                onRemove={() => void remove(slot)}
              />
            ))}
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {wide.map((slot) => (
              <MediaSlot
                key={key(slot)}
                lang={lang}
                slot={slot}
                media={find(slot)}
                busy={busy.has(key(slot))}
                onUpload={(file) => void upload(slot, file)}
                onRemove={() => void remove(slot)}
              />
            ))}
          </div>
        </>
      )}
      {failure && (
        <p className={formError} role="alert">
          {failure.message}
        </p>
      )}
    </section>
  );
}
