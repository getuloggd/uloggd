import { playtime } from "@/features/play/playtime";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { ClipEncodeState } from "./clip-encoder-protocol";
import type { ClipEncodeErrorCode } from "./clip-rules";

/**
 * The words for the clip encoder's states and refusals, for the gallery's
 * upload form. The rule codes are also the server probe's, so an upload the
 * server refuses reads the same as one the browser refused.
 */

const MB = 1024 * 1024;

/**
 * "6,1 MB" in the reader's own numbers; MB means MiB, as for images. Under a
 * megabyte, kilobytes ("740 KB"): a short clip would read "0 MB".
 */
export function clipSizeText(lang: UiLang, bytes: number) {
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  if (bytes < MB)
    return `${number.format(Math.max(1, Math.round(bytes / 1024)))} KB`;
  return `${number.format(Math.round((bytes / MB) * 10) / 10)} MB`;
}

/** "Comprimindo 42%": the state, with the pass's progress where it has one. */
export function clipEncodeStateText(
  lang: UiLang,
  state: ClipEncodeState,
  progress?: number,
) {
  const percent =
    progress === undefined
      ? ""
      : ` ${new Intl.NumberFormat(lang, { style: "percent" }).format(
          Math.min(1, Math.max(0, progress)),
        )}`;
  switch (state) {
    case "reading":
      return tri(
        lang,
        "Lendo o vídeo",
        "Reading the video",
        "Leyendo el video",
      );
    case "encoding":
      return tri(
        lang,
        `Comprimindo${percent}`,
        `Compressing${percent}`,
        `Comprimiendo${percent}`,
      );
    case "shrinking":
      return tri(
        lang,
        `Comprimindo de novo para caber em 7 MB${percent}`,
        `Compressing again to fit in 7 MB${percent}`,
        `Comprimiendo de nuevo para que quepa en 7 MB${percent}`,
      );
    case "switching":
      return tri(
        lang,
        `Tentando outro formato${percent}`,
        `Trying another format${percent}`,
        `Probando otro formato${percent}`,
      );
    case "checking":
      return tri(
        lang,
        "Conferindo o resultado",
        "Checking the result",
        "Comprobando el resultado",
      );
  }
}

/** "Pronto, 6,1 MB": the compressed clip's final size. */
export function clipEncodeDoneText(lang: UiLang, bytes: number) {
  const size = clipSizeText(lang, bytes);
  return tri(lang, `Pronto, ${size}`, `Ready, ${size}`, `Listo, ${size}`);
}

export function clipEncodeAbortedText(lang: UiLang) {
  return tri(
    lang,
    "Compressão cancelada.",
    "Compression cancelled.",
    "Compresión cancelada.",
  );
}

/**
 * Shown before a file is picked where `canEncodeClips()` says nothing can
 * encode: only a clip that already meets every rule goes up as it is.
 */
export function clipNoEncoderText(lang: UiLang) {
  return tri(
    lang,
    "Este navegador não comprime vídeos. Envie um clip pronto, em WebM (VP9) ou MP4 (H.264), de até 60 s e 7 MB, ou use o Chrome, o Edge, o Firefox no computador ou o Safari 16.4 ou mais recente.",
    "This browser does not compress videos. Upload a finished clip, WebM (VP9) or MP4 (H.264), up to 60 s and 7 MB, or use Chrome, Edge, Firefox on a computer, or Safari 16.4 or later.",
    "Este navegador no comprime videos. Sube un clip listo, en WebM (VP9) o MP4 (H.264), de hasta 60 s y 7 MB, o usa Chrome, Edge, Firefox en una computadora o Safari 16.4 o posterior.",
  );
}

/** Codes only the server sends: the clip quotas. */
type ClipServerErrorCode = "clip_quota_daily" | "clip_quota_total";

const ERRORS: Record<
  ClipEncodeErrorCode | ClipServerErrorCode,
  [string, string, string]
