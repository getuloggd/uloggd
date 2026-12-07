import assert from "node:assert/strict";
import test from "node:test";
import { logoGround } from "@/features/catalog/logo-ground.ts";

/** A 10x10 logo: `clear` see-through pixels, the rest in one colour. */
function logo(clear: number, [red, green, blue]: number[], alpha = 255) {
  const pixels = new Uint8Array(100 * 4);
  for (let index = 0; index < 100; index += 1) {
    pixels.set(
      index < clear ? [0, 0, 0, 0] : [red, green, blue, alpha],
      index * 4,
    );
  }
  return pixels;
}

test("a white mark cut out of its background stands on the dark plate", () => {
  assert.equal(logoGround(logo(44, [255, 255, 255])), "dark");
  assert.equal(logoGround(logo(70, [236, 238, 240])), "dark");
});

test("a see-through logo in black or in a brand colour keeps the white plate", () => {
  assert.equal(logoGround(logo(50, [0, 0, 0])), "light");
  assert.equal(logoGround(logo(50, [230, 0, 18])), "light");
  assert.equal(logoGround(logo(50, [242, 120, 32])), "light");
});

test("a logo with its own opaque ground keeps the white plate, whatever its colour", () => {
  assert.equal(logoGround(logo(0, [255, 255, 255])), "light");
  assert.equal(logoGround(logo(5, [255, 255, 255])), "light");
  assert.equal(logoGround(logo(0, [12, 12, 12])), "light");
});

test("nothing drawn, or nothing at all, keeps the white plate", () => {
  assert.equal(logoGround(logo(100, [255, 255, 255])), "light");
  assert.equal(logoGround(new Uint8Array(0)), "light");
});
