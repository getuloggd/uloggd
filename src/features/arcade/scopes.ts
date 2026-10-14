import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What a game can ask for, in plain words.
 *
 * A scope is what a game learns about the player (phase 1 has one,
 * `identify`); a capability is something the frame may do. The store page's
 * "O que este jogo pode pedir", the Settings section and the consent dialog
 * all read them from here, so the same permission never reads two ways. A
 * code this build does not know yet (a newer server mid-deploy) is shown as
 * its code rather than dropped: a permission the page hides is worse than an
 * ugly one.
 */

type Words = { title: string; detail: string };

export function arcadeScopeWords(scope: string, lang: UiLang): Words {
  switch (scope) {
    case "identify":
      return {
        title: tri(
          lang,
          "Saber quem você é neste jogo",
          "Know who you are in this game",
          "Saber quién eres en este juego",
        ),
        detail: tri(
          lang,
          "Com sua permissão, o jogo recebe um identificador que só ele usa e o apelido que você escolher. Nunca seu e-mail, sua conta ou sua idade.",
          "With your permission, the game receives an identifier only it uses and the nickname you choose. Never your email, your account or your age.",
          "Con tu permiso, el juego recibe un identificador que solo él usa y el apodo que elijas. Nunca tu correo electrónico, tu cuenta ni tu edad.",
        ),
      };
    default:
      return { title: scope, detail: "" };
  }
}

/** A scope's name alone, for a short list ("Saber quem você é neste jogo"). */
export function arcadeScopeLabel(scope: string, lang: UiLang) {
  return arcadeScopeWords(scope, lang).title;
}

export function arcadeCapabilityWords(capability: string, lang: UiLang): Words {
  switch (capability) {
    case "pointer-lock":
      return {
        title: tri(
          lang,
          "Prender o cursor do mouse",
          "Lock the mouse pointer",
          "Bloquear el puntero del ratón",
        ),
        detail: tri(
          lang,
          "Para jogos que se controlam com o mouse. Esc libera o cursor a qualquer momento.",
          "For games played with the mouse. Esc releases the pointer at any time.",
          "Para juegos que se controlan con el ratón. Esc libera el puntero en cualquier momento.",
        ),
      };
    case "background-audio":
      return {
        title: tri(
          lang,
          "Continuar tocando com a aba em segundo plano",
          "Keep playing sound in a background tab",
          "Seguir sonando con la pestaña en segundo plano",
        ),
        detail: tri(
          lang,
          "Até 15 minutos. Depois disso, o uloggd fecha o jogo, como faz com qualquer jogo após 5 minutos.",
          "For up to 15 minutes. After that uloggd closes the game, as it does with any game after 5 minutes.",
          "Hasta 15 minutos. Después uloggd cierra el juego, como hace con cualquier juego tras 5 minutos.",
        ),
      };
    default:
      return { title: capability, detail: "" };
  }
}

/**
 * When a game asks for nothing beyond running on the page: said in words, so
 * an empty section does not read as a page that failed to load.
 */
export function arcadeNothingRequested(lang: UiLang) {
  return tri(
    lang,
    "Nada além de rodar nesta página. Este jogo não pede para saber quem você é.",
    "Nothing beyond running on this page. This game does not ask to know who you are.",
    "Nada más que funcionar en esta página. Este juego no pide saber quién eres.",
  );
}
