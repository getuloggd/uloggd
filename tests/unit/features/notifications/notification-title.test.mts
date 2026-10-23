import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { commentPlainText } from "@/features/comments/comment-text";
import {
  COMMENT_TITLE_CUT,
  notificationTitle,
} from "@/features/notifications/notification-title";

/**
 * A notification about a comment is titled with the start of its words
 * (`private.comment_notification_title`, `left(..., 80)`), stored as the
 * comment was written: Markdown in the comment dialect since phase 2 of
 * docs/architecture/rich-text.md. The inbox and a push show it as words.
 */

const COMMENT_KINDS = [
  "profile_comment",
  "screenshot_comment",
  "post_comment",
  "profile_comment_like",
  "screenshot_comment_like",
  "post_comment_like",
];

test("a comment's title is its words, never its Markdown", () => {
  for (const kind of COMMENT_KINDS) {
    assert.equal(
      notificationTitle(kind, "**Ótimo** shot, _de verdade_ e `rápido`"),
      "Ótimo shot, de verdade e rápido",
      kind,
    );
    // The database already put an ellipsis where a spoiler was; one the
    // like's title kept is covered here.
    assert.equal(
      notificationTitle(kind, "O fim é ||o pai dele|| mesmo"),
      "O fim é … mesmo",
      kind,
    );
    assert.equal(notificationTitle(kind, "- um\n- dois"), "um dois", kind);
    assert.equal(notificationTitle(kind, "Oi @Ana_Silva"), "Oi @Ana_Silva");
    // Nothing worth saying: the sentence stands alone.
    assert.equal(notificationTitle(kind, "```\nconst a = 1;\n```"), null);
    assert.equal(notificationTitle(kind, null), null);
  }
});

test("another kind's title is already words and stays as it is", () => {
  for (const kind of ["review_like", "list_like", "award_like", "follow"])
    assert.equal(
      notificationTitle(kind, "Lista **favoritos** 2026"),
      "Lista **favoritos** 2026",
    );
  assert.equal(
    notificationTitle("moderation_comment_removed", "Spam_repetido"),
    "Spam_repetido",
  );
});

test("a construct the database's cut left open ends the title before it", () => {
  const start = "Comentário comprido que chega perto do limite e então ";
  const cut = (text: string) =>
    Array.from(text).slice(0, COMMENT_TITLE_CUT).join("");
  for (const marker of ["**", "_", "`", "||"]) {
    const title = cut(
      `${start}${marker}isto aqui foi cortado no meio de tudo${marker} fim`,
    );
    assert.equal(Array.from(title).length, COMMENT_TITLE_CUT);
    const shown = notificationTitle("post_comment", title);
    assert.equal(
      shown,
      "Comentário comprido que chega perto do limite e então …",
      marker,
    );
  }
  // A text that was not cut keeps an unmatched marker as its text, as the
  // thread draws it.
  assert.equal(
    notificationTitle("post_comment", "2 * 3 = 6 e **sozinho"),
    "2 * 3 = 6 e **sozinho",
  );
  // An underscore inside a word opens nothing, even at the cut.
  const snake = cut(`${start}${"snake_case ".repeat(4)}`);
  assert.equal(Array.from(snake).length, COMMENT_TITLE_CUT);
  assert.equal(
    notificationTitle("post_comment", snake),
    commentPlainText(snake),
  );
});

test("the inbox and the push read the title through it", async () => {
  const read = (file: string) =>
    readFile(path.join(process.cwd(), file), "utf8");
  assert.match(
    await read("src/app/api/v1/notifications/route.ts"),
    /notificationTitle\(row\.kind, row\.target_title\)/,
  );
  assert.match(
    await read("src/features/notifications/server/push-delivery.ts"),
    /gameName \?\?\s*notificationTitle\(notification\.kind, notification\.target_title\)/,
  );
  // The cut is the database's own.
  for (const file of [
    "db/migrations/0134_comment_author_spoilers.sql",
    "db/migrations/0139_comment_title_code.sql",
    "db/baseline/0200_postgresql_baseline.sql",
  ])
    assert.match(
      await read(file),
      new RegExp(`, ${COMMENT_TITLE_CUT}\\)`),
      file,
    );
});
