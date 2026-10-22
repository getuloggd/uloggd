import assert from "node:assert/strict";
import test from "node:test";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";
import { reviewPlainText } from "@/features/reviews/review-excerpt";

/**
 * A text's words as one line, read in its dialect (docs/architecture/
 * rich-text.md, section 6), for share images, page descriptions, a picture's
 * `alt` and tooltips.
 */

test("words in the clear, each spoiler an ellipsis", () => {
  assert.equal(
    markdownPlainText(
      "**Ótimo** jogo. O ||vilão é o pai|| me pegou.",
      "review",
    ),
    "Ótimo jogo. O … me pegou.",
  );
  assert.equal(markdownPlainText("||um|| ||dois|| fim", "review"), "… fim");
  // All spoiler: nothing to say.
  assert.equal(markdownPlainText("||tudo é spoiler||", "review"), "");
  assert.equal(markdownPlainText("   \n\n ", "review"), "");
  assert.equal(markdownPlainText(null, "bio"), "");
});

test("what is not words is left out", () => {
  assert.equal(
    markdownPlainText(
      "# Um clássico\n\n![capa](https://x.png)\n\n```\nconst a = 1;\n```\n\nVeja [o guia](https://x.com) e https://exemplo.com/x hoje.",
      "review",
    ),
    "Um clássico Veja o guia e hoje.",
  );
  assert.equal(markdownPlainText("Texto[^1]\n\n[^1]: nota", "review"), "Texto");
  assert.equal(
    markdownPlainText(
      '!game(celeste)\n\nCeleste é <pt>ótimo</pt> <spoilerimg src="https://x.png" alt="a" />',
      "showcase",
    ),
    "Celeste é ótimo",
  );
  assert.equal(
    markdownPlainText("Valeu @ana_silva, `código` e <b>negrito</b>", "review"),
    "Valeu @ana_silva, código e negrito",
  );
});

test("the compact dialects read as their pages read them", () => {
  assert.equal(
    markdownPlainText("*oi* @ana ||segredo|| e <b>tag</b>", "comment"),
    "oi @ana … e <b>tag</b>",
  );
  // No spoilers in a caption: the bars are its words.
  assert.equal(markdownPlainText("um ||dois||", "caption"), "um ||dois||");
  assert.equal(
    markdownPlainText("**Oi**, sou a Ana\n- e isto não é lista", "bio"),
    "Oi, sou a Ana - e isto não é lista",
  );
});

test("a review reads as reviewPlainText reads it, where both read it the same", () => {
  for (const text of [
    "O final é ||morre todo mundo|| incrível",
    "**Ótimo** jogo. O ||vilão é o pai|| me pegou.",
    "Valeu @a_really_long_name, _sério_",
    "cinco",
  ])
    assert.equal(markdownPlainText(text, "review"), reviewPlainText(text));
});
