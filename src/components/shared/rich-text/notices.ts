import type { RefObject } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { SaveResult } from "@/shared/text/markdown/codec/markdown-codec";

/**
 * The editors' short notices: a change past the limit, a blocked save, a
 * spoiler refused over code it could never be saved in.
 */
export type RichNotice = "limit" | "blocked" | "spoiler";

export function noticeText(notice: RichNotice, lang: UiLang) {
  switch (notice) {
    case "limit":
      return tri(
        lang,
        "Limite de caracteres atingido.",
        "Character limit reached.",
        "Límite de caracteres alcanzado.",
      );
    case "spoiler":
      return tri(
        lang,
        "Não dá para pôr spoiler nesse código: as barras (|) dele ou uma quebra de linha na ponta da seleção atrapalham.",
        "This code can't take a spoiler: its bars (|) or a line break at the edge of the selection get in the way.",
        "No se puede poner spoiler en este código: sus barras (|) o un salto de línea en el borde de la selección lo impiden.",
      );
    case "blocked":
      return tri(
        lang,
        "Não deu para salvar o texto sem mudar como ele aparece. Desfaça a última alteração e tente de novo.",
        "The text could not be saved without changing how it looks. Undo the last change and try again.",
        "No se pudo guardar el texto sin cambiar cómo se ve. Deshaz el último cambio e inténtalo de nuevo.",
      );
  }
}

/** Where an editor puts its checked save, for a form that saves by itself. */
export type SaveRef = RefObject<(() => SaveResult) | null>;
