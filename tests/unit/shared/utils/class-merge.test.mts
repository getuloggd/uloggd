import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { cn } from "@/shared/utils/utils";

/**
 * cn() has to know every scale the theme adds, or it merges a size away as if
 * it were a colour. The theme is read from tokens.css itself, so a token added
 * there without teaching cn() fails here rather than in a component.
 */
const tokens = readFileSync("src/styles/tokens.css", "utf8");
const theme = tokens.slice(tokens.indexOf("@theme inline {"));
const names = (prefix: string) =>
  [...theme.matchAll(new RegExp(`--${prefix}-([a-z0-9-]+):`, "g"))].map(
    (match) => match[1],
  );

test("every theme size survives beside a colour, and replaces another size", () => {
  for (const size of names("text")) {
    assert.equal(cn(`text-${size}`, "text-muted"), `text-${size} text-muted`);
    assert.equal(cn("text-9", `text-${size}`), `text-${size}`);
  }
});

test("every theme colour replaces another colour, never a size", () => {
  for (const colour of names("color")) {
    assert.equal(cn("bg-panel", `bg-${colour}`), `bg-${colour}`);
    assert.equal(cn("text-12", `text-${colour}`), `text-12 text-${colour}`);
  }
});

test("every theme radius replaces another radius", () => {
  for (const radius of names("radius"))
    assert.equal(cn("rounded-full", `rounded-${radius}`), `rounded-${radius}`);
});
