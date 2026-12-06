import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  gameFriendShelf,
  gameFriendsFromRows,
  gameFriendVerdict,
  type GameFriend,
  type GameFriendRow,
} from "@/features/games/game-friends";
import {
  GameFriendsPanel,
  RAIL_FRIENDS,
  gameFriendShelfLabel,
} from "@/features/games/components/game-friends";

/**
 * "Quem você segue" on a game's page: the people the viewer follows who have
 * the game in a library or a review the viewer may read. What may be read is
 * the database's rule (tests/db/game-friends.test.mts); these hold the
 * shelf a row is named by, the score beside it, and the panel's drawing.
 */

const PAGE = "src/app/[lang]/(platform)/game/[slug]/page.tsx";
const READER = "src/features/games/server/game-friends.ts";
const html = (element: Parameters<typeof renderToStaticMarkup>[0]) =>
  renderToStaticMarkup(element).replace(/<!-- -->/g, "");

function row(overrides: Partial<GameFriendRow> = {}): GameFriendRow {
  return {
    profile_id: "p1",
    username: "ana",
    display_name: "Ana",
    avatar_url: null,
    verified: false,
    status: "BACKLOG",
    playing: false,
    backlog: false,
    wishlist: false,
    quick_rating: null,
    review_id: null,
    review_rating: null,
    review_rating_mode: null,
    review_recommended: null,
    total: 1,
    ...overrides,
  };
}

function friend(overrides: Partial<GameFriendRow> = {}): GameFriend {
  return gameFriendsFromRows([row(overrides)]).people[0];
}

test("a row is named by the shelf its owner's library page puts it on", () => {
  const shelf = (overrides: Partial<GameFriendRow>) =>
    gameFriendShelf(row(overrides));
  // Playing is the flag, and it comes first: a replay is still played.
  assert.equal(shelf({ playing: true, status: "COMPLETED" }), "PLAYING");
  assert.equal(shelf({ status: "COMPLETED" }), "COMPLETED");
  assert.equal(shelf({ status: "ON_HOLD", backlog: true }), "ON_HOLD");
  assert.equal(shelf({ status: "DROPPED" }), "DROPPED");
  // Wishlist is the flag or the status that came before it.
  assert.equal(shelf({ wishlist: true }), "WISHLIST");
  assert.equal(shelf({ status: "WISHLIST" }), "WISHLIST");
  assert.equal(shelf({ backlog: true }), "BACKLOG");
  // A status whose flag was switched off is no shelf: only in the library.
  assert.equal(shelf({ status: "PLAYING" }), null);
  assert.equal(shelf({ status: "BACKLOG" }), null);
  // No readable library row at all.
  assert.equal(
    shelf({ status: null, playing: null, backlog: null, wishlist: null }),
    null,
  );
});

test("rows become people, with the total the reader counted", () => {
  const friends = gameFriendsFromRows([
    row({ total: 7, quick_rating: 80, verified: true }),
    row({
      profile_id: "p2",
      username: "bia",
      display_name: null,
      status: null,
      playing: null,
      backlog: null,
      wishlist: null,
      review_id: "abcdefghjk",
      review_rating: 90,
      review_rating_mode: "score_10",
      review_recommended: null,
      total: 7,
    }),
  ]);
  assert.equal(friends.total, 7);
  assert.deepEqual(friends.people[0], {
    profileId: "p1",
    username: "ana",
    displayName: "Ana",
    avatarUrl: null,
    verified: true,
    inLibrary: true,
    shelf: null,
    quickRating: 80,
    review: null,
  });
  assert.equal(friends.people[1].inLibrary, false);
  assert.deepEqual(friends.people[1].review, {
    publicId: "abcdefghjk",
    rating: 90,
    ratingMode: "score_10",
    recommended: null,
  });
  assert.deepEqual(gameFriendsFromRows([]), { people: [], total: 0 });
});

