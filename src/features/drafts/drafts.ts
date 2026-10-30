import type { ListKind, TierShape } from "@/features/lists/lists-types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Drafts, as the rest of the site sees them.
 *
 * Three mechanisms sit underneath (see the migration that added them): the
 * composer's state for reviews, sessions and shots; a marked, private
 * list for lists and tierlists; and an award edition's own DRAFT status. This
 * is the one vocabulary over all three, so the page that lists them and every
 * button that makes one say the same words.
 */

/** Kept in `public.drafts`: things that do not exist until published. */
export const COMPOSER_DRAFT_KINDS = [
  "review",
  "session",
  "screenshot",
] as const;
export type ComposerDraftKind = (typeof COMPOSER_DRAFT_KINDS)[number];

/** Everything `/drafts` can show, in the order its filter offers them. */
export const DRAFT_KINDS = [
  "review",
  "list",
  "screenshot",
  "session",
  "award",
] as const;
export type DraftKind = (typeof DRAFT_KINDS)[number];

export function isComposerDraftKind(
  value: unknown,
): value is ComposerDraftKind {
  return (COMPOSER_DRAFT_KINDS as readonly unknown[]).includes(value);
}
export function isDraftKind(value: unknown): value is DraftKind {
  return (DRAFT_KINDS as readonly unknown[]).includes(value);
}

/** One row of `/drafts`, whatever kind of draft it is. */
export type DraftSummary = {
  kind: DraftKind;
  /** The draft's own id for composer drafts; the list's or award's otherwise. */
  id: string;
  public_id: string;
  title: string;
  updated_at: string;
  game: {
    id: number;
    slug: string;
    name: string | null;
    coverUrl: string | null;
  } | null;
  /** Collection, tierlist or bingo card, for a list draft. */
  list_kind?: ListKind | null;
  /** PYRAMID on a tierlist draft laid out as one; null off list drafts. */
  list_tier_shape?: TierShape | null;
  /** A shot draft's picture, as stored. */
  image_url?: string | null;
};

/** A composer draft as the composer reads it back. */
export type ComposerDraft<P = Record<string, unknown>> = {
  id: string;
  public_id: string;
  kind: ComposerDraftKind;
  title: string;
  igdb_id: number;
  game_slug: string;
  payload: P;
  image_url: string | null;
  updated_at: string;
};

export function draftKindLabel(kind: DraftKind, lang: UiLang, plural = false) {
  const t = uiText(lang);
  switch (kind) {
    case "review":
      return plural ? t.reviews : tri(lang, "Avaliação", "Review", "Reseña");
    case "list":
      return plural ? t.lists : t.list;
    // A draft of the gallery is a picture: clips are published, not drafted.
    case "screenshot":
      return plural ? t.shots : t.shot;
    case "session":
      return plural ? t.sessions : tri(lang, "Sessão", "Session", "Sesión");
    case "award":
      return plural
        ? tri(lang, "Premiações", "Awards", "Premios")
        : tri(lang, "Premiação", "Awards", "Premiación");
  }
}

/** Where a draft is picked up again. */
export function draftHref(draft: DraftSummary, lang: UiLang) {
  switch (draft.kind) {
    case "review":
      return `/${lang}/game/${draft.game?.slug}?review=1&draft=${draft.public_id}`;
    case "screenshot":
      return `/${lang}/game/${draft.game?.slug}?screenshot=1&draft=${draft.public_id}`;
    case "session":
      return `/${lang}/game/${draft.game?.slug}?session=1&draft=${draft.public_id}`;
    case "list":
      return `/${lang}/lists/${draft.public_id}?edit=1`;
    case "award":
      return `/${lang}/awards/${draft.public_id}?edit=1`;
  }
}

/** The words every "save as draft" button uses. */
export function saveDraftLabel(lang: UiLang) {
  return tri(lang, "Salvar rascunho", "Save draft", "Guardar borrador");
}
export function draftSavedLabel(lang: UiLang) {
  return tri(
    lang,
    "Rascunho salvo. Ele fica em Rascunhos até você publicar.",
    "Draft saved. It waits in Drafts until you publish it.",
    "Borrador guardado. Queda en Borradores hasta que lo publiques.",
  );
}
