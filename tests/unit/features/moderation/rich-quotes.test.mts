import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  loadRichText,
  RichText,
} from "@/components/shared/rich-text/lazy-rich-text";
import { ReportTarget } from "@/features/moderation/components/report-target";
import {
  BIO_EXCERPT_CUT,
  bioExcerpt,
} from "@/features/moderation/server/target-excerpt";
import type { CaseTarget } from "@/features/moderation/types";

// The quotes are drawn through the lazy boundary, whose renderer the server
// loads as the module is read; here it is waited for, as no request has to.
await loadRichText();

/**
 * The console quotes a reported text as its page draws it (phase 3 of
 * docs/architecture/rich-text.md): a bio in the bio dialect, a list's
 * description and a shot's or a clip's caption in the caption dialect, as
 * comments already were. It used to print them as written, so a moderator
 * read `**` where the reader saw bold. A review and a session's note stay
 * as written, and so do the moderators' own notes.
 */

const COMPONENTS = "src/features/moderation/components";
const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

function render(target: Partial<CaseTarget> & { kind: string }) {
  return renderToStaticMarkup(
    createElement(ReportTarget, {
      target: { id: "t1", exists: true, deleted: false, ...target },
      reason: "SPAM",
      lang: "pt-BR",
      full: true,
    }),
  ).replace(/<!-- -->/g, "");
}

test("a reported bio is drawn as the profile draws it", () => {
  const html = render({
    kind: "PROFILE",
    username: "diego",
    title: "Diego",
    body: "Gosto de **RPG** e de _luta_, fala com @alguem\n\nsegunda parte",
  });
  assert.match(html, /<strong>RPG<\/strong>/);
  assert.match(html, /<em>luta<\/em>/);
  assert.match(html, /<a class="user-mention" href="\/pt-BR\/u\/alguem">/);
  assert.match(html, /<p>segunda parte<\/p>/);
  assert.match(html, /data-rich-text=""/);
  assert.doesNotMatch(html, /\*\*|whitespace-pre-line/);
});

test("a list's description and a shot's caption are drawn as their pages draw them", () => {
  const list = render({
    kind: "LIST",
    title: "Favoritos",
    list_kind: "COLLECTION",
    body: "Os **melhores** do ano",
  });
  assert.match(list, /<strong>melhores<\/strong>/);
  assert.doesNotMatch(list, /\*\*/);
  // The list's name stays its own words.
  assert.match(list, />Favoritos<\/strong>/);

  const shot = render({
    kind: "SCREENSHOT",
    image_url: "/test/shot.avif",
    width: 1280,
    height: 720,
    body: "Olha esse _chefe_ e `isso`",
  });
  assert.match(shot, /<em>chefe<\/em>/);
  assert.match(shot, /<code[^>]*>isso<\/code>/);
  assert.doesNotMatch(shot, /_chefe_/);
});

test("a review and a session's note stay as written", () => {
  for (const kind of ["REVIEW", "DIARY"]) {
    const html = render({ kind, body: "um **negrito** cru" });
    assert.match(html, /um \*\*negrito\*\* cru/, kind);
    assert.doesNotMatch(html, /<strong>negrito<\/strong>|data-rich-text/, kind);
  }
});

test("the removal's confirmation and an account's content draw the same texts the same way", async () => {
  const dialogs = await read(`${COMPONENTS}/moderation-dialogs.tsx`);
  const quoted = /const QUOTE_DIALECTS[^=]*= \{([^}]*)\}/.exec(dialogs)?.[1];
  assert.ok(quoted, "the removal names the dialect of each kind");
  for (const [kind, dialect] of [
    ["PROFILE_COMMENT", "comment"],
    ["CONTENT_COMMENT", "comment"],
    ["LIST", "caption"],
    ["SCREENSHOT", "caption"],
  ])
    assert.match(quoted, new RegExp(`${kind}: "${dialect}"`), kind);
  assert.doesNotMatch(quoted, /REVIEW|DIARY/);
  assert.match(dialogs, /dialect=\{dialect\}/);

  // A list's row holds its name, which is plain; a shot's its description.
  const accounts = await read(`${COMPONENTS}/account-panel.tsx`);
  const drawn = /const DRAWN_KINDS[^=]*=\s*\{([^}]*)\}/.exec(accounts)?.[1];
  assert.ok(drawn, "the account's content names the dialect of each kind");
  assert.match(drawn, /SCREENSHOT: "caption"/);
  assert.match(drawn, /PROFILE_COMMENT: "comment"/);
  assert.doesNotMatch(drawn, /LIST|REVIEW|DIARY/);
});

