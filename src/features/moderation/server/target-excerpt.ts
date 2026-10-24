import { lastOpenMarker } from "@/features/comments/comment-text";

/**
 * How much of a bio a case's target quotes: `left(p.bio, 500)` in
 * `private.moderation_report_target`. The case's own read adds the whole
 * bio (`body`, `private.moderation_case_target`).
 */
export const BIO_EXCERPT_CUT = 500;

/**
 * A reported profile's bio as the queue quotes it, safe to draw as the
 * profile draws it. The console shows the target's excerpt until the case's
 * whole text arrives, read as Markdown in the bio dialect (`RichText`), and a
 * bio longer than the database's cut (the column holds 2000; the site saves
 * 500) ends wherever the cut fell: inside a word, inside a mention (somebody
 * else's handle) or after a bold's opening asterisks, which would then be
 * drawn as asterisks. Such a quote ends at its last whole word, before any
 * marker that nothing after it closes (as `commentPlainText` ends a cut
 * comment), with an ellipsis. Below the cut the bio is whole and comes back
 * as it is. A list's description needs none of this: its column holds 500,
 * no more than the cut.
 */
export function bioExcerpt(excerpt: string | null | undefined) {
  if (!excerpt || Array.from(excerpt).length < BIO_EXCERPT_CUT)
    return excerpt ?? null;
  // The last word may be the cut's half of one.
  let kept = excerpt.replace(/\s*\S*$/u, "");
  for (let open = lastOpenMarker(kept); open; open = lastOpenMarker(kept))
    kept = kept.slice(0, open.at).trimEnd();
  return kept ? `${kept} …` : "…";
}
