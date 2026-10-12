import "server-only";
import { CUSTOM_COVER_URL } from "@/features/games/game-cover";
import { optionalText } from "@/server/api/body";
import { ApiFailure } from "@/server/api/route";

/**
 * `cover_url` as the library routes take it: absent or null for no change,
 * otherwise a cover address as the app builds one (`CUSTOM_COVER_URL`).
 *
 * A chosen cover ends up inside markup and inline styles on pages other
 * people read, so it is held to the exact shape rather than to its host: a
 * control character, a quote or a different path is refused here with a
 * reason, before the database refuses it again as a bare 22023 with the same
 * message. Spaces around it are dropped first, as the database's `trim`
 * drops them; any other blank is a character the address may not hold.
 */
export function optionalCoverUrl(body: Record<string, unknown>) {
  const sent = optionalText(body, "cover_url", 2048);
  if (sent === null) return null;
  const cover = sent.replace(/^ +| +$/g, "");
  if (CUSTOM_COVER_URL.test(cover)) return cover;
  throw new ApiFailure(
    "invalid_request",
    "cover_url must be an IGDB image address, such as https://images.igdb.com/igdb/image/upload/t_cover_big/<image id>.jpg",
    { reason: "invalid_cover_url" },
  );
}
