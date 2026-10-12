import assert from "node:assert/strict";
import test from "node:test";
import { profileImageError } from "@/features/media/profile-image-error.ts";

const LANGS = ["pt-BR", "en", "es"] as const;

test("an image too heavy after optimization has its own words in every language, not the unreadable file's", () => {
  for (const lang of LANGS) {
    const heavy = profileImageError(lang, "too_heavy");
    assert.notEqual(heavy, profileImageError(lang, "invalid_image"), lang);
    assert.notEqual(heavy, profileImageError(lang, undefined), lang);
  }
  assert.match(profileImageError("en", "too_heavy"), /too heavy/);
  assert.match(profileImageError("en", "too_heavy"), /shorter or smaller/);
  assert.match(profileImageError("pt-BR", "too_heavy"), /pesada demais/);
  assert.match(profileImageError("es", "too_heavy"), /demasiado pesada/);
});
