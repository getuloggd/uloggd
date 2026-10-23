import "../../scripts/testing/require-test-database";
import assert from "node:assert/strict";
import test from "node:test";
import { fitText } from "@/components/shared/rich-text/length";
import { measureText } from "@/shared/text/markdown/dialects";
import { hasDatabase, withRollback } from "./harness.mts";

/**
 * A comment's limit as the comment editor counts it and as the database
 * refuses it (docs/architecture/rich-text.md, phase 2). The routes hand
 * the body to `normalize_comment_body`, which trims it and allows 1 to 500
 * code points; the editor's counter and refusal (`measureText` for the
 * comment dialect) must reach the same number on the texts where counting
 * goes wrong, and what the editor lets through at its limit must be taken.
 */
const skip = hasDatabase ? false : "DIRECT_URL is not set";

/** Invisible characters, named rather than pasted. */
const NBSP = String.fromCodePoint(0xa0);
const ACUTE = String.fromCodePoint(0x301);
const IDEOGRAPHIC_SPACE = String.fromCodePoint(0x3000);

const EDGES = [
  "jogo 🎮",
  "👨‍👩‍👧‍👦 família",
  "🇧🇷 bandeira",
  "❤️ e 1️⃣",
  `e${ACUTE} combinado`,
  "  espaços em volta  ",
  "texto \n\n",
  "\r\nlinha\r\n",
  "\ttab\t",
  `${NBSP}no-break${NBSP}`,
  `${IDEOGRAPHIC_SPACE}espaço ideográfico${IDEOGRAPHIC_SPACE}`,
  "**negrito**, `código` e ||spoiler||",
];

const UNITS = ["a", "🎮", "👨‍👩‍👧‍👦", `e${ACUTE}`, NBSP];

test("the database counts a comment as the editor does", { skip }, async () => {
  await withRollback(async (tx) => {
    for (const text of EDGES) {
      const [row] = await tx.query<{ length: number }>(
        "select char_length(public.normalize_comment_body($1))::int as length",
        [text],
      );
      assert.equal(
        row.length,
        measureText("comment", text),
        JSON.stringify(text),
      );
    }
    for (const unit of UNITS) {
      const label = JSON.stringify(unit);
      const atLimit = fitText("comment", `x${unit.repeat(600)}`, 500);
      assert.equal(measureText("comment", atLimit), 500, label);
      assert.equal(
        await tx.attempt("select public.normalize_comment_body($1)", [
          `${atLimit} \n`,
        ]),
        null,
        label,
      );
      assert.equal(
        await tx.attempt("select public.normalize_comment_body($1)", [
          `${atLimit}x`,
        ]),
        "22023",
        label,
      );
    }
  });
});
