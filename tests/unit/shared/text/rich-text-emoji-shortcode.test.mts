import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Editor, getSchema } from "@tiptap/core";
import type { Schema } from "@tiptap/pm/model";
import {
  EditorState,
  TextSelection,
  type Plugin,
  type Transaction,
} from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import { Suggestion } from "@tiptap/suggestion";
import {
  emojiById,
  loadEmojiData,
  searchEmoji,
  type EmojiFound,
} from "@/components/shared/rich-text/emoji-data";
import {
  createEmojiStore,
  emojiSuggestion,
  emojiSuggestionKey,
  findEmojiQuery,
  writeEmoji,
} from "@/components/shared/rich-text/emoji-suggestion";
import {
  positionOf,
  sourceDocument,
  sourceJSON,
  sourceText,
} from "@/components/shared/rich-text/extensions/source-document";
import {
  emojiShortcodePlugin,
  SourceEmoji,
} from "@/components/shared/rich-text/extensions/source-emoji";
import {
  inSourceCode,
  SourceFormatting,
  sourceFormattingPlugin,
} from "@/components/shared/rich-text/extensions/source-formatting";
import { DIALECTS, type DialectName } from "@/shared/text/markdown/dialects";

/**
 * Emoji by `:`, as Discord offers them (the owner's request of 2026-10-24,
 * docs/architecture/rich-text.md, section 5): `:` and two letters of a
 * shortcode list the emoji it names, the one picked is written as the
 * emoji, and a whole `:shortcode:` typed out becomes its emoji. Never after
 * a word (`12:30`, `http:`), never in code, never while a word is being
 * composed. The text stores the emoji itself.
 */

const LONG_DASH = String.fromCharCode(0x2014);
const data = await loadEmojiData();
const codes = (query: string) =>
  searchEmoji(query, data).map((found) => found.shortcode);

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

/** A field holding `text`, read as `dialect`, the caret at its end. */
function field(dialect: DialectName, text: string, extra: Plugin[] = []) {
  const schema = schemaFor(dialect);
  const state = EditorState.create({
    schema,
    doc: schema.nodeFromJSON(sourceJSON(text)),
    plugins: [sourceFormattingPlugin(dialect), ...extra],
  });
  return state.apply(
    state.tr.setSelection(
      TextSelection.create(state.doc, state.doc.content.size - 1),
    ),
  );
}

/** Typing, key by key: a character inserted, a line break a new line. */
function type(state: EditorState, text: string) {
  let next = state;
  for (const character of text)
    next = next.apply(
      character === "\n"
        ? next.tr.split(next.selection.from)
        : next.tr.insertText(character),
    );
  return next;
}

test("a shortcode's first letters list the emoji it starts, the shortest first", () => {
  assert.deepEqual(searchEmoji("fi", data)[0], {
    id: "fire",
    shortcode: "fire",
    native: "🔥",
  });
  assert.deepEqual(codes("fi").slice(0, 4), ["fire", "fish", "fist", "five"]);
  // The shortcodes starting with it, then those holding it.
  const jo = codes("jo");
  assert.deepEqual(jo.slice(0, 3), ["joy", "joy_cat", "joystick"]);
  const starts = jo.map((code) => code.startsWith("jo"));
  assert.deepEqual(
    starts,
    [...starts].sort((a, b) => Number(b) - Number(a)),
  );
  assert.ok(jo.includes("banjo"));
  // An alias is a shortcode too.
  assert.deepEqual(
    searchEmoji("thumbs", data).map((found) => [found.native, found.shortcode]),
    [
      ["👍", "thumbsup"],
      ["👎", "thumbsdown"],
    ],
  );
  assert.equal(searchEmoji("+1", data)[0]?.native, "👍");
  // A keyword finds its emoji after every shortcode that holds the query.
  const hot = searchEmoji("hot", data);
  const fire = hot.findIndex((found) => found.native === "🔥");
  assert.ok(fire > 0, "🔥 is hot");
  assert.ok(
    hot.slice(0, fire).every((found) => found.shortcode.includes("hot")),
  );
  // Eight at most, in either case, the same order every time.
  assert.equal(searchEmoji("a", data).length, 8);
  assert.deepEqual(searchEmoji("FI", data), searchEmoji("fi", data));
  assert.deepEqual(codes("sm"), codes("sm"));
  assert.deepEqual(searchEmoji("zzqx", data), []);
  assert.deepEqual(searchEmoji("", data), []);
});

