import { mock } from "node:test";
import { getTableName, type Table } from "drizzle-orm";

/**
 * Runs `dispatchClaimedPush` for a few notification kinds, with the database
 * row, the target lookup and the push service replaced, and prints the
 * payload each would have sent. Run in a child process by
 * `tests/unit/features/notifications/push-delivery.test.mts`: module mocks
 * must be in place before the module is imported, and its `server-only`
 * marker needs the react-server condition.
 *
 * The actor in every row is a moderator with a name and an avatar, which is
 * what a moderation row carries today: system kinds must show neither. Each
 * row has its own id, and Arcade rows name a game, as arcade_notify writes
 * them; a second notice about the same game shows what replaces what.
 *
 * Where a push lands is the real `resolvePushTarget`, so the payload's `url`
 * is the one a phone would open. Its database answers every profile lookup
 * with the moderator's username, which only a person's kind (a follow) asks
 * for, except the recipient's own row (see RECIPIENT). The gallery's kinds
 * are about one clip (see CLIP), which the recipient's own reads no longer
 * see once moderation removed it, as row level security hides a removed row
 * from everyone but staff. The six kinds about a comment name a comment
 * under that clip, under a review or on a wall (see COMMENTS), and once one
 * the recipient can no longer see (HIDDEN). Every table each notice reads is
 * recorded by its id (`reads`).
 */

const MODERATOR = {
  username: "mod_ana",
  display_name: "Ana (moderação)",
  avatar_url:
    "avatars/00000000-0000-4000-8000-0000000000aa/00000000-0000-4000-8000-0000000000bb.webp",
};

const GAME = "66666666-6666-4666-8666-666666666666";
/** The recipient's clip that the gallery's notices are about. */
const CLIP = {
  id: "77777777-7777-4777-8777-777777777777",
  public_id: "ClipPush01",
};
/** The review a post's comment is under. */
const REVIEW = { id: "99999999-9999-4999-8999-999999999999" };
/**
 * The comments the comment notices are about: one under the clip, one under
 * the review and one on a wall.
 */
const COMMENTS = {
  clip: {
    id: "88888888-8888-4888-8888-888888888888",
    public_id: "CommentPush1",
  },
  post: {
    id: "88888888-8888-4888-8888-000000000001",
    public_id: "PostPush01",
  },
  wall: {
    id: "88888888-8888-4888-8888-000000000002",
    public_id: "WallPush01",
  },
};
/** A comment the recipient can no longer see: every read of it finds nothing. */
const HIDDEN = "88888888-8888-4888-8888-000000000003";
const TARGETS: Record<string, string> = {
  screenshot_like: CLIP.id,
  moderation_screenshot_removed: CLIP.id,
  screenshot_comment: COMMENTS.clip.id,
  screenshot_comment_like: COMMENTS.clip.id,
  post_comment: COMMENTS.post.id,
  post_comment_like: COMMENTS.post.id,
  profile_comment: COMMENTS.wall.id,
  profile_comment_like: COMMENTS.wall.id,
};
let kind = "";
let id = "";
/** The target of this one notice, when it is not its kind's (TARGETS). */
let target: string | undefined;
const sent: { kind: string; id: string; payload: unknown; topic?: string }[] =
  [];
const reads: Record<string, string[]> = {};

mock.module("@/server/db/pool", {
  namedExports: {
    apiPool: () => ({
      query: async (sql: string) =>
        sql.includes("push_delivery_payload")
          ? {
              rows: [
                {
                  delivery: {
                    notification: {
                      id,
                      recipient_id: RECIPIENT.id,
                      actor_id: "33333333-3333-4333-8333-333333333333",
                      kind,
                      target_id: kind.startsWith("arcade_")
                        ? GAME
                        : (target ?? TARGETS[kind] ?? null),
                      target_title: null,
                    },
                    recipient: { locale: "en" },
                    actor: MODERATOR,
                    subscriptions: [
                      {
                        id: "44444444-4444-4444-8444-444444444444",
                        endpoint: "https://push.example/x",
                        p256dh: "k",
                        auth: "a",
                      },
                    ],
                  },
                },
              ],
            }
          : { rows: [] },
    }),
  },
});
/**
 * The recipient, whose own row is the one lookup not answered with the
 * moderator: every push names its recipient under its sentence, and a system
 * notice must still never name the moderator.
 */
