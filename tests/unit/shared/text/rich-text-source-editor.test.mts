import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { getSchema } from "@tiptap/core";
import { Fragment, Slice, type Schema } from "@tiptap/pm/model";
import {
  EditorState,
  Plugin,
  PluginKey,
  TextSelection,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Suggestion } from "@tiptap/suggestion";
import {
  compactKeymapPlugin,
  type CompactKeymapOptions,
} from "@/components/shared/rich-text/extensions/compact-keymap";
import {
  offsetOf,
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceSlice,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  drawnReading,
  highlightRuns,
  REREAD_DELAY,
  sourceDecorations,
  sourceFormattingKey,
  sourceFormattingPlugin,
  sourceReadingOf,
  type SourceFormattingOptions,
} from "@/components/shared/rich-text/extensions/source-formatting";
import {
  pastedText,
  sourceInputPlugin,
} from "@/components/shared/rich-text/extensions/source-input";
import { toggleFormat } from "@/components/shared/rich-text/extensions/source-shortcuts";
import {
  inlineLookClass,
  lineLookClass,
} from "@/components/shared/rich-text/source-looks";
import {
  DIALECTS,
  measureText,
  type DialectName,
} from "@/shared/text/markdown/dialects";
import { codeLanguage, highlightCode } from "@/shared/text/markdown/highlight";
import {
  readSource,
  type SpanFormat,
} from "@/shared/text/markdown/source-reading";
import { RICH_TEXT_CORPUS } from "./markdown/corpus.mts";

/**
 * The compact field as a source editor (docs/architecture/rich-text.md,
 * section 3, the owner's decision of 2026-10-24): what is typed is what is
 * stored, markers included; the formatting is decorations over those very
 * characters; Ctrl+B, I and E write and take away markers; Enter follows
 * the dialect's policy, continuing a list.
 */

const schemas = new Map<boolean, Schema>();
const schemaFor = (dialect: DialectName) => {
  const { multiline } = DIALECTS[dialect];
  let schema = schemas.get(multiline);
  if (!schema) {
    schema = getSchema(sourceDocument(multiline));
    schemas.set(multiline, schema);
  }
  return schema;
};

function start(
  dialect: DialectName,
  text = "",
  extra: Plugin[] = [],
): EditorState {
  const schema = schemaFor(dialect);
  return EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [sourceFormattingPlugin(dialect), ...extra],
  });
}

/** Typing, key by key: a character inserted, a line break a new line. */
function type(state: EditorState, text: string) {
  let next = state;
  for (const character of text) {
    const tr =
      character === "\n"
        ? next.tr.split(next.selection.from)
        : next.tr.insertText(character);
    next = next.apply(tr);
  }
  return next;
}

const atEnd = (state: EditorState) =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, state.doc.content.size - 1),
    ),
  );

const select = (state: EditorState, from: number, to = from) =>
  state.apply(
    state.tr.setSelection(
      TextSelection.create(
        state.doc,
        positionOf(state.doc, from),
        positionOf(state.doc, to),
      ),
    ),
  );

/** The caret or selection, as offsets into the text. */
const caret = (state: EditorState) => [
  offsetOf(state.doc, state.selection.from),
  offsetOf(state.doc, state.selection.to),
];

test("what is typed is what is stored, markers and all, for every text of the corpus", () => {
  const dialects = new Set<DialectName>([
    "comment",
    "caption",
    "bio",
    "thought",
  ]);
  let checked = 0;
  for (const entry of RICH_TEXT_CORPUS) {
    const dialect: DialectName = dialects.has(entry.dialect as DialectName)
      ? (entry.dialect as DialectName)
      : "note";
    const text = DIALECTS[dialect].multiline
      ? entry.text.replace(/\r\n?/g, "\n")
      : pastedText(entry.text, false);
    const state = type(start(dialect), text);
    assert.equal(sourceText(state.doc), text, `${entry.from}: ${entry.text}`);
    // And the decorations never fall outside the text.
    const set = sourceFormattingKey.getState(state)?.set;
    for (const decoration of set?.find() ?? [])
      assert.ok(decoration.to <= state.doc.content.size, entry.text);
    checked += 1;
  }
  assert.ok(checked > 100, `only ${checked} texts`);
});

test("a stored review or showcase loads and reads back as it was stored", () => {
  // What the long editors were given before phase 4 (CodeMirror's raw
  // text) is what they now load: every corpus text, as the review and the
  // showcase, comes back the same, so opening and saving changes nothing.
  // Only a carriage return becomes a plain line break, as CodeMirror's did.
  let checked = 0;
  for (const dialect of ["review", "showcase"] as const)
    for (const entry of RICH_TEXT_CORPUS) {
      const stored = entry.text.replace(/\r\n?/g, "\n");
      const state = start(dialect, stored);
      assert.equal(sourceText(state.doc), stored, `${dialect}: ${entry.text}`);
      for (const decoration of sourceFormattingKey
        .getState(state)
        ?.set.find() ?? [])
        assert.ok(decoration.to <= state.doc.content.size, entry.text);
      checked += 1;
    }
  assert.ok(checked > 200, `only ${checked} texts`);
});

test("a loaded text is the document's lines, and offsets map both ways", () => {
  const text = "um\n\n**dois**\ntrês";
  const state = start("comment", text);
  assert.equal(sourceText(state.doc), text);
  assert.equal(state.doc.childCount, 4);
  for (let offset = 0; offset <= text.length; offset++)
    assert.equal(
      offsetOf(state.doc, positionOf(state.doc, offset)),
      offset,
      String(offset),
    );
  // The caret carried from the plain field lands at the same character.
  assert.equal(
    state.doc.textBetween(0, positionOf(state.doc, 8), "\n"),
    "um\n\n**do",
  );
});

