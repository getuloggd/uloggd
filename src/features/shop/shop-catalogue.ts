import { tri, type UiLang } from "@/shared/i18n/ui-text";
import type {
  FrameSlug,
  ShopItemSlug,
  ShopReason,
} from "@/features/shop/shop-types";

/**
 * The shop's words, in three languages. The database holds the prices and
 * the rules; the build holds how they are said. `shop-catalogue.test.mts`
 * holds the two lists to the same slugs.
 */

export type Tri = readonly [string, string, string];

export const say = (lang: UiLang, text: Tri) =>
  tri(lang, text[0], text[1], text[2]);

/** What a frame's gift says after the giver's name, in the inbox and a push. */
export const frameGiftText = (name: Tri): Tri => [
  `te deu a moldura ${name[0]}`,
  `gave you the ${name[1]} frame`,
  `te regaló el marco ${name[2]}`,
];

/** What any item's gift says after the giver's name, in the inbox and a push. */
export function giftText(item: ShopItemSlug): Tri {
  if (item === "mission-reroll")
    return [
      "te deu uma troca de missão",
      "gave you a mission swap",
      "te regaló un cambio de misión",
    ];
  if (item === "streak-repair")
    return [
      "te deu um reparo de sequência",
      "gave you a streak repair",
      "te regaló una reparación de racha",
    ];
  if (item === "streak-protection")
    return [
      "te deu uma proteção de sequência",
      "gave you a streak protection",
      "te regaló una protección de racha",
    ];
  return frameGiftText(SHOP_TEXT[item].name);
}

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
        "Guarde até 5 e use uma por dia, em Missões. Sem nenhuma guardada, Missões compra uma na hora.",
        "Hold up to 5 and use one a day, from Missions. With none held, Missions buys one on the spot.",
        "Guarda hasta 5 y usa uno por día, en Misiones. Sin ninguno guardado, Misiones compra uno en el momento.",
      ],
      [
        "A nova missão conta só o que você fizer depois da troca.",
        "The new mission counts only what you do after the swap.",
        "La nueva misión cuenta solo lo que hagas después del cambio.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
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
        "Guarde até 2 e use em Missões quando a sequência quebrar. Sem nenhum guardado, Missões compra um na hora.",
        "Hold up to 2 and use one from Missions when the streak breaks. With none held, Missions buys one on the spot.",
        "Guarda hasta 2 y usa una en Misiones cuando se rompa la racha. Sin ninguna guardada, Misiones compra una en el momento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-copper": {
    name: ["Aro de Cobre", "Copper Ring", "Aro de Cobre"],
    blurb: [
      "Cobre batido com rebites e um toque de pátina.",
      "Hammered copper with rivets and a touch of patina.",
      "Cobre batido con remaches y un toque de pátina.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Sem animação: discreta em qualquer lugar.",
        "Not animated: understated anywhere.",
        "Sin animación: discreto en cualquier lugar.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-arcade-pad": {
    name: ["Controle Clássico", "Classic Controller", "Control Clásico"],
    blurb: [
      "O aro vira controle: direcional, gatilhos e botões que apertam sozinhos.",
      "The ring becomes a controller: a d-pad, shoulder buttons and face buttons that press themselves.",
      "El aro se vuelve un control: cruceta, gatillos y botones que se presionan solos.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-pixel-hero": {
    name: ["Herói 8-bit", "8-bit Hero", "Héroe 8-bit"],
    blurb: [
      "Aro em pixels, três corações de vida e uma moeda que gira. 1UP incluso.",
      "A pixel ring, three hearts of life and a spinning coin. 1UP included.",
      "Aro de píxeles, tres corazones de vida y una moneda que gira. 1UP incluido.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-neon": {
    name: ["Neon Synthwave", "Neon Synthwave", "Neon Synthwave"],
    blurb: [
      "Aro de neon que gira as cores, órbita tracejada e um sol de fliperama no horizonte.",
      "A neon ring that turns its colours, a dashed orbit and an arcade sun on the horizon.",
      "Aro de neón que gira los colores, órbita punteada y un sol de arcade en el horizonte.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-eternal-flame": {
    name: ["Chama Eterna", "Eternal Flame", "Llama Eterna"],
    blurb: [
      "Fogo vivo em volta do avatar, da cor da sua sequência nas Missões.",
      "Living fire around your avatar, in the colour of your Missions streak.",
      "Fuego vivo alrededor de tu avatar, del color de tu racha en Misiones.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-goty-2026": {
    name: ["Louros do GOTY", "GOTY Laurels", "Laureles del GOTY"],
    blurb: [
      "Para a semana do The Game Awards: louros dourados, estrela e a faixa do ano.",
      "For The Game Awards week: golden laurels, a star and the year's banner.",
      "Para la semana de The Game Awards: laureles dorados, estrella y la banda del año.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "À venda até 15 de dezembro de 2026. Depois, fica só com quem pegou.",
        "On sale until 15 December 2026. After that, only those who got it have it.",
        "A la venta hasta el 15 de diciembre de 2026. Después, solo lo tiene quien lo consiguió.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-diamond": {
    name: ["Cristal de Diamante", "Diamond Crystal", "Cristal de Diamante"],
    blurb: [
      "Lascas de cristal que nascem do aro, geada fina e um brilho que atravessa o gelo.",
      "Crystal shards growing from the ring, a fine frost and a glint crossing the ice.",
      "Esquirlas de cristal que nacen del aro, escarcha fina y un brillo que cruza el hielo.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
  "frame-ruby-crown": {
    name: ["Coroa de Rubi", "Ruby Crown", "Corona de Rubí"],
    blurb: [
      "Ouro trabalhado, sete rubis e a coroa inclinada, com um brilho que corre pelo aro.",
      "Wrought gold, seven rubies and a tilted crown, with a glint running round the ring.",
      "Oro labrado, siete rubíes y la corona inclinada, con un brillo que recorre el aro.",
    ],
    rules: [
      [
        "Sua para sempre: compra única, nada se gasta.",
        "Yours for good: bought once, nothing is spent.",
        "Tuyo para siempre: compra única, nada se gasta.",
      ],
      [
        "Equipe ou troque quando quiser, sem custo, aqui ou em Configurações, Perfil.",
        "Wear it or switch it whenever you like, for free, here or in Settings, Profile.",
        "Equípalo o cámbialo cuando quieras, sin costo, aquí o en Ajustes, Perfil.",
      ],
      [
        "Aparece em volta do seu avatar no perfil, nos comentários, nas notificações e no ranking de Missões.",
        "It is drawn around your avatar on your profile, in comments, in notifications and in the Missions ranking.",
        "Aparece alrededor de tu avatar en el perfil, en los comentarios, en las notificaciones y en el ranking de Misiones.",
      ],
      [
        "Animada no seu perfil e na Loja; nas listas, ao passar o mouse. Fica parada quando o sistema pede menos movimento.",
        "Animated on your profile and in the shop; in lists, on hover. It stands still when your system asks for less motion.",
        "Animado en tu perfil y en la Tienda; en las listas, al pasar el ratón. Se queda quieto cuando el sistema pide menos movimiento.",
      ],
      [
        "Pode ser presente para alguém que segue você de volta.",
        "Can be a gift to somebody who follows you back.",
        "Puede ser un regalo para alguien que te sigue de vuelta.",
      ],
    ],
  },
};

/** How rare a frame is, as its mineral is: the word on its card. */
export type FrameTier = "common" | "rare" | "epic" | "legendary" | "seasonal";

export const FRAME_TIER: Record<FrameSlug, FrameTier> = {
  "frame-copper": "common",
  "frame-arcade-pad": "rare",
  "frame-pixel-hero": "rare",
  "frame-neon": "epic",
  "frame-eternal-flame": "epic",
  "frame-goty-2026": "seasonal",
  "frame-diamond": "legendary",
  "frame-ruby-crown": "legendary",
};

export const TIER_TEXT: Record<FrameTier, Tri> = {
  common: ["Comum", "Common", "Común"],
  rare: ["Rara", "Rare", "Rara"],
  epic: ["Épica", "Epic", "Épica"],
  legendary: ["Lendária", "Legendary", "Legendaria"],
  seasonal: ["Sazonal", "Seasonal", "De temporada"],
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
        "Você já guarda o máximo desse item.",
        "You already hold as many of this item as you may.",
        "Ya guardas el máximo de este artículo.",
      );
    case "none_held":
      return tri(
        lang,
        "Você não tem esse item guardado.",
        "You do not hold this item.",
        "No tienes este artículo guardado.",
      );
    case "recipient_hold_limit":
      return tri(
        lang,
        "Essa pessoa já guarda o máximo desse item.",
        "That person already holds as many of this item as they may.",
        "Esa persona ya guarda el máximo de este artículo.",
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
    case "already_owned":
      return tri(
        lang,
        "Você já tem esta moldura.",
        "You already own this frame.",
        "Ya tienes este marco.",
      );
    case "recipient_owns":
      return tri(
        lang,
        "Essa pessoa já tem esta moldura.",
        "That person already owns this frame.",
        "Esa persona ya tiene este marco.",
      );
    case "sale_ended":
      return tri(
        lang,
        "Saiu da Loja.",
        "No longer in the shop.",
        "Ya no está en la Tienda.",
      );
    case "frame_not_owned":
      return tri(
        lang,
        "Você não tem esta moldura.",
        "You do not own this frame.",
        "No tienes este marco.",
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
