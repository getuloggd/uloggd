import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { hasDatabase, makeProfile, withRollback, type Tx } from "./harness.mts";

/**
 * A review sets the game's rating only when it means to.
 *
 * `user_games.quick_rating` is the game's own rating, the stars on its card.
 * Every review used to overwrite it: a text-only review or a "recommend" one
 * erased it, and editing an older review of a game rolled it back to that
 * review's score. Now only the newest review, carrying a rating, writes it,
 * and an edit only when its rating actually changed.
 *
 * Deleting or removing a review used to clear the rating whatever the review
 * was. Since 0117 it touches the rating only when that review was its source
 * (the newest rated review, and the card still shows its score), and then
 * hands it back to the newest rated review left, or to none.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";
const GAME = 7701;

async function rating(tx: Tx, profile: string) {
  const [row] = await tx.query<{ quick_rating: number | null }>(
    `select quick_rating from public.user_games where profile_id = $1 and igdb_id = $2`,
    [profile, GAME],
  );
  return row?.quick_rating ?? null;
}

async function write(
  tx: Tx,
  fields: {
    rating?: number | null;
    content?: string;
    mode?: string;
    recommended?: boolean;
  },
) {
  const [row] = await tx.query<{ id: string }>(
    `select id from public.create_review(
       game_id => $1, game_slug => 'rating-game', review_rating => $2,
       review_content => $3, review_rating_mode => $4, review_recommended => $5)`,
    [
      GAME,
      fields.rating ?? null,
      fields.content ?? null,
      fields.mode ?? "stars_5",
      fields.recommended ?? null,
    ],
  );
  return row.id;
}

async function edit(
  tx: Tx,
  id: string,
  fields: { rating?: number | null; content?: string; mode?: string },
) {
  await tx.query(
    `select public.update_review(review_id => $1, review_rating => $2,
       review_content => $3, review_rating_mode => $4)`,
    [
      id,
      fields.rating ?? null,
      fields.content ?? null,
      fields.mode ?? "stars_5",
    ],
  );
}

test(
  "a review without a rating leaves the game's rating alone",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "ratingkeeper" });
      await tx.become("authenticated", me);
      await tx.query(`select public.set_game_rating($1, 'rating-game', 80)`, [
        GAME,
      ]);

      await write(tx, { content: "Only words." });
      assert.equal(
        await rating(tx, me),
        80,
        "a text-only review erased the rating",
      );
      await write(tx, {
        mode: "recommend",
        recommended: true,
        content: "Yes.",
      });
      assert.equal(
        await rating(tx, me),
        80,
        "a recommendation erased the rating",
      );

      // A rated review does rate the game, in the card's steps.
      await write(tx, { rating: 87, mode: "score_100", content: "Great." });
      assert.equal(await rating(tx, me), 90);
    });
  },
);

test(
  "editing an older review does not roll the rating back",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "ratingeditor" });
      await tx.become("authenticated", me);
      const older = await write(tx, { rating: 40, content: "First time." });
      // Created in the same transaction, so the order has to be made explicit.
      await tx.query("reset role");
      await tx.query(
        `update public.reviews set created_at = now() - interval '1 year' where id = $1`,
        [older],
      );
      await tx.become("authenticated", me);
      const newer = await write(tx, { rating: 80, content: "Second time." });
      assert.equal(await rating(tx, me), 80);

      await edit(tx, older, { rating: 20, content: "First time, worse." });
      assert.equal(
        await rating(tx, me),
        80,
        "editing the older review rolled the rating back",
      );
      await edit(tx, older, { content: "First time, no score now." });
      assert.equal(
        await rating(tx, me),
        80,
        "clearing an older review's score erased the rating",
      );

      // The newest review re-saved with the same score after the stars moved.
      await tx.query(`select public.set_game_rating($1, 'rating-game', 100)`, [
        GAME,
      ]);
      await edit(tx, newer, {
        rating: 80,
        content: "Second time, typo fixed.",
      });
      assert.equal(
        await rating(tx, me),
        100,
        "an edit that kept its score overwrote the stars",
      );

      // A changed score on the newest review is a new rating.
      await edit(tx, newer, { rating: 60, content: "Second time, cooler." });
      assert.equal(await rating(tx, me), 60);
      // Clearing the newest review's score leaves the game's rating as it is.
      await edit(tx, newer, { content: "Second time, no score." });
      assert.equal(await rating(tx, me), 60);
    });
  },
);

/** Moves a review back in time; reviews written in one transaction tie. */
async function age(tx: Tx, id: string, me: string, interval: string) {
  await tx.query("reset role");
  await tx.query(
    `update public.reviews set created_at = now() - $2::interval where id = $1`,
    [id, interval],
  );
  await tx.become("authenticated", me);
}

