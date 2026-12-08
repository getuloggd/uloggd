import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import type { UiLang } from "@/shared/i18n/ui-text";
import { giftText } from "@/features/shop/shop-catalogue";
import type { ShopItemSlug } from "@/features/shop/shop-types";
import { findBadge } from "@/features/badges/badge-catalogue";

/**
 * What a push notification says, per kind.
 *
 * Kept apart from the route so the wording can be read and changed without
 * touching delivery, and so a kind added to the database without a line here
 * fails a test rather than reaching someone's lock screen as "uloggd".
 *
 * The recipient's own locale decides the language, since a push arrives with
 * no page and no request headers to infer it from.
 */
export type PushKind =
  | "follow"
  | "review_like"
  | "list_like"
  | "award_like"
  | "list_collaborator"
  | "list_invitation"
  | "list_invitation_accepted"
  | "list_collaborator_left"
  | "journal_like"
  | "screenshot_like"
  | "profile_comment"
  | "profile_comment_like"
  | "screenshot_comment"
  | "screenshot_comment_like"
  | "post_comment"
  | "post_comment_like"
  | "mineral_transfer"
  | "moderation_comment_removed"
  | "moderation_screenshot_removed"
  | "moderation_review_removed"
  | "moderation_entry_removed"
  | "moderation_list_removed"
  | "moderation_warning"
  | "moderation_suspended"
  | "moderation_reinstated"
  | "wishlist_release"
  | "mission_streak_risk"
  | "mission_reward"
  | "shop_gift"
  | "badge_earned";

type Copy = { pt: string; en: string; es: string };

const BODY: Record<PushKind, Copy> = {
  follow: {
    pt: "começou a seguir você",
    en: "started following you",
    es: "empezó a seguirte",
  },
  review_like: {
    pt: "curtiu sua avaliação",
    en: "liked your review",
    es: "le gustó tu reseña",
  },
  list_like: {
    pt: "curtiu sua lista",
    en: "liked your list",
    es: "le gustó tu lista",
  },
  list_collaborator: {
    pt: "adicionou você como colaborador da lista",
    en: "added you as a collaborator on the list",
    es: "te añadió como colaborador de la lista",
  },
  list_invitation: {
    pt: "convidou você para colaborar na lista",
    en: "invited you to collaborate on the list",
    es: "te invitó a colaborar en la lista",
  },
  list_invitation_accepted: {
    pt: "aceitou seu convite para a lista",
    en: "accepted your invitation to the list",
    es: "aceptó tu invitación a la lista",
  },
  list_collaborator_left: {
    pt: "saiu da sua lista",
    en: "left your list",
    es: "salió de tu lista",
  },
  award_like: {
    pt: "curtiu sua premiação",
    en: "liked your awards",
    es: "le gustaron tus premios",
  },
  journal_like: {
    pt: "curtiu seu registro",
    en: "liked your journal entry",
    es: "le gustó tu registro",
  },
  screenshot_like: {
    pt: "curtiu seu shot",
    en: "liked your shot",
    es: "le gustó tu shot",
  },
  profile_comment: {
    pt: "comentou no seu perfil",
    en: "commented on your profile",
    es: "comentó en tu perfil",
  },
  profile_comment_like: {
    pt: "curtiu seu comentário",
    en: "liked your comment",
    es: "le gustó tu comentario",
  },
  screenshot_comment: {
    pt: "comentou no seu shot",
    en: "commented on your shot",
    es: "comentó en tu shot",
  },
  screenshot_comment_like: {
    pt: "curtiu seu comentário",
    en: "liked your comment",
    es: "le gustó tu comentario",
  },
  post_comment: {
    pt: "comentou na sua publicação",
    en: "commented on your post",
    es: "comentó en tu publicación",
  },
  post_comment_like: {
    pt: "curtiu seu comentário",
    en: "liked your comment",
    es: "le gustó tu comentario",
  },
  mineral_transfer: {
    pt: "te enviou minérios",
    en: "sent you minerals",
    es: "te envió minerales",
  },
  moderation_comment_removed: {
    pt: "Um comentário seu foi removido pela moderação",
    en: "A comment of yours was removed by moderation",
    es: "Un comentario tuyo fue eliminado por moderación",
  },
  // Said without the kind, for a notice whose item could not be read: the
  // kind's own words are in CLIP_BODY and SHOT_REMOVED below.
  moderation_screenshot_removed: {
    pt: "Algo da sua galeria foi removido pela moderação",
    en: "Something in your gallery was removed by moderation",
    es: "Algo de tu galería fue eliminado por moderación",
  },
  moderation_review_removed: {
    pt: "Uma avaliação sua foi removida pela moderação",
    en: "A review of yours was removed by moderation",
    es: "Una reseña tuya fue eliminada por moderación",
  },
  moderation_entry_removed: {
    pt: "Uma sessão sua foi removida pela moderação",
    en: "A session of yours was removed by moderation",
    es: "Una sesión tuya fue eliminada por moderación",
  },
  moderation_list_removed: {
    pt: "Uma lista sua foi removida pela moderação",
    en: "A list of yours was removed by moderation",
    es: "Una lista tuya fue eliminada por moderación",
  },
  moderation_warning: {
    pt: "Você recebeu um aviso da moderação",
    en: "You received a warning from moderation",
    es: "Recibiste un aviso de moderación",
  },
  moderation_suspended: {
    pt: "Sua conta foi suspensa",
    en: "Your account has been suspended",
    es: "Tu cuenta fue suspendida",
  },
  moderation_reinstated: {
    pt: "Sua conta foi liberada",
    en: "Your account has been reinstated",
    es: "Tu cuenta fue restablecida",
  },
  wishlist_release: {
    pt: "Saiu hoje, e está na sua lista de desejos",
    en: "Out today, and it is on your wishlist",
    es: "Sale hoy, y está en tu lista de deseos",
  },
  mission_streak_risk: {
    pt: "Sua sequência de missões acaba à meia-noite. Cumpra uma missão hoje para mantê-la",
    en: "Your mission streak ends at midnight. Do a mission today to keep it",
    es: "Tu racha de misiones termina a medianoche. Cumple una misión hoy para mantenerla",
  },
  mission_reward: {
    pt: "Você tem minérios para receber em Missões",
    en: "You have minerals to claim in Missions",
    es: "Tienes minerales por recibir en Misiones",
  },
  shop_gift: {
    pt: "te deu uma proteção de sequência",
    en: "gave you a streak protection",
    es: "te regaló una protección de racha",
  },
  badge_earned: {
    pt: "Você ganhou uma insígnia",
    en: "You earned a badge",
    es: "Ganaste una insignia",
  },
};

