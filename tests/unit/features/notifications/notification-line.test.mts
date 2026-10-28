import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { notificationLineEnd } from "@/features/notifications/notification-line";

/**
 * A comment's notice quotes the comment after a colon: "curtiu seu
 * comentário no clip: Boa!". A comment with no words to quote (a GIF alone,
 * only code, a spoiler) has a null title, and the line ended on the colon,
 * which read as a bug. The colon is said only when something follows it:
 * the words, or a "GIF" tag for a GIF with no words.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

const COMMENT_KINDS = [
  "profile_comment",
  "screenshot_comment",
  "post_comment",
  "profile_comment_like",
  "screenshot_comment_like",
  "post_comment_like",
];

test("a comment's words follow the label after a colon", () => {
  for (const kind of COMMENT_KINDS) {
    for (const comment_gif of [false, true, undefined])
      assert.deepEqual(
        notificationLineEnd({ kind, target_title: "Boa jogada!", comment_gif }),
        { colon: true, words: "Boa jogada!", gif: false },
        `${kind}, comment_gif ${comment_gif}`,
      );
  }
});

test("a GIF with no words says so with a tag after the colon", () => {
  for (const kind of COMMENT_KINDS) {
    assert.deepEqual(
      notificationLineEnd({ kind, target_title: null, comment_gif: true }),
      { colon: true, words: null, gif: true },
      kind,
    );
    // An empty title is no words either.
    assert.deepEqual(
      notificationLineEnd({ kind, target_title: "  ", comment_gif: true }),
      { colon: true, words: null, gif: true },
      kind,
    );
  }
});

test("nothing to quote and no GIF: no colon, and the sentence stands alone", () => {
  for (const kind of COMMENT_KINDS) {
    assert.deepEqual(
      notificationLineEnd({ kind, target_title: null, comment_gif: false }),
      { colon: false, words: null, gif: false },
      kind,
    );
    // A server from before `comment_gif` sends none: no GIF.
    assert.deepEqual(
      notificationLineEnd({ kind, target_title: null }),
      { colon: false, words: null, gif: false },
      kind,
    );
  }
});

test("another kind's title follows its label with no colon and no tag", () => {
  assert.deepEqual(
    notificationLineEnd({ kind: "review_like", target_title: "Hades" }),
    { colon: false, words: "Hades", gif: false },
  );
  for (const kind of ["list_like", "screenshot_like", "journal_like"])
    assert.deepEqual(
      notificationLineEnd({ kind, target_title: "Hades", comment_gif: true }),
      { colon: false, words: "Hades", gif: false },
      kind,
    );
  assert.deepEqual(
    notificationLineEnd({ kind: "follow", target_title: null }),
    { colon: false, words: null, gif: false },
  );
});

test("the colon is the inbox's to say, never the label's", async () => {
  for (const locale of ["pt-BR", "en", "es"]) {
    const labels: Record<string, string> = JSON.parse(
      await read(`src/shared/i18n/dictionaries/${locale}.json`),
    ).notifications;
    for (const [key, label] of Object.entries(labels))
      assert.ok(!label.trimEnd().endsWith(":"), `${locale} ${key}: "${label}"`);
  }
  const inbox = await read(
    "src/features/notifications/components/notification-center.tsx",
  );
  assert.match(inbox, /const end = notificationLineEnd\(item\);/);
  assert.match(inbox, /\{end\.colon && ":"\}/);
  // The tag is words in the status pill, never a picture of the GIF.
  assert.match(inbox, /\{end\.gif && \([\s\S]*?statusPillClass\(/);
});
