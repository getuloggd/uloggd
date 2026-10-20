import { Check, LoaderCircle } from "lucide-react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { noticeStaleAccount, viewerHeaders } from "@/shared/api/viewer-fetch";
export type UploadPhase =
  "validating" | "cropping" | "optimizing" | "screening" | "publishing";

export type ImageUploadState = {
  kind: "avatar" | "banner";
  /** The chosen file, drawn in place while it travels. */
  preview: string;
  phase: "sending" | "processing" | UploadPhase | "done";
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
  const sending = tri(lang, "Enviando", "Uploading", "Subiendo");
  // What is read aloud: the stage, without the percentage. A polite live
  // region that changed with every percent would talk over everything else.
  const stage =
    state.phase === "sending"
      ? sending
      : state.phase !== "done"
        ? tri(
            lang,
            {
              validating: "Validando o arquivo",
              cropping: "Aplicando o recorte",
              optimizing: "Otimizando a imagem",
              screening: "Verificando o conteúdo",
              publishing: "Salvando a imagem",
              processing: "Processando a imagem",
            }[state.phase],
            {
              validating: "Validating file",
              cropping: "Applying crop",
              optimizing: "Optimizing image",
              screening: "Checking content",
              publishing: "Saving image",
              processing: "Processing image",
            }[state.phase],
            {
              validating: "Validando archivo",
              cropping: "Aplicando recorte",
              optimizing: "Optimizando imagen",
              screening: "Verificando contenido",
              publishing: "Guardando imagen",
              processing: "Procesando imagen",
            }[state.phase],
          )
        : tri(lang, "Imagem atualizada", "Image updated", "Imagen actualizada");
  // What is shown. No number until the browser reports one: a "0%" that does
  // not move reads as stuck, which is the thing this exists to avoid.
  const label =
    state.phase === "sending" && state.progress > 0
      ? `${sending} ${state.progress}%`
      : stage;
  // The stage is text inside the live region rather than its aria-label:
  // screen readers announce what a live region says, not what it is called.
  return (
    <div
      className="image-upload-progress"
      data-phase={state.phase}
      data-compact={compact || undefined}
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">{stage}</span>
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
 * cannot do: the share, and the bytes behind it for a caller that counts
 * them (the gallery's upload queue says "2,1 de 6,8 MB" and the time left).
 * Resolves with the status and the parsed answer.
 */
export function postWithProgress(
  url: string,
  body: FormData,
  onSent: (percent: number, loaded: number, total: number) => void,
  onUploaded: () => void,
  onPhase?: (phase: UploadPhase) => void,
  signal?: AbortSignal,
): Promise<{ ok: boolean; json: Record<string, unknown> }> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open("POST", url);
    request.responseType = "text";
    // The account this page was rendered for, as `viewerFetch` names it.
    for (const [name, value] of Object.entries(viewerHeaders()))
      request.setRequestHeader(name, value);
    if (onPhase) request.setRequestHeader("Accept", "application/x-ndjson");
    let offset = 0;
    let final: { status: number; result: Record<string, unknown> } | undefined;
    const read = () => {
      if (
        !onPhase ||
        !request.getResponseHeader("Content-Type")?.includes("ndjson")
      )
        return;
      const text = request.responseText;
      if (text.length > 65536) {
        request.abort();
        return;
      }
      let end: number;
      while ((end = text.indexOf("\n", offset)) >= 0) {
        const event = JSON.parse(text.slice(offset, end));
        offset = end + 1;
        if (
          [
            "validating",
            "cropping",
            "optimizing",
            "screening",
            "publishing",
          ].includes(event.phase)
        )
          onPhase(event.phase);
        if (event.result) final = event;
      }
    };
    request.onprogress = () => {
      try {
        read();
      } catch {
        request.abort();
      }
    };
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
        Math.floor((event.loaded / event.total) * 100),
      );
      onSent(percent, event.loaded, event.total);
      // Some browsers report the last chunk without a separate load event.
      if (event.loaded >= event.total) sent();
    };
    request.upload.onload = sent;
    const abort = () => request.abort();
    const cleanup = () => signal?.removeEventListener("abort", abort);
    request.onload = () => {
      cleanup();
      try {
        read();
        const status = final?.status ?? request.status;
        const json = final?.result ?? JSON.parse(request.responseText || "{}");
        noticeStaleAccount(status, json);
        resolve({ ok: status >= 200 && status < 300, json });
      } catch {
        reject(new Error("invalid_response"));
      }
    };
    request.onerror = () => {
      cleanup();
      reject(new Error("network"));
    };
    request.onabort = () => {
      cleanup();
      reject(new Error("cancelled"));
    };
    request.ontimeout = () => {
      cleanup();
      reject(new Error("timeout"));
    };
    // Every frame is checked. Large valid animations can outlast three minutes;
    // phase events keep the user informed while this bounded request completes.
    request.timeout = 600000;
    if (signal?.aborted) {
      reject(new Error("cancelled"));
      return;
    }
    signal?.addEventListener("abort", abort, { once: true });
    request.send(body);
  });
}
