"use client";

import Image from "next/image";
import {
  Clock3,
  ExternalLink,
  Globe2,
  LoaderCircle,
  Maximize2,
  Monitor,
  Play,
  RotateCcw,
  ShoppingBag,
  Sparkles,
  Zap,
} from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { sectionTitleClass } from "@/components/shared/page-sections";
import { buttonClass } from "@/components/ui/button";
import { gamePanelRowClass } from "@/features/games/components/game-ui";
import { SpawndLogo } from "@/features/games/components/spawnd-logo";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/** What the catalogue knows about one game, as `lib/spawnd.ts` hands it over. */
export type SpawndGame = {
  id: number;
  steamAppId: number | null;
  name: string;
  status: string;
  released: boolean | null;
  releaseDate: string | null;
  gameType: string;
  platforms: string[];
  stores: Record<string, string>;
  wishlistUrl: string | null;
  description: string | null;
};

type SpawndGamePanelProps = {
  lang: UiLang;
  gameName: string;
  available: boolean;
  gameUrl: string | null;
  embedUrl: string | null;
  catalogUrl: string;
  /** Null when spawnd has never heard of this game. */
  game: SpawndGame | null;
  /**
   * Where the demo stands in the embed registry. "temporarily_unavailable"
   * is a demo that stopped answering for a while; it is not "coming soon",
   * which only the provider can say.
   */
  status?:
    | "active"
    | "coming_soon"
    | "temporarily_unavailable"
    | "removed"
    | "unknown";
  /** The page's own picture of the game (an artwork or a screenshot). */
  heroUrl?: string | null;
  /** Its cover, for a game with no picture of its own. */
  coverUrl?: string | null;
};

type PlayerState = "idle" | "loading" | "loaded" | "error";

const PLATFORMS: Record<string, string> = {
  windows: "Windows",
  mac_os: "macOS",
  steam_os: "SteamOS",
};

const STORES: Record<string, string> = {
  steam: "Steam",
  epic: "Epic Games",
  gog: "GOG",
  itch: "itch.io",
};

type WebkitDocument = Document & { webkitFullscreenEnabled?: boolean };
type WebkitElement = HTMLElement & { webkitRequestFullscreen?: () => void };

const subscribeNever = () => () => {};
// An element can fill the screen almost everywhere; an iPhone only lets a
// video, so the button is not drawn there rather than doing nothing.
const canFullscreen = () => {
  const page = document as WebkitDocument;
  return Boolean(page.fullscreenEnabled || page.webkitFullscreenEnabled);
};

/** The game page's panels (`.game-surface`), as utilities. */
const cardClass = "min-w-0 rounded-12 border border-edge bg-panel p-5";

/**
 * The frame the demo plays in and the banner without one: black, the media
 * tiles' hairline inside the edge, the art clipped to the corners. `clip`
 * rather than `hidden`, so on a very narrow phone what the frame holds can
 * still make it taller than 16:9 instead of being cut.
 */
const screenClass =
  "relative isolate grid w-full min-w-0 overflow-clip rounded-12 bg-black text-fg outline-1 -outline-offset-1 outline-white/8";

/**
 * The buttons over the frame: the regular size in a phone's frame, where two
 * large ones side by side would wrap onto a second row and make it taller
 * than 16:9, and the large one once the frame is a desktop's.
 */
function frameButtonClass(tone: "primary" | "neutral") {
  return buttonClass({
    tone,
    size: "md",
    className:
      "@xl/demo:min-h-11 @xl/demo:gap-2 @xl/demo:rounded-10 @xl/demo:px-4 @xl/demo:text-13",
  });
}

/**
 * The game's picture under a scrim, so the words over it read in every theme
 * (they are in the dark tone). A cover is a small portrait picture, so
 * without anything wider it is blurred into a wash of its colours rather than
 * blown up and cropped.
 */