test("the decorations sit on the very characters the reading names, line by line", () => {
  const text = "a **b**\n||c\nd||";
  const state = start("comment", text);
  const set = sourceFormattingKey.getState(state)!.set;
  const inline = set
    .find()
    .filter(
      (decoration) =>
        (decoration as unknown as { type: { attrs?: Record<string, string> } })
          .type.attrs?.["data-look"],
    )
    .map((decoration) => ({
      text: state.doc.textBetween(decoration.from, decoration.to),
      look: (
        decoration as unknown as { type: { attrs: Record<string, string> } }
      ).type.attrs["data-look"],
    }));
  assert.deepEqual(
    inline.map(({ text: chars, look }) => `${look}:${chars}`).sort(),
    [
      "marker:**",
      "marker:**",
      "strong:b",
      "spoilerOpen:||",
      // A spoiler over two lines is cut at the line break, a piece a line.
      "spoiler:c",
      "spoiler:d",
      "spoilerClose:||",
    ].sort(),
  );
  // Each look's classes, from the looks' table.
  const strong = set
    .find()
    .find(
      (decoration) =>
        state.doc.textBetween(decoration.from, decoration.to) === "b",
    );
  assert.equal(
    (strong as unknown as { type: { attrs: Record<string, string> } }).type
      .attrs.class,
    inlineLookClass.strong,
  );
});

test("a code block's lines take its look, and its code is highlighted where it stands", () => {
  const text = "```ts\nconst a = 1;\n```";
  const state = start("comment", text);
  const lines = sourceFormattingKey
    .getState(state)!
    .set.find()
    .filter(
      (decoration) =>
        (decoration as unknown as { type: { attrs?: Record<string, string> } })
          .type.attrs?.["data-looks"],
    )
    .map(
      (decoration) =>
        (decoration as unknown as { type: { attrs: Record<string, string> } })
          .type.attrs["data-looks"],
    );
  assert.deepEqual(lines, ["code codeStart", "code", "code codeEnd"]);
  const reading = sourceFormattingKey.getState(state)!.reading;
  const runs = highlightRuns(reading.codeBlocks[0], {
    codeLanguage,
    highlightCode,
  });
  const keyword = runs.find((run) => run.className.includes("hljs-keyword"));
  assert.ok(keyword);
  assert.equal(text.slice(keyword.from, keyword.to), "const");
  // Drawn as decorations once the highlighter is there.
  const decorations = sourceDecorations(state.doc, reading, {
    codeLanguage,
    highlightCode,
  });
  assert.ok(
    decorations.some(
      (decoration) =>
        (
          decoration as unknown as { type: { attrs?: Record<string, string> } }
        ).type.attrs?.class?.includes("hljs-keyword") &&
        state.doc.textBetween(decoration.from, decoration.to) === "const",
    ),
  );
  // A language the highlighter does not know stays plain.
  const plain = start("comment", "```foo\nconst a\n```");
  assert.deepEqual(
    highlightRuns(sourceFormattingKey.getState(plain)!.reading.codeBlocks[0], {
      codeLanguage,
      highlightCode,
    }),
    [],
  );
});

/** A shortcut pressed: the change it makes, applied. */
function press(state: EditorState, format: SpanFormat) {
  const tr = toggleFormat(state, format);
  assert.ok(tr, `${format} changes nothing`);
  return state.apply(tr);
}

test("Ctrl+B wraps the selected words in ** and takes them away again", () => {
  let state = select(start("comment", "um dois três"), 3, 7);
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "um **dois** três");
  assert.deepEqual(caret(state), [5, 9]);
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "um dois três");
  assert.deepEqual(caret(state), [3, 7]);
  // The run selected markers and all is unwrapped too.
  state = press(select(start("comment", "**x** y"), 0, 5), "strong");
  assert.equal(sourceText(state.doc), "x y");
  // The spaces at a selection's edges stay outside the markers.
  state = press(select(start("comment", "a b c"), 1, 4), "strong");
  assert.equal(sourceText(state.doc), "a **b** c");
});

test("italic, code and strike wrap with their own markers", () => {
  let state = press(select(start("comment", "leve"), 0, 4), "emphasis");
  assert.equal(sourceText(state.doc), "*leve*");
  state = press(state, "emphasis");
  assert.equal(sourceText(state.doc), "leve");
  state = press(select(start("comment", "x = 1"), 0, 5), "code");
  assert.equal(sourceText(state.doc), "`x = 1`");
  state = press(state, "code");
  assert.equal(sourceText(state.doc), "x = 1");
  // Code holding backticks gets a longer run around it.
  state = press(select(start("comment", "a`b"), 0, 3), "code");
  assert.equal(sourceText(state.doc), "``a`b``");
  state = press(select(start("note", "riscado"), 0, 7), "strike");
  assert.equal(sourceText(state.doc), "~~riscado~~");
  // Bold inside italic is italic's words, not its run.
  state = press(select(start("comment", "**forte**"), 2, 7), "emphasis");
  assert.equal(sourceText(state.doc), "***forte***");
});

test("with nothing selected, bold opens a pair, steps out of it, or takes an empty one away", () => {
  let state = atEnd(start("thought", ""));
  state = press(state, "strong");
  assert.equal(sourceText(state.doc), "****");
  assert.deepEqual(caret(state), [2, 2]);
  // Pressed again at once: the empty pair goes.
  assert.equal(sourceText(press(state, "strong").doc), "");
  state = type(state, "oi");
  assert.equal(sourceText(state.doc), "**oi**");
  // At the end of the bold words: out past the closing marker, to type on.
  state = press(state, "strong");
  assert.deepEqual(caret(state), [6, 6]);
  state = type(state, " tchau");
  assert.equal(sourceText(state.doc), "**oi** tchau");
  // `**` in code is no marker: the caret does not step out of code.
  const code = atEnd(start("comment", "`**x`"));
  assert.notEqual(sourceText(press(code, "strong").doc), "`**x`");
});

