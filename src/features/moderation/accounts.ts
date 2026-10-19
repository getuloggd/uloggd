import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { slugTitle } from "@/shared/utils/slug-title";
import type { ModerationHistoryEntry, ModerationWritten } from "./types";

/**
 * Words for what the accounts view lists, as the reader should see them.
 *
 * `moderation_account_content` sends each piece with a raw context: a game's
 * slug, a wall's handle, a comment's lower-case table name. The list printed
 * it as it came, so a comment read "Comentário · review" and a review named
 * its game "super-mario-bros".
 */

/** Where a piece of an account's content sits, or null when that says nothing. */
export function writtenContext(item: ModerationWritten, lang: UiLang) {
  const context = item.context?.trim() ?? "";
  if (!context) return null;
  switch (item.kind) {
    case "REVIEW":
    case "DIARY":
    case "SCREENSHOT":
      // The catalogue's name when the server found it; the slug made
      // readable when it did not.
      return item.context_title?.trim() || slugTitle(context);
    case "PROFILE_COMMENT":
      return tri(
        lang,
        `no perfil de ${context}`,
        `on ${context}'s profile`,
        `en el perfil de ${context}`,
      );
    case "CONTENT_COMMENT":
      switch (context.toLowerCase()) {
        case "review":
          return tri(lang, "em uma avaliação", "on a review", "en una reseña");
        case "diary":
          return tri(lang, "em uma sessão", "on a session", "en una sesión");
        case "list":
          return tri(lang, "em uma lista", "on a list", "en una lista");
        // The context is the table's, which holds shots and clips alike.
        case "screenshot":
          return tri(
            lang,
            "em um shot ou clip",
            "on a shot or clip",
            "en un shot o clip",
          );
        case "award":
          return tri(
            lang,
            "em uma premiação",
            "on an awards edition",
            "en una premiación",
          );
        default:
          return null;
      }
    // A game's context is its store address, which the body (its name)
    // does not say.
    case "ARCADE_APP":
      return `arcade/${context}`;
    // A list's context is its description: the body already names the list.
    default:
      return null;
  }
}

/**
 * How many suspensions a history holds. The suspension history lists the
 * unbans too, each the end of one, so its length counted an account banned
 * once and released as "Suspensões 2" beside a badge saying one.
 */
export function suspensionCount(entries: readonly ModerationHistoryEntry[]) {
  return entries.filter((entry) => entry.action === "USER_BANNED").length;
}
