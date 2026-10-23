import assert from "node:assert/strict";
import test from "node:test";
import {
  AGE_RATING_BOARDS,
  ageRatingBoard,
  ageRatingValues,
  resolveAgeRating,
} from "@/features/age/age-ratings";
import {
  AGE_RATING_MEANINGS,
  AGE_RATING_REGIONS,
  ageRatingView,
  orderAgeRatings,
} from "@/features/age/age-rating-meanings";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * What each age rating means, for the game page's rail and its ratings
 * dialog (the owner, 2026-10-23: "nas classificações indicativas ter mais
 * detalhes, ser clicável e abrir um modal com infos"). Every rating uloggd
 * has a badge for has its words, in the three languages, and nothing is
 * explained that no board gives.
 */

const EM_DASH = String.fromCharCode(0x2014);

function assertWords(words: readonly string[], where: string) {
  assert.equal(words.length, 3, where);
  for (const text of words) {
    assert.ok(text.trim().length > 0, `${where}: an empty text`);
    assert.ok(!text.includes(EM_DASH), `${where}: an em dash`);
  }
}

test("every board's every rating means something in pt-BR, English and Spanish", () => {
  for (const board of AGE_RATING_BOARDS) {
    const meanings = AGE_RATING_MEANINGS[board];
    for (const step of ageRatingValues(board)) {
      const meaning = meanings[step];
      assert.ok(meaning, `${board} ${step} has no meaning`);
      assertWords(meaning.summary, `${board} ${step} summary`);
      assertWords(meaning.detail, `${board} ${step} detail`);
      // A sentence written in each language, not one copied into three.
      assert.notEqual(meaning.detail[0], meaning.detail[1], `${board} ${step}`);
      assert.notEqual(meaning.detail[1], meaning.detail[2], `${board} ${step}`);
    }
    assert.deepEqual(
      Object.keys(meanings).sort(),
      ageRatingValues(board).sort(),
      `${board} explains a rating it does not give`,
    );
  }
});

test("every board has its region by name and its own site", () => {
  for (const board of AGE_RATING_BOARDS) {
    assertWords(AGE_RATING_REGIONS[board], `${board} region`);
    const { url, short, name } = ageRatingBoard(board);
    assert.match(url, /^https:\/\/[a-z0-9.-]+\.[a-z]+\//, board);
    assert.ok(short && name, board);
  }
});

test("a rating reads as what it means at a glance", () => {
  const view = (
    organization: string,
    rating: string,
    lang: UiLang = "pt-BR",
  ) => {
    const resolved = resolveAgeRating(organization, rating);
    assert.ok(resolved);
    return ageRatingView(
      { ...resolved, descriptors: [], synopsis: null },
      lang,
    );
  };
  const pegi = view("PEGI", "12");
  assert.equal(pegi.label, "PEGI 12");
  assert.equal(pegi.summary, "A partir de 12 anos");
  assert.equal(pegi.organization, "Pan European Game Information");
  assert.equal(pegi.region, "EU");
  assert.equal(pegi.regionName, "Europa");
  assert.equal(pegi.url, "https://pegi.info/");
  assert.equal(view("PEGI", "Twelve", "en").summary, "Ages 12 and up");
  assert.equal(view("PEGI", "12", "es").summary, "A partir de 12 años");
  // Pending is no age: its minimum age is the strictest for the age check,
  // but it says what it is.
  const pending = view("ESRB", "RP");
  assert.equal(pending.label, "ESRB RP");
  assert.equal(pending.summary, "Classificação pendente");
  assert.match(pending.detail, /ainda não recebeu a classificação final/);
  assert.equal(view("ESRB", "E10+").label, "ESRB E10+");
  assert.equal(view("ACB", "MA 15+").label, "ACB MA15+");
  assert.equal(view("CLASS_IND", "L").label, "ClassInd L");
  assert.equal(view("CLASS_IND", "L").summary, "Livre para todos");
  assert.equal(view("CLASS_IND", "L", "en").regionName, "Brazil");
});

test("a rating off the board's scale keeps its name and says uloggd has no words for it", () => {
  const view = ageRatingView(
    {
      organization: "Pan European Game Information",
      region: "EU",
      rating: "Fifty",
      imageUrl: null,
      descriptors: [],
      synopsis: null,
    },
    "pt-BR",
  );
  assert.equal(view.label, "PEGI Fifty");
  assert.equal(view.code, "Fifty");
  assert.equal(view.summary, null);
  assert.match(view.detail, /ainda não tem uma explicação/);
  assert.equal(view.url, "https://pegi.info/");
});

test("the board's own words pass through as IGDB has them", () => {
  const resolved = resolveAgeRating("ESRB", "T");
  assert.ok(resolved);
  const view = ageRatingView(
    {
      ...resolved,
      descriptors: ["Violence", "Mild Language"],
      synopsis: "A synopsis.",
    },
    "pt-BR",
  );
  assert.deepEqual(view.descriptors, ["Violence", "Mild Language"]);
  assert.equal(view.synopsis, "A synopsis.");
});

test("the rail leads with the boards a reader of the page's language knows", () => {
  // As the catalogue stores them: the full name, never "ESRB" or "PEGI".
  const views = (lang: UiLang) =>
    [
      ["USK", "6"],
      ["PEGI", "3"],
      ["CLASS_IND", "L"],
      ["ESRB", "E10"],
      ["CERO", "A"],
    ].map(([organization, rating]) => {
      const resolved = resolveAgeRating(organization, rating);
      assert.ok(resolved);
      return ageRatingView(
        { ...resolved, descriptors: [], synopsis: null },
        lang,
      );
    });
  const order = (lang: UiLang) =>
    orderAgeRatings(views(lang), lang).map((view) => view.board);
  // The rest keep IGDB's order behind the three.
  assert.deepEqual(order("pt-BR"), ["ClassInd", "ESRB", "PEGI", "USK", "CERO"]);
  assert.deepEqual(order("en"), ["ESRB", "PEGI", "ClassInd", "USK", "CERO"]);
  assert.deepEqual(order("es"), ["PEGI", "ESRB", "ClassInd", "USK", "CERO"]);
  const given = views("en");
  orderAgeRatings(given, "en");
  assert.equal(given[0]?.board, "USK", "the game's own list is left as it was");
});
