import assert from "node:assert/strict";
import test from "node:test";
import {
  REMOVAL_FALLBACK_PT,
  infractionIsWarning,
  infractionKindLabel,
  moderationReasonText,
} from "@/features/moderation/infractions";

/**
 * The database writes an infraction's kind, and its fallback removal reason,
 * in Portuguese. An English or Spanish reader was shown "Aviso" and
 * "Removido por violar as regras da comunidade." as written.
 */

test("the stored kinds read in the reader's language", () => {
  assert.equal(infractionKindLabel("Aviso", "en"), "Warning");
  assert.equal(infractionKindLabel("Suspensão", "es"), "Suspensión");
  assert.equal(
    infractionKindLabel("Banimento permanente", "en"),
    "Permanent suspension",
  );
  assert.equal(infractionKindLabel("Aviso", "pt-BR"), "Aviso");
  // Anything else is shown as stored rather than guessed at.
  assert.equal(infractionKindLabel("Outra coisa", "en"), "Outra coisa");
});

test("a warning is told apart from a suspension", () => {
  assert.equal(infractionIsWarning(" aviso "), true);
  assert.equal(infractionIsWarning("Suspensão"), false);
});

test("the fallback removal reason is translated; a moderator's words are not", () => {
  assert.equal(
    moderationReasonText(REMOVAL_FALLBACK_PT, "en"),
    "Removed for breaking the community guidelines.",
  );
  assert.equal(
    moderationReasonText(REMOVAL_FALLBACK_PT, "es"),
    "Eliminado por incumplir las normas de la comunidad.",
  );
  assert.equal(
    moderationReasonText(REMOVAL_FALLBACK_PT, "pt-BR"),
    REMOVAL_FALLBACK_PT,
  );
  assert.equal(moderationReasonText("spam repetido", "en"), "spam repetido");
  assert.equal(moderationReasonText("   ", "en"), null);
  assert.equal(moderationReasonText(null, "en"), null);
});
