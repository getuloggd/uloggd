import assert from "node:assert/strict";
import test from "node:test";

import {
  reviewExcerpt,
  reviewPlainText,
  type ExcerptPart,
} from "@/features/reviews/review-excerpt.ts";

/**
 * The first words of a review on a card (the home's featured reviews): its
 * Markdown read as words, with the words between `||` kept apart so the card
 * covers them. What would go wrong without it is a card that prints `**`
 * and `[link](https://...)`, or, worse, a spoiler in the clear.
 */

const plain = (text: string): ExcerptPart => ({ text, spoiler: false });
const covered = (text: string): ExcerptPart => ({ text, spoiler: true });

test("a review without words of its own has no excerpt", () => {
  assert.deepEqual(reviewExcerpt(null), []);
  assert.deepEqual(reviewExcerpt(undefined), []);
  assert.deepEqual(reviewExcerpt("   \n\n "), []);
  // A picture, an embed and a rule are not words.
  assert.deepEqual(
    reviewExcerpt(
      "![capa](https://media.test/a.png)\n\n---\n\n!game:mini(zelda)",
    ),
    [],
  );
});

test("the Markdown goes and the words stay, on one line", () => {
  assert.deepEqual(
    reviewExcerpt(
      "# Um clássico\n\n> O ciclo de **três dias** é _genial_.\n\n- vale a pena\n- [o guia](https://exemplo.com/guia) ajuda\n\n`código` e ~~nada~~ mais",
    ),
    [
      plain(
        "Um clássico O ciclo de três dias é genial. vale a pena o guia ajuda código e nada mais",
      ),
    ],
  );
  // An underscore inside a name is the name's.
  assert.deepEqual(reviewExcerpt("Valeu @a_really_long_name, _sério_"), [
    plain("Valeu @a_really_long_name, sério"),
  ]);
  // Addresses, HTML and an alert's mark are not read out either.
  assert.deepEqual(
    reviewExcerpt(
      "> [!NOTE]\n> Joguei no <b>Switch</b>, veja https://exemplo.com/x e <https://exemplo.com/y>",
    ),
    [plain("Joguei no Switch, veja e")],
  );
});

test("the words between || are a spoiler of their own, across lines too", () => {
  assert.deepEqual(reviewExcerpt("O final é ||morre todo mundo|| incrível"), [
    plain("O final é "),
    covered("morre todo mundo"),
    plain(" incrível"),
  ]);
  assert.deepEqual(
    reviewExcerpt("||Começa com\no chefe|| e depois **melhora**"),
    [covered("Começa com o chefe"), plain(" e depois melhora")],
  );
  // A spoiler's Markdown goes too, and an empty one is nothing to cover.
  assert.deepEqual(reviewExcerpt("A ||**traição**|| e ||  || o resto"), [
    plain("A "),
    covered("traição"),
    plain(" e o resto"),
  ]);
});

test("pipes in code are code, not a spoiler, as the page reads them", () => {
  assert.deepEqual(reviewExcerpt("Use `a || b` no console"), [
    plain("Use a || b no console"),
  ]);
  assert.deepEqual(
    reviewExcerpt("Antes\n\n```\nif (a || b) {}\n```\n\ndepois ||segredo||"),
    [plain("Antes depois "), covered("segredo")],
  );
});

test("a long review is cut at a space with an ellipsis, a spoiler cut stays covered", () => {
  const long = "palavra ".repeat(60).trim();
  const [cut] = reviewExcerpt(long, 40);
  assert.equal(cut.spoiler, false);
  assert.ok(cut.text.endsWith("…"), cut.text);
  assert.ok(cut.text.length <= 41, cut.text);
  assert.ok(!cut.text.includes("palavr…"), cut.text);
  assert.deepEqual(
    reviewExcerpt("Curto ||um segredo bem comprido aqui||", 19),
    [plain("Curto "), covered("um segredo"), plain("…")],
  );
  // Exactly the length is not cut.
  assert.deepEqual(reviewExcerpt("cinco", 5), [plain("cinco")]);
});

test("a review's page description and share card never print a spoiler", () => {
  // Neither can cover one, so a spoiler is left out with an ellipsis in its
  // place; they used to cut the raw Markdown, `||` and all.
  assert.equal(
    reviewPlainText("**Ótimo** jogo. O ||vilão é o pai|| me pegou.", 160),
    "Ótimo jogo. O … me pegou.",
  );
  // All spoiler is nothing to say: the caller's own sentence takes the
  // place, not a lone ellipsis.
  assert.equal(reviewPlainText("||tudo é spoiler||", 160), "");
  assert.equal(reviewPlainText("<spoiler>tudo</spoiler> **", 160), "");
  assert.equal(reviewPlainText("||um|| ||dois|| fim", 160), "… fim");
  assert.equal(reviewPlainText(null, 160), "");
  const long = reviewPlainText("palavra ".repeat(60), 40);
  assert.ok(long.length <= 41 && long.endsWith("…"), long);
  // No length: the whole text, for the page's structured data.
  assert.equal(
    reviewPlainText("palavra ".repeat(60)),
    "palavra ".repeat(60).trim(),
  );
});

test("a <spoiler> the author typed is covered, as the page covers it", () => {
  // The review schema keeps the tag and the page draws it covered; read as
  // any HTML, it printed "Bom jogo Aerith morre fim".
  assert.deepEqual(
    reviewExcerpt("Bom jogo <spoiler>Aerith morre</spoiler> fim"),
    [plain("Bom jogo "), covered("Aerith morre"), plain(" fim")],
  );
  assert.deepEqual(
    reviewExcerpt('Bom <SPOILER group="2">Aerith</SPOILER> fim'),
    [plain("Bom "), covered("Aerith"), plain(" fim")],
  );
  // Nested, to its own close; never closed (or `<spoiler/>`, which HTML
  // reads as an opening tag), to the end.
  assert.deepEqual(
    reviewExcerpt("a <spoiler>b <spoiler>c</spoiler> d</spoiler> e"),
    [plain("a "), covered("b c d"), plain(" e")],
  );
  assert.deepEqual(reviewExcerpt("a <spoiler>b\n\nc"), [
    plain("a "),
    covered("b c"),
  ]);
  assert.deepEqual(reviewExcerpt("a <spoiler/>b"), [plain("a "), covered("b")]);
  // A close with nothing open is only a tag, and a picture is not this tag.
  assert.deepEqual(reviewExcerpt("a </spoiler> b"), [plain("a b")]);
  assert.deepEqual(
    reviewExcerpt('a <spoilerimg src="https://x.png" alt="x" /> b'),
    [plain("a b")],
  );
  assert.equal(
    reviewPlainText("Bom jogo <spoiler>Aerith morre</spoiler> fim"),
    "Bom jogo … fim",
  );
});

test("a directive's fence keeps the pipes it carries", () => {
  // The fence's line was dropped whole before the spoilers were paired, so
  // its `||` went with it and the words after it printed in the clear.
  assert.deepEqual(
    reviewExcerpt("Bom jogo\n:::warning ||\nAerith morre\n||\n:::"),
    [plain("Bom jogo "), covered("Aerith morre")],
  );
  assert.deepEqual(reviewExcerpt("Bom jogo ||Aerith morre\n:::||"), [
    plain("Bom jogo "),
    covered("Aerith morre"),
  ]);
  // Its name goes, its words stay.
  assert.deepEqual(reviewExcerpt(":::info\nDica boa\n:::"), [
    plain("Dica boa"),
  ]);
});
