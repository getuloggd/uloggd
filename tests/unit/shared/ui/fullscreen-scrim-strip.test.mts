import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { rootVeilClass } from "@/components/ui/dialog-skin";

/**
 * A long editor's full screen opened from a dialog shows the page through
 * two veils, the dialog's and its own scrim, and the strip the root keeps
 * for a classic scrollbar must take both: with one it read as a lighter
 * band at the window's right edge (the review dialog, 2026-10-25).
 */

const root = new URL("../../../../", import.meta.url);
const read = (file: string) => readFile(new URL(file, root), "utf8");

test("the full screen's strip takes the dialog's veil under the scrim when it is in one", async () => {
  const editor = await read("src/components/shared/rich-text/full-editor.tsx");
  assert.match(
    editor,
    /rootVeilClass\(frameHost \? "scrimOverSkin" : "scrim"\)/,
  );
  // The phone's own colour for the strip still wins over either.
  assert.match(
    editor,
    /max-sm:\[:root:has\(&:not\(\[data-ending-style\]\)\)\]:bg-overlay/,
  );

  const veil = rootVeilClass("scrimOverSkin");
  // `:root` outweighs the skin's `html`, whichever rule comes last.
  assert.match(veil, /\[:root:has\(&:not\(\[data-ending-style\]\)\)\]:bg-\[/);
  assert.match(veil, /color-mix\(in_srgb,var\(--console-canvas\)_45%,black\)/);
  assert.match(veil, /var\(--overlay-scrim-keep\)/);
  assert.match(veil, /var\(--overlay-scrim-ink\)/);
});

test("each theme's scrim names its ink and the share it keeps, 100% less its alpha", async () => {
  const tokens = await read("src/styles/tokens.css");
  const scrims = [
    ...tokens.matchAll(/--overlay-scrim:\s*rgb\(([^/]+)\/\s*(\d+)%\);/g),
  ];
  const inks = [...tokens.matchAll(/--overlay-scrim-ink:\s*([^;]+);/g)];
  const keeps = [...tokens.matchAll(/--overlay-scrim-keep:\s*(\d+)%;/g)];
  assert.ok(scrims.length >= 2, "a scrim for the dark and the light themes");
  assert.equal(inks.length, scrims.length);
  assert.equal(keeps.length, scrims.length);
  scrims.forEach(([, channels, alpha], index) => {
    assert.equal(Number(keeps[index][1]), 100 - Number(alpha), channels);
    const ink = inks[index][1].trim();
    const rgb = channels.trim().split(/\s+/).join(" ");
    assert.ok(
      ink === `rgb(${rgb})` || (rgb === "0 0 0" && ink === "black"),
      `${ink} is the scrim's colour (${rgb})`,
    );
  });
});
