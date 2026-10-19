import {
  clipEncodeErrorText,
  clipQuotaDailyText,
  clipQuotaTotalText,
} from "@/features/media/clip-encoder/clip-encoder-text";
import type { ClipEncodeErrorCode } from "@/features/media/clip-encoder/clip-rules";
import type { CommentScope } from "@/features/privacy/comment-scope";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { GalleryFailure } from "./gallery-upload-model";

/**
 * The gallery upload form's words: what a refusal says, and the counts. The
 * clip encoder's states and refusals are its own (`clip-encoder-text.ts`),
 * and the probe's and the quotas' codes read through them, so a clip the
 * server refuses reads as one the browser refused.
 */

/** Every code the encoder can reject with, so its words are the ones used. */
const ENCODER_CODES = new Set<string>([
  "clip_container",
  "clip_codec",
  "clip_tracks",
  "clip_duration",
  "clip_size",
  "clip_dimensions",
  "clip_keyframes",
  "clip_corrupt",
  "clip_unreadable",
  "clip_no_video",
  "clip_undecodable",
  "clip_audio_unsupported",
  "clip_trim",
  "clip_too_large",
  "clip_encode_failed",
  "clip_browser_unsupported",
] satisfies ClipEncodeErrorCode[]);

export function galleryTitle(lang: UiLang) {
  return tri(
    lang,
    "Publicar na galeria",
    "Post to gallery",
    "Publicar en la galería",
  );
}

export function animatedImageText(lang: UiLang) {
  return tri(
    lang,
    "Imagens animadas não são aceitas. Para movimento, envie um vídeo como clip.",
    "Animated images are not accepted. For motion, upload a video as a clip.",
    "No se aceptan imágenes animadas. Para movimiento, sube un video como clip.",
  );
}

/** Why a picked file did not join the batch. */
export type GalleryRefusal =
  | { reason: "type" | "size" | "animated"; name: string }
  | { reason: "full"; count: number };

export function galleryRefusalText(lang: UiLang, refusal: GalleryRefusal) {
  if (refusal.reason === "full")
    return refusal.count === 1
      ? tri(
          lang,
          "1 arquivo ficou de fora: cabem 10 por vez.",
          "1 file was left out: 10 fit at a time.",
          "1 archivo quedó fuera: caben 10 a la vez.",
        )
      : tri(
          lang,
          `${refusal.count} arquivos ficaram de fora: cabem 10 por vez.`,
          `${refusal.count} files were left out: 10 fit at a time.`,
          `${refusal.count} archivos quedaron fuera: caben 10 a la vez.`,
        );
  const { name } = refusal;
  if (refusal.reason === "size")
    return tri(
      lang,
      `${name} não entrou: a imagem passa de 15 MB.`,
      `${name} was not added: the picture is over 15 MB.`,
      `${name} no se añadió: la imagen supera los 15 MB.`,
    );
  if (refusal.reason === "animated")
    return tri(
      lang,
      `${name} não entrou. ${animatedImageText(lang)}`,
      `${name} was not added. ${animatedImageText(lang)}`,
      `${name} no se añadió. ${animatedImageText(lang)}`,
    );
  return tri(
    lang,
    `${name} não entrou: use JPG, PNG, WebP ou AVIF para shots, ou um vídeo para clips.`,
    `${name} was not added: use JPG, PNG, WebP or AVIF for shots, or a video for clips.`,
    `${name} no se añadió: usa JPG, PNG, WebP o AVIF para shots, o un video para clips.`,
  );
}

/**
 * Why an item did not go up, by the code the encoder, the picture's
 * preparation or the server gave, in the words of the kind it is.
 */
