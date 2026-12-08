import assert from "node:assert/strict";
import test from "node:test";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import {
  isPushKind,
  pushMessage,
  type PushKind,
} from "@/features/notifications/push-copy.ts";

/**
 * Every notification kind the database can write needs wording here.
 *
 * A kind without wording is not a crash: the dispatch route logs it and sends
 * nothing, so the person simply never hears about that event, and the only
 * trace is a server log nobody reads. That is the same silent shape as the
 * `else false` in `notification_preference_enabled`, which dropped four kinds
 * at once and was reported by users rather than by anything we ran.
 *
 * The kind list comes from the migrations, not from a copy of it, so adding a
 * kind and forgetting the wording fails here.
 */
async function acceptedKinds(): Promise<string[]> {
  const root = path.join(process.cwd(), "supabase", "migrations");
  const names = (await readdir(root)).filter((name) => name.endsWith(".sql"));
  names.sort();
  let latest: string | null = null;
  for (const name of names) {
    const sql = await readFile(path.join(root, name), "utf8");
    const match = sql.match(
      /notifications_kind_check check \(\s*kind in \(([\s\S]*?)\)\s*\);/,
    );
    if (match) latest = match[1];
  }
  assert.ok(latest, "no kind constraint found in the migrations");
  return [...latest.matchAll(/'([a-z_]+)'/g)].map((match) => match[1]);
}

test("every notification kind has push wording", async () => {
  const kinds = await acceptedKinds();
  assert.ok(kinds.length > 0, "parsed no kinds from the constraint");

  const missing = kinds.filter((kind) => !isPushKind(kind));
  assert.deepEqual(
    missing,
    [],
    `these would be delivered blank or not at all: ${missing.join(", ")}`,
  );
});

test("wording exists in all three languages and never comes out empty", async () => {
  const kinds = (await acceptedKinds()).filter(isPushKind) as PushKind[];
  for (const kind of kinds) {
    for (const lang of ["pt-BR", "en", "es"] as const) {
      const { title, body } = pushMessage(kind, "Alguém", "Celeste", lang);
      assert.ok(title.trim().length > 0, `${kind}/${lang} has an empty title`);
      assert.ok(body.trim().length > 0, `${kind}/${lang} has an empty body`);
    }
  }
});

test("a notification with no actor still reads as a sentence", () => {
  // Moderation events have no actor, and naming one would be wrong anyway.
  const { body } = pushMessage(
    "moderation_comment_removed",
    null,
    null,
    "pt-BR",
  );
  assert.ok(
    !body.startsWith(" ") && body.length > 10,
    "an actorless notification produced a fragment",
  );

  // A like whose actor could not be resolved must not read as " curtiu".
  const orphan = pushMessage("review_like", null, null, "pt-BR");
  assert.ok(
    !orphan.body.startsWith(" "),
    "a missing actor left a leading space where the name should be",
  );
});

test("the title falls back to the app name when there is no target", () => {
  const { title } = pushMessage("follow", "Alguém", null, "pt-BR");
  assert.equal(title, "uloggd");
});

test("the recipient is named under the sentence, in the recipient's language", () => {
  // A browser can hold several accounts, and its pushes stay with the one
  // that turned them on: each push says whose it is.
  assert.equal(
    pushMessage("follow", "Ana", null, "pt-BR", "rui").body,
    "Ana começou a seguir você\npara @rui",
  );
  assert.equal(
    pushMessage("review_like", "Ana", "Celeste", "en", "rui").body,
    "Ana liked your review\nfor @rui",
  );
  assert.equal(
    pushMessage("moderation_warning", "Moderadora", null, "es", "rui").body,
    `${pushMessage("moderation_warning", null, null, "es").body}\npara @rui`,
  );
  // Without a username (an account still in onboarding) there is no line.
  assert.equal(
    pushMessage("follow", "Ana", null, "en", null).body,
    "Ana started following you",
  );
});

test("a gallery notice says shot or clip by the item's kind", () => {
  // A clip is a row of the screenshots table, so its notices have the
  // screenshot kinds; the sender passes which one it is.
  assert.equal(
    pushMessage("screenshot_like", "Ana", "Celeste", "pt-BR", null, "clip")
      .body,
    "Ana curtiu seu clip",
  );
  assert.equal(
    pushMessage("screenshot_comment", "Ana", null, "es", null, "clip").body,
    "Ana comentó en tu clip",
  );
  // Without a kind (a sender on the build before clips) it reads as a shot.
  assert.equal(
    pushMessage("screenshot_like", "Ana", "Celeste", "en").body,
    "Ana liked your shot",
  );
  // A removal names the kind when the sender read it, the gallery otherwise.
  assert.equal(
    pushMessage(
      "moderation_screenshot_removed",
      null,
      null,
      "pt-BR",
      null,
      "shot",
    ).body,
    "Um shot seu foi removido pela moderação",
  );
  assert.equal(
    pushMessage("moderation_screenshot_removed", null, null, "en", null, "clip")
      .body,
    "A clip of yours was removed by moderation",
  );
  assert.match(
    pushMessage("moderation_screenshot_removed", null, null, "es").body,
    /galería/,
  );
  // Nothing else changes with the kind.
  assert.equal(
    pushMessage("review_like", "Ana", null, "en", null, "clip").body,
    "Ana liked your review",
  );
  for (const kind of ["screenshot_like", "screenshot_comment"] as const)
    for (const lang of ["pt-BR", "en", "es"] as const)
      assert.doesNotMatch(
        pushMessage(kind, "Ana", null, lang).body,
        /captur|screenshot/i,
        `${kind}/${lang} still names a capture`,
      );
});

test("a shop gift names the frame it was, and reads as a protection without one", () => {
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "pt-BR", null, null, "frame-neon")
      .body,
    "Ana te deu a moldura Neon Synthwave",
  );
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "en", null, null, "frame-ruby-crown")
      .body,
    "Ana gave you the Ruby Crown frame",
  );
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "es", null, null, "frame-copper")
      .body,
    "Ana te regaló el marco Aro de Cobre",
  );
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "en").body,
    "Ana gave you a streak protection",
  );
  // Only a gift takes the frame's words.
  assert.equal(
    pushMessage("follow", "Ana", null, "en", null, null, "frame-neon").body,
    pushMessage("follow", "Ana", null, "en").body,
  );
});

test("a swap or a repair given to hold is named too (0165)", () => {
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "pt-BR", null, null, "mission-reroll")
      .body,
    "Ana te deu uma troca de missão",
  );
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "en", null, null, "streak-repair")
      .body,
    "Ana gave you a streak repair",
  );
  assert.equal(
    pushMessage("shop_gift", "Ana", null, "es", null, null, "mission-reroll")
      .body,
    "Ana te regaló un cambio de misión",
  );
});

test("a badge earned is titled with its name, from nobody (0167)", () => {
  const plain = pushMessage("badge_earned", "Ana", "folders-1", "pt-BR", "eu");
  assert.equal(plain.title, "Organizado");
  assert.equal(plain.body, "Você ganhou uma insígnia\npara @eu");
  const secret = pushMessage("badge_earned", null, "secret-konami", "en");
  assert.equal(secret.title, "Thirty lives");
  assert.equal(secret.body, "You unlocked a secret achievement");
  // A slug this build does not know is still told, without a name.
  const unknown = pushMessage("badge_earned", null, "future-badge", "es");
  assert.equal(unknown.title, "uloggd");
  assert.equal(unknown.body, "Ganaste una insignia");
});