const RECIPIENT = {
  id: "22222222-2222-4222-8222-222222222222",
  username: "rui_recebe",
};
/** Whether a Drizzle condition binds `value` (an `eq(column, value)`). */
function binds(condition: unknown, value: string): boolean {
  const chunks = (condition as { queryChunks?: unknown[] } | null)?.queryChunks;
  return (chunks ?? []).some(
    (chunk) =>
      (chunk as { value?: unknown } | null)?.value === value ||
      binds(chunk, value),
  );
}
/**
 * The query builder as push-target uses it (select, from, where, limit), as
 * the recipient (`owned`) or under the backend's owner-bound policy, which
 * still sees the recipient's removed clip. `backendReads` counts the reads
 * made there, which only a removal's kind may make.
 */
let backendReads = 0;
function lookups(role: "owned" | "backend") {
  let table = "";
  let condition: unknown = null;
  const builder = {
    select: () => builder,
    from: (from: Table) => {
      table = getTableName(from);
      (reads[id] ??= []).push(table);
      if (role === "backend") backendReads += 1;
      return builder;
    },
    where: (where: unknown) => {
      condition = where;
      return builder;
    },
    limit: async () => {
      const askedForRecipient = binds(condition, RECIPIENT.id);
      if (binds(condition, HIDDEN)) return [];
      if (table === "screenshots")
        return role === "owned" && kind === "moderation_screenshot_removed"
          ? []
          : [{ publicId: CLIP.public_id, mediaKind: "video", igdbId: null }];
      if (table === "content_comments")
        return binds(condition, COMMENTS.post.id)
          ? [
              {
                publicId: COMMENTS.post.public_id,
                contentType: "review",
                contentId: REVIEW.id,
              },
            ]
          : [
              {
                publicId: COMMENTS.clip.public_id,
                contentType: "screenshot",
                contentId: CLIP.id,
              },
            ];
      if (table === "profile_comments")
        return [{ publicId: COMMENTS.wall.public_id, profileId: RECIPIENT.id }];
      return [
        {
          username: askedForRecipient ? RECIPIENT.username : MODERATOR.username,
        },
      ];
    },
  };
  return builder;
}
mock.module("@/server/db/owned-database", {
  namedExports: {
    ownedDatabase: async (
      _identity: unknown,
      work: (database: unknown) => Promise<unknown>,
    ) => work(lookups("owned")),
    backendOwnedDatabase: async (
      identity: { id: string },
      work: (database: unknown) => Promise<unknown>,
    ) => {
      // Only ever the recipient's own identity.
      if (identity.id !== RECIPIENT.id) throw new Error("not the recipient");
      return work(lookups("backend"));
    },
  },
});
mock.module("@/integrations/igdb/igdb", {
  namedExports: { getGamesByIds: async () => [] },
});
mock.module("@/integrations/web-push/delivery", {
  namedExports: {
    deliverPush: async (_devices: unknown, payload: string, topic?: string) => {
      sent.push({ kind, id, payload: JSON.parse(payload), topic });
      return { expired: [], failed: 0 };
    },
  },
});

const { dispatchClaimedPush } =
  await import("../../../src/features/notifications/server/push-delivery.ts");
const { getMediaUrl } =
  await import("../../../src/features/media/media-url.ts");

const statuses: Record<string, number> = {};
let rows = 0;
for (const next of [
  "follow",
  "moderation_warning",
  "moderation_review_removed",
  "moderation_suspended",
  "arcade_release_decided",
  "arcade_listing_decided",
  "arcade_app_suspended",
  "arcade_app_restored",
  "arcade_app_hidden",
  // A newer notice of a kind already sent, about the same game.
  "arcade_app_suspended",
  // The gallery's, about a clip.
  "screenshot_like",
  "screenshot_comment",
  "moderation_screenshot_removed",
  // About a comment: under the clip, under the review, on a wall.
  "screenshot_comment_like",
  "post_comment",
  "post_comment_like",
  "profile_comment",
  "profile_comment_like",
  // A second like, on a comment the recipient can no longer see.
  ["post_comment_like", HIDDEN] as const,
]) {
  [kind, target] = typeof next === "string" ? [next, undefined] : next;
  id = `11111111-1111-4111-8111-${String(++rows).padStart(12, "0")}`;
  statuses[kind] = await dispatchClaimedPush(
    "11111111-1111-4111-8111-111111111111",
    "55555555-5555-4555-8555-555555555555",
  );
}

console.log(
  JSON.stringify({
    statuses,
    sent,
    avatar: getMediaUrl(MODERATOR.avatar_url),
    moderator: MODERATOR,
    recipient: RECIPIENT.username,
    game: GAME,
    clip: CLIP.public_id,
    comments: {
      clip: COMMENTS.clip.public_id,
      post: COMMENTS.post.public_id,
      wall: COMMENTS.wall.public_id,
    },
    reads,
    backendReads,
  }),
);
