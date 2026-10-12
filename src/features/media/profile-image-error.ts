import { tri, type UiLang } from "@/shared/i18n/ui-text";
export function profileImageError(
  lang: UiLang,
  code?: string,
  retryAfter = 60,
) {
  const specific: Record<string, [string, string, string]> = {
    invalid_format: [
      "Formato não suportado. Use JPEG, PNG, AVIF, GIF ou WebP.",
      "Unsupported format. Use JPEG, PNG, AVIF, GIF or WebP.",
      "Formato no compatible. Usa JPEG, PNG, AVIF, GIF o WebP.",
    ],
    too_large: [
      "O arquivo ultrapassa 15 MB. Escolha uma imagem menor.",
      "The file exceeds 15 MB. Choose a smaller image.",
      "El archivo supera 15 MB. Elige una imagen más pequeña.",
    ],
    too_many_frames: [
      "A animação ultrapassa 300 quadros. Escolha uma versão mais curta.",
      "The animation exceeds 300 frames. Choose a shorter version.",
      "La animación supera 300 cuadros. Elige una versión más corta.",
    ],
    too_many_pixels: [
      "A resolução total da imagem é muito alta. Reduza suas dimensões antes de enviar.",
      "The image's total resolution is too high. Reduce its dimensions before uploading.",
      "La resolución total es demasiado alta. Reduce las dimensiones antes de subirla.",
    ],
    animation_too_long: [
      "A animação é longa demais. Use até 15 segundos para foto ou 20 segundos para banner.",
      "The animation is too long. Use up to 15 seconds for avatars or 20 seconds for banners.",
      "La animación es demasiado larga. Usa hasta 15 segundos para foto o 20 segundos para banner.",
    ],
    too_heavy: [
      "A imagem continua pesada demais mesmo depois de otimizada. Se for uma animação, use uma versão mais curta ou menor.",
      "The image is still too heavy after optimization. If it is an animation, use a shorter or smaller version.",
      "La imagen sigue siendo demasiado pesada incluso después de optimizarla. Si es una animación, usa una versión más corta o más pequeña.",
    ],
    unsupported_animation: [
      "Esta animação não é compatível. Use GIF ou WebP animado.",
      "This animation is unsupported. Use animated GIF or WebP.",
      "Esta animación no es compatible. Usa GIF o WebP animado.",
    ],
    profile_update_failed: [
      "O arquivo foi processado, mas não foi possível atualizar o perfil. Sua imagem atual foi mantida.",
      "The file was processed, but the profile could not be updated. Your current image was kept.",
      "El archivo se procesó, pero no se pudo actualizar el perfil. Se conservó tu imagen actual.",
    ],
  };
  if (code && specific[code]) return tri(lang, ...specific[code]);
  if (code === "invalid_crop")
    return tri(
      lang,
      "O recorte não é válido. Ajuste a área selecionada e tente novamente.",
      "The crop is invalid. Adjust the selection and try again.",
      "El recorte no es válido. Ajusta la selección e inténtalo de nuevo.",
    );
  if (code === "network" || code === "timeout")
    return tri(
      lang,
      "A conexão foi interrompida e não foi possível confirmar o envio. Confira sua imagem atual antes de tentar novamente.",
      "The connection was interrupted and the upload could not be confirmed. Check your current image before trying again.",
      "Se interrumpió la conexión y no se pudo confirmar el envío. Comprueba tu imagen actual antes de intentarlo de nuevo.",
    );
  if (code === "upload_failed")
    return tri(
      lang,
      "Não foi possível salvar o arquivo agora. Tente novamente em instantes.",
      "The file could not be saved right now. Try again shortly.",
      "No se pudo guardar el archivo ahora. Inténtalo en unos instantes.",
    );
  if (code === "rate_limited") {
    const minutes = Math.max(1, Math.ceil(retryAfter / 60));
    return tri(
      lang,
      `Aguarde ${minutes} min para trocar a imagem novamente.`,
      `Wait ${minutes} min before changing the image again.`,
      `Espera ${minutes} min antes de cambiar la imagen de nuevo.`,
    );
  }
  if (code === "invalid_image" || code === "too_large")
    return tri(
      lang,
      "Não foi possível processar este arquivo. Use uma imagem de até 15 MB; animações devem ter até 300 quadros e 15 s para foto ou 20 s para banner.",
      "This file could not be processed. Use an image up to 15 MB; animations allow up to 300 frames and 15 s for avatars or 20 s for banners.",
      "No se pudo procesar este archivo. Usa una imagen de hasta 15 MB; las animaciones admiten hasta 300 cuadros y 15 s para foto o 20 s para banner.",
    );
  if (code === "sensitive_image")
    return tri(
      lang,
      "Esta imagem foi recusada pela verificação de conteúdo. Escolha outra imagem.",
      "The content check refused this image. Choose another image.",
      "La verificación de contenido rechazó esta imagen. Elige otra.",
    );
  if (code === "busy" || code === "screening_unavailable")
    return tri(
      lang,
      "O processamento de imagens está indisponível agora. Tente novamente em instantes.",
      "Image processing is unavailable right now. Try again shortly.",
      "El procesamiento de imágenes no está disponible ahora. Inténtalo en unos instantes.",
    );
  return tri(
    lang,
    "Não foi possível enviar a imagem. Tente novamente; sua imagem atual foi mantida.",
    "The image could not be uploaded. Try again; your current image was kept.",
    "No se pudo subir la imagen. Inténtalo de nuevo; se conservó tu imagen actual.",
  );
}
