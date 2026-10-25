import assert from "node:assert/strict";
import test from "node:test";
import {
  canReply,
  replyState,
  type ReplyRule,
} from "@/features/comments/comment-permission";
import { COMMENT_LEVELS } from "@/features/comments/comments";

/**
 * Who may answer a comment on its own page: the rule the item pages each
 * wrote for themselves (two settings on a post, the author's and its own,
 * the owner always let through; one on a wall, closed to its owner too),
 * plus the last level the database takes a reply at.
 */

const OWNER = "owner";
const READER = "reader";

/** A post anybody may comment on, read by somebody who is not its author. */
function post(extra: Partial<ReplyRule> = {}): ReplyRule {
  return {
    viewerId: READER,
    ownerId: OWNER,
    authorScope: "EVERYONE",
    itemScope: "EVERYONE",
    follows: false,
    kind: "content",
    ...extra,
  };
}

/** A wall anybody may write on, read by somebody who is not its owner. */
function wall(extra: Partial<ReplyRule> = {}): ReplyRule {
  return post({ itemScope: null, kind: "profile", ...extra });
}

test("a visitor is asked to sign in, whatever the settings", () => {
  assert.equal(replyState(post({ viewerId: null })), "signed-out");
  assert.equal(
    replyState(post({ viewerId: null, authorScope: "NOBODY" })),
    "signed-out",
  );
  assert.equal(canReply(wall({ viewerId: null })), false);
});

test("a post open to everyone takes anybody's reply", () => {
  assert.equal(replyState(post()), "open");
  assert.equal(canReply(post()), true);
});

test("both of a post's settings apply, the stricter speaking first", () => {
  assert.equal(replyState(post({ authorScope: "NOBODY" })), "nobody");
  assert.equal(replyState(post({ itemScope: "NOBODY" })), "nobody");
  assert.equal(
    replyState(post({ authorScope: "FOLLOWERS", itemScope: "NOBODY" })),
    "nobody",
  );
  assert.equal(replyState(post({ authorScope: "FOLLOWERS" })), "followers");
  assert.equal(replyState(post({ itemScope: "FOLLOWERS" })), "followers");
  assert.equal(
    replyState(post({ itemScope: "FOLLOWERS", follows: true })),
    "open",
  );
  assert.equal(
    replyState(
      post({ authorScope: "FOLLOWERS", itemScope: "FOLLOWERS", follows: true }),
    ),
    "open",
  );
});

test("a post's author may always comment on it", () => {
  for (const scope of ["NOBODY", "FOLLOWERS"] as const) {
    assert.equal(
      replyState(post({ viewerId: OWNER, authorScope: scope })),
      "open",
    );
    assert.equal(
      replyState(post({ viewerId: OWNER, itemScope: scope })),
      "open",
    );
  }
});

test("an award has no setting of its own: its author's decides", () => {
  assert.equal(replyState(post({ itemScope: null })), "open");
  assert.equal(
    replyState(post({ itemScope: null, authorScope: "FOLLOWERS" })),
    "followers",
  );
  assert.equal(
    replyState(post({ itemScope: null, authorScope: "NOBODY" })),
    "nobody",
  );
});

test("a wall answers to its owner's setting, and nobody closes it to the owner too", () => {
  assert.equal(replyState(wall()), "open");
  assert.equal(replyState(wall({ authorScope: "FOLLOWERS" })), "followers");
  assert.equal(
    replyState(wall({ authorScope: "FOLLOWERS", follows: true })),
    "open",
  );
  assert.equal(
    replyState(wall({ authorScope: "FOLLOWERS", viewerId: OWNER })),
    "open",
  );
  assert.equal(replyState(wall({ authorScope: "NOBODY" })), "nobody");
  // As the wall's own composer: the owner who closed it is not offered one.
  assert.equal(
    replyState(wall({ authorScope: "NOBODY", viewerId: OWNER })),
    "nobody",
  );
  // A wall has no post setting; one sent along is not read.
  assert.equal(replyState(wall({ itemScope: "NOBODY" })), "open");
});

test("the last level the database takes a reply at closes the box", () => {
  for (const kind of ["content", "profile"] as const) {
    const last = COMMENT_LEVELS[kind] - 1;
    assert.equal(replyState(post({ kind, depth: 0 })), "open", kind);
    assert.equal(replyState(post({ kind, depth: last - 1 })), "open", kind);
    assert.equal(replyState(post({ kind, depth: last })), "depth", kind);
    assert.equal(canReply(post({ kind, depth: last + 3 })), false, kind);
  }
  // Without a depth only the settings are read, for a thread that checks
  // each comment's level itself.
  assert.equal(replyState(post({ depth: undefined })), "open");
  // A closed setting is the reason given, not the level.
  assert.equal(
    replyState(post({ authorScope: "NOBODY", depth: 99 })),
    "nobody",
  );
  assert.equal(replyState(post({ viewerId: null, depth: 99 })), "signed-out");
});

test("a setting the reader cannot name is read as the default, everyone", () => {
  assert.equal(replyState(post({ authorScope: null })), "open");
  assert.equal(replyState(post({ authorScope: "SOMETHING" })), "open");
  assert.equal(replyState(post({ itemScope: undefined })), "open");
});