test("a whole shortcode names its emoji, by its id or an alias, and nothing else", () => {
  assert.equal(emojiById("fire", data)?.native, "🔥");
  assert.equal(emojiById("Fire", data)?.native, "🔥");
  assert.equal(emojiById("thumbsup", data)?.native, "👍");
  assert.equal(emojiById("+1", data)?.native, "👍");
  // The default skin, with no tone.
  assert.equal(emojiById("wave", data)?.native, "👋");
  for (const none of [
    "notreal",
    "constructor",
    "__proto__",
    "toString",
    "hasOwnProperty",
    "",
  ])
    assert.equal(emojiById(none, data), null, none);
});

test("the list opens where a shortcode may start: a line's start, a space, an opening mark, an emoji", () => {
  const schema = schemaFor("comment");
  const queryAt = (text: string) => {
    const doc = schema.nodeFromJSON(sourceJSON(text));
    return findEmojiQuery(doc.resolve(doc.content.size - 1));
  };
  assert.deepEqual(queryAt(":fi"), {
    range: { from: 1, to: 4 },
    query: "fi",
    text: ":fi",
  });
  assert.deepEqual(queryAt("oi :fi")?.range, { from: 4, to: 7 });
  for (const opens of [
    "oi :fi",
    "(:fi",
    "[:fi",
    '":fi',
    "«:fi",
    "**:fi",
    "||:fi",
    "~~:fi",
    "🔥:fi",
    "❤️:fi",
    "👍🏽:fi",
    "🇧🇷:fi",
    "1️⃣:fi",
    "linha\n:fi",
    `${"x".repeat(500)} :fi`,
  ])
    assert.equal(queryAt(opens)?.query, "fi", opens);
  assert.equal(queryAt(":+1")?.query, "+1");
  assert.equal(queryAt(":-1")?.query, "-1");
  for (const stays of [
    "12:30",
    "às 12:30",
    "http:ab",
    "oi:fi",
    "::fi",
    ":::info",
    ":f",
    ":",
    ":fi ok",
    // An emoticon stays one.
    ":-D",
    "oi :-p",
    ":_x",
  ])
    assert.equal(queryAt(stays), null, stays);
});

test("never in code as the page reads it, nor while a word is being composed", () => {
  const options = emojiSuggestion(
    createEmojiStore(),
    emojiSuggestionKey(),
    inSourceCode,
  );
  assert.equal(options.char, ":");
  assert.equal(options.minQueryLength, 2);
  const allow = (state: EditorState, offset: number, composing = false) =>
    options.allow!({
      editor: { view: { composing } } as never,
      state,
      range: {
        from: positionOf(state.doc, offset),
        to: positionOf(state.doc, offset + 3),
      },
    });
  assert.equal(allow(field("comment", ":fi"), 0), true);
  assert.equal(allow(field("comment", ":fi"), 0, true), false);
  assert.equal(allow(field("comment", "`:fi`"), 1), false);
  assert.equal(allow(field("comment", "```\n:fi"), 4), false);
  assert.equal(allow(field("comment", "```\n:fi\n```\n:fi"), 12), true);
});

test("the list follows the typing: on at `:fi`, off after a word, in code or under two letters", () => {
  const typed = (dialect: DialectName, text: string) => {
    const key = emojiSuggestionKey();
    const suggestion = Suggestion({
      editor: { isEditable: true, view: { composing: false } } as never,
      ...emojiSuggestion(createEmojiStore(), key, inSourceCode),
    });
    const state = type(field(dialect, "", [suggestion]), text);
    return key.getState(state) as { active: boolean; query: string | null };
  };
  const open = typed("comment", "oi :fi");
  assert.equal(open.active, true);
  assert.equal(open.query, "fi");
  assert.equal(typed("comment", "oi :fire").query, "fire");
  assert.equal(typed("comment", "oi :f").active, false);
  assert.equal(typed("comment", "às 12:30").active, false);
  assert.equal(typed("comment", "oi :fi e").active, false);
  assert.equal(typed("comment", "```\n:fi").active, false);
  // The one-line thought and a caption list them too.
  assert.equal(typed("thought", ":fi").active, true);
  assert.equal(typed("caption", "foto :fi").active, true);
});