/** Enter pressed through the compact keymap. */
function enter(
  state: EditorState,
  init: Partial<KeyboardEvent> = {},
  options: Partial<CompactKeymapOptions> = {},
) {
  let next = state;
  let sent = 0;
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => false,
    canSend: () => true,
    send: () => {
      sent += 1;
    },
    finePointer: () => true,
    ...options,
  });
  const view = {
    get state() {
      return next;
    },
    composing: false,
    dispatch(tr: Parameters<EditorState["apply"]>[0]) {
      next = next.apply(tr);
    },
  };
  const taken = plugin.props.handleKeyDown?.call(
    plugin,
    view as never,
    {
      key: "Enter",
      keyCode: 13,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      ...init,
    } as KeyboardEvent,
  );
  return { state: next, sent, taken };
}

test("Enter sends a comment from a computer; Shift+Enter is a new line of the text", () => {
  const state = atEnd(start("comment", "primeira"));
  assert.equal(enter(state).sent, 1);
  const broken = enter(state, { shiftKey: true });
  assert.equal(broken.sent, 0);
  assert.equal(
    sourceText(type(broken.state, "segunda").doc),
    "primeira\nsegunda",
  );
  // Under a finger Enter is the new line.
  const finger = enter(state, {}, { finePointer: () => false });
  assert.equal(finger.sent, 0);
  assert.equal(sourceText(finger.state.doc), "primeira\n");
});

test("Enter in a list writes the next item's marker, and in an empty item ends the list", () => {
  let state = atEnd(start("comment", "- um"));
  let pressed = enter(state);
  assert.equal(pressed.sent, 0);
  assert.equal(sourceText(pressed.state.doc), "- um\n- ");
  state = type(pressed.state, "dois");
  assert.equal(sourceText(state.doc), "- um\n- dois");
  pressed = enter(state);
  pressed = enter(pressed.state);
  assert.equal(sourceText(pressed.state.doc), "- um\n- dois\n");
  // Numbered items count on, in a quote's list too (a note).
  pressed = enter(atEnd(start("comment", "1. um")));
  assert.equal(sourceText(pressed.state.doc), "1. um\n2. ");
  pressed = enter(atEnd(start("note", "> - [x] feito")));
  assert.equal(sourceText(pressed.state.doc), "> - [x] feito\n> - [ ] ");
});

test("Enter in an open code block adds a line of code; after the closing fence it sends", () => {
  const open = enter(atEnd(start("comment", "```js")));
  assert.equal(open.sent, 0);
  assert.equal(sourceText(open.state.doc), "```js\n");
  const closed = enter(atEnd(start("comment", "```\nx\n```")));
  assert.equal(closed.sent, 1);
});

test("a one-line field submits on Enter and never splits its line", () => {
  const state = atEnd(start("thought", "jogando"));
  assert.equal(enter(state, {}, { policy: "submit" }).sent, 1);
  const shifted = enter(state, { shiftKey: true }, { policy: "submit" });
  assert.equal(shifted.sent, 0);
  assert.equal(sourceText(shifted.state.doc), "jogando");
});

test("a paste is its text, flowing into the line at the caret", () => {
  const state = select(start("comment", "antes depois"), 6);
  const pasted = state.apply(
    state.tr.replaceSelection(
      sourceSlice(state.schema, pastedText("**um**\r\n\n- dois\n", true)),
    ),
  );
  assert.equal(sourceText(pasted.doc), "antes **um**\n\n- dois\ndepois");
  // A one-line field takes the lines as spaces.
  assert.equal(
    pastedText("linha um\n  linha dois", false),
    "linha um linha dois",
  );
});

test("a drop is its text too: what ProseMirror parsed from HTML becomes lines again", () => {
  for (const dialect of ["comment", "thought"] as const) {
    const { multiline } = DIALECTS[dialect];
    const plugin = sourceInputPlugin({
      dialect,
      multiline,
      max: () => null,
      onRefuse: () => {},
    });
    const state = start(dialect, "", [plugin]);
    const { schema } = state;
    // A drop's HTML parsed by ProseMirror: its own line breaks stay inside
    // one line (a line keeps its spaces, `whitespace: "pre"`), which shifted
    // every look after them and stored a line break in a thought.
    const parsed = new Slice(
      Fragment.from(schema.nodes.line.create(null, schema.text("**a**\nb"))),
      0,
      0,
    );
    const transform = plugin.props.transformPasted!;
    const view = { state, dragging: null } as unknown as EditorView;
    const dropped = state.apply(
      state.tr.replaceSelection(transform.call(plugin, parsed, view, false)),
    );
    assert.equal(sourceText(dropped.doc), multiline ? "**a**\nb" : "**a** b");
    dropped.doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));

    // A drop from outside the field brings its plain text, which wins over
    // its HTML, pasted into the text nearest the pointer: here the pointer
    // is past the text (position 0, before the line), and the words still
    // land inside the line, with no empty line beside them.
    const drop = plugin.props.handleDOMEvents!.drop!;
    const data: Record<string, string> = {
      "text/plain": "um\r\ndois",
      "text/html": "<p>outra coisa</p>",
    };
    let after = state;
    let prevented = false;
    const outside = (editable: boolean) =>
      ({
        state,
        dragging: null,
        editable,
        posAtCoords: () => ({ pos: 0, inside: -1 }),
        focus: () => {},
        dispatch: (tr: typeof state.tr) => {
          after = state.apply(tr);
        },
      }) as unknown as EditorView;
    const event = {
      dataTransfer: { getData: (type: string) => data[type] ?? "" },
      clientX: 0,
      clientY: 0,
      preventDefault: () => {
        prevented = true;
      },
    } as unknown as DragEvent;
    // A field turned off takes none (ProseMirror asks before it checks).
    assert.equal(drop.call(plugin, outside(false), event), false);
    assert.ok(!prevented);
    assert.equal(after, state);
    assert.equal(drop.call(plugin, outside(true), event), true);
    assert.ok(prevented);
    assert.equal(sourceText(after.doc), multiline ? "um\ndois" : "um dois");
  }
});

