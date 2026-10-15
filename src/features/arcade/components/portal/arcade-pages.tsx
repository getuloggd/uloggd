"use client";

import { arcadeGuideHref } from "@/features/docs/docs-links";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { ArcadeListing } from "./arcade-listing";
import { ArcadeOverride } from "./arcade-override";
import { ArcadeOverview } from "./arcade-overview";
import { ArcadePlayers } from "./arcade-players";
import { ArcadeReleases } from "./arcade-releases";
import { ArcadeScreen } from "./arcade-screen";

/**
 * The Arcade section's five pages, each a link in the app's sidebar, each
 * with its section of the Arcade guide.
 */
export function ArcadeOverviewPage({ lang }: { lang: UiLang }) {
  return (
    <ArcadeScreen
      lang={lang}
      page="overview"
      guide={arcadeGuideHref(lang, "overview")}
      title="Arcade"
      lead={tri(
        lang,
        "Publique um jogo hospedado no seu próprio site, com uma página na loja do uloggd.",
        "Publish a game hosted on your own site, with a page in uloggd's store.",
        "Publica un juego alojado en tu propio sitio, con una página en la tienda de uloggd.",
      )}
    >
      {({ eligibility, app }) => (
        <ArcadeOverview lang={lang} eligibility={eligibility} app={app} />
      )}
    </ArcadeScreen>
  );
}

export function ArcadeListingPage({ lang }: { lang: UiLang }) {
  return (
    <ArcadeScreen
      lang={lang}
      page="listing"
      guide={arcadeGuideHref(lang, "listing")}
      title={tri(lang, "Página da loja", "Store page", "Página de la tienda")}
      lead={tri(
        lang,
        "O que os jogadores leem sobre o jogo. Cada mudança é revisada, e a página aprovada continua no ar até a próxima ser aprovada.",
        "What players read about the game. Every change is reviewed, and the approved page stays up until the next one is approved.",
        "Lo que los jugadores leen sobre el juego. Cada cambio se revisa, y la página aprobada sigue publicada hasta que se apruebe la siguiente.",
      )}
    >
      {({ app }) => app && <ArcadeListing key={app.id} lang={lang} app={app} />}
    </ArcadeScreen>
  );
}

export function ArcadeReleasesPage({ lang }: { lang: UiLang }) {
  return (
    <ArcadeScreen
      lang={lang}
      page="releases"
      guide={arcadeGuideHref(lang, "releases")}
      title={tri(lang, "Lançamentos", "Releases", "Lanzamientos")}
      lead={tri(
        lang,
        "Cada lançamento é a URL do jogo com o que ele pode fazer e pedir. É isso que a moderação revisa antes de ir ao ar.",
        "Each release is the game's URL with what it may do and ask for. That is what moderation reviews before it goes live.",
        "Cada lanzamiento es la URL del juego con lo que puede hacer y pedir. Es lo que moderación revisa antes de ponerlo en vivo.",
      )}
    >
      {({ app }) => app && <ArcadeReleases lang={lang} app={app} />}
    </ArcadeScreen>
  );
}

export function ArcadePlayersPage({ lang }: { lang: UiLang }) {
  return (
    <ArcadeScreen
      lang={lang}
      page="players"
      guide={arcadeGuideHref(lang, "players")}
      title={tri(
        lang,
        "Dados dos jogadores",
        "Player data",
        "Datos de los jugadores",
      )}
      lead={tri(
        lang,
        "Os avisos que o uloggd manda ao servidor do jogo quando um jogador muda o que compartilhou com ele.",
        "The notices uloggd sends the game's server when a player changes what they shared with it.",
        "Los avisos que uloggd envía al servidor del juego cuando un jugador cambia lo que compartió con él.",
      )}
    >
      {({ app }) => app && <ArcadePlayers lang={lang} app={app} />}
    </ArcadeScreen>
  );
}

export function ArcadeOverridePage({ lang }: { lang: UiLang }) {
  return (
    <ArcadeScreen
      lang={lang}
      page="override"
      guide={arcadeGuideHref(lang, "override")}
      title={tri(
        lang,
        "URL de desenvolvimento",
        "Development URL",
        "URL de desarrollo",
      )}
      lead={tri(
        lang,
        "Teste o jogo rodando no seu computador ou num túnel, dentro do player do uloggd, sem verificação nem revisão. Só você vê, por 24 horas.",
        "Test the game running on your computer or through a tunnel, inside uloggd's player, with no check and no review. Only you see it, for 24 hours.",
        "Prueba el juego que corre en tu computadora o en un túnel, dentro del reproductor de uloggd, sin verificación ni revisión. Solo tú lo ves, durante 24 horas.",
      )}
    >
      {({ app }) =>
        app && <ArcadeOverride key={app.id} lang={lang} app={app} />
      }
    </ArcadeScreen>
  );
}
