"use client";

import Link from "next/link";
import { Check, FilePen, LoaderCircle } from "lucide-react";
import { draftSavedLabel, saveDraftLabel } from "@/features/drafts/drafts";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The one "save as draft" every composer shows, beside its publish button.
 *
 * It says what happened where the eye already is, and points at where the
 * draft went, because a draft nobody can find again is the same as one that
 * was never saved.
 */
export function SaveDraftButton({
  lang,
  state,
  disabled,
  onSave,
}: {
  lang: UiLang;
  state: "idle" | "saving" | "saved" | "failed";
  disabled?: boolean;
  onSave: () => void;
}) {
  return (
    <span className="save-draft">
      <button
        type="button"
        className="save-draft-button"
        disabled={disabled || state === "saving"}
        onClick={onSave}
      >
        {state === "saving" ? (
          <LoaderCircle className="spin" size={14} aria-hidden />
        ) : state === "saved" ? (
          <Check size={14} aria-hidden />
        ) : (
          <FilePen size={14} aria-hidden />
        )}
        {saveDraftLabel(lang)}
      </button>
      {state === "saved" && (
        <small role="status">
          {draftSavedLabel(lang)}{" "}
          <Link className="text-link" href={`/${lang}/drafts`}>
            {tri(lang, "Ver rascunhos", "See drafts", "Ver borradores")}
          </Link>
        </small>
      )}
      {state === "failed" && (
        <small role="alert" data-failed>
          {tri(
            lang,
            "Não deu para salvar o rascunho agora.",
            "The draft could not be saved right now.",
            "No se pudo guardar el borrador ahora.",
          )}
        </small>
      )}
    </span>
  );
}
