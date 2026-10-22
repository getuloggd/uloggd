import type { RefObject } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";

/** The editors' short notices: a change past the limit, a blocked save. */
export type RichNotice = "limit" | "blocked";

export function noticeText(notice: RichNotice, lang: UiLang) {
  return notice === "limit"
    ? tri(
        lang,
        "Limite de caracteres atingido.",
        "Character limit reached.",
        "Límite de caracteres alcanzado.",
      )
    : tri(
        lang,
        "Não deu para salvar o texto sem mudar como ele aparece. Desfaça a última alteração e tente de novo.",
        "The text could not be saved without changing how it looks. Undo the last change and try again.",
        "No se pudo guardar el texto sin cambiar cómo se ve. Deshaz el último cambio e inténtalo de nuevo.",
      );
}

/** Where an editor puts its checked save, for a form that saves by itself. */
export type SaveRef = RefObject<(() => SaveResult) | null>;
