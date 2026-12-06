import { z } from "zod";

/**
 * Which game an Xbox presence record says the player is in, if any.
 *
 * Split out from the request so it can be tested without a network. The
 * record lists every device the player is signed in on and every title open
 * on each; the dashboard counts as a title (Home), and so do apps in the
 * background. A game is a title that is active and on screen, not one of the
 * shells. The casing of the fields' values differs between Xbox's samples and
 * its answers, so they are compared without it.
 */

const Title = z
  .object({
    id: z.coerce.string(),
    name: z.string().optional(),
    state: z.string().optional(),
    placement: z.string().optional(),
  })
  .passthrough();
const Presence = z
  .object({
    state: z.string().optional(),
    devices: z
      .array(z.object({ titles: z.array(Title).optional() }).passthrough())
      .optional(),
  })
  .passthrough();

/** Home (the dashboard) and the Xbox app itself: open, but nobody is playing them. */
const SHELL_TITLE_IDS = new Set(["750323071", "1328271229"]);
const SHELL_NAMES = new Set(["home", "xbox app", "xbox"]);
const ON_SCREEN = new Set(["full", "fill", "snapped"]);

export type XboxPlayingTitle = { titleId: string; name: string };

export function playingTitle(answer: unknown): XboxPlayingTitle | null {
  const presence = Presence.safeParse(answer);
  if (!presence.success) return null;
  if (presence.data.state?.toLowerCase() !== "online") return null;

  const titles = (presence.data.devices ?? []).flatMap(
    (device) => device.titles ?? [],
  );
  const games = titles.filter((title) => {
    const name = title.name?.trim();
    return (
      Boolean(name) &&
      name!.length <= 200 &&
      !/[\u0000-\u001f\u007f]/.test(name!) &&
      title.state?.toLowerCase() === "active" &&
      ON_SCREEN.has(title.placement?.toLowerCase() ?? "") &&
      !SHELL_TITLE_IDS.has(title.id) &&
      !SHELL_NAMES.has(name!.toLowerCase())
    );
  });
  // A game filling the screen beats one snapped beside another.
  const game =
    games.find((title) => title.placement?.toLowerCase() !== "snapped") ??
    games[0];
  return game ? { titleId: game.id, name: game.name!.trim() } : null;
}