test("Enter or Tab writes the highlighted emoji, with one space after it", () => {
  const store = createEmojiStore();
  const picked: string[] = [];
  const command = (emoji: EmojiFound) => picked.push(emoji.native);
  store.update({
    query: "fi",
    items: searchEmoji("fi", data),
    loading: false,
    command,
  });
  assert.equal(store.getSnapshot().open, true);
  assert.equal(store.getSnapshot().active, 0);
  assert.equal(store.keyDown("ArrowUp"), true);
  assert.equal(store.getSnapshot().active, 7);
  store.keyDown("Home");
  store.keyDown("ArrowDown");
  assert.equal(store.keyDown("Enter"), true);
  assert.deepEqual(picked, ["🐟"]);
  assert.equal(store.keyDown("Tab"), true);
  assert.deepEqual(picked, ["🐟", "🐟"]);
  // Escape is the plugin's own; other keys are the text's.
  assert.equal(store.keyDown("Escape"), false);
  assert.equal(store.keyDown("r"), false);
  // While the next query is searched, the last emoji stay listed and Enter
  // waits for the new ones.
  store.update({ query: "fir", items: [], loading: true, command });
  assert.equal(store.getSnapshot().open, true);
  assert.equal(store.keyDown("Enter"), true);
  assert.deepEqual(picked, ["🐟", "🐟"]);
  store.close();
  assert.equal(store.getSnapshot().open, false);
  assert.equal(store.keyDown("Enter"), false);

  // What picking writes: the emoji in place of `:fi`, the caret after one
  // space, a space already there kept rather than doubled.
  for (const [before, after] of [
    ["oi :fi", "oi 🔥 "],
    ["oi :fi tudo", "oi 🔥 tudo"],
    ["oi :fitudo", "oi 🔥 tudo"],
  ]) {
    const state = field("comment", before);
    const caret = positionOf(state.doc, 6);
    const at = state.apply(
      state.tr.setSelection(TextSelection.create(state.doc, caret)),
    );
    const next = at.apply(writeEmoji(at.tr, { from: 4, to: caret }, "🔥"));
    assert.equal(sourceText(next.doc), after, before);
    assert.equal(next.selection.from, positionOf(next.doc, "oi 🔥 ".length));
  }
});

/** The closing `:` typed, as ProseMirror hands typed text to a plugin. */
function typeText(
  state: EditorState,
  plugin: Plugin,
  text: string,
  composing = false,
) {
  let after = state;
  const view = {
    get state() {
      return after;
    },
    composing,
    dispatch: (tr: Transaction) => {
      after = after.apply(tr);
    },
  } as unknown as EditorView;
  const { from, to } = state.selection;
  const taken = Boolean(
    plugin.props.handleTextInput?.call(plugin, view, from, to, text, () =>
      state.tr.insertText(text, from, to),
    ),
  );
  if (!taken) after = state.apply(state.tr.insertText(text, from, to));
  return { text: sourceText(after.doc), taken };
}

test("a whole :shortcode: becomes its emoji as its closing colon is typed, and the text stores the emoji", () => {
  const plugin = emojiShortcodePlugin({ inCode: inSourceCode });
  const closed = (text: string, composing = false) =>
    typeText(field("comment", text, [plugin]), plugin, ":", composing);
  assert.deepEqual(closed("oi :fire"), { text: "oi 🔥", taken: true });
  assert.equal(closed(":thumbsup").text, "👍");
  assert.equal(closed(":FIRE").text, "🔥");
  assert.equal(closed(":x").text, "❌");
  // Back to back, as Discord writes them.
  assert.equal(closed("🔥:fire").text, "🔥🔥");
  // What names no emoji, or stands after a word, stays as typed.
  assert.deepEqual(closed("oi :notreal"), {
    text: "oi :notreal:",
    taken: false,
  });
  assert.equal(closed(":constructor").text, ":constructor:");
  assert.equal(closed("12:fire").text, "12:fire:");
  assert.equal(closed("http:fire").text, "http:fire:");
  assert.equal(closed("::fire").text, "::fire:");
  assert.equal(closed("oi :fire ").text, "oi :fire :");
  // Not in code, and not while a word is being composed. A lone backtick
  // opens no code, as on the page.
  assert.equal(closed("```\n:fire").text, "```\n:fire:");
  const code = field("comment", "` :fire`", [plugin]);
  const inCode = code.apply(
    code.tr.setSelection(
      TextSelection.create(code.doc, positionOf(code.doc, 7)),
    ),
  );
  assert.equal(typeText(inCode, plugin, ":").text, "` :fire:`");
  assert.equal(closed("` :fire").text, "` 🔥");
  assert.equal(closed("oi :fire", true).text, "oi :fire:");
  // A keyboard can hand over the end of a word and its colon at once.
  assert.equal(
    typeText(field("comment", "oi :fir", [plugin]), plugin, "e:").text,
    "oi 🔥",
  );
  assert.equal(
    typeText(field("comment", "oi ", [plugin]), plugin, ":fire:").text,
    "oi 🔥",
  );
  // Before the emoji are here, the colon is typed as it is.
  const waiting = emojiShortcodePlugin({
    inCode: inSourceCode,
    data: () => null,
  });
  assert.equal(
    typeText(field("comment", ":fire", [waiting]), waiting, ":").text,
    ":fire:",
  );
});