test("the moderators' own notes stay as written", async () => {
  // The internal notes are text a moderator typed for another moderator:
  // printed as they are, after their label, never handed to a renderer.
  const detail = await read(`${COMPONENTS}/case-detail.tsx`);
  assert.match(detail, /<\/span>\s*\{report\.moderator_note\}\s*<\/p>/);
  assert.doesNotMatch(detail, /text=\{[^}]*moderator_note/);
});

test("a bio under the database's cut is quoted whole", () => {
  assert.equal(bioExcerpt(null), null);
  assert.equal(bioExcerpt("**curta**"), "**curta**");
  const whole = `${"a".repeat(BIO_EXCERPT_CUT - 9)} **fim**`;
  assert.equal(Array.from(whole).length, BIO_EXCERPT_CUT - 1);
  assert.equal(bioExcerpt(whole), whole);
});

test("a bio the database cut leaves no marker open and no handle halved", () => {
  // `left(bio, 500)`: the first 500 code points.
  const cut = (text: string) =>
    Array.from(text).slice(0, BIO_EXCERPT_CUT).join("");
  // Words up to the cut, then `end` as its last words.
  const pad = (end: string) =>
    `${"palavra ".repeat(80).slice(0, BIO_EXCERPT_CUT - Array.from(end).length - 1)} ${end}`;

  // Inside a bold: it ends before the asterisks.
  const bold = cut(pad("e **muito bom") + " demais**");
  assert.equal(Array.from(bold).length, BIO_EXCERPT_CUT);
  const boldQuote = bioExcerpt(bold) ?? "";
  assert.ok(boldQuote.endsWith(" e …"), boldQuote);
  assert.doesNotMatch(boldQuote, /\*/);

  // A bold the cut leaves whole stays, with an emoji counted once.
  const kept = cut(pad("**ok** 🎮 fim") + " e mais");
  const keptQuote = bioExcerpt(kept) ?? "";
  assert.ok(keptQuote.endsWith("**ok** 🎮 …"), keptQuote);

  // A handle the cut halved is somebody else's: it goes.
  const mention = cut(pad("fala com @joaoz") + "inho");
  const mentionQuote = bioExcerpt(mention) ?? "";
  assert.ok(mentionQuote.endsWith("fala com …"), mentionQuote);
  assert.doesNotMatch(mentionQuote, /@joaoz/);

  // An underscore inside a word opens nothing, and stays.
  const snake = cut(pad("usa snake_case sempre") + " aqui");
  assert.ok((bioExcerpt(snake) ?? "").includes("snake_case"));

  // Drawn as the profile draws it, no asterisk is left on the page.
  const html = renderToStaticMarkup(
    createElement(RichText, {
      text: boldQuote,
      dialect: "bio",
      lang: "pt-BR",
      showSpoilers: true,
    }),
  );
  assert.doesNotMatch(html, /\*/);
});

test("the console's read cuts a bio's quote, and only a bio's", async () => {
  const reader = await read("src/features/moderation/server/console-read.ts");
  assert.match(
    reader,
    /: target\.kind === "PROFILE"\s*\? \{ \.\.\.target, excerpt: bioExcerpt\(target\.excerpt\) \}/,
  );
  // The cut is worked out on the server: no console component reads it.
  for (const file of [
    "report-target.tsx",
    "moderation-dialogs.tsx",
    "account-panel.tsx",
  ])
    assert.doesNotMatch(
      await read(`${COMPONENTS}/${file}`),
      /target-excerpt|comment-text|plain-text/,
      file,
    );
});