test("a line break the browser wrote inside a line becomes a line, or a space", () => {
  // On Chrome for Android ProseMirror leaves Enter to the browser, and a
  // Shift+Enter there wrote `\n` inside the line, shifting every look
  // after it (`positionOf` counts a line's edges, not a `\n` in it).
  for (const dialect of ["comment", "thought"] as const) {
    const { multiline } = DIALECTS[dialect];
    const plugin = sourceInputPlugin({
      dialect,
      multiline,
      max: () => null,
      onRefuse: () => {},
    });
    const state = atEnd(start(dialect, "linha", [plugin]));
    const broken = state.applyTransaction(state.tr.insertText("\num **x**"));
    const { doc, selection } = broken.state;
    assert.equal(
      sourceText(doc),
      multiline ? "linha\num **x**" : "linha um **x**",
    );
    doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));
    assert.equal(doc.childCount, multiline ? 2 : 1);
    // The caret stays after what was typed.
    assert.equal(offsetOf(doc, selection.head), "linha\num **x**".length);
  }
});

test("the limit counts the stored text, markers and all, and refuses what passes it", () => {
  let refused = 0;
  const limit = sourceInputPlugin({
    dialect: "thought",
    multiline: false,
    max: () => 6,
    onRefuse: () => {
      refused += 1;
    },
  });
  let state = atEnd(start("thought", "", [limit]));
  state = type(state, "**oi**");
  assert.equal(measureText("thought", sourceText(state.doc)), 6);
  state = type(state, "!");
  assert.equal(sourceText(state.doc), "**oi**");
  assert.equal(refused, 1);
  // A text loaded over the limit can be cut down, never grown.
  const over = atEnd(start("thought", "abcdefgh", [limit]));
  const cut = over.apply(
    over.tr.delete(over.selection.from - 1, over.selection.from),
  );
  assert.equal(sourceText(cut.doc), "abcdefg");
  assert.equal(sourceText(type(cut, "x").doc), "abcdefg");
});

/*
 * The long editors (a review, a showcase) on the same core, the owner's
 * decision of 2026-10-24: a long text is read after a pause in the typing,
 * never on each key; the keys a text editor has for quotes and markers;
 * a paste that never brings a control character, and an address pasted
 * over words as their link.
 */

/** About `size` characters of paragraphs with bold and a spoiler, no fence. */
function longText(size: number) {
  const paragraph = "Uma linha com **negrito** e ||spoiler|| no meio.";
  const paragraphs: string[] = [];
  for (let length = 0; length < size; length += paragraph.length + 2)
    paragraphs.push(paragraph);
  return paragraphs.join("\n\n");
}

/** A state whose formatting plugin counts the times it reads the text. */
function counted(
  dialect: DialectName,
  text: string,
  extra: Plugin[] = [],
  options: Omit<SourceFormattingOptions, "dialect" | "read"> = {},
) {
  const counter = { reads: 0 };
  const schema = schemaFor(dialect);
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [
      sourceFormattingPlugin(dialect, {
        ...options,
        read: (source, name) => {
          counter.reads += 1;
          return readSource(source, name);
        },
      }),
      ...extra,
    ],
  });
  return { state, counter };
}

type PluginView = {
  update?: (view: EditorView, previous: EditorState) => void;
  destroy?: () => void;
};

/**
 * A view as far as the plugins' own views need one: each dispatch applied
 * and every plugin view told. A state with other plugins (TipTap's
 * `EditorContent` moved, as the full screen does) takes every plugin view
 * down and makes them again, as ProseMirror does.
 */
function mount(initial: EditorState) {
  let views: PluginView[] = [];
  const view = {
    state: initial,
    composing: false,
    isDestroyed: false,
    dispatch(tr: Transaction) {
      const previous = view.state;
      view.state = previous.apply(tr);
      for (const each of views)
        each.update?.(view as unknown as EditorView, previous);
    },
    takeDown() {
      for (const each of views) each.destroy?.();
      views = [];
    },
    makeViews() {
      views = view.state.plugins.flatMap((plugin) =>
        plugin.spec.view
          ? [plugin.spec.view(view as unknown as EditorView) as PluginView]
          : [],
      );
    },
    updateState(state: EditorState) {
      const previous = view.state;
      view.state = state;
      if (previous.plugins === state.plugins)
        for (const each of views)
          each.update?.(view as unknown as EditorView, previous);
      else {
        view.takeDown();
        view.makeViews();
      }
    },
  };
  view.makeViews();
  return view;
}

/** Each inline look drawn, with the characters under it. */
const looksOf = (state: EditorState) =>
  sourceFormattingKey
    .getState(state)!
    .set.find()
    .flatMap((decoration) => {
      const look = (
        decoration as unknown as { type: { attrs?: Record<string, string> } }
      ).type.attrs?.["data-look"];
      return look
        ? [`${look}:${state.doc.textBetween(decoration.from, decoration.to)}`]
        : [];
    });

const staleIn = (state: EditorState) =>
  sourceFormattingKey.getState(state)!.stale;

