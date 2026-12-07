import {
  jsonBody,
  optionalBool,
  optionalOneOf,
  optionalText,
} from "@/server/api/body";
import { COMMENT_SCOPES, VISIBILITIES } from "@/server/api/enums";
import { ApiFailure, apiRoute } from "@/server/api/route";
import { shopRefusal } from "@/features/shop/server/shop-read";
import { isFrame } from "@/features/shop/shop-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const COLUMNS = `id, username, display_name, bio, pronouns, avatar_url, banner_url,
  thought, locale, verified, is_private, profile_visibility,
  library_visibility, content_comment_scope, profile_comment_scope,
  custom_cover_scope, steam_playing_visible, twitch_live_visible, drawer,
  username_changed_at,youtube_username,instagram_username,twitter_username,
  twitch_username,steam_id,steam_username,xbox_gamertag,xbox_playing_visible,
  mission_streak_visible, avatar_frame, created_at, updated_at`;

/**
 * The frame to wear: a frame slug the account owns, or null for none.
 * Absent, nothing changes; `set_avatar_frame` decides whether it is owned.
 */
function avatarFrame(body: Record<string, unknown>) {
  if (!Object.hasOwn(body, "avatar_frame")) return undefined;
  const value = body.avatar_frame;
  if (value === null) return null;
  if (typeof value === "string" && isFrame(value)) return value;
  throw new ApiFailure(
    "invalid_request",
    "avatar_frame must be a frame slug or null.",
  );
}

/** Who may see a profile at all. Narrower than Visibility: never PRIVATE. */
const AUDIENCES = ["EVERYONE", "FOLLOWERS"] as const;

/** A chosen cover is either the owner's alone or everybody's. */
const COVER_SCOPES = ["OWN", "EVERYONE"] as const;

/**
 * The settings that are a column apiece with a function apiece.
 *
 * update_profile_settings takes the display fields as one set; each of these
 * has its own definer function instead, because each carries a rule of its
 * own: opening a private account approves everything that was waiting, and
 * changing an account's type clears the fields the other type does not have.
 * Reaching them through one PATCH is the caller's convenience, not a merge.
 */
type Switch = {
  field: string;
  call: string;
  argument: string;
  read: (body: Record<string, unknown>) => unknown;
};

export const GET = apiRoute({
  scope: "profile.read",
  bucket: "read",
  handle: async ({ identity, db }) => {
    const profile = await db(async (client) => {
      const { rows } = await client.query(
        `select ${COLUMNS} from public.profiles where id = $1`,
        [identity.profileId],
      );
      return rows[0] ?? null;
    });
    if (!profile)
      throw new ApiFailure("not_found", "This key's owner no longer exists.");
    return { data: profile };
  },
});

/**
 * Each display field and the longest it may be. Never longer than what
 * update_profile_settings accepts: a value between the two used to pass here
 * and come back from the database as a bare "not allowed", which the form
 * could only report as "try again". The settings form reads the same numbers
 * (PROFILE_TEXT_LIMITS), and tests/unit/features/settings/profile-limits
 * holds the three together.
 */
const WRITABLE = [
  ["display_name", 60],
  ["bio", 500],
  ["pronouns", 30],
  ["thought", 100],
  ["youtube_username", 60],
  ["instagram_username", 30],
  ["twitter_username", 15],
] as const;

/**
 * A display field as the database measures it, so the limit above refuses
 * exactly what the database would and nothing it would take: text without
 * the spaces around it, a handle without its leading "@", counted in
 * characters (char_length) rather than UTF-16 units, where an emoji is two.
 */
function writableText(
  body: Record<string, unknown>,
  field: string,
  max: number,
) {
  const value = optionalText(body, field, 10_000);
  if (value === null) return null;
  const measured = field.endsWith("_username")
    ? value.replace(/^@+/, "")
    : value.trim();
  if ([...measured].length > max)
    throw new ApiFailure(
      "invalid_request",
      `${field} must be text of at most ${max} characters.`,
    );
  return value;
}

const SWITCHES: Switch[] = [
  {
    field: "is_private",
    call: "set_profile_privacy",
    argument: "private",
    read: (body) => optionalBool(body, "is_private"),
  },
  {
    field: "profile_visibility",
    call: "set_privacy_scopes",
    argument: "visibility",
    read: (body) => optionalOneOf(body, "profile_visibility", AUDIENCES),
  },
  {
    field: "content_comment_scope",
    call: "set_privacy_scopes",
    argument: "comment_scope",
    read: (body) =>
      optionalOneOf(body, "content_comment_scope", COMMENT_SCOPES),
  },
  {
    field: "profile_comment_scope",
    call: "set_profile_comment_scope",
    argument: "new_scope",
    read: (body) =>
      optionalOneOf(body, "profile_comment_scope", COMMENT_SCOPES),
  },
  {
    field: "custom_cover_scope",
    call: "set_custom_cover_scope",
    argument: "new_scope",
    read: (body) => optionalOneOf(body, "custom_cover_scope", COVER_SCOPES),
  },
  {
    field: "steam_playing_visible",
    call: "set_steam_playing_visible",
    argument: "visible",
    read: (body) => optionalBool(body, "steam_playing_visible"),
  },
  {
    field: "xbox_playing_visible",
    call: "set_xbox_playing_visible",
    argument: "visible",
    read: (body) => optionalBool(body, "xbox_playing_visible"),
  },
  {
    field: "twitch_live_visible",
    call: "set_twitch_live_visible",
    argument: "visible",
    read: (body) => optionalBool(body, "twitch_live_visible"),
  },
  {
    field: "mission_streak_visible",
    call: "set_mission_streak_visible",
    argument: "visible",
    read: (body) => optionalBool(body, "mission_streak_visible"),
  },
  {
    field: "drawer",
    call: "update_profile_drawer",
    argument: "new_drawer",
    read: (body) => optionalText(body, "drawer", 10_000),
  },
];

export const PATCH = apiRoute({
  scope: "profile.write",
  bucket: "write",
  // A frame the account does not own comes back as frame_not_owned.
  refusal: shopRefusal,
  handle: async ({ request, identity, db }) => {
    const body = await jsonBody(request);
    const changes = WRITABLE.map(
      ([field, max]) => [field, writableText(body, field, max)] as const,
    ).filter(([, value]) => value !== null);
    // Not update_profile_settings' arguments: each is a column of its own with
    // a function of its own, so they are applied beside it.
    const libraryVisibility = optionalOneOf(
      body,
      "library_visibility",
      VISIBILITIES,
    );
    const switches = SWITCHES.map(
      (one) => [one, one.read(body)] as const,
    ).filter(([, value]) => value !== null);
    const frame = avatarFrame(body);

    if (
      changes.length === 0 &&
      libraryVisibility === null &&
      switches.length === 0 &&
      frame === undefined
    )
      throw new ApiFailure(
        "invalid_request",
        `Send at least one of ${WRITABLE.map(([field]) => field).join(", ")}, library_visibility or avatar_frame.`,
      );

    const asked = new Map(changes);

    const profile = await db(async (client) => {
      const { rows: current } = await client.query(
        `select display_name, bio, pronouns, thought, youtube_username,
                instagram_username, twitter_username
           from public.profiles where id = $1`,
        [identity.profileId],
      );
      if (!current[0]) return null;

      if (libraryVisibility !== null)
        await client.query(
          "select public.set_library_visibility(next_visibility => $1)",
          [libraryVisibility],
        );

      for (const [one, value] of switches)
        await client.query(`select public.${one.call}(${one.argument} => $1)`, [
          value,
        ]);

      if (frame !== undefined)
        await client.query("select public.set_avatar_frame(frame => $1)", [
          frame,
        ]);

      // The function takes the whole set, so anything the request left out has
      // to be sent back as it stands or it would be cleared.
      const next = WRITABLE.map(([field]) =>
        asked.has(field) ? asked.get(field) : current[0][field],
      );

      if (changes.length)
        await client.query(
          `select public.update_profile_settings(
             new_display_name => $1, new_bio => $2, new_pronouns => $3,
             new_thought => $4, new_youtube_username => $5,
             new_instagram_username => $6, new_twitter_username => $7)`,
          next,
        );

      const { rows } = await client.query(
        `select ${COLUMNS} from public.profiles where id = $1`,
        [identity.profileId],
      );
      return rows[0] ?? null;
    });

    if (!profile)
      throw new ApiFailure("not_found", "This key's owner no longer exists.");
    return { data: profile };
  },
});
