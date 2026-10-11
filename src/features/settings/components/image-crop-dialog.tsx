"use client";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import "react-image-crop/dist/ReactCrop.css";
import { profileImageError } from "@/features/media/profile-image-error";
import { AlertTriangle, Check, LoaderCircle, X } from "lucide-react";
import { useCallback, useRef, useState } from "react";
import { useEffect } from "react";
import {
  PROFILE_IMAGE_ASPECT,
  cropFromPercent,
} from "@/features/media/profile-crop";
import {
  ImageUploadProgress,
  postWithProgress,
  type ImageUploadState,
} from "./image-upload-progress";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { settingsErrorClass } from "./settings-card";
import ReactCrop, {
  centerCrop,
  makeAspectCrop,
  type Crop,
  type PercentCrop,
} from "react-image-crop";

export function ImageCropDialog({
  source,
  file,
  kind,
  lang,
  onClose,
  onSaved,
}: {
  source: string;
  file: File;
  kind: "avatar" | "banner";
  lang: UiLang;
  onClose: () => void;
  onSaved: (url: string) => void;
}) {
  const t = uiText(lang);
  const aspect = PROFILE_IMAGE_ASPECT[kind];
  const imageRef = useRef<HTMLImageElement>(null);
  const [open, setOpen] = useState(true);
  const [crop, setCrop] = useState<Crop>();
  // The selection in percent of the image: the canonical crop. A pixel crop
  // divided by the displayed size used the browser's rounded layout width,
  // which put a selection against an edge at 100.1% and the server refused
  // a crop the cropper had drawn as valid.
  const [completed, setCompleted] = useState<PercentCrop>();
  const [minimum, setMinimum] = useState({ width: 1, height: 1 });
  const [pending, setPending] = useState(false);
  const [progress, setProgress] = useState<ImageUploadState | null>(null);
  const abort = useRef<AbortController | null>(null);
  const saving = useRef(false);
  const closing = useRef(false);
  const live = useRef(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      abort.current?.abort();
    };
  }, []);

  // Closing only starts the exit; the parent unmounts the dialog once Base UI
  // says the exit has finished (onOpenChangeComplete). A timer used to guess
  // that length, and it was the old stylesheet's, shorter than the skin's.
  function close() {
    if (!open || saving.current || closing.current) return;
    closing.current = true;
    setOpen(false);
  }

  const load = useCallback(
    (event: React.SyntheticEvent<HTMLImageElement>) => {
      const image = event.currentTarget;
      // The image's own pixels, not its rounded layout box, so the starting
      // selection is exactly the required shape.
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      const centered = centerCrop(
        makeAspectCrop({ unit: "%", width: 90 }, aspect, width, height),
        width,
        height,
      );
      setCrop(centered);
      setCompleted(centered);
      // The smallest selection the server can cut in this shape is one
      // 8 x 3 (banner) or 1 x 1 (avatar) block of the original's pixels, so
      // the cropper cannot draw anything smaller.
      const scale = image.width / width;
      setMinimum({
        width: Math.ceil((kind === "banner" ? 8 : 1) * scale),
        height: Math.ceil((kind === "banner" ? 3 : 1) * scale),
      });
    },
    [aspect, kind],
  );

  async function save() {
    if (!completed || !imageRef.current || saving.current || closing.current)
      return;
    saving.current = true;
    setPending(true);
    setError(null);
    try {
      const geometry = cropFromPercent(completed);
      const body = new FormData();
      body.append("kind", kind);
      body.append("image", file, file.name);
      body.append("crop", JSON.stringify(geometry));
      const controller = new AbortController();
      abort.current = controller;
      setProgress({ kind, preview: source, phase: "sending", progress: 0 });
      const response = await postWithProgress(
        "/api/profile/image",
        body,
        (value) =>
          setProgress((current) =>
            current ? { ...current, progress: value } : current,
          ),
        () =>
          setProgress((current) =>
            current
              ? { ...current, phase: "validating", progress: 100 }
              : current,
          ),
        (phase) =>
          setProgress((current) => (current ? { ...current, phase } : current)),
        controller.signal,
      );
      const result = response.json as {
        url?: string;
        error?: string;
        retryAfter?: number;
      };
      if (!live.current) return;
      if (!response.ok || !result.url) {
        setError(profileImageError(lang, result.error, result.retryAfter));
        return;
      }
      saving.current = false;
      onSaved(result.url);
      close();
    } catch (reason) {
      if (!live.current) return;
      // Stopped by the person, not failed: back to the crop, nothing to say.
      if (reason instanceof Error && reason.message === "cancelled") return;
      setError(
        profileImageError(
          lang,
          reason instanceof Error ? reason.message : undefined,
        ),
      );
    } finally {
      saving.current = false;
      if (!live.current) return;
      setProgress(null);
      setPending(false);
    }
  }

  // Only while the bytes are still travelling. Once the server has the whole
  // file it carries on checking and saving it whether or not this page is
  // listening, so a cancel then would say "nothing changed" about a picture
  // that is about to.
  const cancellable = progress?.phase === "sending";

  function cancelUpload() {
    if (cancellable) abort.current?.abort();
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => !next && close()}
      onOpenChangeComplete={(next) => !next && onClose()}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        {/* A definite height, not only a maximum: the stage below is a size
            container (the cropper is held to 100cqw x 100cqh of it), and a
            size container in a column that only grows to fit has no height of
            its own to measure. */}
        <Dialog.Content
          className={dialogPopupClass({
            size: "lg",
            className: "h-[calc(100dvh-20px)] sm:h-[min(88dvh,760px)]",
          })}
        >
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>
                {kind === "avatar"
                  ? tri(
                      lang,
                      "Ajustar avatar",
                      "Crop avatar",
                      "Recortar avatar",
                    )
                  : tri(
                      lang,
                      "Ajustar banner",
                      "Crop banner",
                      "Recortar banner",
                    )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Arraste e redimensione a área que será exibida.",
                  "Move and resize the area that will be displayed.",
                  "Mueve y redimensiona el área que se mostrará.",
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              disabled={pending}
              data-ui
            >
              <X size={18} />
            </Dialog.Close>
          </header>
          {/* The class is the cropper's container: profile.css holds the two
              rules that size react-image-crop's own elements against it. */}
          <div className="profile-crop-stage grid min-h-0 flex-auto place-items-center overflow-hidden rounded-12 bg-inset p-3 @container-size sm:p-5">
            <ReactCrop
              crop={crop}
              onChange={(_, percent) => setCrop(percent)}
              onComplete={(_, percent) => setCompleted(percent)}
              aspect={aspect}
              minWidth={minimum.width}
              minHeight={minimum.height}
              circularCrop={kind === "avatar"}
              disabled={pending}
              keepSelection
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img ref={imageRef} src={source} alt="" onLoad={load} />
            </ReactCrop>
          </div>
          {progress && (
            <div className="profile-crop-progress relative h-18 flex-none overflow-hidden rounded-10 border border-edge">
              <ImageUploadProgress state={progress} lang={lang} />
            </div>
          )}
          {error && (
            <p className={cn(settingsErrorClass, "flex-none")} role="alert">
              <AlertTriangle
                size={15}
                className="mt-px flex-none"
                aria-hidden
              />
              {error}
            </p>
          )}
          <footer className={cn(dialogFooterClass, "flex-none")}>
            {pending ? (
              <button
                type="button"
                className={dialogActionClass()}
                onClick={cancelUpload}
                disabled={!cancellable}
                data-ui
              >
                {cancellable
                  ? tri(
                      lang,
                      "Cancelar envio",
                      "Cancel upload",
                      "Cancelar subida",
                    )
                  : tri(lang, "Processando…", "Processing…", "Procesando…")}
              </button>
            ) : (
              <button
                type="button"
                className={dialogActionClass()}
                onClick={close}
                data-ui
              >
                {t.cancel}
              </button>
            )}
            <button
              type="button"
              className={dialogActionClass({ tone: "primary" })}
              onClick={save}
              disabled={!completed || pending}
              aria-busy={pending || undefined}
              data-ui
            >
              {pending ? (
                <LoaderCircle className="spin" size={15} aria-hidden />
              ) : (
                <Check size={15} aria-hidden />
              )}
              {tri(lang, "Salvar imagem", "Save image", "Guardar imagen")}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
