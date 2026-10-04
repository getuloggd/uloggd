import { Check, LoaderCircle } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

export type ImageUploadState = {
  kind: "avatar" | "banner";
  /** The chosen file, drawn in place while it travels. */
  preview: string;
  phase: "sending" | "processing" | "done";
  /** Bytes sent, 0 to 100, while sending. */
  progress: number;
};

/**
 * What an upload is doing, over the picture it will become.
 *
 * An animated image is sent as it is and then checked and converted frame by
 * frame on the server, which takes several seconds for a large GIF. Nothing
 * on screen used to change in that time, so it read as broken. The picture
 * appears at once, dimmed, with the stage named: sending with how much has
 * gone, then processing, then a check when it is in place.
 */
export function ImageUploadProgress({
  state,
  lang,
  compact = false,
}: {
  state: ImageUploadState;
  lang: UiLang;
  /** The round avatar: the icon and the percentage, the rest read aloud. */
  compact?: boolean;
}) {
  const label =
    state.phase === "sending"
      ? // No number until the browser reports one: a "0%" that does not move
        // reads as stuck, which is the thing this exists to avoid.
        tri(lang, "Enviando", "Uploading", "Subiendo") +
        (state.progress > 0 ? ` ${state.progress}%` : "")
      : state.phase === "processing"
        ? tri(
            lang,
            "Processando a imagem",
            "Processing the image",
            "Procesando la imagen",
          )
        : tri(lang, "Imagem atualizada", "Image updated", "Imagen actualizada");
  return (
    <div
      className="image-upload-progress"
      data-phase={state.phase}
      data-compact={compact || undefined}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={state.preview} alt="" />
      <span className="image-upload-progress-badge">
        {state.phase === "done" ? (
          <Check size={14} aria-hidden />
        ) : (
          <LoaderCircle className="spin" size={14} aria-hidden />
        )}
        {compact ? (
          state.phase === "sending" &&
          state.progress > 0 && <span aria-hidden>{state.progress}%</span>
        ) : (
          <span aria-hidden>{label}</span>
        )}
      </span>
      {state.phase === "sending" && (
        <span
          className="image-upload-progress-bar"
          style={{ width: `${state.progress}%` }}
          aria-hidden
        />
      )}
      {state.phase === "processing" && !compact && (
        <small className="image-upload-progress-hint">
          {tri(
            lang,
            "GIFs animados levam alguns segundos.",
            "Animated GIFs take a few seconds.",
            "Los GIF animados tardan unos segundos.",
          )}
        </small>
      )}
    </div>
  );
}

/**
 * A form post that reports how much of its body has gone, which `fetch`
 * cannot do. Resolves with the status and the parsed answer.
 */
export function postWithProgress(
  url: string,
  body: FormData,
  onSent: (percent: number) => void,
  onUploaded: () => void,
): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "json";
    let uploaded = false;
    const sent = () => {
      if (uploaded) return;
      uploaded = true;
      onUploaded();
    };
    request.upload.onprogress = (event) => {
      if (!event.lengthComputable) return;
      const percent = Math.min(
        100,
        Math.round((event.loaded / event.total) * 100),
      );
      onSent(percent);
      // Some browsers report the last chunk without a separate load event.
      if (percent >= 100) sent();
    };
    request.upload.onload = sent;
    request.onload = () =>
      resolve({
        ok: request.status >= 200 && request.status < 300,
        json: (request.response ?? {}) as Record<string, unknown>,
      });
    request.onerror = () => reject(new Error("network"));
    request.send(body);
  });
}