export function galleryFailureText(
  lang: UiLang,
  kind: ScreenshotKind,
  failure: GalleryFailure,
) {
  const clip = kind === "clip";
  const { code } = failure;
  if (code === "clip_quota_daily")
    return clipQuotaDailyText(lang, failure.retryAfter);
  if (code === "clip_quota_total")
    return clipQuotaTotalText(lang, failure.limit);
  if (ENCODER_CODES.has(code)) return clipEncodeErrorText(lang, code);
  switch (code) {
    case "busy":
      return clip
        ? tri(
            lang,
            "Estamos processando muitos clips agora. Tente de novo em alguns segundos.",
            "We are processing too many clips right now. Try again in a few seconds.",
            "Estamos procesando muchos clips ahora. Inténtalo de nuevo en unos segundos.",
          )
        : tri(
            lang,
            "Estamos processando muitas imagens agora. Tente de novo em alguns segundos.",
            "We are processing too many images right now. Try again in a few seconds.",
            "Estamos procesando muchas imágenes ahora. Inténtalo de nuevo en unos segundos.",
          );
    case "rate_limited":
      return tri(
        lang,
        "Você publicou muitos shots e clips na última hora. Espere um pouco e tente de novo.",
        "You posted a lot of shots and clips in the last hour. Wait a little and try again.",
        "Publicaste muchos shots y clips en la última hora. Espera un poco e inténtalo de nuevo.",
      );
    case "animated_image_unsupported":
      return animatedImageText(lang);
    case "transport_too_large":
      if (clip) return clipEncodeErrorText(lang, "clip_size");
      return pictureUnreadable(lang);
    case "invalid_image":
      return pictureUnreadable(lang);
    // The server's poster frame stayed too heavy even at its smallest: a
    // busier moment. Another cover is enough; the clip is not compressed
    // again for it.
    case "clip_poster":
      return tri(
        lang,
        "A capa escolhida ficou pesada demais. Escolha outro quadro para a capa e tente de novo.",
        "The chosen cover came out too heavy. Pick another frame for the cover and try again.",
        "La portada elegida quedó demasiado pesada. Elige otro fotograma para la portada e inténtalo de nuevo.",
      );
    case "screening_unavailable":
      return clip
        ? tri(
            lang,
            "A verificação do clip está indisponível agora. Tente de novo em instantes.",
            "Clip screening is unavailable right now. Try again shortly.",
            "La revisión del clip no está disponible ahora. Inténtalo de nuevo en un momento.",
          )
        : tri(
            lang,
            "A verificação da imagem está indisponível. Tente de novo antes de publicar.",
            "Image screening is unavailable. Try again before publishing.",
            "La revisión de la imagen no está disponible. Inténtalo de nuevo antes de publicar.",
          );
    case "service_unavailable":
      return tri(
        lang,
        "O serviço está temporariamente indisponível. Tente novamente.",
        "The service is temporarily unavailable. Try again.",
        "El servicio no está disponible temporalmente. Inténtalo de nuevo.",
      );
    case "network":
      return tri(
        lang,
        "Não deu para falar com o servidor. Confira a conexão e tente de novo.",
        "Could not reach the server. Check your connection and try again.",
        "No se pudo conectar con el servidor. Revisa la conexión e inténtalo de nuevo.",
      );
    case "unauthorized":
      return tri(
        lang,
        "Sua sessão terminou. Entre de novo para publicar.",
        "Your session ended. Sign in again to post.",
        "Tu sesión terminó. Inicia sesión de nuevo para publicar.",
      );
    case "account_changed":
      return tri(
        lang,
        "Esta página é de outra conta. Recarregue para publicar.",
        "This page belongs to another account. Reload to post.",
        "Esta página es de otra cuenta. Recarga para publicar.",
      );
    default:
      return clip
        ? tri(
            lang,
            "Não foi possível publicar o clip.",
            "Could not post the clip.",
            "No se pudo publicar el clip.",
          )
        : tri(
            lang,
            "Não foi possível publicar o shot.",
            "Could not post the shot.",
            "No se pudo publicar el shot.",
          );
  }
}

function pictureUnreadable(lang: UiLang) {
  return tri(
    lang,
    "Não foi possível processar esta imagem. Tente outra.",
    "Could not process this picture. Try another.",
    "No se pudo procesar esta imagen. Prueba otra.",
  );
}

/** The primary button before anything goes: what it will publish. */
export function publishLabel(
  lang: UiLang,
  count: number,
  only: ScreenshotKind | null,
) {
  if (count === 1 && only === "clip")
    return tri(lang, "Publicar clip", "Post clip", "Publicar clip");
  if (count === 1)
    return tri(lang, "Publicar shot", "Post shot", "Publicar shot");
  if (count > 1)
    return tri(
      lang,
      `Publicar ${count} itens`,
      `Post ${count} items`,
      `Publicar ${count} elementos`,
    );
  return tri(lang, "Publicar", "Post", "Publicar");
}

/** "2 shots e 1 clip": what the batch holds. */
export function batchSummary(lang: UiLang, shots: number, clips: number) {
  const shotText = `${shots} ${shots === 1 ? "shot" : "shots"}`;
  const clipText = `${clips} ${clips === 1 ? "clip" : "clips"}`;
  if (!clips) return shotText;
  if (!shots) return clipText;
  return tri(
    lang,
    `${shotText} e ${clipText}`,
    `${shotText} and ${clipText}`,
    `${shotText} y ${clipText}`,
  );
}

/** The short form of who may comment, for a card's one-line summary. */
export function commentScopeShort(lang: UiLang, scope: CommentScope) {
  if (scope === "FOLLOWERS")
    return tri(
      lang,
      "Seguidores comentam",
      "Followers comment",
      "Comentan los seguidores",
    );
  if (scope === "NOBODY")
    return tri(
      lang,
      "Comentários fechados",
      "Comments closed",
      "Comentarios cerrados",
    );
  return tri(lang, "Todos comentam", "Anyone comments", "Todos comentan");
}

/**
 * What the question before closing says while an item is being sent.
 * Closing stops only the browser's side: the server may already have the
 * item, and publish it, so a retry after reopening could post it twice.
 * Null while nothing is being sent, for the question's usual words. One item
 * goes at a time; `others` says whether anything listed is still unsent.
 */
export function gallerySendingDiscardText(
  lang: UiLang,
  sending: ScreenshotKind | null,
  others: boolean,
) {
  if (!sending) return null;
  const clip = sending === "clip";
  const first = clip
    ? tri(
        lang,
        "O clip que já está sendo enviado pode ser publicado mesmo assim. Confira a sua galeria antes de enviá-lo de novo.",
        "The clip already being uploaded may still be posted. Check your gallery before uploading it again.",
        "El clip que ya se está subiendo puede publicarse de todos modos. Revisa tu galería antes de subirlo de nuevo.",
      )
    : tri(
        lang,
        "O shot que já está sendo enviado pode ser publicado mesmo assim. Confira a sua galeria antes de enviá-lo de novo.",
        "The shot already being uploaded may still be posted. Check your gallery before uploading it again.",
        "El shot que ya se está subiendo puede publicarse de todos modos. Revisa tu galería antes de subirlo de nuevo.",
      );
  if (!others) return first;
  return `${first} ${tri(
    lang,
    "O que ainda não foi enviado vai se perder.",
    "What has not been sent yet will be lost.",
    "Lo que todavía no se envió se perderá.",
  )}`;
}
