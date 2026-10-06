"use client";

import Link from "next/link";
import { motion } from "motion/react";
import { Gamepad2 } from "lucide-react";
import { SiSteam } from "react-icons/si";
import { useStill } from "@/shared/hooks/use-still";
import { EASE_OUT, MOTION_MS } from "@/shared/constants/motion";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What somebody is playing on Steam right now, as a small card: the game's
 * cover and name, a line saying it is happening now, and a way to Steam.
 *
 * The cover and the name open the game's page here when the catalogue knows
 * the game; Steam's own button opens the store (or the person's Steam profile
 * for a non-Steam shortcut, which has no store page). Steam does not say when
 * a session started, so there is no timer: "playing now" is all that is true.
 */
export function SteamPlayingCard({
  game,
  appId,
  steamId,
  uloggd,
  lang,
}: {
  game: string;
  appId: string | null;
  steamId: string;
  /** The catalogue's game, when there is one by that name. */
  uloggd: { slug: string; name: string; coverUrl: string | null } | null;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const still = useStill();
  const steamHref = appId
    ? `https://store.steampowered.com/app/${appId}`
    : `https://steamcommunity.com/profiles/${steamId}`;
  // Steam's portrait capsule when the catalogue has no cover for it.
  const cover =
    uloggd?.coverUrl ??
    (appId
      ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/library_600x900.jpg`
      : null);
  const gameHref = uloggd ? `/${lang}/game/${uloggd.slug}` : null;
  const title = uloggd?.name ?? game;
  const image = cover ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={cover} alt="" loading="lazy" />
  ) : (
    <Gamepad2 size={22} aria-hidden />
  );

  return (
    <motion.section
      className="steam-playing-card"
      aria-label={`${t.playing} ${title}`}
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={
        still
          ? { duration: 0 }
          : { duration: MOTION_MS.normal / 1000, ease: EASE_OUT }
      }
    >
      <header>
        <span>{t.playing}</span>
        <SiSteam size={13} aria-hidden />
      </header>
      <div className="steam-playing-game">
        {gameHref ? (
          <Link
            className="steam-playing-cover"
            href={gameHref}
            aria-label={tri(
              lang,
              `Abrir ${title}`,
              `Open ${title}`,
              `Abrir ${title}`,
            )}
          >
            {image}
          </Link>
        ) : (
          <span className="steam-playing-cover">{image}</span>
        )}
        <div className="steam-playing-copy">
          {gameHref ? (
            <Link className="steam-playing-name" href={gameHref}>
              {title}
            </Link>
          ) : (
            <strong className="steam-playing-name">{title}</strong>
          )}
          <small className="steam-playing-now">
            <Gamepad2 size={13} aria-hidden />
            {tri(lang, "Jogando agora", "Playing now", "Jugando ahora")}
          </small>
        </div>
      </div>
      <a
        className="steam-playing-open"
        href={steamHref}
        target="_blank"
        rel="noopener noreferrer"
      >
        <SiSteam size={15} aria-hidden />
        {tri(lang, "Acesse no Steam", "Open on Steam", "Abrir en Steam")}
      </a>
    </motion.section>
  );
}