test("a long text moves its looks with each change and is read again after a pause", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { state, counter } = counted("review", longText(5000));
  assert.equal(counter.reads, 1);
  const before = looksOf(state);
  const view = mount(state);
  // Words typed at the start: every look moves with them, nothing is read.
  view.dispatch(view.state.tr.insertText("Oi. ", 1));
  assert.equal(counter.reads, 1);
  assert.equal(staleIn(view.state), true);
  assert.equal(drawnReading(view.state), null);
  assert.deepEqual(looksOf(view.state), before);
  t.mock.timers.tick(REREAD_DELAY - 1);
  assert.equal(counter.reads, 1);
  t.mock.timers.tick(1);
  assert.equal(counter.reads, 2);
  const drawn = drawnReading(view.state);
  assert.ok(drawn);
  assert.equal(drawn.text, sourceText(view.state.doc));
  assert.ok(drawn.text.startsWith("Oi. Uma linha"));

  // A short text is read on each change, as the compact fields always were.
  const short = counted("review", "um **dois**");
  const shortView = mount(atEnd(short.state));
  shortView.dispatch(shortView.state.tr.insertText("!"));
  assert.equal(short.counter.reads, 2);
  assert.ok(drawnReading(shortView.state));
  // Below a length of the caller's, too.
  const lower = counted("review", "um **dois**", [], { deferAbove: 5 });
  const lowerView = mount(atEnd(lower.state));
  lowerView.dispatch(lowerView.state.tr.insertText("!"));
  assert.equal(lower.counter.reads, 1);
  assert.equal(drawnReading(lowerView.state), null);
});

test("twenty keys in a 5000-character text read nothing until the typing pauses", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { state, counter } = counted("review", longText(5000));
  const view = mount(atEnd(state));
  // The text was read once, when it was loaded.
  assert.equal(counter.reads, 1);
  const keys = "vinte teclas seguida";
  assert.equal(keys.length, 20);
  for (const character of keys) {
    view.dispatch(view.state.tr.insertText(character));
    // Each key starts the wait again.
    t.mock.timers.tick(REREAD_DELAY - 20);
  }
  assert.equal(counter.reads, 1);
  t.mock.timers.tick(20);
  assert.equal(counter.reads, 2);
  assert.ok(drawnReading(view.state)!.text.endsWith(`meio.${keys}`));
});

test("while the drawing waits, a key's reading is the text as it is, read once", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { state, counter } = counted("review", longText(5000));
  const view = mount(atEnd(state));
  view.dispatch(view.state.tr.insertText(" **novo**"));
  assert.equal(drawnReading(view.state), null);
  const exact = sourceReadingOf(view.state);
  assert.ok(exact);
  assert.equal(exact.text, sourceText(view.state.doc));
  assert.ok(
    exact.spans.some(
      (span) =>
        span.format === "strong" &&
        exact.text.slice(span.innerFrom, span.innerTo) === "novo",
    ),
  );
  assert.equal(counter.reads, 2);
  // Ctrl+B on the new words acts on them as they are: it takes them out.
  const end = exact.text.length;
  const unwrapped = press(select(view.state, end - 6, end - 2), "strong");
  assert.ok(sourceText(unwrapped.doc).endsWith("meio. novo"));
  // Asked again, and by the pause's own reading, the text is not read again.
  assert.equal(sourceReadingOf(view.state), exact);
  t.mock.timers.tick(REREAD_DELAY);
  assert.equal(counter.reads, 2);
  assert.equal(drawnReading(view.state), exact);
});

test("a reading still owed is made by the plugin's next view, and a view taken down leaves no timer", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { state, counter } = counted("review", longText(5000));
  const view = mount(atEnd(state));
  view.dispatch(view.state.tr.insertText("x"));
  // TipTap's `EditorContent` moved (the full screen): the plugin views go...
  view.takeDown();
  t.mock.timers.tick(REREAD_DELAY * 2);
  assert.equal(counter.reads, 1);
  // ...and a plugin it registers reconfigures the state, keeping what each
  // plugin held, and makes every plugin view again.
  view.updateState(
    view.state.reconfigure({
      plugins: [
        ...view.state.plugins,
        new Plugin({ key: new PluginKey("moved") }),
      ],
    }),
  );
  assert.equal(staleIn(view.state), true);
  t.mock.timers.tick(REREAD_DELAY);
  assert.equal(counter.reads, 2);
  assert.equal(drawnReading(view.state)!.text, sourceText(view.state.doc));
});

test("a word being composed is never drawn again under the keyboard, at any length", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { state, counter } = counted("comment", "oi ");
  const view = mount(atEnd(state));
  view.composing = true;
  for (const character of "**a**")
    view.dispatch(
      view.state.tr.insertText(character).setMeta("composition", 1),
    );
  assert.equal(counter.reads, 1);
  assert.equal(drawnReading(view.state), null);
  assert.ok(!looksOf(view.state).includes("strong:a"));
  // The pause comes with the word still being composed: the reading waits.
  t.mock.timers.tick(REREAD_DELAY * 3);
  assert.equal(counter.reads, 1);
  view.composing = false;
  t.mock.timers.tick(REREAD_DELAY);
  assert.equal(counter.reads, 2);
  assert.ok(looksOf(view.state).includes("strong:a"));
});

test("a line break the browser wrote in a long text becomes a line, drawn after the pause", (t: TestContext) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const input = sourceInputPlugin({
    dialect: "review",
    multiline: true,
    max: () => null,
    onRefuse: () => {},
  });
  const { state, counter } = counted("review", longText(5000), [input]);
  const view = mount(atEnd(state));
  view.dispatch(view.state.tr.insertText("\nnova **linha**"));
  view.state.doc.forEach((line) => assert.ok(!line.textContent.includes("\n")));
  assert.ok(sourceText(view.state.doc).endsWith("meio.\nnova **linha**"));
  assert.equal(counter.reads, 1);
  t.mock.timers.tick(REREAD_DELAY);
  assert.equal(counter.reads, 2);
  assert.ok(looksOf(view.state).includes("strong:linha"));
});

