import { getLiveStream } from "@/integrations/twitch/twitch";
import { getSteamPlayer } from "@/integrations/steam/steam";
import { TwitchLiveCard } from "@/features/connections/components/twitch-live-card";
import { SteamPlayingCard } from "@/features/connections/components/steam-playing-card";
import { catalogGameIdForSteam } from "@/features/catalog/server/local-catalog-readers";
import { getGamesByIds } from "@/integrations/igdb/igdb";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * What somebody is doing on Twitch and Steam right this minute.
 *
 * Two components rather than one because they render in different places on
 * the profile, and each is its own async boundary on purpose: both call an
 * outside service, and a profile used to wait on Twitch and Steam before it
 * would render at all. That is a page holding its breath for a decoration,
 * and on a slow answer from either it cost the whole page half a second.
 *
 * Suspended with a null fallback at the call site, so nothing reserves space
 * for something that usually is not there.
 */

export async function TwitchLivePresence({
  username,
  visible,
  name,
  lang,
}: {
  username: string | null;
  visible: boolean;
  name: string;
  lang: UiLang;
}) {
  if (!username || !visible) return null;
  const stream = await getLiveStream(username);
  if (!stream) return null;
  return <TwitchLiveCard stream={stream} name={name} lang={lang} />;
}

export async function SteamPlayingPresence({
  steamId,
  visible,
  lang,
}: {
  steamId: string | null;
  visible: boolean;
  lang: UiLang;
}) {
  if (!steamId || !visible) return null;
  const player = await getSteamPlayer(steamId);
  if (!player?.playing) return null;
  // The game's page here when the catalogue knows it; never a reason to fail.
  const gameId = await catalogGameIdForSteam(
    player.playing.name,
    player.playing.appId,
  );
  const [match] = gameId ? await getGamesByIds([gameId]).catch(() => []) : [];
  return (
    <SteamPlayingCard
      game={player.playing.name}
      appId={player.playing.appId}
      steamId={player.steamId}
      uloggd={
        match
          ? {
              slug: match.slug,
              name: match.name,
              coverUrl: match.coverUrl || null,
            }
          : null
      }
      lang={lang}
    />
  );
}
