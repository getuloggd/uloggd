import "server-only";
import {
  failed,
  logXboxStatus,
  readJson,
  xboxRequest,
  type XboxResult,
} from "./xbox-http";
import { playingTitle, type XboxPlayingTitle } from "./xbox-presence-title";
import type { XboxToken } from "./xbox-services";

/**
 * `userpresence.xboxlive.com/users/xuid(<xuid>)`, contract 3: what the player
 * has open right now, read with their own XSTS token, so Xbox answers for
 * them whatever their Xbox privacy settings show strangers. Whether uloggd
 * shows it is the profile's own switch (`xbox_playing_visible`).
 *
 * `expired` means Xbox no longer takes the token: the caller drops it and
 * gets a new one next time.
 */
export const XBOX_PRESENCE = "https://userpresence.xboxlive.com/users";

export async function readXboxPresence(
  xsts: XboxToken & { xuid: string },
): Promise<XboxResult<XboxPlayingTitle | null>> {
  const response = await xboxRequest(
    "xbox/presence",
    // No query: Xbox's default answer is the devices and their titles,
    // without rich presence, which is all this reads.
    `${XBOX_PRESENCE}/xuid(${xsts.xuid})`,
    {
      method: "GET",
      headers: {
        Authorization: `XBL3.0 x=${xsts.userHash};${xsts.token}`,
        Accept: "application/json",
        "Accept-Language": "en-US",
        "x-xbl-contract-version": "3",
      },
    },
  );
  if (!response) return failed("unavailable");
  if (response.status === 401 || response.status === 403) {
    logXboxStatus("xbox/presence", response.status);
    return failed("expired");
  }
  if (!response.ok) {
    logXboxStatus("xbox/presence", response.status);
    return failed(response.status >= 500 ? "unavailable" : "invalid");
  }
  return { ok: true, value: playingTitle(await readJson(response)) };
}