function DemoArt({
  heroUrl,
  coverUrl,
  scrim,
}: {
  heroUrl: string | null;
  coverUrl: string | null;
  scrim: string;
}) {
  const url = heroUrl ?? coverUrl;
  return (
    <>
      {url && (
        <Image
          src={url}
          alt=""
          fill
          sizes="(max-width: 620px) 100vw, 1280px"
          className={cn(
            "object-cover",
            !heroUrl && "scale-125 blur-2xl saturate-150",
          )}
          data-spawnd-art
        />
      )}
      <span aria-hidden className={cn("absolute inset-0", scrim)} />
    </>
  );
}

/**
 * The demo, and everything the catalogue knows about it.
 *
 * A playable demo is a player: a 16:9 frame with the game's picture in it,
 * the one button that loads spawnd's player, and nothing from spawnd until
 * that button is pressed. Under it, what the catalogue says about the demo
 * and what spawnd is. A game without a playable demo gets a shorter banner
 * saying why, over the same picture.
 *
 * The tab used to open on a flat grey box with a small icon and a button in
 * colours of its own, which read as a placeholder, not as a game.
 */
export function SpawndGamePanel({
  lang,
  gameName,
  available,
  gameUrl,
  embedUrl,
  catalogUrl,
  game,
  status = available ? "active" : "unknown",
  heroUrl = null,
  coverUrl = null,
}: SpawndGamePanelProps) {
  const href = available && gameUrl ? gameUrl : catalogUrl;
  const [playerState, setPlayerState] = useState<PlayerState>("idle");
  const frame = useRef<HTMLIFrameElement>(null);
  const fullscreen = useSyncExternalStore(
    subscribeNever,
    canFullscreen,
    () => false,
  );
  // Nothing reaches spawnd.gg before the click: no provider script, no
  // iframe, and no preconnect either. The panel used to preconnect once the
  // frame came into view, which opened a connection to the provider before
  // the reader asked for anything, against the cookie policy's word that the
  // player stays blocked until that explicit action (2026-10-24).

  const canEmbed = available && Boolean(embedUrl);
  const playerVisible = playerState === "loading" || playerState === "loaded";
  // Two different questions, and the panel used to answer the wrong one with
  // the wrong field. `status` is whether the demo can be played here, which
  // is true of the whole catalogue; `released` is whether the full game has
  // shipped, which is what a reader of this row wants to know.
  const released = game?.released === true;
  const knownStatus = typeof game?.released === "boolean";
  const platforms = (game?.platforms ?? [])
    .map((one) => PLATFORMS[one])
    .filter(Boolean);
  const stores = Object.entries(game?.stores ?? {});
  // Only when it goes somewhere the stores do not: for most of the catalogue
  // the wishlist is the Steam page already listed, and a second link to it is
  // a second link to it.
  const wishlistUrl =
    game?.wishlistUrl && !stores.some(([, url]) => url === game.wishlistUrl)
      ? game.wishlistUrl
      : null;
  // spawnd's own words about the game: under the player, or in the banner
  // when there is no player to put them under.
  const factsDescription = canEmbed ? (game?.description ?? null) : null;
  const facts =
    available &&
    Boolean(
      factsDescription ||
      knownStatus ||
      platforms.length ||
      stores.length ||
      wishlistUrl,
    );

  const text = {
    embeddedTitle: tri(
      lang,
      `Demo de ${gameName} no spawnd`,
      `${gameName} demo on spawnd`,
      `Demo de ${gameName} en spawnd`,
    ),
    runsInBrowser: tri(
      lang,
      "Roda no navegador, sem instalar nada",
      "Runs in your browser, nothing to install",
      "Funciona en el navegador, sin instalar nada",
    ),
    // A privacy notice, not a slogan: nothing of spawnd's is on the page
    // until the button below it is pressed.
    consent: tri(
      lang,
      "A demo é servida pelo spawnd.gg. Ao jogar, seu navegador se conecta a esse serviço externo.",
      "The demo is served by spawnd.gg. Playing connects your browser to that external service.",
      "La demo la sirve spawnd.gg. Al jugar, tu navegador se conecta a ese servicio externo.",
    ),
    playNow: tri(lang, "Jogar agora", "Play now", "Jugar ahora"),
    fullscreen: tri(lang, "Tela cheia", "Full screen", "Pantalla completa"),
    loading: tri(
      lang,
      "Carregando demo...",
      "Loading demo...",
      "Cargando demo...",
    ),
    playerError: tri(
      lang,
      "Não foi possível carregar a demo",
      "The demo could not be loaded",
      "No se pudo cargar la demo",
    ),
    playerErrorDescription: tri(
      lang,
      "O player do spawnd não respondeu corretamente. Você pode tentar novamente ou abrir a demo diretamente no spawnd.",
      "The spawnd player did not respond correctly. You can try again or open the demo directly on spawnd.",
      "El reproductor de spawnd no respondió correctamente. Puedes intentarlo otra vez o abrir la demo directamente en spawnd.",
    ),
    retry: tri(lang, "Tentar novamente", "Try again", "Intentar de nuevo"),
    openExternally: tri(
      lang,
      "Abrir no spawnd",
      "Open on spawnd",
      "Abrir en spawnd",
    ),
    availableTitle: tri(
      lang,
      `Jogue a demo de ${gameName}`,
      `Play the ${gameName} demo`,
      `Juega la demo de ${gameName}`,
    ),
    unavailableTitle:
      status === "temporarily_unavailable"
        ? tri(
            lang,
            "Demo temporariamente indisponível",
            "Demo temporarily unavailable",
            "Demo temporalmente no disponible",
          )
        : status === "coming_soon"
          ? tri(lang, "Demo em breve", "Demo coming soon", "Demo próximamente")
          : tri(
              lang,
              "Demo ainda não disponível",
              "Demo not available yet",
              "Demo aún no disponible",
            ),
    availableDescription: tri(
      lang,
      "Este jogo tem uma demo jogável no spawnd. Ela roda direto no navegador, sem instalar nada.",
      "This game has a playable demo on spawnd. It runs in your browser with nothing to install.",
      "Este juego tiene una demo jugable en spawnd. Se ejecuta en el navegador, sin instalar nada.",
    ),
    unavailableDescription:
      status === "temporarily_unavailable"
        ? tri(
            lang,
            "A demo deste jogo não está respondendo no momento. Ela volta assim que o spawnd voltar a servi-la.",
            "This game's demo is not responding right now. It comes back as soon as spawnd serves it again.",
            "La demo de este juego no responde en este momento. Vuelve en cuanto spawnd la sirva de nuevo.",
          )
        : status === "coming_soon"
          ? tri(
              lang,
              "O spawnd anunciou uma demo para este jogo. Ela aparece aqui quando for publicada.",
              "spawnd has announced a demo for this game. It appears here once it is published.",
              "spawnd anunció una demo para este juego. Aparece aquí cuando se publique.",
            )
          : tri(
              lang,
              "O spawnd ainda não oferece uma demo para este jogo. Enquanto isso, você pode explorar os outros títulos do catálogo.",
              "spawnd does not currently offer a demo for this game. In the meantime, you can explore the other playable titles in its catalog.",
              "spawnd todavía no ofrece una demo para este juego. Mientras tanto, puedes explorar los otros títulos del catálogo.",
            ),
    playOnSpawnd: tri(
      lang,
      "Jogar no spawnd",
      "Play on spawnd",
      "Jugar en spawnd",
    ),
    exploreDemos: tri(
      lang,
      "Explorar demos",
      "Explore demos",
      "Explorar demos",
    ),
    whatIsSpawnd: tri(
      lang,
      "O que é o spawnd?",
      "What is spawnd?",
      "¿Qué es spawnd?",
    ),
    explanation: tri(
      lang,
      "O spawnd é uma plataforma da Nuuvem para experimentar demos de PC instantaneamente. Os jogos são preparados para a web e executados localmente no navegador, não por streaming.",
      "spawnd is a Nuuvem platform for instantly trying PC demos. Games are prepared for the web and run locally in your browser, not streamed.",
      "spawnd es una plataforma de Nuuvem para probar demos de PC al instante. Los juegos se preparan para la web y se ejecutan localmente en el navegador, no por streaming.",
    ),
    noInstallation: tri(
      lang,
      "Sem download ou instalação",
      "No download or installation",
      "Sin descarga ni instalación",
    ),
    browser: tri(
      lang,
      "Executado diretamente no navegador",
      "Runs directly in your browser",
      "Se ejecuta directamente en el navegador",
    ),
    aboutDemo: tri(lang, "Sobre a demo", "About the demo", "Sobre la demo"),
    status: tri(lang, "Situação", "Status", "Situación"),
    released: tri(
      lang,
      "Jogo completo já lançado",
      "Full game out now",
      "Juego completo ya lanzado",
    ),
    upcoming: tri(
      lang,
      "Jogo completo em breve",
      "Full game coming soon",
      "Juego completo próximamente",
    ),
    runsOn: tri(lang, "Roda em", "Runs on", "Funciona en"),
    buy: tri(lang, "Onde comprar", "Where to buy", "Dónde comprar"),
    wishlist: tri(
      lang,
      "Adicionar à lista de desejos",
      "Add to wishlist",
      "Añadir a la lista de deseos",
    ),
  };

  function loadPlayer() {
    if (!embedUrl) return;
    // Passing through "idle" for a frame rebuilds the iframe, which is what a
    // retry after an error needs.
    if (playerState === "error") {
      setPlayerState("idle");
      requestAnimationFrame(() => setPlayerState("loading"));
      return;
    }
    setPlayerState("loading");
  }

  function enterFullscreen() {
    const node = frame.current as WebkitElement | null;
    if (!node) return;
    const enter = node.requestFullscreen ?? node.webkitRequestFullscreen;
    Promise.resolve(enter?.call(node)).catch(() => {});
  }

  const openLink = (size: "sm" | "frame") =>
    gameUrl && (
      <a
        className={
          size === "sm"
            ? buttonClass({ tone: "neutral", size: "sm" })
            : frameButtonClass("neutral")
        }
        href={gameUrl}
        target="_blank"
        rel="noopener noreferrer"
        data-ui
      >
        {text.openExternally}
        <ExternalLink size={size === "sm" ? 13 : 15} aria-hidden />
      </a>
    );

  // What sits over the picture: centred, one column, never wider than a
  // line can be read across. Sized by the frame (`@container/demo`), not by
  // the window: the frame is 16:9, so its width says how tall it is, and a
  // landscape phone's wide window over a short frame would otherwise get the
  // desktop's sizes and push the frame past 16:9.
  const overlayClass =
    "relative z-1 flex w-full max-w-[34rem] flex-col items-center gap-2 place-self-center px-4 py-3 text-center @xl/demo:gap-3 @xl/demo:px-8 @xl/demo:py-8";
  const overlayTitleClass =
    "m-0 line-clamp-2 text-17 leading-tight font-[680] tracking-[-0.02em] text-balance text-fg @xl/demo:text-24";

  return (
    <section
      className="mx-auto grid w-full max-w-320 min-w-0 gap-4"
      aria-labelledby="spawnd-panel-title"
    >
      {canEmbed ? (
        // As tall as a window can show whole, so a wide screen gets a player
        // and not a 900px block; centred at that size. The small viewport
        // (`svh`), not the dynamic one: a phone's toolbar sliding away would
        // otherwise resize a demo that is running.
        <div className="mx-auto w-full min-w-0 max-w-[calc(min(78svh,720px)*16/9)]">
          <div
            className={cn(screenClass, "@container/demo aspect-video")}
            data-tone="dark"
            data-spawnd-frame={playerState}
          >
            {playerVisible && embedUrl && (
              <iframe
                ref={frame}
                src={embedUrl}
                title={text.embeddedTitle}
                allow={[
                  "autoplay",
                  "clipboard-read",
                  "clipboard-write",
                  "encrypted-media",
                  "fullscreen",
                  "gamepad",
                  "web-share",
                ].join("; ")}
                referrerPolicy="strict-origin-when-cross-origin"
                loading="lazy"
                allowFullScreen
                className="absolute inset-0 size-full border-0"
                onLoad={() => setPlayerState("loaded")}
                onError={() => setPlayerState("error")}
              />
            )}

            {playerState !== "loaded" && (
              <DemoArt
                heroUrl={heroUrl}
                coverUrl={coverUrl}
                scrim="bg-linear-to-b from-black/50 via-black/60 to-black/85"
              />
            )}

            {playerState === "idle" && (
              <div className={overlayClass}>
                <SpawndLogo className="h-4 @min-[22rem]/demo:h-5 @xl/demo:h-7.5" />
                <h2 id="spawnd-panel-title" className={overlayTitleClass}>
                  {text.availableTitle}
                </h2>
                <p className="m-0 hidden text-13 text-dim @md/demo:block">
                  {text.runsInBrowser}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 @xl/demo:mt-1">
                  <button
                    type="button"
                    className={frameButtonClass("primary")}
                    onClick={loadPlayer}
                    data-ui
                  >
                    <Play size={15} fill="currentColor" aria-hidden />
                    {text.playNow}
                  </button>
                  {openLink("frame")}
                </div>
                <p className="m-0 max-w-[26rem] text-11 leading-normal text-pretty text-muted">
                  {text.consent}
                </p>
              </div>
            )}

            {playerState === "loading" && (
              <div
                className="relative z-1 flex flex-col items-center gap-2.5 place-self-center text-13 font-semibold text-dim"
                role="status"
                aria-live="polite"
              >
                <LoaderCircle
                  size={28}
                  className="animate-spin text-fg"
                  aria-hidden
                />
                {text.loading}
              </div>
            )}

            {playerState === "error" && (
              <div className={overlayClass}>
                <div role="alert" className="grid gap-2">
                  <h2 id="spawnd-panel-title" className={overlayTitleClass}>
                    {text.playerError}
                  </h2>
                  <p className="m-0 text-12 leading-normal text-pretty text-dim @xl/demo:text-13">
                    {text.playerErrorDescription}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2 @xl/demo:mt-1">
                  <button
                    type="button"
                    className={frameButtonClass("primary")}
                    onClick={loadPlayer}
                    data-ui
                  >
                    <RotateCcw size={15} aria-hidden />
                    {text.retry}
                  </button>
                  {openLink("frame")}
                </div>
              </div>
            )}
          </div>

          {/* Under the frame while the player is up: what is playing, and
              the two ways out of the page's own size. */}
          {playerVisible && (
            <div className="mt-2.5 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
                <span aria-hidden className="flex-none">
                  <SpawndLogo compact className="h-4 w-3" />
                </span>
                <h2
                  id="spawnd-panel-title"
                  className="m-0 truncate text-13 font-semibold text-fg"
                >
                  {text.embeddedTitle}
                </h2>
              </div>
              <div className="flex flex-none flex-wrap items-center gap-2">
                {fullscreen && (
                  <button
                    type="button"
                    className={buttonClass({ tone: "neutral", size: "sm" })}
                    onClick={enterFullscreen}
                    data-ui
                  >
                    <Maximize2 size={13} aria-hidden />
                    {text.fullscreen}
                  </button>
                )}
                {openLink("sm")}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className={screenClass} data-tone="dark" data-spawnd-banner>
          <DemoArt
            heroUrl={heroUrl}
            coverUrl={coverUrl}
            scrim="bg-linear-to-t from-black/85 via-black/65 to-black/45 sm:bg-linear-to-r"
          />
          <div className="relative z-1 flex min-h-52 min-w-0 flex-col items-start justify-end gap-2.5 p-5 sm:min-h-60 sm:justify-center sm:gap-3 sm:p-8">
            <SpawndLogo className="h-6" />
            <h2
              id="spawnd-panel-title"
              className="m-0 max-w-[36rem] text-20 leading-tight font-[680] tracking-[-0.02em] text-balance text-fg sm:text-24"
            >
              {available ? text.availableTitle : text.unavailableTitle}
            </h2>
            <p className="m-0 max-w-[36rem] text-13 leading-relaxed text-pretty text-dim">
              {available
                ? (game?.description ?? text.availableDescription)
                : text.unavailableDescription}
            </p>
            <a
              className={buttonClass({
                tone: available ? "primary" : "neutral",
                size: "md",
                className: "mt-1",
              })}
              href={href}
              target="_blank"
              rel="noopener noreferrer"
              data-ui
            >
              {available ? text.playOnSpawnd : text.exploreDemos}
              <ExternalLink size={14} aria-hidden />
            </a>
          </div>
        </div>
      )}

      <div className={cn("grid min-w-0 gap-4", facts && "md:grid-cols-2")}>
        {/* Everything the catalogue already knew about the demo. */}
        {facts && game && (
          <section className={cardClass} aria-labelledby="spawnd-facts-title">
            <header className={gamePanelRowClass}>
              <h3 id="spawnd-facts-title" className={sectionTitleClass}>
                {text.aboutDemo}
              </h3>
            </header>
            {factsDescription && (
              <p className="m-0 text-13 leading-[1.65] text-pretty text-dim">
                {factsDescription}
              </p>
            )}
            <dl className={cn("m-0 grid", factsDescription && "mt-4")}>
              {knownStatus && (
                <div className="grid gap-1 border-t border-line py-3 last:pb-0">
                  <dt className="flex items-center gap-1.5 text-11 text-muted [&>svg]:flex-none">
                    {released ? (
                      <Sparkles size={13} aria-hidden />
                    ) : (
                      <Clock3 size={13} aria-hidden />
                    )}
                    {text.status}
                  </dt>
                  <dd className="m-0 text-12 text-fg">
                    {released ? text.released : text.upcoming}
                    {/* Steam's own wording, which is the only place this
                        comes from: "Q4 2026" and "To be announced" are
                        answers, and paraphrasing them would invent one. */}
                    {game.releaseDate && (
                      <span className="text-muted"> · {game.releaseDate}</span>
                    )}
                  </dd>
                </div>
              )}

              {platforms.length > 0 && (
                <div className="grid gap-1 border-t border-line py-3 last:pb-0">
                  <dt className="flex items-center gap-1.5 text-11 text-muted [&>svg]:flex-none">
                    <Monitor size={13} aria-hidden />
                    {text.runsOn}
                  </dt>
                  <dd className="m-0 text-12 text-fg">
                    {platforms.join(" · ")}
                  </dd>
                </div>
              )}

              {stores.length > 0 && (
                <div className="grid gap-2 border-t border-line py-3 last:pb-0">
                  <dt className="flex items-center gap-1.5 text-11 text-muted [&>svg]:flex-none">
                    <ShoppingBag size={13} aria-hidden />
                    {text.buy}
                  </dt>
                  <dd className="m-0 flex min-w-0 flex-wrap gap-2">
                    {stores.map(([store, url]) => (
                      <a
                        key={store}
                        className={buttonClass({ tone: "neutral", size: "sm" })}
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer nofollow"
                        data-ui
                      >
                        {STORES[store] ?? store}
                        <ExternalLink size={12} aria-hidden />
                      </a>
                    ))}
                  </dd>
                </div>
              )}
            </dl>

            {wishlistUrl && (
              <a
                className={buttonClass({
                  tone: "neutral",
                  size: "sm",
                  className: "mt-3",
                })}
                href={wishlistUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                data-ui
              >
                {text.wishlist}
                <ExternalLink size={12} aria-hidden />
              </a>
            )}
          </section>
        )}

        <section className={cardClass} aria-labelledby="spawnd-explainer-title">
          <header className={gamePanelRowClass}>
            <h3 id="spawnd-explainer-title" className={sectionTitleClass}>
              {text.whatIsSpawnd}
            </h3>
          </header>
          <p className="m-0 text-13 leading-[1.65] text-pretty text-dim">
            {text.explanation}
          </p>
          <ul className="m-0 mt-4 grid list-none gap-2.5 border-t border-line p-0 pt-4">
            <li className="flex items-center gap-2.5 text-12 text-dim">
              <Zap
                size={15}
                className="flex-none text-brand-bright"
                aria-hidden
              />
              {text.noInstallation}
            </li>
            <li className="flex items-center gap-2.5 text-12 text-dim">
              <Globe2
                size={15}
                className="flex-none text-brand-bright"
                aria-hidden
              />
              {text.browser}
            </li>
          </ul>
        </section>
      </div>
    </section>
  );
}
