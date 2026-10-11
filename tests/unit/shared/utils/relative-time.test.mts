import assert from "node:assert/strict";
import test from "node:test";
import { formatRelativeTime } from "@/shared/utils/relative-time";

const NOW = Date.UTC(2026, 9, 10, 12, 0, 0);
const ago = (seconds: number) => new Date(NOW - seconds * 1000);

test("something created a moment ago reads as now, in each language", () => {
  // It read "há 0 segundo": the difference rounded to minus zero.
  for (const seconds of [0, 0.3, 4, 9]) {
    assert.equal(formatRelativeTime(ago(seconds), "pt-BR", NOW), "agora");
    assert.equal(formatRelativeTime(ago(seconds), "en", NOW), "now");
    assert.equal(formatRelativeTime(ago(seconds), "es", NOW), "ahora");
  }
  assert.equal(formatRelativeTime(ago(-0.4), "pt-BR", NOW), "agora");
});

test("no phrase carries a zero or a minus zero", () => {
  for (const seconds of [10, 45, 59.6, 3599.7, 86_399.9, -0.6, -12])
    for (const lang of ["pt-BR", "en", "es"] as const)
      assert.doesNotMatch(
        formatRelativeTime(ago(seconds), lang, NOW),
        /(^|\D)0 /,
        `${seconds}s in ${lang}`,
      );
});

test("a value that rounds up to the next unit moves to that unit", () => {
  assert.equal(formatRelativeTime(ago(59.6), "pt-BR", NOW), "há 1 minuto");
  assert.equal(formatRelativeTime(ago(45), "pt-BR", NOW), "há 45 segundos");
  assert.equal(formatRelativeTime(ago(3 * 3600), "en", NOW), "3 hours ago");
});

test("the future keeps its own wording", () => {
  assert.equal(
    formatRelativeTime(new Date(NOW + 7 * 86_400_000), "pt-BR", NOW),
    "em 1 semana",
  );
  assert.equal(
    formatRelativeTime(new Date(NOW + 2 * 86_400_000), "es", NOW),
    "dentro de 2 días",
  );
});
