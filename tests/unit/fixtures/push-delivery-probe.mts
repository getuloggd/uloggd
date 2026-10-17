import { mock } from "node:test";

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
 * is the one a phone would open. Its database answers every lookup with the
 * moderator's username, which only a person's kind (a follow) asks for,
 * except the recipient's own row (see RECIPIENT).
 */

const MODERATOR = {
  username: "mod_ana",
  display_name: "Ana (moderação)",
  avatar_url:
    "avatars/00000000-0000-4000-8000-0000000000aa/00000000-0000-4000-8000-0000000000bb.webp",
};

const GAME = "66666666-6666-4666-8666-666666666666";
let kind = "";
let id = "";
const sent: { kind: string; id: string; payload: unknown; topic?: string }[] =
  [];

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
                      target_id: kind.startsWith("arcade_") ? GAME : null,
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
let askedForRecipient = false;
// The query builder as push-target uses it: select, from, where, limit.
const lookups = {
  select: () => lookups,
  from: () => lookups,
  where: (condition: unknown) => {
    askedForRecipient = binds(condition, RECIPIENT.id);
    return lookups;
  },
  limit: async () => [
    {
      username: askedForRecipient ? RECIPIENT.username : MODERATOR.username,
    },
  ],
};
mock.module("@/server/db/owned-database", {
  namedExports: {
    ownedDatabase: async (
      _identity: unknown,
      work: (database: unknown) => Promise<unknown>,
    ) => work(lookups),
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
]) {
  kind = next;
  id = `11111111-1111-4111-8111-${String(++rows).padStart(12, "0")}`;
  statuses[next] = await dispatchClaimedPush(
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
  }),
);
