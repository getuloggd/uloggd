"use client";
import { getMediaUrl } from "@/features/media/media-url";

import { api, settle } from "@/shared/api/api-client";
import type { ApiState } from "@/shared/hooks/use-api";
import { LoadError } from "@/components/ui/load-error";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { History, LoaderCircle, Undo2, X } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * The last few avatars or banners, so switching back is one tap.
 *
 * Changing a profile picture used to destroy the old one, and people swap them
 * for a season or a joke and want the previous one back. Five slots is enough
 * for "the one before this" and "the one I actually like" without becoming an
 * archive nobody curates.
 *
 * Private to its owner. These are pictures someone chose to stop showing, and
 * the list of them is a record of how they have presented themselves over time.
 *
 * The read belongs to the settings panel rather than to this strip: an upload
 * there puts the previous picture in here, and the panel asks again when it
 * happens instead of the strip waiting for a reload.
 */
export type ImageHistorySlot = {
  id: string;
  image_url: string;
  created_at: string;
};

/** How long a forgotten picture can still be brought back. */
const UNDO_MS = 6000;

export function ProfileImageHistory({
  kind,
  read,
  current,
  onSelect,
  lang,
}: {
  kind: "AVATAR" | "BANNER";
  read: ApiState<{ data: ImageHistorySlot[] }>;
  current: string | null;
  /** Applies a slot. The parent owns the write, since it owns the form. */
  onSelect: (url: string) => Promise<void> | void;
  lang: UiLang;
}) {
  const slots = read.payload?.data ?? [];
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // Forgetting deletes the stored picture for good, so it waits a moment
  // first: the slot leaves at once, and "Desfazer" brings it back until the
  // delete is actually sent.
  const [forgotten, setForgotten] = useState<ImageHistorySlot | null>(null);
  const forgetTimer = useRef<number | null>(null);
  const waiting = useRef<ImageHistorySlot | null>(null);
  const { reload } = read;

  async function commitForget(slot: ImageHistorySlot) {
    const { error } = await settle(
      api.delete<{ data: unknown }>(`/profile/images/${slot.id}`),
    );
    setFailed(Boolean(error));
    reload();
  }

  // Leaving the tab while the undo is still open sends the delete: it is what
  // was asked for, and dropping it would bring the picture back unannounced.
  useEffect(
    () => () => {
      if (forgetTimer.current !== null)
        window.clearTimeout(forgetTimer.current);
      const slot = waiting.current;
      if (slot)
        void settle(
          api.delete<{ data: unknown }>(`/profile/images/${slot.id}`),
        );
    },
    [],
  );

  function forget(slot: ImageHistorySlot) {
    if (pending) return;
    // A second forget sends the first one now rather than queueing two undos.
    const previous = waiting.current;
    if (forgetTimer.current !== null) window.clearTimeout(forgetTimer.current);
    if (previous) void commitForget(previous);
    waiting.current = slot;
    setForgotten(slot);
    setFailed(false);
    forgetTimer.current = window.setTimeout(() => {
      forgetTimer.current = null;
      waiting.current = null;
      setForgotten(null);
      void commitForget(slot);
    }, UNDO_MS);
  }

  function undo() {
    if (forgetTimer.current !== null) window.clearTimeout(forgetTimer.current);
    forgetTimer.current = null;
    waiting.current = null;
    setForgotten(null);
  }

  async function apply(slot: ImageHistorySlot) {
    if (pending) return;
    setPending(slot.id);
    setFailed(false);
    try {
      // The panel asks for the list again once the picture has changed.
      await onSelect(getMediaUrl(slot.image_url));
    } catch {
      setFailed(true);
    } finally {
      setPending(null);
    }
  }

  const banner = kind === "BANNER";
  const label = (
    <span className="inline-flex items-center gap-1.25 text-10 font-semibold tracking-[0.04em] text-muted uppercase">
      <History size={13} aria-hidden />
      {tri(lang, "Usadas antes", "Used before", "Usadas antes")}
    </span>
  );
  const frame = "grid gap-1.75 px-4 pt-1 pb-3.5 sm:px-5";

  // The row keeps its place while the list is on its way, so the cards under
  // it do not jump down once it arrives.
  if (read.loading && !read.payload)
    return (
      <div className={frame} aria-hidden>
        {label}
        <div className="flex gap-2">
          {Array.from({ length: 3 }, (_, index) => (
            <span
              key={index}
              className={cn(
                "skeleton-block h-11 rounded-9",
                banner ? "w-21" : "w-11",
              )}
            />
          ))}
        </div>
      </div>
    );

  // The one on the profile right now is not offered as something to switch to.
  const offered = slots.filter(
    (slot) =>
      getMediaUrl(slot.image_url) !== current && slot.id !== forgotten?.id,
  );
  if (offered.length === 0 && !read.error && !failed && !forgotten) return null;

  return (
    <div className={frame} data-kind={kind.toLowerCase()}>
      {read.error != null && (
        <LoadError
          lang={lang}
          onRetry={reload}
          what={tri(
            lang,
            "as imagens anteriores",
            "the previous images",
            "las imágenes anteriores",
          )}
        />
      )}
      {failed && (
        <p className="m-0 text-11 text-danger" role="alert">
          {tri(
            lang,
            "Não foi possível atualizar esta imagem. Tente novamente.",
            "Could not update this image. Try again.",
            "No se pudo actualizar esta imagen. Intenta de nuevo.",
          )}
        </p>
      )}
      {label}
      {offered.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0 pointer-coarse:gap-3">
          {offered.map((slot) => (
            <li key={slot.id} className="relative">
              <button
                type="button"
                className={cn(
                  "relative grid h-11 place-items-center overflow-hidden rounded-9 border border-control bg-panel p-0 text-muted transition-colors duration-(--motion-quick) hover:not-disabled:border-brand focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright disabled:cursor-not-allowed",
                  banner ? "w-21" : "w-11",
                )}
                data-ui
                onClick={() => void apply(slot)}
                disabled={pending !== null}
                aria-label={tri(
                  lang,
                  "Usar esta imagem novamente",
                  "Use this image again",
                  "Usar esta imagen de nuevo",
                )}
              >
                {pending === slot.id ? (
                  <LoaderCircle className="spin" size={16} aria-hidden />
                ) : (
                  <Image
                    src={getMediaUrl(slot.image_url)}
                    alt=""
                    fill
                    sizes="84px"
                    className="object-cover"
                    unoptimized
                  />
                )}
              </button>
              {/* 20px to see, 40px to hit on a touch screen: the hit area
                  grows outward, away from the picture it sits on. */}
              <button
                type="button"
                className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full border border-control bg-page p-0 text-muted transition-colors duration-(--motion-quick) after:absolute after:-inset-1.5 after:content-[''] hover:not-disabled:border-danger hover:not-disabled:text-danger focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright pointer-coarse:after:-inset-2.5"
                data-ui
                onClick={() => forget(slot)}
                disabled={pending !== null}
                aria-label={tri(
                  lang,
                  "Esquecer esta imagem",
                  "Forget this image",
                  "Olvidar esta imagen",
                )}
              >
                <X size={11} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {forgotten && (
        <p
          className="m-0 flex flex-wrap items-center gap-2 text-11 text-dim"
          role="status"
        >
          {tri(
            lang,
            "Imagem esquecida.",
            "Image forgotten.",
            "Imagen olvidada.",
          )}
          <button
            type="button"
            className="inline-flex min-h-10 items-center gap-1.5 rounded-8 px-2 text-11 font-semibold text-brand-bright transition-colors duration-(--motion-quick) hover:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright"
            data-ui
            onClick={undo}
          >
            <Undo2 size={13} aria-hidden />
            {tri(lang, "Desfazer", "Undo", "Deshacer")}
          </button>
        </p>
      )}
    </div>
  );
}
