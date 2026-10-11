"use client";

import * as Dialog from "@/components/ui/dialog";
import Image from "next/image";
import {
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Play,
  X,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import { useId, useState } from "react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

export type LightboxItem = {
  id: string;
  /** The picture: the image itself, or a video's poster frame. */
  url: string;
  alt?: string;
  label?: string;
  /**
   * A YouTube video, played in the viewer in place of the picture. Only the
   * one on screen is an iframe: a gallery of live players is a gallery of
   * pages loading at once.
   */
  youtubeId?: string;
};

/** Where a YouTube video plays inside the site, without its tracking cookies. */
export function youtubeEmbedUrl(id: string) {
  return `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0`;
}

/** The frame YouTube publishes for every video, at a size a tile can use. */
export function youtubePosterUrl(id: string) {
  return `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
}

/** Shared cinematic viewer for game media and community screenshots. */
export function MediaLightbox({
  items,
  active,
  onActiveChange,
  lang,
  title,
  subtitle,
  unoptimized = false,
}: {
  items: LightboxItem[];
  active: number | null;
  onActiveChange: (active: number | null) => void;
  lang: UiLang;
  title: string;
  subtitle?: string;
  unoptimized?: boolean;
}) {
  const t = uiText(lang);
  const subtitleId = useId();
  const current = active === null ? null : items[active];
  const [zoomed, setZoomed] = useState(false);
  // A set that mixes pictures and videos is walked as "media"; one of
  // pictures only keeps the words it always had.
  const mixed = items.some((item) => item.youtubeId);
  const move = (direction: number) => {
    if (active === null || items.length < 2) return;
    setZoomed(false);
    onActiveChange((active + direction + items.length) % items.length);
  };

  return (
    <Dialog.Root
      open={Boolean(current)}
      onOpenChange={(open) => {
        if (!open) {
          setZoomed(false);
          onActiveChange(null);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="media-lightbox-backdrop" />
        <Dialog.Content
          className="media-lightbox"
          aria-describedby={subtitle ? subtitleId : undefined}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") move(-1);
            if (event.key === "ArrowRight") move(1);
          }}
        >
          <header className="media-lightbox-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {subtitle && (
                <Dialog.Description id={subtitleId}>
                  {subtitle}
                </Dialog.Description>
              )}
            </div>
            <div className="media-lightbox-actions">
              {current?.youtubeId ? (
                <a
                  href={`https://www.youtube.com/watch?v=${current.youtubeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={tri(
                    lang,
                    "Abrir vídeo no YouTube",
                    "Open video on YouTube",
                    "Abrir vídeo en YouTube",
                  )}
                >
                  <ExternalLink size={18} />
                </a>
              ) : current ? (
                <>
                  <a
                    href={current.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={tri(
                      lang,
                      "Abrir imagem original",
                      "Open original image",
                      "Abrir imagen original",
                    )}
                  >
                    <ExternalLink size={18} />
                  </a>
                  <button
                    type="button"
                    onClick={() => setZoomed((value) => !value)}
                    aria-label={
                      zoomed
                        ? tri(
                            lang,
                            "Reduzir imagem",
                            "Zoom out",
                            "Alejar imagen",
                          )
                        : tri(
                            lang,
                            "Ampliar imagem",
                            "Zoom in",
                            "Ampliar imagen",
                          )
                    }
                    aria-pressed={zoomed}
                  >
                    {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
                  </button>
                </>
              ) : null}
              <Dialog.Close
                aria-label={t.close}
                onClick={() => setZoomed(false)}
              >
                <X size={20} />
              </Dialog.Close>
            </div>
          </header>
          {current?.youtubeId ? (
            <div className="media-lightbox-stage" tabIndex={-1}>
              {/* Keyed by the video, so walking to the next item stops this
                  one instead of leaving it playing behind the new one. */}
              <iframe
                key={current.youtubeId}
                className="absolute inset-0 size-full border-0"
                src={youtubeEmbedUrl(current.youtubeId)}
                title={current.label ?? current.alt ?? title}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
          ) : (
            <div
              className="media-lightbox-stage"
              data-context-kind="image"
              data-context-title={current?.alt || title}
              data-context-href={current?.url}
              tabIndex={-1}
              data-zoomed={zoomed || undefined}
            >
              {current && (
                <Image
                  src={current.url}
                  alt={current.alt ?? title}
                  fill
                  sizes="100vw"
                  priority
                  unoptimized={unoptimized}
                  onClick={() => setZoomed((value) => !value)}
                />
              )}
            </div>
          )}
          {items.length > 1 && active !== null && (
            <>
              <button
                className="media-lightbox-prev"
                type="button"
                aria-label={
                  mixed
                    ? tri(
                        lang,
                        "Mídia anterior",
                        "Previous item",
                        "Elemento anterior",
                      )
                    : tri(
                        lang,
                        "Imagem anterior",
                        "Previous image",
                        "Imagen anterior",
                      )
                }
                onClick={() => move(-1)}
              >
                <ChevronLeft size={24} />
              </button>
              <button
                className="media-lightbox-next"
                type="button"
                aria-label={
                  mixed
                    ? tri(
                        lang,
                        "Próxima mídia",
                        "Next item",
                        "Elemento siguiente",
                      )
                    : tri(
                        lang,
                        "Próxima imagem",
                        "Next image",
                        "Imagen siguiente",
                      )
                }
                onClick={() => move(1)}
              >
                <ChevronRight size={24} />
              </button>
            </>
          )}
          <footer className="media-lightbox-footer">
            {/* Announced as it changes, so walking the set with the arrow
                keys says where you are without moving focus. */}
            <div className="media-lightbox-caption" aria-live="polite">
              <strong>{current?.label ?? current?.alt ?? title}</strong>
              {items.length > 1 && active !== null && (
                <span>
                  {active + 1} / {items.length}
                </span>
              )}
            </div>
            {items.length > 1 && (
              <div
                className="media-lightbox-pages"
                aria-label={
                  mixed
                    ? tri(
                        lang,
                        "Escolher mídia",
                        "Choose item",
                        "Elegir elemento",
                      )
                    : tri(
                        lang,
                        "Escolher imagem",
                        "Choose image",
                        "Elegir imagen",
                      )
                }
              >
                {items.map((item, index) => (
                  <button
                    key={item.id}
                    type="button"
                    aria-label={
                      item.youtubeId
                        ? `${tri(lang, "Ver vídeo", "Watch video", "Ver vídeo")}: ${item.label ?? item.alt ?? index + 1}`
                        : `${tri(lang, "Ver imagem", "View image", "Ver imagen")} ${index + 1}`
                    }
                    aria-current={active === index ? "true" : undefined}
                    onClick={() => {
                      setZoomed(false);
                      onActiveChange(index);
                    }}
                  >
                    <Image
                      src={item.url}
                      alt=""
                      fill
                      sizes="64px"
                      unoptimized={unoptimized || Boolean(item.youtubeId)}
                    />
                    {item.youtubeId && (
                      <Play
                        size={14}
                        fill="currentColor"
                        aria-hidden
                        className="absolute top-1/2 left-1/2 z-1 -translate-1/2 text-white drop-shadow-sm"
                      />
                    )}
                    <span>{index + 1}</span>
                  </button>
                ))}
              </div>
            )}
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