test("the score is the review's verdict, else the library's stars", () => {
  assert.equal(
    gameFriendVerdict(
      friend({
        quick_rating: 40,
        review_id: "abcdefghjk",
        review_rating: 85,
        review_rating_mode: "score_100",
      }),
      "pt-BR",
    ),
    "85/100",
  );
  assert.equal(
    gameFriendVerdict(
      friend({
        review_id: "abcdefghjk",
        review_rating_mode: "recommend",
        review_recommended: true,
      }),
      "en",
    ),
    "Recommends",
  );
  // A review without a score falls back to the stars on the library row.
  assert.equal(
    gameFriendVerdict(
      friend({
        quick_rating: 90,
        review_id: "abcdefghjk",
        review_rating_mode: "stars_5",
      }),
      "pt-BR",
    ),
    "4,5/5",
  );
  assert.equal(gameFriendVerdict(friend({ quick_rating: 70 }), "en"), "3.5/5");
  assert.equal(gameFriendVerdict(friend(), "en"), null);
});

test("the line under a name says the shelf in each language", () => {
  assert.equal(
    gameFriendShelfLabel(friend({ status: "COMPLETED" }), "pt-BR"),
    "Jogado",
  );
  assert.equal(gameFriendShelfLabel(friend(), "en"), "In their library");
  assert.equal(gameFriendShelfLabel(friend(), "es"), "En su biblioteca");
  assert.equal(
    gameFriendShelfLabel(
      friend({
        status: null,
        playing: null,
        backlog: null,
        wishlist: null,
        review_id: "abcdefghjk",
      }),
      "pt-BR",
    ),
    "Avaliou",
  );
});

test("nobody draws no panel", () => {
  assert.equal(
    html(
      createElement(GameFriendsPanel, {
        friends: { people: [], total: 0 },
        gameName: "E2E Game 04",
        lang: "pt-BR",
      }),
    ),
    "",
  );
});

test("the rail lists five, links each profile and review, and offers the rest", () => {
  const rows = Array.from({ length: 7 }, (_, index) =>
    row({
      profile_id: `p${index}`,
      username: `pessoa${index}`,
      display_name: `Pessoa ${index}`,
      status: index === 0 ? "COMPLETED" : "BACKLOG",
      playing: index === 1,
      review_id: index === 0 ? "abcdefghjk" : null,
      review_rating: index === 0 ? 80 : null,
      review_rating_mode: index === 0 ? "stars_5" : null,
      total: 7,
    }),
  );
  const markup = html(
    createElement(GameFriendsPanel, {
      friends: gameFriendsFromRows(rows),
      gameName: "E2E Game 04",
      lang: "pt-BR",
    }),
  );
  assert.match(markup, /Quem você segue/);
  assert.equal(
    (markup.match(/data-game-friend="/g) ?? []).length,
    RAIL_FRIENDS,
  );
  assert.match(markup, /href="\/pt-BR\/u\/pessoa0"/);
  assert.match(markup, /href="\/pt-BR\/review\/abcdefghjk"/);
  assert.match(markup, />4\/5</);
  assert.match(markup, /Jogado/);
  assert.match(markup, /Jogando/);
  assert.doesNotMatch(markup, /pessoa5/);
  assert.match(markup, /Ver todas as 7 pessoas/);

  const few = html(
    createElement(GameFriendsPanel, {
      friends: gameFriendsFromRows(
        rows.slice(0, 3).map((r) => ({ ...r, total: 3 })),
      ),
      gameName: "E2E Game 04",
      lang: "en",
    }),
  );
  assert.match(few, /People you follow/);
  assert.doesNotMatch(few, /See all/);
});

test("the page reads it only for a signed-in viewer, as the viewer", async () => {
  const page = await readFile(PAGE, "utf8");
  assert.match(
    page,
    /user\s*\?\s*settleDatabase\(getGameFriends\(user, game\.id\)\)\s*:\s*Promise\.resolve\(/,
  );
  const rail = page.slice(
    page.indexOf('<aside className="game-context-rail">'),
  );
  assert.match(
    rail,
    /^<aside className="game-context-rail">\s*<GameFriendsPanel/,
  );

  // Whose follows is the transaction's identity, never a parameter, and the
  // read runs in the viewer's own transaction, where RLS decides.
  const reader = await readFile(READER, "utf8");
  assert.match(
    reader,
    /f\.follower_id = \(select private\.current_profile_id\(\)\)/,
  );
  assert.match(reader, /hidden_suspended_profiles\(\)/);
  assert.match(reader, /asOwner\(\s*viewer\.id,/);
  assert.doesNotMatch(reader, /backendOwnedDatabase|uloggd_backend/);
});
