import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  JourneyDaySheet,
  JourneyEntryEditor,
  sessionDraftTitle,
} from "@/features/journal/components/journey-day-editor.tsx";
import { markdownPlainText } from "@/shared/text/markdown/plain-text";

/**
 * Journal notes in phase 3 of docs/architecture/rich-text.md: the day's
 * session, an entry's edit and a play session's close write the note in the
 * compact field (the `note` dialect, 1000), the page still draws it with the
 * review renderer, and what cannot draw Markdown (the share card, the page's
 * description) reads its words. The note written while a session runs stays
 * one plain line with the emoji button (the owner's decision D3).
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

function entryEditor(lang: "pt-BR" | "en" | "es", note: string | null) {
  return renderToStaticMarkup(
    createElement(JourneyEntryEditor, {
      day: "2026-10-05",
      session: {
        id: "3f6b5c1e-0000-4000-8000-000000000001",
        start: "2026-10-05",
        end: null,
        startedAt: null,
        createdAt: "2026-10-05T12:00:00Z",
        minutes: 95,
        note,
        marksStart: false,
        marksFinish: false,
        spoilers: false,
        visibility: "PUBLIC",
        commentsScope: "EVERYONE",
        journeyId: null,
      },
      journeyTitle: "Primeira run",
      lang,
      pending: false,
      onBack: () => {},
      onSave: async () => "saved" as const,
    }),
  );
}

test("a day's session writes its note in the compact field, named in every language", () => {
  for (const [lang, label] of [
    ["pt-BR", "O que rolou na sessão"],
    ["en", "What happened"],
    ["es", "Qué pasó"],
  ] as const) {
    const html = entryEditor(lang, "Derrotei o **chefe**");
    // The server draws the compact field (its own markup is its own): the
    // note in a control named for the form, labelled, with the note
    // dialect's limit for an entry.
    assert.match(html, /\sdata-compact-field=""/, lang);
    const control =
      /<(?:textarea|input)(?=[^>]*\sid="diary-note")(?=[^>]*\sname="note")(?=[^>]*\saria-labelledby="([^"]+)")[^>]*>/.exec(
        html,
      );
    assert.ok(control, `${lang}: the note's control, named "note"`);
    assert.match(
      html,
      new RegExp(`<label id="${control[1]}"[^>]*>${label}</label>`),
      lang,
    );
    assert.match(html, />Derrotei o \*\*chefe\*\*</, lang);
    assert.match(html, />20\/1000</, lang);
  }
});

test("the day's session and the session's close save the editor's checked text", async () => {
  const [day, bar] = await Promise.all([
    read("src/features/journal/components/journey-day-editor.tsx"),
    read("src/features/play/components/play-session-bar.tsx"),
  ]);
  // The day's form reads the note from `FormData`: the editor's hidden
  // input, checked on submit (a refused save stops the submit), or the
  // textarea's while the field is still one. Not the state as typed.
  assert.match(
    day,
    /onSubmit=\{\(event\) => \{\s*event\.preventDefault\(\);\s*const written = new FormData\(event\.currentTarget\)\.get\("note"\);\s*void submit\(/,
  );
  assert.match(day, /async function submit\(written: string\)/);
  assert.match(day, /note: written,/);
  // The session's close is no form: it asks its field for the text to
  // save, sends nothing when the editor refuses it, and sends what it
  // answered, trimmed as before.
  assert.match(bar, /saveRef=\{noteSave\}/);
  assert.match(
    bar,
    /const written: SaveResult = noteSave\.current\?\.\(\) \?\? \{\s*ok: true,\s*text: note,\s*\};\s*if \(!written\.ok\) return;\s*const closingNote = written\.text\.trim\(\);/,
  );
  assert.match(bar, /\.\.\.\(closingNote \? \{ note: closingNote \} : \{\}\)/);
  assert.doesNotMatch(bar, /note\.trim\(\) \? \{ note: note\.trim\(\) \}/);
});

test("the note written while a session runs stays one plain line with the emoji button", async () => {
  const bar = await read("src/features/play/components/play-session-bar.tsx");
  const form = bar.slice(
    bar.indexOf('className="play-bar-add"'),
    bar.indexOf("</form>", bar.indexOf('className="play-bar-add"')),
  );
  assert.match(
    form,
    /<EmojiInput\s[\s\S]*?ref=\{field\}[\s\S]*?value=\{draft\}/,
  );
  assert.doesNotMatch(form, /<input\b/);
  assert.doesNotMatch(form, /<CompactField\b/);
  // Named for the kind pressed beside it, as its button is, not by its
  // placeholder alone.
  assert.match(
    form,
    /<EmojiInput\s[\s\S]*?aria-label=\{kindLabel\(kind, lang\)\}[\s\S]*?\/>/,
  );
  for (const kind of ["NOTE", "PROGRESS", "STOP"])
    assert.match(
      form,
      new RegExp(`aria-label=\\{kindLabel\\("${kind}", lang\\)\\}`),
      kind,
    );
  const names = /function kindLabel\([\s\S]*?\n\}/.exec(bar)?.[0] ?? "";
  for (const words of [
    'tri(lang, "Anotação", "Note", "Nota")',
    'tri(lang, "Onde cheguei", "Progress", "Progreso")',
    'tri(lang, "Parei aqui", "Stopped here", "Paré aquí")',
  ])
    assert.ok(names.includes(words), words);
});

test("the bar, in every platform page's layout, loads its fields only once a session is open", async () => {
  const bar = await read("src/features/play/components/play-session-bar.tsx");
  // Neither field is imported up front: each is a chunk of its own,
  // asked for when a session is there.
  assert.doesNotMatch(
    bar,
    /^import\s[^;]*\bfrom\s+"@\/components\/shared\/rich-text\/(?:compact-field|emoji-input)"/m,
  );
  assert.match(
    bar,
    /const CompactField = dynamic\(\s*\(\) => loadCompactField\(\)\.then\(\(module\) => module\.CompactField\),\s*\{ ssr: false \},?\s*\)/,
  );
  assert.match(
    bar,
    /const EmojiInput = dynamic\(\s*\(\) => loadEmojiInput\(\)\.then\(\(module\) => module\.EmojiInput\),/,
  );
  assert.match(
    bar,
    /if \(!hasSession\) return;\s*void loadEmojiInput\(\)\.catch\(\(\) => \{\}\);\s*void loadCompactField\(\)\.catch\(\(\) => \{\}\);/,
  );
});

function daySheet(lang: "pt-BR" | "en" | "es") {
  const session = (
    id: number,
    note: string | null,
    noteText: string | null,
  ) => ({
    id: `3f6b5c1e-0000-4000-8000-00000000000${id}`,
    start: "2026-10-05",
    end: null,
    startedAt: null,
    createdAt: "2026-10-05T12:00:00Z",
    minutes: 30,
    note,
    noteText,
    marksStart: false,
    marksFinish: false,
    spoilers: false,
    visibility: "PUBLIC" as const,
    commentsScope: "EVERYONE" as const,
    journeyId: null,
  });
  return renderToStaticMarkup(
    createElement(JourneyDaySheet, {
      day: "2026-10-05",
      sessions: [
        session(
          1,
          "Derrotei o **chefe** da `torre`",
          "Derrotei o chefe da torre",
        ),
        session(2, "||tudo é spoiler||", null),
        session(3, null, null),
      ],
      journeyTitle: "Primeira run",
      lang,
      pending: false,
      onBack: () => {},
      onEdit: () => {},
      onCreate: () => {},
      onRemoveDay: async () => true,
    }),
  );
}

test("the day's list of entries draws a note's words, read on the server, never its Markdown", async () => {
  for (const [lang, withNote, without] of [
    ["pt-BR", "Registro com anotação", "Registro sem anotação"],
    ["en", "Entry with a note", "Entry without a note"],
    ["es", "Registro con nota", "Registro sin nota"],
  ] as const) {
    const html = daySheet(lang);
    const titles = Array.from(
      html.matchAll(/<strong>([^<]*)<\/strong>/g),
      (match) => match[1],
    );
    // A note with words, one with none left (all spoiler), and none.
    assert.ok(titles.includes("Derrotei o chefe da torre"), lang);
    assert.ok(titles.includes(withNote), lang);
    assert.ok(titles.includes(without), lang);
    assert.doesNotMatch(html, /\*\*|`|\|\||tudo é spoiler/, lang);
  }
  // The game page reads the words, in the note dialect the page draws it in.
  const page = await read("src/app/[lang]/(platform)/game/[slug]/page.tsx");
  assert.match(
    page,
    /noteText: markdownPlainText\(entry\.note, "note"\) \|\| null,/,
  );
});

test("a session draft's title is never Markdown: the note's words when they read the same, otherwise the journey", async () => {
  assert.equal(
    sessionDraftTitle("Derrotei o chefe", "Primeira run"),
    "Derrotei o chefe",
  );
  assert.equal(
    sessionDraftTitle("  linha um\n\nlinha dois ", "Primeira run"),
    "linha um linha dois",
  );
  assert.equal(sessionDraftTitle("", "Primeira run"), "Primeira run");
  assert.equal(sessionDraftTitle(" \n ", "Primeira run"), "Primeira run");
  for (const marked of [
    "Derrotei o **chefe**",
    "_quase_ lá",
    "o `código`",
    "um \\* solto",
    "o chefe é ||o pai||",
    "[a ponte](https://example.com)",
    "<b>forte</b>",
    "AT&amp;T",
    "# Torre",
    "> citado",
    "- um\n- dois",
    "texto\n1. primeiro",
    "Torre\n===",
    "texto\n\n    código",
  ])
    assert.equal(
      sessionDraftTitle(marked, "Primeira run"),
      "Primeira run",
      marked,
    );
  // A number or a hash that starts no heading reads as words.
  assert.equal(sessionDraftTitle("#1 do ranking", "R"), "#1 do ranking");
  // A mention reads the same as plain words.
  assert.equal(sessionDraftTitle("com @ana", "R"), "com @ana");
  // Eighty code points, an emoji never cut in half.
  const long = "🎮".repeat(100);
  assert.equal(sessionDraftTitle(long, "R"), "🎮".repeat(80));
  // The day's session saves its draft under that title.
  const day = await read(
    "src/features/journal/components/journey-day-editor.tsx",
  );
  assert.match(day, /\.save\(sessionDraftTitle\(note, journeyTitle\), \{/);
  assert.doesNotMatch(day, /note\.trim\(\)\.slice\(0, 80\)/);
});

test("the entry's share card and description read the note's words, not its Markdown", async () => {
  const [page, card] = await Promise.all([
    read("src/app/[lang]/(platform)/entry/[id]/page.tsx"),
    read("src/app/[lang]/(platform)/entry/[id]/opengraph-image.tsx"),
  ]);
  // Read first, cut after, so the cut never leaves a marker open.
  assert.match(
    page,
    /markdownPlainText\(entry\.note, "note"\)\.slice\(0, 160\)/,
  );
  assert.doesNotMatch(page, /entry\.note\?\.slice/);
  assert.match(card, /clamp\(markdownPlainText\(entry\.note, "note"\), 130\)/);
  assert.doesNotMatch(card, /clamp\(entry\.note/);
  // As the page draws it: the review renderer's reading.
  assert.equal(
    markdownPlainText(
      "## Torre\nDerrotei o **chefe** e [a ponte](https://example.com) ||caiu||.",
      "note",
    ),
    "Torre Derrotei o chefe e a ponte … .",
  );
  assert.equal(markdownPlainText("||tudo é spoiler||", "note"), "");
});
