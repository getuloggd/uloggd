import assert from "node:assert/strict";
import test from "node:test";
import { gameLanguageName } from "@/features/games/game-language-name";

/**
 * The language table's names, which were IGDB's English ones in every
 * language ("Portuguese (Brazil)" on a pt-BR page).
 */

test("a language reads in the reader's language", () => {
  const brazil = { name: "Portuguese (Brazil)", locale: "pt-BR" };
  assert.equal(gameLanguageName(brazil, "pt-BR"), "Português (Brasil)");
  assert.equal(gameLanguageName(brazil, "en"), "Portuguese (Brazil)");
  assert.equal(gameLanguageName(brazil, "es"), "Portugués (Brasil)");
  assert.equal(
    gameLanguageName({ name: "Spanish (Mexico)", locale: "es-MX" }, "pt-BR"),
    "Espanhol (México)",
  );
});

test("the region shows only where IGDB tells variants apart", () => {
  assert.equal(
    gameLanguageName({ name: "English", locale: "en-US" }, "pt-BR"),
    "Inglês",
  );
  assert.equal(
    gameLanguageName({ name: "French", locale: "fr-FR" }, "es"),
    "Francés",
  );
});

test("Chinese is told apart by its script", () => {
  assert.equal(
    gameLanguageName(
      { name: "Chinese (Simplified)", locale: "zh-CN" },
      "pt-BR",
    ),
    "Chinês (simplificado)",
  );
  assert.equal(
    gameLanguageName({ name: "Chinese (Traditional)", locale: "zh-TW" }, "en"),
    "Chinese (Traditional)",
  );
});

test("a language without a usable locale keeps IGDB's name", () => {
  assert.equal(
    gameLanguageName({ name: "Klingon", locale: null }, "pt-BR"),
    "Klingon",
  );
  assert.equal(
    gameLanguageName({ name: "Something", locale: "not a tag!" }, "pt-BR"),
    "Something",
  );
});