test("the looks' classes come from the table given, a look left empty adding none", () => {
  const looks = {
    inline: { ...inlineLookClass, strong: "font-bold" },
    line: { ...lineLookClass, quote: "" },
  };
  const { state } = counted("review", "> **forte**", [], { looks });
  const attributes = (decoration: unknown) =>
    (decoration as { type: { attrs: Record<string, string> } }).type.attrs;
  const decorations = sourceFormattingKey.getState(state)!.set.find();
  const strong = decorations.find(
    (decoration) => attributes(decoration)["data-look"] === "strong",
  );
  assert.equal(attributes(strong).class, "font-bold");
  const quote = decorations.find(
    (decoration) => attributes(decoration)["data-looks"] === "quote",
  );
  assert.equal(attributes(quote).class, "");
});

test("a code block is highlighted once, wherever the typing moves it", () => {
  let calls = 0;
  const highlight = {
    codeLanguage,
    highlightCode: (value: string, language: string | null | undefined) => {
      calls += 1;
      return highlightCode(value, language);
    },
  };
  const block = "```ts\nconst a = 1;\n```";
  const runs = highlightRuns(
    readSource(block, "comment").codeBlocks[0],
    highlight,
  );
  assert.ok(runs.length);
  const before = "texto antes\n\n";
  const moved = highlightRuns(
    readSource(`${before}${block}`, "comment").codeBlocks[0],
    highlight,
  );
  assert.equal(calls, 1);
  assert.deepEqual(
    moved,
    runs.map((run) => ({
      ...run,
      from: run.from + before.length,
      to: run.to + before.length,
    })),
  );
  // Other code is highlighted for itself.
  highlightRuns(
    readSource("```ts\nlet b = 2;\n```", "comment").codeBlocks[0],
    highlight,
  );
  assert.equal(calls, 2);
});

const PARAGRAPH = { policy: "paragraph", canSend: () => false } as const;

/** A key through the keymap's DOM keydown, which runs before ProseMirror's. */
function domKey(
  state: EditorState,
  init: Partial<KeyboardEvent> = {},
  options: Partial<CompactKeymapOptions> = {},
) {
  let next = state;
  let prevented = false;
  let stopped = false;
  const plugin = compactKeymapPlugin({
    policy: "send",
    suggesting: () => false,
    canSend: () => true,
    send: () => {},
    finePointer: () => true,
    ...options,
  });
  const view = {
    get state() {
      return next;
    },
    composing: false,
    dispatch(tr: Transaction) {
      next = next.apply(tr);
    },
  };
  const taken = plugin.props.handleDOMEvents!.keydown!.call(
    plugin,
    view as never,
    {
      key: "Enter",
      keyCode: 13,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
      ...init,
    } as KeyboardEvent,
  );
  return { state: next, taken, prevented, stopped };
}