> = {
  clip_unreadable: [
    "Não foi possível ler este vídeo. Use um arquivo MP4, MOV, WebM ou MKV.",
    "This video could not be read. Use an MP4, MOV, WebM or MKV file.",
    "No se pudo leer este video. Usa un archivo MP4, MOV, WebM o MKV.",
  ],
  clip_no_video: [
    "Este arquivo não tem vídeo.",
    "This file has no video in it.",
    "Este archivo no tiene video.",
  ],
  clip_undecodable: [
    "Este navegador não abre o formato deste vídeo, comum em gravações HEVC. Tente outro navegador ou grave em H.264 (no iPhone, Ajustes > Câmera > Formatos > Mais Compatível).",
    "This browser cannot open this video's format, common in HEVC recordings. Try another browser or record in H.264 (on iPhone, Settings > Camera > Formats > Most Compatible).",
    "Este navegador no abre el formato de este video, común en grabaciones HEVC. Prueba otro navegador o graba en H.264 (en iPhone, Ajustes > Cámara > Formatos > Más compatible).",
  ],
  clip_audio_unsupported: [
    'Este navegador não consegue manter o áudio deste vídeo. Ative "Remover áudio" ou use o Chrome, o Edge ou o Firefox.',
    'This browser cannot keep this video\'s audio. Turn on "Remove audio" or use Chrome, Edge or Firefox.',
    'Este navegador no puede conservar el audio de este video. Activa "Quitar audio" o usa Chrome, Edge o Firefox.',
  ],
  clip_trim: [
    "O trecho escolhido não vale. Escolha de 1 a 60 segundos dentro do vídeo.",
    "The chosen part is not valid. Pick 1 to 60 seconds within the video.",
    "El tramo elegido no es válido. Elige de 1 a 60 segundos dentro del video.",
  ],
  clip_too_large: [
    "Mesmo comprimido, o clip passa de 7 MB. Escolha um trecho mais curto.",
    "Even compressed, the clip is over 7 MB. Pick a shorter part.",
    "Incluso comprimido, el clip supera los 7 MB. Elige un tramo más corto.",
  ],
  clip_encode_failed: [
    "Não foi possível comprimir este vídeo. Tente de novo ou escolha outro trecho.",
    "This video could not be compressed. Try again or pick another part.",
    "No se pudo comprimir este video. Inténtalo de nuevo o elige otro tramo.",
  ],
  clip_browser_unsupported: [
    "Este navegador não comprime vídeos, e este arquivo não está pronto para enviar como está. Use o Chrome, o Edge, o Firefox no computador ou o Safari 16.4 ou mais recente.",
    "This browser does not compress videos, and this file cannot go up as it is. Use Chrome, Edge, Firefox on a computer, or Safari 16.4 or later.",
    "Este navegador no comprime videos y este archivo no se puede subir tal como está. Usa Chrome, Edge, Firefox en una computadora o Safari 16.4 o posterior.",
  ],
  clip_container: [
    "O clip precisa ser WebM ou MP4.",
    "The clip must be WebM or MP4.",
    "El clip debe ser WebM o MP4.",
  ],
  clip_codec: [
    "O clip precisa ser VP9 com Opus em WebM, ou H.264 com AAC em MP4.",
    "The clip must be VP9 with Opus in WebM, or H.264 with AAC in MP4.",
    "El clip debe ser VP9 con Opus en WebM, o H.264 con AAC en MP4.",
  ],
  clip_tracks: [
    "O clip precisa ter uma faixa de vídeo e no máximo uma de áudio, sem legendas.",
    "The clip must have one video track and at most one audio track, with no subtitles.",
    "El clip debe tener una pista de video y como máximo una de audio, sin subtítulos.",
  ],
  clip_duration: [
    "O clip precisa ter de 1 a 60 segundos.",
    "The clip must be 1 to 60 seconds long.",
    "El clip debe durar de 1 a 60 segundos.",
  ],
  clip_size: [
    "O clip passa de 7 MB.",
    "The clip is over 7 MB.",
    "El clip supera los 7 MB.",
  ],
  clip_dimensions: [
    "O clip precisa ter de 16 a 1920 px em cada lado e até 60 quadros por segundo.",
    "Each side of the clip must be 16 to 1920 px, at up to 60 frames per second.",
    "Cada lado del clip debe medir de 16 a 1920 px, a hasta 60 cuadros por segundo.",
  ],
  clip_keyframes: [
    "O clip precisa de um quadro-chave a cada 2,5 segundos no máximo.",
    "The clip needs a keyframe at least every 2.5 seconds.",
    "El clip necesita un cuadro clave al menos cada 2,5 segundos.",
  ],
  clip_corrupt: [
    "O arquivo do clip está corrompido. Comprima o vídeo de novo.",
    "The clip's file is damaged. Compress the video again.",
    "El archivo del clip está dañado. Comprime el video de nuevo.",
  ],
  clip_quota_daily: [
    "Você já publicou 10 clips nas últimas 24 horas. Tente de novo mais tarde.",
    "You have already posted 10 clips in the last 24 hours. Try again later.",
    "Ya publicaste 10 clips en las últimas 24 horas. Inténtalo más tarde.",
  ],
  clip_quota_total: [
    "Sua galeria chegou ao limite de 300 clips ou 1 GB em clips. Apague alguns para publicar outros.",
    "Your gallery has reached its limit of 300 clips or 1 GB of clips. Delete some to post more.",
    "Tu galería llegó al límite de 300 clips o 1 GB en clips. Borra algunos para publicar otros.",
  ],
};

