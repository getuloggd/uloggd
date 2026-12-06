import { getLiveStream } from "@/integrations/twitch/twitch";
import { getSteamPlayer } from "@/integrations/steam/steam";
import { TwitchLiveCard } from "@/features/connections/components/twitch-live-card";
import { SteamPlayingCard } from "@/features/connections/components/steam-playing-card";
import { XboxPlayingCard } from "@/features/connections/components/xbox-playing-card";
import { getXboxPlaying } from "@/features/connections/server/xbox-presence";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * What somebody is doing on Twitch, Steam and Xbox right this minute.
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
  return (
    <SteamPlayingCard
      game={player.playing.name}
      appId={player.playing.appId}
      steamId={player.steamId}
      lang={lang}
    />
  );
}

/**
 * Asked only for a linked Gamertag whose owner left the switch on. The
 * profile's own account is the one whose Xbox grant is used, never the
 * visitor's (features/connections/server/xbox-presence.ts).
 */
export async function XboxPlayingPresence({
  profileId,
  gamertag,
  visible,
  lang,
}: {
  profileId: string;
  gamertag: string | null;
  visible: boolean;
  lang: UiLang;
}) {
  if (!gamertag || !visible) return null;
  const playing = await getXboxPlaying(profileId);
  if (!playing) return null;
  return (
    <XboxPlayingCard game={playing.name} gamertag={gamertag} lang={lang} />
  );
}
