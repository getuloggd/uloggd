import { MAX_IMAGE_INPUT_BYTES } from "@/features/media/image-input";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { LayoutMediaError } from "./layout-media-client";

/**
 * What the editor says about layout media, in the three languages, kept
 * apart from the components so the sentences can be tested: what went wrong
 * with an upload or a removal, and how much of the quota is used.
 */

const MB = 1024 * 1024;

/**
 * How long an animation in a layout may run, as the server's layout preset
 * says (`IMAGE_PRESETS.layout.duration` in `server/media/user-image.ts`,
 * which the browser cannot import; a unit test holds the two together).
 * The refusal carries no number, so the words need this one.
 */
export const LAYOUT_ANIMATION_SECONDS = 10;

/**
 * Why an upload or a removal failed, in the reader's words. A quota says the
 * numbers; a refused picture says what to do instead; the rest say whether
 * trying again will help.
 */
export function mediaErrorMessage(lang: UiLang, error: LayoutMediaError) {
  switch (error.kind) {
    case "quota": {
      // The numbers are the server's, as it counted them; without them the
      // limit is said without numbers rather than with made-up ones.
      const quota = error.quota;
      if (!quota)
        return tri(
          lang,
          "Limite de imagens atingido. Remova alguma para enviar outra.",
          "Image limit reached. Remove one to upload another.",
          "Límite de imágenes alcanzado. Quita alguna para subir otra.",
        );
      const { count, limit } = quota;
      const bytes = Math.round(quota.bytes / MB);
      const bytesLimit = Math.round(quota.bytes_limit / MB);
      return tri(
        lang,
        `Limite de imagens atingido: ${count} de ${limit} imagens e ${bytes} de ${bytesLimit} MB. Remova alguma para enviar outra.`,
        `Image limit reached: ${count} of ${limit} images and ${bytes} of ${bytesLimit} MB. Remove one to upload another.`,
        `Límite de imágenes alcanzado: ${count} de ${limit} imágenes y ${bytes} de ${bytesLimit} MB. Quita alguna para subir otra.`,
      );
    }
    case "sensitive":
      return tri(
        lang,
        "Essa imagem foi recusada pela verificação de conteúdo. Um perfil não pode ter imagens sensíveis.",
        "That image was refused by the content check. A profile cannot hold sensitive images.",
        "Esa imagen fue rechazada por la verificación de contenido. Un perfil no puede tener imágenes sensibles.",
      );
    case "too_large": {
      // One limit, the one the browser checks before sending and the
      // server checks again (`image-input.ts`).
      const most = Math.round(MAX_IMAGE_INPUT_BYTES / MB);
      return tri(
        lang,
        `A imagem é grande demais: até ${most} MB por envio.`,
        `The image is too large: up to ${most} MB per upload.`,
        `La imagen es demasiado grande: hasta ${most} MB por envío.`,
      );
    }
    case "invalid":
      return tri(
        lang,
        "Esse arquivo não é uma imagem que o uloggd aceita (JPG, PNG, WebP, GIF ou AVIF).",
        "That file is not an image uloggd accepts (JPG, PNG, WebP, GIF or AVIF).",
        "Ese archivo no es una imagen que uloggd acepte (JPG, PNG, WebP, GIF o AVIF).",
      );
    case "animation_too_long":
      return tri(
        lang,
        `A animação é longa demais para um layout: use até ${LAYOUT_ANIMATION_SECONDS} segundos.`,
        `The animation is too long for a layout: use up to ${LAYOUT_ANIMATION_SECONDS} seconds.`,
        `La animación es demasiado larga para un diseño: usa hasta ${LAYOUT_ANIMATION_SECONDS} segundos.`,
      );
    case "too_many_frames":
      return tri(
        lang,
        "A animação tem quadros demais. Use uma versão mais curta.",
        "The animation has too many frames. Use a shorter version.",
        "La animación tiene demasiados cuadros. Usa una versión más corta.",
      );
    case "too_many_pixels":
      return tri(
        lang,
        "A imagem tem pixels demais para ser processada. Reduza as dimensões (ou, numa animação, a duração) e envie de novo.",
        "The image has too many pixels to process. Reduce its dimensions (or, for an animation, its length) and upload it again.",
        "La imagen tiene demasiados píxeles para procesarla. Reduce sus dimensiones (o, en una animación, su duración) y súbela de nuevo.",
      );
    case "too_heavy":
      return tri(
        lang,
        "A imagem continua pesada demais mesmo otimizada. Se for uma animação, use uma mais curta ou menor.",
        "The image is still too heavy once optimized. If it is an animation, use a shorter or smaller one.",
        "La imagen sigue siendo demasiado pesada aun optimizada. Si es una animación, usa una más corta o más pequeña.",
      );
    case "unsupported_animation":
      return tri(
        lang,
        "Essa animação não é compatível. Use um GIF ou um WebP animado.",
        "That animation is not supported. Use an animated GIF or WebP.",
        "Esa animación no es compatible. Usa un GIF o un WebP animado.",
      );
    case "unusable":
      return tri(
        lang,
        "Essa imagem não pôde ser usada. Tente outra.",
        "That image could not be used. Try another one.",
        "Esa imagen no se pudo usar. Prueba con otra.",
      );
    case "busy": {
      const seconds = error.retryAfter ?? 5;
      return tri(
        lang,
        `O processamento de imagens está ocupado. Tente de novo em ${seconds} segundos.`,
        `Image processing is busy. Try again in ${seconds} seconds.`,
        `El procesamiento de imágenes está ocupado. Inténtalo de nuevo en ${seconds} segundos.`,
      );
    }
    case "rate_limited":
      return tri(
        lang,
        "Muitos envios em pouco tempo. Espere alguns minutos e tente de novo.",
        "Too many uploads in a short time. Wait a few minutes and try again.",
        "Demasiados envíos en poco tiempo. Espera unos minutos e inténtalo de nuevo.",
      );
    case "in_use":
      return tri(
        lang,
        "Essa imagem está em uso no seu layout. Remova-a do layout primeiro, ou confirme para tirar dos dois.",
        "That image is in use in your layout. Take it out of the layout first, or confirm to remove it from both.",
        "Esa imagen está en uso en tu diseño. Quítala del diseño primero, o confirma para quitarla de ambos.",
      );
    case "not_found":
      return tri(
        lang,
        "Essa imagem não existe mais.",
        "That image no longer exists.",
        "Esa imagen ya no existe.",
      );
    case "mfa_required":
      return tri(
        lang,
        "Confirme o código de verificação para enviar imagens.",
        "Confirm your verification code to upload images.",
        "Confirma el código de verificación para subir imágenes.",
      );
    case "offline":
      return tri(
        lang,
        "Sem conexão: o envio não chegou ao servidor. Tente de novo quando voltar.",
        "Offline: the upload did not reach the server. Try again once you are back.",
        "Sin conexión: el envío no llegó al servidor. Inténtalo de nuevo cuando vuelvas.",
      );
    case "cancelled":
      return tri(
        lang,
        "Envio cancelado.",
        "Upload cancelled.",
        "Envío cancelado.",
      );
    case "unavailable":
      return tri(
        lang,
        "O servidor não conseguiu processar a imagem agora. Tente de novo em instantes.",
        "The server could not process the image right now. Try again in a moment.",
        "El servidor no pudo procesar la imagen ahora. Inténtalo de nuevo en un momento.",
      );
    default:
      return tri(
        lang,
        "Não foi possível enviar a imagem. Tente de novo.",
        "Could not upload the image. Try again.",
        "No se pudo subir la imagen. Inténtalo de nuevo.",
      );
  }
}

/**
 * "3 de 15 imagens, 1,5 de 10 MB", in the reader's own numbers and with
 * the limits the server sent. Under a tenth of a megabyte the space used is
 * said in KB, so one small picture does not read as "0 de 10 MB".
 */
export function quotaText(
  lang: UiLang,
  quota: { count: number; limit: number; bytes: number; bytes_limit: number },
) {
  const number = new Intl.NumberFormat(lang, { maximumFractionDigits: 1 });
  const used =
    quota.bytes > 0 && quota.bytes < MB / 10
      ? `${number.format(Math.max(1, Math.round(quota.bytes / 1024)))} KB`
      : number.format(Math.round((quota.bytes / MB) * 10) / 10);
  const limit = number.format(Math.round(quota.bytes_limit / MB));
  return tri(
    lang,
    `${quota.count} de ${quota.limit} imagens, ${used} de ${limit} MB`,
    `${quota.count} of ${quota.limit} images, ${used} of ${limit} MB`,
    `${quota.count} de ${quota.limit} imágenes, ${used} de ${limit} MB`,
  );
}