test("the emoji are fetched from the `:` that may begin a shortcode, even while a word is composed", () => {
  let asked = 0;
  const plugin = emojiShortcodePlugin({
    inCode: inSourceCode,
    load: () => void asked++,
  });
  const fetches = (text: string, typed: string, composing = false) => {
    asked = 0;
    const result = typeText(
      field("comment", text, [plugin]),
      plugin,
      typed,
      composing,
    );
    // Asking for them never changes what is typed.
    if (composing) assert.equal(result.text, text + typed);
    return asked > 0;
  };
  // The `:` itself, where a shortcode may start.
  assert.equal(fetches("", ":"), true);
  assert.equal(fetches("oi ", ":"), true);
  assert.equal(fetches("(", ":"), true);
  assert.equal(fetches("🔥", ":"), true);
  // A keyboard that composes every letter (Gboard): the colon or the
  // letters, while composing, still ask for them.
  assert.equal(fetches("oi ", ":", true), true);
  assert.equal(fetches("oi :", "f", true), true);
  assert.equal(fetches("oi :f", "ir", true), true);
  // A whole shortcode handed over at once.
  assert.equal(fetches("oi ", ":fire:"), true);
  // A colon that begins no shortcode asks for nothing.
  for (const [text, typed] of [
    ["12", ":"],
    ["http", ":"],
    ["oi", ":"],
    ["::", "f"],
    ["12:", "3"],
    ["oi", " "],
  ])
    assert.equal(fetches(text, typed), false, text + typed);
});

test("SourceEmoji brings both to the editor, and the compact field registers it", async () => {
  const key = emojiSuggestionKey();
  // No document in Node: the editor runs headless, on its state alone.
  const editor = new Editor({
    element: null,
    extensions: [
      ...sourceDocument(true),
      SourceFormatting.configure({ dialect: "comment" }),
      SourceEmoji.configure({
        suggestion: emojiSuggestion(createEmojiStore(), key, inSourceCode),
        inCode: inSourceCode,
      }),
    ],
    content: sourceJSON(""),
  });
  try {
    editor.view.updateState(
      editor.state.reconfigure({ plugins: editor.extensionManager.plugins }),
    );
    const keyIn = (character: string) => {
      const { from, to } = editor.state.selection;
      const taken = editor.state.plugins.some((plugin) =>
        plugin.props.handleTextInput?.call(
          plugin,
          editor.view,
          from,
          to,
          character,
          () => editor.state.tr.insertText(character, from, to),
        ),
      );
      if (!taken) editor.view.dispatch(editor.state.tr.insertText(character));
    };
    for (const character of "olha :fi") keyIn(character);
    assert.equal(
      (key.getState(editor.state) as { active: boolean }).active,
      true,
    );
    for (const character of "re:") keyIn(character);
    assert.equal(sourceText(editor.state.doc), "olha 🔥");
    assert.equal(
      (key.getState(editor.state) as { active: boolean }).active,
      false,
    );
  } finally {
    editor.destroy();
  }

  const compact = await readFile(
    "src/components/shared/rich-text/compact-editor.tsx",
    "utf8",
  );
  assert.match(
    compact,
    /SourceEmoji\.configure\(\{\s*suggestion: emojiSuggestion\(emoji\.store, emoji\.key, inSourceCode\),\s*inCode: inSourceCode,\s*\}\)/,
  );
  assert.match(
    compact,
    /suggesting: \(\) =>\s*mentions\.store\.getSnapshot\(\)\.open \|\| emoji\.store\.getSnapshot\(\)\.open/,
  );
  assert.match(compact, /<EmojiSuggestions\s/);
});

test("the emoji come by `import()` alone, and the list speaks three languages", async () => {
  const read = (file: string) =>
    readFile(`src/components/shared/rich-text/${file}`, "utf8");
  const loader = await read("emoji-data.ts");
  assert.match(
    loader,
    /import\("@emoji-mart\/data\/sets\/15\/twitter\.json"\)/,
  );
  // Its types only, statically: the data stays out of the editor's chunk.
  assert.match(
    loader,
    /^import type \{ EmojiMartData \} from "@emoji-mart\/data";$/m,
  );
  for (const file of [
    "emoji-data.ts",
    "emoji-suggestion.ts",
    "emoji-suggestions.tsx",
    "extensions/source-emoji.ts",
  ]) {
    const source = await read(file);
    assert.doesNotMatch(source, /from "emoji-mart"|\.\/emoji-picker"/, file);
    assert.doesNotMatch(source, /^import [^t].*\.json"/m, file);
    assert.ok(!source.includes(LONG_DASH), file);
  }
  const list = await read("emoji-suggestions.tsx");
  for (const words of [
    "Emojis para inserir",
    "Emoji to insert",
    "Emojis para insertar",
    "Nenhum emoji encontrado",
    "No emoji found",
    "Ningún emoji encontrado",
  ])
    assert.ok(list.includes(`"${words}"`), words);
});
