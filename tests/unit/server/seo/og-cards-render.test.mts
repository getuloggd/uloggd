import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

/**
 * Every kind of share card draws: a JPEG of 1200x630, opaque, under the size
 * some previewers skip, from what is in the build and the pictures it was
 * given, never the network. Drawn with the edge cases a card has to hold
 * (a 60 character name, long titles and a 300 character bio, no cover, no
 * avatar, a private profile, a spoiler review, a sensitive shot, an empty
 * year, a tier list row without covers), each of which used to be able to
 * push the figures off the card or draw nothing.
 *
 * The card modules are server-only, so they are drawn in a child process
 * (og-cards-probe.mts) with the react-server condition.
 */
test("every kind of card draws offline, as a JPEG of the card's size", () => {
  const result = spawnSync(
    process.execPath,
    [
      "--conditions=react-server",
      "--import",
      "tsx",
      "tests/unit/server/seo/og-cards-probe.mts",
    ],
    { encoding: "utf8", timeout: 180_000 },
  );
  assert.equal(result.status, 0, result.stderr);
  const seen = JSON.parse(result.stdout.trim().split("\n").at(-1)!) as {
    cards: Record<
      string,
      {
        jpeg: boolean;
        bytes: number;
        width: number;
        height: number;
        alpha: boolean;
        transformed: string[];
        tracked: string[];
        muted: string[];
        words: string[];
      }
    >;
    asked: string[];
    rankedSources: number[] | null;
  };

  assert.deepEqual(seen.asked, [], "a card reached the network");
  // A ranked list numbers its covers by their places in the list: a cover
  // missing (#2) or unreadable (#4) leaves its number out instead of handing
  // it to the next game, which then showed under the wrong rank.
  assert.deepEqual(seen.rankedSources, [0, 2, 4]);
  const kinds = Object.keys(seen.cards);
  assert.ok(kinds.length >= 20, kinds.join(", "));
  for (const [kind, card] of Object.entries(seen.cards)) {
    assert.equal(card.jpeg, true, kind);
    assert.equal(card.width, 1200, kind);
    assert.equal(card.height, 630, kind);
    assert.equal(card.alpha, false, kind);
    assert.ok(card.bytes > 5_000, `${kind}: ${card.bytes} bytes`);
    assert.ok(card.bytes <= 200 * 1024, `${kind}: ${card.bytes} bytes`);
    // No card sets text in small tracked capitals (the owner, 2026-10-26):
    // first the line naming the card's kind went, then the figures' captions
    // and the quiet facts were written as the site writes them. Nothing is
    // transformed and nothing is spaced out.
    assert.deepEqual(card.transformed, [], `${kind}: text transformed`);
    assert.deepEqual(card.tracked, [], `${kind}: text tracked`);
  }
  // The walk reaches the components' text: the captions and the quiet facts
  // are there, in the muted grey and in the words' own case.
  const muted = (kind: string) => seen.cards[kind].muted;
  for (const caption of ["Jogos", "Seguidores"])
    assert.ok(muted("profile").includes(caption), caption);
  assert.ok(muted("profile-private").includes("Perfil privado"));
  assert.ok(muted("game").includes("Nota da comunidade · 1 avaliação"));
  assert.ok(muted("wallet").includes("Cobre"));

  // A pyramid and a bingo card draw full and empty: an empty pyramid is its
  // five labelled rows, an empty card its 24 open cells around the FREE
  // centre, which says so in the card's language and is drawn on every card.
  const words = (kind: string) => seen.cards[kind].words;
  for (const kind of ["pyramid", "pyramid-empty", "bingo", "bingo-empty"])
    assert.ok(seen.cards[kind], `${kind} was not drawn`);
  for (const label of ["S", "A", "B", "C", "D"])
    assert.ok(words("pyramid-empty").includes(label), label);
  assert.ok(words("bingo").includes("Livre"));
  assert.ok(words("bingo-empty").includes("Libre"));
  // The count is the card's games, and an empty board says none.
  assert.ok(words("bingo").includes("21 jogos"));
  assert.ok(words("pyramid").includes("9 jogos"));
  assert.ok(!words("pyramid-empty").some((word) => /jogos?$/.test(word)));
});
