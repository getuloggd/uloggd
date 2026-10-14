import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  ARCADE_PUSH_KINDS,
  isPushKind,
  isSystemPushKind,
  pushMessage,
} from "@/features/notifications/push-copy";

/**
 * Arcade's notices to a developer (arcade.md 9.4) are system notices: the
 * whole sentence on their own, with nobody's name or face, whoever the row
 * names, and they open the game's Arcade page in the portal. Moderation's
 * own notices lose their actor the same way.
 */

test("Arcade's kinds have words in three languages and never name anybody", () => {
  for (const kind of ARCADE_PUSH_KINDS) {
    assert.ok(isPushKind(kind), kind);
    assert.ok(isSystemPushKind(kind), `${kind} would show an actor`);
    const said = (["pt-BR", "en", "es"] as const).map(
      (lang) => pushMessage(kind, "Moderadora Ana", "Gato Espacial", lang).body,
    );
    assert.equal(new Set(said).size, 3, `${kind} is not translated`);
    for (const body of said) {
      assert.ok(!body.includes("Ana"), `${kind} named the reviewer`);
      assert.ok(!body.includes(String.fromCharCode(0x2014)));
    }
  }
  assert.ok(isSystemPushKind("moderation_suspended"));
  assert.ok(!isSystemPushKind("follow"));
});

test("an Arcade notice opens the game in the portal", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/features/notifications/push-target.ts"),
    "utf8",
  );
  for (const kind of ARCADE_PUSH_KINDS)
    assert.match(source, new RegExp(`case "${kind}":`), kind);
  assert.match(
    source,
    /`\/\$\{lang\}\/developers\/applications\/\$\{target\}\/arcade`/,
  );
});

test("the inbox draws system notices without anybody's face", async () => {
  const source = await readFile(
    path.join(
      process.cwd(),
      "src/features/notifications/components/notification-center.tsx",
    ),
    "utf8",
  );
  // The actor is dropped for every system kind before anything draws it.
  assert.match(
    source,
    /const system = isSystemPushKind\(item\.kind\);\s+const actor = system \? null : item\.actor;/,
  );
  assert.match(
    source,
    /\{system \? \(\s*<img src="\/icons\/icon-192\.png" alt="" \/>/,
  );
});
