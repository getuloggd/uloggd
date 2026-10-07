import assert from "node:assert/strict";
import test from "node:test";
import { gameDocument } from "../../../../scripts/qirvox/game-documents.mts";

const row = {
  id: "1745",
  name: "Mega Man X5",
  aliases: ["Rockman X5", "MMX5.exe", "  ", "rockmanx5.app"],
  tier: 3,
  relevance: 67.2,
  cover_image_id: "co1",
  deleted: false,
};

test("a catalogue game becomes a Qirvox document", () => {
  assert.deepEqual(gameDocument(row), {
    id: "1745",
    kind: "game",
    fields: [{ name: "name", text: "Mega Man X5" }],
    aliases: ["Rockman X5"],
    rank: { prior: 0.672, visibility: "normal" },
  });
});

test("visibility follows the catalogue tier and the cover, as search does", () => {
  const visibility = (tier: number, cover: string | null) =>
    gameDocument({ ...row, tier, cover_image_id: cover })!.rank.visibility;
  assert.equal(visibility(3, "c"), "normal");
  assert.equal(visibility(2, "c"), "normal");
  assert.equal(visibility(1, "c"), "fallback");
  assert.equal(visibility(0, "c"), "exact_only");
  assert.equal(visibility(3, null), "exact_only");
});

test("uloggd's popularity adds to the prior, bounded and capped at 1", () => {
  const prior = (relevance: number, popularity: number) =>
    gameDocument({ ...row, relevance }, popularity)!.rank.prior;
  assert.equal(prior(50, 0), 0.5);
  assert.equal(prior(50, 1500), 0.55);
  assert.ok(prior(50, 1e9) <= 0.6);
  assert.equal(prior(99, 1e9), 1);
});

test("deleted or nameless games are not documents", () => {
  assert.equal(gameDocument({ ...row, deleted: true }), null);
  assert.equal(gameDocument({ ...row, name: "  " }), null);
});
