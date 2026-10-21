import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What the like and the comment buttons are called, for a screen reader and
 * the site's context menu: what they like or lead to, by name ("Curtir a
 * lista Congresso Games"), since a grid of cards is a grid of hearts that
 * otherwise all say "Curtir". The like keeps its name whether or not it is
 * pressed (`aria-pressed` says which), and its count is its description.
 *
 * A plain module, so a server card and the browser's say the same words.
 */

export type ReactionSubjectKind =
  "list" | "tierlist" | "award" | "shot" | "clip" | "review" | "session";

/** The thing a reaction is about: what it is, and its name or its game's. */
export type ReactionSubject = { kind: ReactionSubjectKind; name: string };

/**
 * Each kind with its article, in each language: Portuguese's object ("a
 * lista") and place ("na lista"), English's object ("the list"), and
 * Spanish's object of "dar me gusta" ("a la lista", "al shot") and place
 * ("en la lista").
 */
const PHRASES: Record<
  ReactionSubjectKind,
  { pt: readonly [string, string]; en: string; es: readonly [string, string] }
> = {
  list: {
    pt: ["a lista", "na lista"],
    en: "the list",
    es: ["a la lista", "en la lista"],
  },
  tierlist: {
    pt: ["a tierlist", "na tierlist"],
    en: "the tierlist",
    es: ["a la tierlist", "en la tierlist"],
  },
  award: {
    pt: ["a premiação", "na premiação"],
    en: "the edition",
    es: ["a la premiación", "en la premiación"],
  },
  shot: {
    pt: ["o shot de", "no shot de"],
    en: "the shot from",
    es: ["al shot de", "en el shot de"],
  },
  clip: {
    pt: ["o clip de", "no clip de"],
    en: "the clip from",
    es: ["al clip de", "en el clip de"],
  },
  review: {
    pt: ["a avaliação de", "na avaliação de"],
    en: "the review of",
    es: ["a la reseña de", "en la reseña de"],
  },
  session: {
    pt: ["a sessão de", "na sessão de"],
    en: "the session of",
    es: ["a la sesión de", "en la sesión de"],
  },
};

/** "Curtir a lista X", or "Curtir" where the page itself is the subject. */
export function likeLabel(subject: ReactionSubject | undefined, lang: UiLang) {
  if (!subject) return uiText(lang).like;
  const phrase = PHRASES[subject.kind];
  return tri(
    lang,
    `Curtir ${phrase.pt[0]} ${subject.name}`,
    `Like ${phrase.en} ${subject.name}`,
    `Dar me gusta ${phrase.es[0]} ${subject.name}`,
  );
}

/** The like of somebody signed out: the way in, saying what it would like. */
export function signInToLikeLabel(
  subject: ReactionSubject | undefined,
  lang: UiLang,
) {
  if (!subject)
    return tri(
      lang,
      "Entre para curtir",
      "Sign in to like",
      "Inicia sesión para dar me gusta",
    );
  const phrase = PHRASES[subject.kind];
  return tri(
    lang,
    `Entre para curtir ${phrase.pt[0]} ${subject.name}`,
    `Sign in to like ${phrase.en} ${subject.name}`,
    `Inicia sesión para dar me gusta ${phrase.es[0]} ${subject.name}`,
  );
}

/** "2 curtidas": the like's count, said as its description. */
export function likeCountLabel(count: number, lang: UiLang) {
  const n = count.toLocaleString(lang);
  return tri(
    lang,
    `${n} curtida${count === 1 ? "" : "s"}`,
    `${n} like${count === 1 ? "" : "s"}`,
    `${n} me gusta`,
  );
}

/**
 * The words a post's comment button shows: the count when there is one, an
 * invitation when there is not, since "0 comentários" printed under every
 * post reads as a discouragement.
 */
export function commentWords(count: number, lang: UiLang) {
  if (!count) return uiText(lang).comment;
  const n = count.toLocaleString(lang);
  return tri(
    lang,
    `${n} comentário${count === 1 ? "" : "s"}`,
    `${n} comment${count === 1 ? "" : "s"}`,
    `${n} comentario${count === 1 ? "" : "s"}`,
  );
}

/**
 * What the comment button is called. A post's with no comments invites
 * ("Comentar na avaliação de X"); otherwise, and always on a card, whose
 * button shows the number, it starts with the count it shows ("0
 * comentários na lista X").
 */
export function commentLabel(
  subject: ReactionSubject | undefined,
  count: number,
  lang: UiLang,
  invite = false,
) {
  const n = count.toLocaleString(lang);
  const words =
    invite && !count
      ? uiText(lang).comment
      : tri(
          lang,
          `${n} comentário${count === 1 ? "" : "s"}`,
          `${n} comment${count === 1 ? "" : "s"}`,
          `${n} comentario${count === 1 ? "" : "s"}`,
        );
  if (!subject) return words;
  const phrase = PHRASES[subject.kind];
  return tri(
    lang,
    `${words} ${phrase.pt[1]} ${subject.name}`,
    `${words} on ${phrase.en} ${subject.name}`,
    `${words} ${phrase.es[1]} ${subject.name}`,
  );
}