/**
 * The message for a refusal by the encoder, the server's probe or the clip
 * quotas; any other code gets the generic one.
 */
export function clipEncodeErrorText(lang: UiLang, code: string | undefined) {
  const text =
    code && Object.hasOwn(ERRORS, code)
      ? ERRORS[code as keyof typeof ERRORS]
      : ERRORS.clip_encode_failed;
  return tri(lang, ...text);
}

/**
 * "3h 20min", "12 min": a wait, rounded up to the minute, in the site's one
 * way of writing a length of time (`playtime`).
 */
export function clipWaitText(seconds: number) {
  return playtime(Math.max(1, Math.ceil(seconds / 60)));
}

/**
 * The daily clip quota, with when the next clip can go up when the server
 * said (`retry_after`, in seconds); the plain refusal otherwise.
 */
export function clipQuotaDailyText(lang: UiLang, retryAfterSeconds?: number) {
  if (!(retryAfterSeconds !== undefined && retryAfterSeconds > 0))
    return clipEncodeErrorText(lang, "clip_quota_daily");
  const wait = clipWaitText(retryAfterSeconds);
  return tri(
    lang,
    `Você já publicou 10 clips nas últimas 24 horas. Dá para publicar o próximo em ${wait}.`,
    `You have already posted 10 clips in the last 24 hours. You can post the next one in ${wait}.`,
    `Ya publicaste 10 clips en las últimas 24 horas. Podrás publicar el siguiente en ${wait}.`,
  );
}

/**
 * The lifetime clip quota, naming which limit was reached when the server
 * said (`limit`: the 300 clips or the 1 GB); both otherwise.
 */
export function clipQuotaTotalText(lang: UiLang, limit?: "clips" | "bytes") {
  if (limit === "clips")
    return tri(
      lang,
      "Sua galeria chegou ao limite de 300 clips. Apague alguns para publicar outros.",
      "Your gallery has reached its limit of 300 clips. Delete some to post more.",
      "Tu galería llegó al límite de 300 clips. Borra algunos para publicar otros.",
    );
  if (limit === "bytes")
    return tri(
      lang,
      "Seus clips chegaram ao limite de 1 GB. Apague alguns para publicar outros.",
      "Your clips have reached their limit of 1 GB. Delete some to post more.",
      "Tus clips llegaron al límite de 1 GB. Borra algunos para publicar otros.",
    );
  return clipEncodeErrorText(lang, "clip_quota_total");
}
