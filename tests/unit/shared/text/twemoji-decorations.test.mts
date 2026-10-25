import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  sourceFormattingKey,
  sourceFormattingPlugin,
} from "@/components/shared/rich-text/extensions/source-formatting";
import { emojiAttributes } from "@/components/shared/rich-text/extensions/twemoji-decorations";

/**
 * Twemoji in the editors (docs/architecture/rich-text.md, section 4): each
 * emoji stays text, drawn transparent over its image by an inline
 * decoration, which the source editors' formatting lays over the emoji the
 * reading finds.
 */

const schema = getSchema(sourceDocument(true));

const start = (text: string) =>
  EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [sourceFormattingPlugin("comment")],
  });

type Attributes = Record<string, string>;

/** What the field draws as Twemoji: each emoji's text, range and style. */
function drawn(state: EditorState) {
  const set = sourceFormattingKey.getState(state)?.set;
  assert.ok(set);
  return set
    .find()
    .flatMap((decoration) => {
      const attrs = (decoration as unknown as { type: { attrs?: Attributes } })
        .type.attrs;
      return attrs && "data-twemoji" in attrs
        ? [
            {
              text: state.doc.textBetween(decoration.from, decoration.to),
              from: decoration.from,
              to: decoration.to,
              style: attrs.style,
            },
          ]
        : [];
    })
    .sort((a, b) => a.from - b.from);
}

const wave = "\u{1F44B}\u{1F3FD}";
const family = "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}";

test("each emoji is one range over its characters, skin tones and joined families whole", () => {
  const state = start(`oi ${wave} e ${family}!\nsem emoji`);
  assert.deepEqual(
    drawn(state).map(({ text, from, to }) => ({ text, from, to })),
    [
      { text: wave, from: 4, to: 8 },
      { text: family, from: 11, to: 19 },
    ],
  );
  assert.match(drawn(state)[0].style, /\/1f44b-1f3fd\.svg"\)$/);
});

test("code keeps its emoji as text, a code block and inline code alike", () => {
  const text = "```\n\u{1F600} no bloco\n```\n`\u{1F600}` e \u{1F600}";
  const state = start(text);
  const [only, ...rest] = drawn(state);
  assert.deepEqual(rest, []);
  assert.equal(only.text, "\u{1F600}");
  // The one after the inline code and the words before it.
  assert.equal(only.from, positionOf(state.doc, text.lastIndexOf("\u{1F600}")));
});

test("the emoji stays text, transparent over its Twemoji, with the caret and a tinted selection", () => {
  const src =
    "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/1f600.svg";
  const attributes = emojiAttributes(src);
  assert.ok(attributes);
  assert.equal(attributes.style, `--twemoji: url("${src}")`);
  for (const utility of [
    "bg-(image:--twemoji)",
    "text-transparent",
    "caret-fg",
    "selection:bg-brand/30",
  ])
    assert.ok(attributes.class.split(" ").includes(utility), utility);
  // An address that is not an image on https draws nothing.
  assert.equal(emojiAttributes("javascript:alert(1)"), null);
});

test("the page-wide Twemoji pass keeps out of the editor", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/components/shared/twemoji-manager.tsx"),
    "utf8",
  );
  assert.match(source, /"\[contenteditable\]"/);
});
