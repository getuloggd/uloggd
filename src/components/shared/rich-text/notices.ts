import type { RefObject } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What an editor's save gives: the text to store. A source editor holds the
 * text as typed and never refuses; the refusal branch is the shape the long
 * editor's codec gave until phase 6 removed it, kept so the forms that read
 * `ok` stay as they are until they are simplified.
 */
export type SaveResult =
  | { ok: true; text: string }
  | {
      ok: false;
      /** The best attempt, which does not read back as the document. */
      text: string;
      /** The document's top-level block types, for the report. */
      blocks: string[];
    };

/** The editors' short notice: a change past the limit. */
export type RichNotice = "limit";

export function noticeText(notice: RichNotice, lang: UiLang) {
  switch (notice) {
    case "limit":
      return tri(
        lang,
        "Limite de caracteres atingido.",
        "Character limit reached.",
        "Límite de caracteres alcanzado.",
      );
  }
}

/** Where an editor puts its checked save, for a form that saves by itself. */
export type SaveRef = RefObject<(() => SaveResult) | null>;