/** A secret badge says so: it was a mystery until now. */
const SECRET_EARNED: Copy = {
  pt: "Você desbloqueou uma conquista secreta",
  en: "You unlocked a secret achievement",
  es: "Desbloqueaste un logro secreto",
};

/**
 * A clip is a row of `public.screenshots`, so its notices have the
 * screenshot kinds and the kind alone cannot tell a clip from a shot: the
 * sender passes the item's kind (`pushMessage`'s `media`), and these are a
 * clip's words where they differ from a shot's. A like on a comment says
 * "comentário" for both.
 */
const CLIP_BODY: Partial<Record<PushKind, Copy>> = {
  screenshot_like: {
    pt: "curtiu seu clip",
    en: "liked your clip",
    es: "le gustó tu clip",
  },
  screenshot_comment: {
    pt: "comentou no seu clip",
    en: "commented on your clip",
    es: "comentó en tu clip",
  },
  moderation_screenshot_removed: {
    pt: "Um clip seu foi removido pela moderação",
    en: "A clip of yours was removed by moderation",
    es: "Un clip tuyo fue eliminado por moderación",
  },
};

const SHOT_REMOVED: Copy = {
  pt: "Um shot seu foi removido pela moderação",
  en: "A shot of yours was removed by moderation",
  es: "Un shot tuyo fue eliminado por moderación",
};

/**
 * Notices from moderation, which are about the account rather than about
 * something somebody did to it. They are the whole sentence on their own: a
 * moderator's name or face never appears with one (a suspension should not
 * point at the person who decided it). A wishlisted game's release is from
 * nobody too, and so are Missões' notices.
 */
const SYSTEM = new Set<PushKind>([
  "wishlist_release",
  "mission_streak_risk",
  "mission_reward",
  "badge_earned",
  "moderation_comment_removed",
  "moderation_screenshot_removed",
  "moderation_review_removed",
  "moderation_entry_removed",
  "moderation_list_removed",
  "moderation_warning",
  "moderation_suspended",
  "moderation_reinstated",
]);

/**
 * Whether a kind is a system notice: no actor's name in its sentence, and
 * no actor's avatar beside it in the inbox or on a push.
 */
export function isSystemPushKind(kind: string) {
  return SYSTEM.has(kind as PushKind);
}

/** Kinds that describe an action by another account rather than a system event. */
const HAS_ACTOR = new Set<PushKind>(
  (Object.keys(BODY) as PushKind[]).filter((kind) => !SYSTEM.has(kind)),
);

export function isPushKind(value: string): value is PushKind {
  return Object.hasOwn(BODY, value);
}

/**
 * Who a push is for, on a line under its sentence. A browser can hold several
 * accounts ("Mudar de conta"), and its pushes keep going to the account that
 * turned them on there, whichever one is active, so every push names its
 * recipient. In lower case, so a platform that folds the line break into a
 * space still reads one sentence ("... liked your review for @ana").
 */
const RECIPIENT: Copy = { pt: "para", en: "for", es: "para" };

/**
 * `media` is the kind of the gallery item a screenshot notice is about, when
 * the sender read it: a clip's notice says clip, a shot's says shot. Without
 * it a like or a comment reads as a shot's, as every one did before clips,
 * and a removal names the gallery. `giftItem` is what a shop gift
 * was, which the sentence names; without it the gift reads as a protection.
 */
export function pushMessage(
  kind: PushKind,
  actorName: string | null,
  targetTitle: string | null,
  lang: UiLang,
  recipientUsername: string | null = null,
  media?: ScreenshotKind | null,
  giftItem?: ShopItemSlug | null,
) {
  const tag: keyof Copy = lang === "en" ? "en" : lang === "es" ? "es" : "pt";
  const index = tag === "pt" ? 0 : tag === "en" ? 1 : 2;
  const gift = kind === "shop_gift" && giftItem ? giftText(giftItem) : null;
  // A badge's notice keeps its slug as the title; the push names it.
  const badge =
    kind === "badge_earned" && targetTitle ? findBadge(targetTitle) : undefined;
  const phrase = gift
    ? gift[index]
    : badge?.secret
      ? SECRET_EARNED[tag]
      : (media === "clip"
          ? (CLIP_BODY[kind] ?? BODY[kind])
          : media === "shot" && kind === "moderation_screenshot_removed"
            ? SHOT_REMOVED
            : BODY[kind])[tag];
  const sentence =
    HAS_ACTOR.has(kind) && actorName ? `${actorName} ${phrase}` : phrase;
  return {
    title: badge
      ? badge.name[index]
      : kind === "badge_earned"
        ? "uloggd"
        : targetTitle || "uloggd",
    body: recipientUsername
      ? `${sentence}\n${RECIPIENT[tag]} @${recipientUsername}`
      : sentence,
  };
}
