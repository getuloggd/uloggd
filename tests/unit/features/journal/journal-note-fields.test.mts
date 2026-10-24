import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { JourneyEntryEditor } from "@/features/journal/components/journey-day-editor.tsx";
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
