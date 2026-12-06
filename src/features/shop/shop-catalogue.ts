import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type { ShopItemSlug, ShopReason } from "@/features/shop/shop-types";

/**
 * The shop's words, in three languages. The database holds the prices and
 * the rules; the build holds how they are said. `shop-catalogue.test.mts`
 * holds the two lists to the same slugs.
 */

export type Tri = readonly [string, string, string];

export const say = (lang: UiLang, text: Tri) =>
  tri(lang, text[0], text[1], text[2]);

export type ShopItemText = {
  name: Tri;
  /** One line under the name, on the card. */
  blurb: Tri;
  /** The rules, in the confirm dialog and under the card. */
  rules: Tri[];
};

export const SHOP_TEXT: Record<ShopItemSlug, ShopItemText> = {
  "streak-protection": {
    name: ["Proteção extra", "Extra protection", "Protección extra"],
    blurb: [
      "Cobre sozinha um dia sem missão, como as que você ganha a cada 7 dias.",
      "Covers a day without a mission on its own, like the ones you earn every 7 days.",
      "Cubre sola un día sin misión, como las que ganas cada 7 días.",
    ],
    rules: [
      [
        "As ganhas são usadas primeiro; esta entra quando elas acabam.",
        "Earned ones are used first; this one steps in when they run out.",
        "Las ganadas se usan primero; esta entra cuando se acaban.",
      ],
      [
        "Uma comprada guardada por vez, além das ganhas.",
        "One bought protection held at a time, on top of the earned ones.",
        "Una comprada guardada a la vez, además de las ganadas.",
      ],
      [
        "Cobre dias a partir do dia da compra, e no máximo uma cobertura comprada por semana.",
        "Covers days from the day it is bought, and at most one bought cover a week.",
        "Cubre días desde el día de la compra, y como máximo una cobertura comprada por semana.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "mission-reroll": {
    name: ["Troca de missão", "Mission swap", "Cambio de misión"],
    blurb: [
      "Troca uma das três missões de hoje, ainda não feita, por outra.",
      "Swaps one of today's three missions, not done yet, for another.",
      "Cambia una de las tres misiones de hoy, aún no hecha, por otra.",
    ],
    rules: [
      [
        "Uma por dia, só para você. Usada direto em Missões.",
        "One a day, for you alone. Used straight from Missions.",
        "Una por día, solo para ti. Se usa directo en Misiones.",
      ],
      [
        "A nova missão conta só o que você fizer depois da troca.",
        "The new mission counts only what you do after the swap.",
        "La nueva misión cuenta solo lo que hagas después del cambio.",
      ],
    ],
  },
  "streak-repair": {
    name: ["Reparo de sequência", "Streak repair", "Reparación de racha"],
    blurb: [
      "Restaura a sequência que quebrou por um dia perdido.",
      "Restores a streak that broke on a missed day.",
      "Restaura la racha que se rompió por un día perdido.",
    ],
    rules: [
      [
        "Para sequências de 3 dias ou mais, até 48 horas depois da quebra.",
        "For streaks of 3 days or more, up to 48 hours after the break.",
        "Para rachas de 3 días o más, hasta 48 horas después de la ruptura.",
      ],
      [
        "Uma vez a cada 30 dias. O dia perdido fica coberto, sem somar à sequência.",
        "Once every 30 days. The missed day is covered, without adding to the streak.",
        "Una vez cada 30 días. El día perdido queda cubierto, sin sumar a la racha.",
      ],
      [
        "Usado direto em Missões, quando aparece a oferta.",
        "Used straight from Missions, when the offer appears.",
        "Se usa directo en Misiones, cuando aparece la oferta.",
      ],
    ],
  },
};

/** Why something cannot be bought, in words. */
export function shopReasonText(lang: UiLang, reason: ShopReason | string) {
  switch (reason) {
    case "authentication_required":
      return tri(
        lang,
        "Entre para comprar.",
        "Sign in to buy.",
        "Inicia sesión para comprar.",
      );
    case "account_suspended":
      return tri(
        lang,
        "Uma conta suspensa não compra na Loja.",
        "A suspended account cannot buy in the shop.",
        "Una cuenta suspendida no compra en la Tienda.",
      );
    case "email_unverified":
      return tri(
        lang,
        "Confirme seu e-mail para comprar.",
        "Confirm your email to buy.",
        "Confirma tu correo para comprar.",
      );
    case "account_too_new":
      return tri(
        lang,
        "Sua conta pode comprar quando tiver 7 dias.",
        "Your account can buy once it is 7 days old.",
        "Tu cuenta puede comprar cuando tenga 7 días.",
      );
    case "hold_limit":
      return tri(
        lang,
        "Você já guarda uma proteção comprada.",
        "You already hold a bought protection.",
        "Ya guardas una protección comprada.",
      );
    case "recipient_hold_limit":
      return tri(
        lang,
        "Essa pessoa já guarda uma proteção comprada.",
        "That person already holds a bought protection.",
        "Esa persona ya guarda una protección comprada.",
      );
    case "reroll_used":
      return tri(
        lang,
        "A troca de hoje já foi usada.",
        "Today's swap was already used.",
        "El cambio de hoy ya se usó.",
      );
    case "mission_done":
      return tri(
        lang,
        "Uma missão feita não pode ser trocada.",
        "A mission already done cannot be swapped.",
        "Una misión hecha no se puede cambiar.",
      );
    case "no_other_mission":
      return tri(
        lang,
        "Não há outra missão para entrar hoje.",
        "There is no other mission to swap in today.",
        "No hay otra misión para entrar hoy.",
      );
    case "no_break":
      return tri(
        lang,
        "Nenhuma sequência quebrada para reparar agora.",
        "No broken streak to repair now.",
        "Ninguna racha rota para reparar ahora.",
      );
    case "repair_recent":
      return tri(
        lang,
        "Você reparou uma sequência nos últimos 30 dias.",
        "You repaired a streak in the last 30 days.",
        "Reparaste una racha en los últimos 30 días.",
      );
    case "week_covered":
      return tri(
        lang,
        "Essa semana já teve uma cobertura comprada.",
        "That week already had a bought cover.",
        "Esa semana ya tuvo una cobertura comprada.",
      );
    case "insufficient_balance":
      return tri(
        lang,
        "Você não tem minérios suficientes.",
        "You do not have enough minerals.",
        "No tienes minerales suficientes.",
      );
    case "not_mutual":
      return tri(
        lang,
        "Presentes só para quem segue você de volta.",
        "Gifts go only to people who follow you back.",
        "Regalos solo para quien te sigue de vuelta.",
      );
    case "blocked":
    case "recipient_unavailable":
      return tri(
        lang,
        "Essa pessoa não pode receber um presente seu.",
        "That person cannot receive a gift from you.",
        "Esa persona no puede recibir un regalo tuyo.",
      );
    case "recipient_not_found":
      return tri(
        lang,
        "Ninguém com esse nome de usuário.",
        "Nobody with that username.",
        "Nadie con ese nombre de usuario.",
      );
    case "cannot_gift_self":
      return tri(
        lang,
        "Para você mesmo, use Comprar.",
        "For yourself, use Buy.",
        "Para ti, usa Comprar.",
      );
    case "gift_limit":
      return tri(
        lang,
        "Você já deu 3 presentes nas últimas 24 horas.",
        "You gave 3 gifts in the last 24 hours.",
        "Ya diste 3 regalos en las últimas 24 horas.",
      );
    default:
      return tri(
        lang,
        "Não deu certo agora. Tente de novo.",
        "That did not work just now. Try again.",
        "No funcionó ahora. Inténtalo de nuevo.",
      );
  }
}

/**
 * The reasons that are the account's, not the item's (the mineral rules'
 * trust): said once at the top of the shop rather than on every card.
 */
export const TRUST_REASONS = new Set<string>([
  "account_suspended",
  "email_unverified",
  "account_too_new",
]);
