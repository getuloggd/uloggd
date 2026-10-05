"use client";

import * as Dialog from "@/components/ui/dialog";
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
  const closeTimer = useRef<number | null>(null);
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
      if (closeTimer.current) window.clearTimeout(closeTimer.current);
      abort.current?.abort();
    };
  }, []);

  function close() {
    if (!open || saving.current || closing.current) return;
    closing.current = true;
    setOpen(false);
    const delay = window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? 0
      : 150;
    closeTimer.current = window.setTimeout(onClose, delay);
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

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="profile-crop-backdrop" />
        <Dialog.Content className="profile-crop-modal">
          <header>
            <div>
              <Dialog.Title>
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
              <Dialog.Description>
                {tri(
                  lang,
                  "Arraste e redimensione a área que será exibida.",
                  "Move and resize the area that will be displayed.",
                  "Mueve y redimensiona el área que se mostrará.",
                )}
              </Dialog.Description>
            </div>
            <Dialog.Close aria-label={t.close} disabled={pending}>
              <X size={18} />
            </Dialog.Close>
          </header>
          <div className={`profile-crop-stage crop-${kind}`}>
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
            <div className="profile-crop-progress">
              <ImageUploadProgress state={progress} lang={lang} />
            </div>
          )}
          {error && (
            <p className="profile-crop-error" role="alert">
              <AlertTriangle size={18} aria-hidden />
              {error}
            </p>
          )}
          <footer>
            <button type="button" onClick={close} disabled={pending}>
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={save}
              disabled={!completed || pending}
            >
              {pending ? (
                <LoaderCircle className="spin" size={15} />
              ) : (
                <Check size={15} />
              )}
              {tri(lang, "Salvar imagem", "Save image", "Guardar imagen")}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
