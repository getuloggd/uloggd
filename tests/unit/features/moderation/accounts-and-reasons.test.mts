import assert from "node:assert/strict";
import test from "node:test";
import {
  suspensionCount,
  writtenContext,
} from "@/features/moderation/accounts";
import { savedReasons } from "@/features/moderation/saved-reasons";
import type {
  ModerationHistoryEntry,
  ModerationWritten,
} from "@/features/moderation/types";

/**
 * The words the accounts view and the confirmations put in front of a
 * moderator: where a piece of content sits, how many suspensions a record
 * holds, and which reasons are suggested for which case.
 */

const written = (
  kind: ModerationWritten["kind"],
  context: string,
): ModerationWritten => ({
  kind,
  id: "00000000-0000-4000-8000-0000000000c1",
  body: "texto",
  context,
  created_at: "2026-10-01T00:00:00.000Z",
  removed: false,
});

test("an account's content says where it sits, in words", () => {
  // A comment read "Comentário · review", a review its game's slug.
  assert.equal(
    writtenContext(written("CONTENT_COMMENT", "review"), "pt-BR"),
    "em uma avaliação",
  );
  assert.equal(
    writtenContext(written("CONTENT_COMMENT", "screenshot"), "en"),
    "on a shot or clip",
  );
  assert.equal(
    writtenContext(written("CONTENT_COMMENT", "diary"), "es"),
    "en una sesión",
  );
  assert.equal(
    writtenContext(written("REVIEW", "super-mario-bros"), "pt-BR"),
    "Super Mario Bros",
  );
  // The catalogue's name when the server found it, over a name made from
  // the slug ("E2e Game 11" for "E2E Game 11").
  assert.equal(
    writtenContext(
      { ...written("SCREENSHOT", "e2e-game-11"), context_title: "E2E Game 11" },
      "en",
    ),
    "E2E Game 11",
  );
  assert.equal(
    writtenContext(written("PROFILE_COMMENT", "@ana"), "pt-BR"),
    "no perfil de @ana",
  );
  // A list's context is its description, which the row does not repeat;
  // nothing at all where nothing came.
  assert.equal(writtenContext(written("LIST", "uma descrição"), "pt-BR"), null);
  assert.equal(writtenContext(written("REVIEW", ""), "en"), null);
  assert.equal(
    writtenContext(written("CONTENT_COMMENT", "unknown"), "en"),
    null,
  );
});

test("a record counts its suspensions, not the unbans that ended them", () => {
  const entry = (action: string): ModerationHistoryEntry => ({
    id: action,
    action,
    reason: null,
    created_at: "2026-10-01T00:00:00.000Z",
    report_id: null,
    metadata: null,
    moderator_id: null,
    moderator_username: null,
    moderator_deleted: false,
  });
  // "Suspensões 2" stood beside a badge saying one.
  assert.equal(
    suspensionCount([entry("USER_UNBANNED"), entry("USER_BANNED")]),
    1,
  );
  assert.equal(suspensionCount([]), 0);
});

test("the usual suggestions stay as they were outside a case", () => {
  assert.equal(savedReasons("WARN", "pt-BR").length, 4);
  assert.equal(savedReasons("BAN", "pt-BR").length, 4);
  assert.equal(savedReasons("REMOVAL", "pt-BR").length, 5);
  assert.equal(
    savedReasons("REMOVAL", "pt-BR")[0],
    "Spoiler sem a marcação de spoiler.",
  );
  assert.equal(savedReasons("UNBAN", "en")[0], "Appeal accepted.");
});

test("from a case, its reasons come first and a spoiler only when reported", () => {
  // A removal of a violent screenshot used to suggest a spoiler first.
  const violent = savedReasons("REMOVAL", "pt-BR", ["VIOLENCE"]);
  assert.equal(violent[0], "Violência explícita ou ameaça.");
  assert.ok(!violent.some((chip) => /spoiler/i.test(chip)));
  const selfHarm = savedReasons("REMOVAL", "en", ["SELF_HARM"]);
  assert.match(selfHarm[0], /self-harm/i);
  assert.ok(!selfHarm.some((chip) => /spoiler/i.test(chip)));
  const spoiler = savedReasons("REMOVAL", "es", ["SPOILER"]);
  assert.equal(spoiler[0], "Spoiler sin la marca de spoiler.");
  // A warning for harassment leads with harassment.
  assert.match(
    savedReasons("WARN", "pt-BR", ["HARASSMENT", "SPAM"])[0],
    /assédio/i,
  );
  // Never more than five, never twice the same.
  for (const kind of ["WARN", "BAN", "REMOVAL"] as const) {
    const chips = savedReasons(kind, "pt-BR", [
      "HATE_SPEECH",
      "SPAM",
      "PRIVACY",
      "SEXUAL_CONTENT",
      "VIOLENCE",
      "CHILD_SAFETY",
    ]);
    assert.ok(chips.length <= 5, kind);
    assert.equal(new Set(chips).size, chips.length, kind);
  }
});
