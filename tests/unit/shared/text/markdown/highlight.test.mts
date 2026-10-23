import assert from "node:assert/strict";
import test from "node:test";
import {
  HIGHLIGHT_LANGUAGES,
  codeLanguage,
  highlightCode,
  lowlight,
} from "@/shared/text/markdown/highlight";

type Tree = { type: string; value?: string; children?: Tree[] };
const toText = (node: Tree): string =>
  node.value ?? (node.children ?? []).map(toText).join("");

/**
 * Code blocks are highlighted by one lowlight, shared by the editor and the
 * page (docs/architecture/rich-text.md, section 3).
 */

test("about fifteen languages, read by name or alias", () => {
  assert.ok(
    HIGHLIGHT_LANGUAGES.length >= 12 && HIGHLIGHT_LANGUAGES.length <= 20,
    String(HIGHLIGHT_LANGUAGES.length),
  );
  for (const [info, name] of [
    ["js", "js"],
    ["TypeScript", "typescript"],
    ["lua", "lua"],
    ["cs title=Player.cs", "cs"],
    ["  py  ", "py"],
    ["html", "html"],
    ["toml", "toml"],
    ["text", "text"],
  ] as const)
    assert.equal(codeLanguage(info), name, info);
  for (const info of ["", "   ", "brainfuck", null, undefined])
    assert.equal(codeLanguage(info), null, String(info));
});

test("a known language is highlighted, anything else stays plain", () => {
  const code = 'local x = "oi" -- nota';
  const lua = highlightCode(code, "lua");
  assert.equal(toText(lua), code);
  assert.ok(
    JSON.stringify(lua).includes("hljs-string"),
    "the string is coloured",
  );
  for (const language of [null, "brainfuck", ""]) {
    const plain = highlightCode(code, language);
    assert.deepEqual(plain.children, [{ type: "text", value: code }]);
  }
});

test("a block without a language is not guessed at", () => {
  // The editor's code block asks `highlightAuto` when it has no language.
  const text = "Final:\n- Aerith\n- Tifa";
  assert.deepEqual(lowlight.highlightAuto(text).children, [
    { type: "text", value: text },
  ]);
  assert.equal(lowlight.registered("javascript"), true);
});
