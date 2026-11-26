import { ApiError } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** As create_game_list and duplicate_game_list count a list's name. */
const NAME_LIMIT = 100;

/**
 * The copy's name: the original's and the word for a copy in the reader's
 * language, within the 100 characters a list's name may have. A long name
 * loses its end rather than the word, so the copy still says what it is
 * among the person's lists. Counted in characters as the database counts
 * them (code points), so an emoji at the cut is never split in half.
 */
export function listCopyName(name: string, lang: UiLang) {
  const word = tri(lang, " (cópia)", " (copy)", " (copia)");
  const room = NAME_LIMIT - [...word].length;
  const chars = [...name.trim()];
  const base =
    chars.length > room
      ? chars.slice(0, room).join("").trimEnd()
      : chars.join("");
  return `${base}${word}`;
}

/** "40 segundos", "5 minutos", "1 hora": the wait, rounded up. */
function waitText(seconds: number, lang: UiLang) {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60)
    return total === 1
      ? tri(lang, "1 segundo", "1 second", "1 segundo")
      : tri(lang, `${total} segundos`, `${total} seconds`, `${total} segundos`);
  if (total < 3600) {
    const minutes = Math.ceil(total / 60);
    return minutes === 1
      ? tri(lang, "1 minuto", "1 minute", "1 minuto")
      : tri(
          lang,
          `${minutes} minutos`,
          `${minutes} minutes`,
          `${minutes} minutos`,
        );
  }
  const hours = Math.ceil(total / 3600);
  return hours === 1
    ? tri(lang, "1 hora", "1 hour", "1 hora")
    : tri(lang, `${hours} horas`, `${hours} hours`, `${hours} horas`);
}

/**
 * What a refused copy says. Three answers a person can act on: the limit
 * on new lists (a copy is a new list and counts toward it), with the wait
 * when the API gave one; a list that is gone or no longer theirs to see;
 * and everything else, which a second try may get past.
 */
export function listDuplicateFailure(error: unknown, lang: UiLang) {
  if (error instanceof ApiError && error.status === 429) {
    const wait = Number(error.extra.retry_after);
    return Number.isFinite(wait) && wait > 0
      ? tri(
          lang,
          `Você criou muitas listas em pouco tempo. Tente de novo em ${waitText(wait, lang)}.`,
          `You made too many lists in a short time. Try again in ${waitText(wait, lang)}.`,
          `Creaste demasiadas listas en poco tiempo. Inténtalo de nuevo en ${waitText(wait, lang)}.`,
        )
      : tri(
          lang,
          "Você criou muitas listas em pouco tempo. Espere um pouco e tente de novo.",
          "You made too many lists in a short time. Wait a little and try again.",
          "Creaste demasiadas listas en poco tiempo. Espera un poco e inténtalo de nuevo.",
        );
  }
  if (error instanceof ApiError && error.status === 404)
    return tri(
      lang,
      "Esta lista não existe mais ou deixou de estar visível para você.",
      "This list no longer exists or is no longer visible to you.",
      "Esta lista ya no existe o dejó de estar visible para ti.",
    );
  return tri(
    lang,
    "Não deu para duplicar a lista agora. Tente de novo.",
    "The list could not be duplicated right now. Try again.",
    "No se pudo duplicar la lista ahora. Inténtalo de nuevo.",
  );
}
