import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

/**
 * A profile's thought, the bubble over the avatar. On a phone it was lifted
 * above the avatar by its own height and went under the site's sticky bar:
 * at 390 its first line sat under it (2026-10-22). There it takes a row of
 * its own above the avatar and the name instead, in the phone's media
 * query and in the narrow block's container query alike, and the header
 * comes up into the banner by what the banner has to spare.
 */

const css = async () =>
  (await readFile("src/features/profile/styles/profile.css", "utf8"))
    .replaceAll("\r\n", "\n")
    .replace(/\/\*[\s\S]*?\*\//g, "");

/** The body of each top-level block opened by `prelude`. */
function blocks(source: string, prelude: string) {
  const out: string[] = [];
  let from = source.indexOf(prelude);
  while (from >= 0) {
    const open = source.indexOf("{", from);
    let depth = 0;
    let index = open;
    for (; index < source.length; index += 1) {
      if (source[index] === "{") depth += 1;
      else if (source[index] === "}" && --depth === 0) break;
    }
    out.push(source.slice(open + 1, index));
    from = source.indexOf(prelude, index);
  }
  return out;
}

/** The declarations of `selector` inside a block, or null. */
function rule(block: string, selector: string) {
  const at = block.indexOf(`${selector} {`);
  if (at < 0) return null;
  const open = block.indexOf("{", at);
  return block.slice(open + 1, block.indexOf("}", open));
}

test("on a phone the bubble takes a row of its own above the avatar", async () => {
  const source = await css();
  const narrow = [
    ...blocks(source, "@media (max-width: 620px)"),
    ...blocks(source, "@container block (max-width: 30rem)"),
  ].filter((block) => block.includes(".profile-thought-bubble {"));
  // The phone's window and the narrow block, the Studio's phone canvas.
  assert.equal(narrow.length, 2);
  for (const block of narrow) {
    // The anchor lets go of its box, so the bubble is the header's own row.
    assert.match(
      rule(block, ".profile-avatar-anchor:has(> .profile-thought-bubble)") ??
        "",
      /display: contents;/,
    );
    const bubble = rule(block, ".profile-thought-bubble") ?? "";
    assert.match(bubble, /position: relative;/);
    assert.match(bubble, /inset: auto;/);
    assert.match(bubble, /grid-column: 1 \/ -1;/);
    // 6px and the header's 13px gap: the puffs' 19px above the avatar.
    assert.match(bubble, /margin: 0 0 6px 12px;/);
    assert.doesNotMatch(bubble, /bottom: calc/);
    assert.match(block, /\.profile-header \{[^}]*gap: 13px;/);
    // Up into the banner by what it has to spare, never above the avatar's
    // place without a thought (a one-line bubble and its puffs, 59px).
    assert.match(
      rule(
        block,
        ".profile-header:has(> .profile-avatar-anchor > .profile-thought-bubble)",
      ) ?? "",
      /margin-top: calc\(\s*-32px -\s*clamp\(0px, 37\.5% \+ var\(--profile-page-gutter\) \* 0\.75 - 100px, 59px\)\s*\);/,
    );
    assert.match(block, /\.profile-header \{[^}]*margin-top: -32px;/);
  }
});

test("on a wider screen the bubble still floats over the avatar", async () => {
  const source = await css();
  const base = rule(source, "\n.profile-thought-bubble") ?? "";
  assert.match(base, /position: absolute;/);
  assert.match(base, /bottom: calc\(100% \+ 21px\);/);
  assert.match(base, /left: 58px;/);
});