test("the long editor continues a quote on Enter, as typed, and ends it on an empty line", () => {
  let pressed = enter(atEnd(start("review", "> uma citação")), {}, PARAGRAPH);
  assert.equal(pressed.taken, true);
  assert.equal(sourceText(pressed.state.doc), "> uma citação\n> ");
  assert.deepEqual(caret(pressed.state), [16, 16]);
  pressed = enter(pressed.state, {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> uma citação\n");
  assert.equal(
    sourceText(type(pressed.state, "fora").doc),
    "> uma citação\nfora",
  );
  // A quote in a quote: its markers as typed, then one level at a time.
  pressed = enter(atEnd(start("review", "> > dentro")), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> > dentro\n> > ");
  pressed = enter(pressed.state, {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> > dentro\n> ");
  pressed = enter(pressed.state, {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> > dentro\n");
  // In the middle of a line, the rest goes on in the quote.
  pressed = enter(select(start("review", "> antes depois"), 8), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> antes \n> depois");
  // A list in a quote continues as a list.
  pressed = enter(atEnd(start("review", "> - um")), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "> - um\n> - ");
  // In a code block, and in the compact fields, Enter adds a plain line.
  pressed = enter(atEnd(start("review", "```\n> x")), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "```\n> x\n");
  pressed = enter(atEnd(start("note", "> citação")), {}, { policy: "break" });
  assert.equal(sourceText(pressed.state.doc), "> citação\n");
});

test("Shift+Enter in the long editor is a plain line, from the keys and from the DOM's keydown", () => {
  for (const text of ["- um", "1. um", "- [ ] um", "> um"]) {
    const pressed = enter(
      atEnd(start("review", text)),
      { shiftKey: true },
      PARAGRAPH,
    );
    assert.equal(pressed.taken, true, text);
    assert.equal(sourceText(pressed.state.doc), `${text}\n`, text);
    // Chrome for Android's way in: the DOM's keydown.
    const dom = domKey(
      atEnd(start("review", text)),
      { shiftKey: true },
      PARAGRAPH,
    );
    assert.deepEqual([dom.taken, dom.prevented], [true, true], text);
    assert.equal(sourceText(dom.state.doc), `${text}\n`, text);
  }
  // Enter itself is left to ProseMirror's keys, where it continues them.
  const plain = domKey(atEnd(start("review", "- um")), {}, PARAGRAPH);
  assert.deepEqual([plain.taken, plain.prevented], [false, false]);
  assert.equal(
    sourceText(enter(atEnd(start("review", "- um")), {}, PARAGRAPH).state.doc),
    "- um\n- ",
  );
});

test("Enter on an empty checklist item ends the list in the long editor; the compact fields continue it", () => {
  let pressed = enter(atEnd(start("review", "- [x] feito")), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "- [x] feito\n- [ ] ");
  pressed = enter(pressed.state, {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "- [x] feito\n");
  // A box typed by hand, with nothing after it, is an empty item too.
  pressed = enter(atEnd(start("review", "- um\n- [ ]")), {}, PARAGRAPH);
  assert.equal(sourceText(pressed.state.doc), "- um\n");
  // In the compact fields the box is the item's words, as before: a comment
  // shows it as text, and Enter writes the next marker under it.
  pressed = enter(atEnd(start("comment", "- um\n- [ ]")));
  assert.equal(sourceText(pressed.state.doc), "- um\n- [ ]\n- ");
  pressed = enter(atEnd(start("note", "- [x] ")), {}, { policy: "break" });
  assert.equal(sourceText(pressed.state.doc), "- [x] \n- ");
});

test("Backspace right after a list's or a quote's marker takes it away whole in the long editor", () => {
  const backspace = (
    state: EditorState,
    options: Partial<CompactKeymapOptions> = PARAGRAPH,
  ) => enter(state, { key: "Backspace", keyCode: 8 }, options);
  let pressed = backspace(atEnd(start("review", "- um\n- ")));
  assert.equal(pressed.taken, true);
  assert.equal(sourceText(pressed.state.doc), "- um\n");
  pressed = backspace(select(start("review", "- [ ] tarefa"), 6));
  assert.equal(sourceText(pressed.state.doc), "tarefa");
  assert.deepEqual(caret(pressed.state), [0, 0]);
  assert.equal(
    sourceText(backspace(select(start("review", "1. um"), 3)).state.doc),
    "um",
  );
  assert.equal(
    sourceText(backspace(select(start("review", "  - dentro"), 4)).state.doc),
    "  dentro",
  );
  // The box Enter writes for the next task, before anything follows it.
  assert.equal(
    sourceText(backspace(atEnd(start("review", "- [x] um\n- [ ] "))).state.doc),
    "- [x] um\n",
  );
  // A quote, one level at a time; a list in it, its own marker first.
  pressed = backspace(select(start("review", "> > citação"), 4));
  assert.equal(sourceText(pressed.state.doc), "> citação");
  assert.deepEqual(caret(pressed.state), [2, 2]);
  pressed = backspace(pressed.state);
  assert.equal(sourceText(pressed.state.doc), "citação");
  assert.equal(
    sourceText(backspace(select(start("review", "> - um"), 4)).state.doc),
    "> um",
  );
  // Anywhere else, in code, over a selection or in a compact field: the
  // editor's own Backspace, one character.
  assert.equal(backspace(select(start("review", "- um"), 3)).taken, false);
  assert.equal(
    backspace(select(start("review", "```\n- x\n```"), 6)).taken,
    false,
  );
  assert.equal(backspace(select(start("review", "- um"), 0, 2)).taken, false);
  assert.equal(
    backspace(atEnd(start("note", "- ")), { policy: "break" }).taken,
    false,
  );
  // A list in a footnote: its label stands before the marker.
  assert.equal(
    sourceText(
      backspace(select(start("review", "texto[^1]\n\n[^1]: - nota"), 19)).state
        .doc,
    ),
    "texto[^1]\n\n[^1]: nota",
  );
});

test("Backspace in a long text reads it only where a marker may stand before the caret", () => {
  const { state, counter } = counted("review", longText(5000));
  // A long text's drawing waits after a key, so a reading there is a parse
  // of the whole text.
  let next = type(atEnd(state), " fim");
  assert.equal(staleIn(next), true);
  assert.equal(counter.reads, 1);
  for (let press = 0; press < 10; press++) {
    assert.equal(
      enter(next, { key: "Backspace", keyCode: 8 }, PARAGRAPH).taken,
      false,
    );
    // ProseMirror's own Backspace: one character.
    const at = next.selection.from;
    next = next.apply(next.tr.delete(at - 1, at));
  }
  assert.equal(counter.reads, 1);
  // After a marker the text is read, once, and the marker goes whole.
  next = type(next, "\n\n- ");
  const pressed = enter(next, { key: "Backspace", keyCode: 8 }, PARAGRAPH);
  assert.equal(pressed.taken, true);
  assert.equal(counter.reads, 2);
  assert.ok(sourceText(pressed.state.doc).endsWith("||spoiler|| no\n\n"));
});

test("Escape with people listed closes the list and goes no further", () => {
  const people = new PluginKey<{ active: boolean }>("people");
  const suggestion = Suggestion({
    editor: { isEditable: true, view: { composing: false } } as never,
    pluginKey: people,
    char: "@",
    allowedPrefixes: null,
  });
  let state: EditorState;
  const keymap = compactKeymapPlugin({
    ...PARAGRAPH,
    suggesting: () => Boolean(people.getState(state)?.active),
    send: () => {},
    finePointer: () => true,
  });
  const schema = schemaFor("review");
  state = type(
    atEnd(
      EditorState.create({
        schema,
        doc: schema.nodeFromJSON(sourceJSON("oi ")),
        plugins: [sourceFormattingPlugin("review"), keymap, suggestion],
      }),
    ),
    "@an",
  );
  assert.equal(people.getState(state)?.active, true);
  const view = {
    get state() {
      return state;
    },
    composing: false,
    dispatch(tr: Transaction) {
      state = state.apply(tr);
    },
  } as never;
  const escape = () => {
    let prevented = false;
    let stopped = false;
    const event = {
      key: "Escape",
      keyCode: 27,
      shiftKey: false,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      isComposing: false,
      preventDefault: () => {
        prevented = true;
      },
      stopPropagation: () => {
        stopped = true;
      },
    } as unknown as KeyboardEvent;
    // ProseMirror's order: the DOM's keydown handlers, then each plugin's
    // `handleKeyDown` until one takes the key.
    const dom = Boolean(
      keymap.props.handleDOMEvents!.keydown!.call(keymap, view, event),
    );
    const taken =
      dom ||
      [keymap, suggestion].some((plugin) =>
        plugin.props.handleKeyDown?.call(plugin, view, event),
      );
    return { dom, taken, stopped, prevented };
  };
  assert.deepEqual(escape(), {
    dom: false,
    taken: true,
    stopped: true,
    prevented: false,
  });
  assert.equal(people.getState(state)?.active, false);
  // With nobody listed, Escape goes on (a dialog around the field closes).
  assert.deepEqual(escape(), {
    dom: false,
    taken: false,
    stopped: false,
    prevented: false,
  });
});

/** A paste through the plugin, as the browser hands it over. */
function paste(
  state: EditorState,
  plugin: Plugin,
  data: Record<string, string>,
) {
  let after = state;
  const view = {
    state,
    dispatch: (tr: Transaction) => {
      after = state.apply(tr);
    },
  } as unknown as EditorView;
  const event = {
    clipboardData: { getData: (kind: string) => data[kind] ?? "" },
  } as unknown as ClipboardEvent;
  const taken = plugin.props.handlePaste!.call(
    plugin,
    view,
    event,
    Slice.empty,
  );
  return { state: after, taken };
}

/** A drop from outside the field, at the text offset under the pointer. */
function drop(
  state: EditorState,
  plugin: Plugin,
  data: Record<string, string>,
  offset: number,
) {
  let after = state;
  const view = {
    state,
    dragging: null,
    editable: true,
    posAtCoords: () => ({ pos: positionOf(state.doc, offset), inside: -1 }),
    focus: () => {},
    dispatch: (tr: Transaction) => {
      after = state.apply(tr);
    },
  } as unknown as EditorView;
  const event = {
    dataTransfer: { getData: (kind: string) => data[kind] ?? "" },
    clientX: 0,
    clientY: 0,
    preventDefault: () => {},
  } as unknown as DragEvent;
  plugin.props.handleDOMEvents!.drop!.call(plugin, view, event);
  return after;
}

const inputFor = (dialect: DialectName) =>
  sourceInputPlugin({
    dialect,
    multiline: DIALECTS[dialect].multiline,
    max: () => null,
    onRefuse: () => {},
  });

test("a control character never comes in, pasted or dropped", () => {
  assert.equal(
    pastedText("a\u0000b\u0007c\td\u001be\u0085f\u007f\r\ng", true),
    "abc\tdef\ng",
  );
  assert.equal(pastedText("um\u000b\ndois\u000c", false), "um dois");
  for (const dialect of ["comment", "showcase"] as const) {
    const plugin = inputFor(dialect);
    const state = start(dialect, "", [plugin]);
    const pasted = paste(state, plugin, {
      "text/plain": "um\u0000 dois\u0008",
    });
    assert.equal(pasted.taken, true);
    assert.equal(sourceText(pasted.state.doc), "um dois");
    assert.equal(
      sourceText(
        drop(state, plugin, { "text/plain": "x\u0001y\u009f" }, 0).doc,
      ),
      "xy",
    );
  }
});

test("an address pasted over words makes them its link, where the page draws links", () => {
  const over = (
    dialect: DialectName,
    text: string,
    from: number,
    to: number,
    address = "https://uloggd.com/ana",
  ) => {
    const plugin = inputFor(dialect);
    return paste(select(start(dialect, text, [plugin]), from, to), plugin, {
      "text/plain": address,
    }).state;
  };
  for (const dialect of ["note", "review", "showcase"] as const) {
    const linked = over(
      dialect,
      "veja o site",
      7,
      11,
      " https://uloggd.com/ana\n",
    );
    const written = "veja o [site](https://uloggd.com/ana)";
    assert.equal(sourceText(linked.doc), written, dialect);
    assert.deepEqual(caret(linked), [written.length, written.length]);
  }
  // A bare `www.` address gets its scheme, or the page would read a path.
  assert.equal(
    sourceText(over("review", "o site", 2, 6, "www.uloggd.com").doc),
    "o [site](https://www.uloggd.com)",
  );
  assert.equal(
    sourceText(over("review", "me escreva", 3, 10, "mailto:oi@uloggd.com").doc),
    "me [escreva](mailto:oi@uloggd.com)",
  );
  // Elsewhere the address replaces the words, as any paste: in a comment,
  // whose page draws no link; in code; inside a link; across the edge of a
  // bold run; over two lines; and for words that are not an address.
  const replaced: Array<[DialectName, string, number, number, string]> = [
    ["comment", "veja o site", 7, 11, "veja o https://uloggd.com/ana"],
    ["review", "use `site` aqui", 5, 9, "use `https://uloggd.com/ana` aqui"],
    [
      "review",
      "[site](https://a.com)",
      1,
      5,
      "[https://uloggd.com/ana](https://a.com)",
    ],
    ["review", "**um dois** três", 5, 16, "**um https://uloggd.com/ana"],
    ["review", "um\ndois", 0, 7, "https://uloggd.com/ana"],
  ];
  for (const [dialect, text, from, to, written] of replaced)
    assert.equal(sourceText(over(dialect, text, from, to).doc), written, text);
  assert.equal(
    sourceText(over("review", "veja o site", 7, 11, "uloggd.com e mais").doc),
    "veja o uloggd.com e mais",
  );
  // A drop never makes a link: it goes in where the pointer is.
  const plugin = inputFor("review");
  const selected = select(start("review", "veja o site", [plugin]), 7, 11);
  assert.equal(
    sourceText(
      drop(selected, plugin, { "text/plain": "https://uloggd.com" }, 0).doc,
    ),
    "https://uloggd.comveja o site",
  );
});