async function remove(tx: Tx, id: string) {
  const [row] = await tx.query<{ delete_review: boolean }>(
    `select public.delete_review($1)`,
    [id],
  );
  assert.equal(row.delete_review, true);
}

test(
  "deleting the review that set the rating hands it back to the one before",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "ratingdeleter" });
      await tx.become("authenticated", me);
      const older = await write(tx, { rating: 40, content: "First time." });
      await age(tx, older, me, "1 year");
      const newer = await write(tx, {
        rating: 87,
        mode: "score_100",
        content: "Second time.",
      });
      const words = await write(tx, { content: "Only words, later." });
      assert.equal(await rating(tx, me), 90);

      // A review without a score never set the rating, so it cannot take it.
      await remove(tx, words);
      assert.equal(
        await rating(tx, me),
        90,
        "deleting a text-only review erased the rating",
      );
      // The source goes, and the rating falls back to the review before it.
      await remove(tx, newer);
      assert.equal(await rating(tx, me), 40);
      // The last rated review goes, and nothing is left to rate the game.
      await remove(tx, older);
      assert.equal(await rating(tx, me), null);
    });
  },
);

test(
  "deleting a review that is not the rating's source leaves it alone",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "ratingbystander" });
      await tx.become("authenticated", me);
      const older = await write(tx, { rating: 40, content: "First time." });
      await age(tx, older, me, "1 year");
      const newer = await write(tx, { rating: 80, content: "Second time." });

      // An older rated review was replaced as the source long ago.
      await remove(tx, older);
      assert.equal(await rating(tx, me), 80);

      // Stars moved by hand after the review are the person's, not the
      // review's: the card no longer shows the review's score.
      await tx.query(`select public.set_game_rating($1, 'rating-game', 100)`, [
        GAME,
      ]);
      await remove(tx, newer);
      assert.equal(
        await rating(tx, me),
        100,
        "deleting the review overwrote stars set by hand",
      );
    });
  },
);

test(
  "a newer review without a score does not stop an edit of the rated one",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const me = await makeProfile(tx, { username: "ratingsource" });
      await tx.become("authenticated", me);
      const rated = await write(tx, { rating: 80, content: "First time." });
      await age(tx, rated, me, "1 year");
      const words = await write(tx, { content: "Only words, later." });
      assert.equal(await rating(tx, me), 80);

      // The rated review is still the source: a review that never set the
      // rating does not count as newer, as for create_review and deleting.
      await edit(tx, rated, { rating: 60, content: "First time, cooler." });
      assert.equal(
        await rating(tx, me),
        60,
        "a newer text-only review kept the edit off the card",
      );

      // Deleting the source leaves no rated review, so no rating either.
      await remove(tx, rated);
      assert.equal(
        await rating(tx, me),
        null,
        "the card kept a score no review carries",
      );
      await remove(tx, words);
    });
  },
);

test(
  "a moderator's removal gives the rating back the same way",
  { skip },
  async () => {
    await withRollback(async (tx) => {
      const author = await makeProfile(tx, { username: "ratingremoved" });
      const moderator = await makeProfile(tx, {
        role: "MODERATOR",
        username: "ratingmoderator",
      });
      await tx.become("authenticated", author);
      const older = await write(tx, { rating: 60, content: "Fine." });
      await age(tx, older, author, "1 year");
      const newer = await write(tx, { rating: 100, content: "Buy followers" });
      const words = await write(tx, { content: "More spam, no score." });
      assert.equal(await rating(tx, author), 100);

      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_post('REVIEW', $1, 'Spam')`, [
        words,
      ]);
      await tx.become("authenticated", author);
      assert.equal(
        await rating(tx, author),
        100,
        "removing a text-only review erased the rating",
      );

      await tx.become("authenticated", moderator);
      await tx.query(`select public.moderate_post('REVIEW', $1, 'Spam')`, [
        newer,
      ]);
      await tx.become("authenticated", author);
      assert.equal(await rating(tx, author), 60);
    });
  },
);
