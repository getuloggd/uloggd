import assert from "node:assert/strict";
import test from "node:test";
import {
  blankLineSpacers,
  compactDisabledConstructs,
  processCompactContent,
} from "@/shared/text/markdown/compact";
import {
  readText,
  sanitized,
  type HastNode,
} from "@/shared/text/markdown/reading";
import type { DialectName } from "@/shared/text/markdown/dialects";

/**
 * How the compact dialects are read (docs/architecture/rich-text.md,
 * section 6): the steps `RichText` draws comments, captions, the bio and the
 * thought with, read here through `reading.ts`, as the plain text reads them.
 */

/** A drawn text as a short outline: tags and their words. */
function outline(text: string, dialect: DialectName) {
  const show = (node: HastNode): string =>
    node.type === "text"
      ? JSON.stringify(node.value)
      : `${node.tagName ?? node.type}(${(node.children ?? []).map(show).join(" ")})`;
  return (sanitized(readText(text, dialect).tree, dialect).children ?? [])
    .filter((node) => !(node.type === "text" && node.value === "\n"))
    .map(show)
    .join(" ");
}

test("the author's HTML is text, and nothing raw is drawn", () => {
  assert.equal(
    outline("<b>negrito</b> e <!-- nota --> <script>x</script>", "comment"),
    'p("<b>negrito</b> e <!-- nota --> <script>x</script>")',
  );
  assert.equal(
    processCompactContent("a < b e `<b>` e \\<i>", "comment"),
    "a &lt; b e `<b>` e \\<i>",
  );
});

test("what a compact dialect does not read stays its text", () => {
  for (const text of [
    "# título",
    "> citação",
    "---",
    "[link](https://x.com)",
    "![capa](https://x.png)",
    "https://x.com e <https://x.com>",
  ])
    assert.equal(outline(text, "comment"), `p(${JSON.stringify(text)})`, text);
  assert.equal(outline("    recuado", "comment"), 'p("recuado")');
  // The bio and the thought have no lists and no code either.
  assert.equal(outline("- item", "bio"), 'p("- item")');
  assert.equal(outline("`código`", "thought"), 'p("`código`")');
  assert.equal(outline("- item", "comment"), 'ul("\\n" li("item") "\\n")');
  assert.equal(outline("`<b>`", "comment"), 'p(code("<b>"))');
});

test("spoilers where the dialect has them, mentions everywhere", () => {
  assert.equal(
    outline("um ||segredo|| e @ana", "comment"),
    'p("um " spoiler("segredo") " e " mention("ana"))',
  );
  assert.equal(outline("um ||segredo||", "caption"), 'p("um ||segredo||")');
  assert.equal(
    outline("**oi** @Ana_Silva", "bio"),
    'p(strong("oi") " " mention("Ana_Silva"))',
  );
  // An address is not a mention.
  assert.equal(outline("ana@example.com", "comment"), 'p("ana@example.com")');
});

test("code after a fence longer than three backticks is still code", () => {
  // The spoiler shield pairs fences by three backticks; the author's `<` is
  // found by what Markdown reads as code.
  assert.equal(
    outline("````\n```\n````\n\n`<b>`", "comment"),
    'pre(code("```\\n")) p(code("<b>"))',
  );
});

test("blank lines between blocks are spacers, counted as the full renderer counts them", () => {
  assert.equal(outline("a\n\n\n\nb", "comment"), 'p("a") br() br() p("b")');
  assert.equal(outline("a\n\nb", "comment"), 'p("a") p("b")');
  assert.equal(blankLineSpacers("\n\n\n"), 1);
  assert.equal(blankLineSpacers("\n  \n\t\n\n"), 2);
  assert.equal(blankLineSpacers("\n\n"), 0);
  assert.equal(blankLineSpacers("\r\n\r\n\r\n"), 1);
});

test("a byte order mark at the start moves no offset", () => {
  // micromark drops it and counts without it; the spacers and the code
  // ranges count it back in.
  const bom = String.fromCharCode(0xfeff);
  assert.equal(
    outline(`${bom}a\n\n\n\nb`, "comment"),
    outline("a\n\n\n\nb", "comment"),
  );
  // The `<` right before the code is the author's, not the code's.
  assert.equal(
    processCompactContent(`${bom}<\`b\` e \`<i>\``, "comment"),
    `${bom}&lt;\`b\` e \`<i>\``,
  );
});

test("inline HTML is read only where a spoiler's tags need it", () => {
  assert.ok(!compactDisabledConstructs("comment").includes("htmlText"));
  for (const dialect of ["caption", "bio", "thought"] as const)
    assert.ok(compactDisabledConstructs(dialect).includes("htmlText"), dialect);
  for (const dialect of ["comment", "caption", "bio", "thought"] as const)
    assert.ok(compactDisabledConstructs(dialect).includes("htmlFlow"), dialect);
});
