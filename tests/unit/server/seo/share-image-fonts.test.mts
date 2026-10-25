import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

/**
 * The share cards' typeface travels with the code: committed with its
 * licence, read by path from the working directory, traced into the
 * standalone build and required by both deploy-tree checks. A card whose
 * font is missing on a replica throws at its first render, so the deploy has
 * to refuse the tree, not the first crawler.
 */
const FACES = [
  "Inter-Regular.ttf",
  "Inter-SemiBold.ttf",
  "Inter-Bold.ttf",
  "Inter-ExtraBold.ttf",
];
const read = (file: string) =>
  readFileSync(file, "utf8").replace(/\r\n/g, "\n");

test("the faces are TrueType files, with Inter's licence beside them", () => {
  for (const face of FACES) {
    const bytes = readFileSync(`src/server/seo/fonts/${face}`);
    assert.equal(bytes.readUInt32BE(0), 0x00010000, `${face} is not a TTF`);
  }
  assert.match(
    read("src/server/seo/fonts/Inter-OFL.txt"),
    /The Inter Project Authors[\s\S]*SIL Open Font License, Version 1\.1/,
  );
  // Spelt out one by one, so the bundler's tracing can follow them.
  const loader = read("src/server/seo/og-fonts.ts");
  for (const face of FACES)
    assert.ok(
      loader.includes(`"src/server/seo/fonts/${face}"`),
      `${face} is not read by a literal path`,
    );
});

test("the standalone build carries the fonts, and the deploy checks they arrived", () => {
  const config = read("next.config.ts");
  // One route per card since the twitter-image twins went (twitter:image
  // falls back to og:image), so one trace.
  assert.match(
    config,
    /"\/\*\*\/opengraph-image\*": \["\.\/src\/server\/seo\/fonts\/\*"\]/,
  );
  const required = (source: string) =>
    /required='\n([\s\S]*?)'/
      .exec(source)![1]
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
  const workflow = required(read(".github/workflows/deploy.yml"));
  const local = required(read("scripts/deploy/verify-deploy-tree.sh"));
  for (const file of [...FACES, "Inter-OFL.txt"]) {
    const entry = `.next/standalone/src/server/seo/fonts/${file}`;
    assert.ok(workflow.includes(entry), `the workflow does not check ${entry}`);
    assert.ok(
      local.includes(entry),
      `the local deploy does not check ${entry}`,
    );
  }
});
