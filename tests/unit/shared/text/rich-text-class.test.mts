import assert from "node:assert/strict";
import test from "node:test";
import { richTextClass } from "@/components/shared/rich-text/rich-text-class.ts";

test("inline code in a compact text sits on the line step, as in the editors", () => {
  // On the inset well it was the dark page's own colour: the chip vanished
  // and its padding read as stray spaces in a comment (2026-10-23).
  const tokens = richTextClass.split(/\s+/);
  assert.ok(tokens.includes("[&_code]:bg-line"));
  assert.ok(!tokens.includes("[&_code]:bg-inset"));
  // A code block keeps its own box, not the chip's fill.
  assert.ok(tokens.includes("[&_pre_code]:bg-transparent"));
});
