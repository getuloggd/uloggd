import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import test from "node:test";

/**
 * The verified mark is one file, `public/verified-badge.svg` (a check in a
 * circle since 2026-10-25; it was Twitter's star, in a file named after
 * Twitter): the site draws it (`VerifiedMark`) and the share cards carry the
 * very same file as a data URI (`VERIFIED_MARK`), so the two never differ.
 */

test("the site and the share cards draw the same verified mark", async () => {
  const file = await readFile("public/verified-badge.svg");
  const mark = await readFile(
    "src/features/profile/components/verified-badge.tsx",
    "utf8",
  );
  assert.match(mark, /src="\/verified-badge\.svg"/);

  const card = await readFile("src/server/seo/og-card.tsx", "utf8");
  const embedded = card.match(
    /VERIFIED_MARK =\s*"data:image\/svg\+xml;base64,([A-Za-z0-9+/=]+)"/,
  );
  assert.ok(embedded, "the share cards embed the mark");
  // A Windows checkout may hold the file with CRLF; its bytes are the same.
  const lines = (text: string) => text.replace(/\r\n/g, "\n");
  assert.equal(
    lines(Buffer.from(embedded[1], "base64").toString("utf8")),
    lines(file.toString("utf8")),
  );

  assert.equal(existsSync("public/twitter-verified-badge.svg"), false);
});

/**
 * The mark is one em of the text it sits in, and takes no more room in its
 * row than the mark (owner, 2026-10-26: "tem umas partes que o selo de
 * verificado ta grande dms"). Beside a comment's 11px name it was 16px: the
 * badge is a sibling of the name's link, and the size was on the link alone,
 * so the em was the page's. Its box, wider than the mark for the pointer,
 * stood in the row as empty space, 16px from the mark to the "·" after it
 * against 6px after an unverified name.
 */
test("the mark's box gives its extra width back to the row", async () => {
  const css = (
    await readFile("src/features/profile/styles/identity.css", "utf8")
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  const box = /\.verified-badge,\s*\.verified-name-mark\s*\{([^}]*)\}/.exec(
    css,
  )?.[1];
  assert.ok(box, "the badge's box rule");
  assert.match(box, /--verified-mark: clamp\(12px, 1em, 22px\);/);
  assert.match(box, /--verified-box: clamp\(18px, 1\.55em, 34px\);/);
  assert.match(box, /width: var\(--verified-box\);/);
  assert.match(
    box,
    /margin-inline: calc\(\(var\(--verified-mark\) - var\(--verified-box\)\) \/ 2\);/,
  );
  assert.match(
    css,
    /\.verified-badge \.verified-mark,\s*\.verified-name-mark \.verified-mark\s*\{\s*width: var\(--verified-mark\);\s*height: var\(--verified-mark\);/,
  );
  // A list's and an edition's byline carries its name's 11px for the mark.
  assert.match(css, /\.list-detail-author\s*\{\s*font-size: 0\.6875rem;/);
});

test("a comment's name row carries the name's size, which the mark takes", async () => {
  const parts = await readFile(
    "src/features/comments/components/comment-parts.tsx",
    "utf8",
  );
  assert.match(
    parts,
    /className=\{cn\(\s*"comment-identity flex min-w-0 items-center gap-1\.5",\s*focus \? "text-15" : "text-11",\s*\)\}/,
  );
  // Not on the link alone, where the mark beside it could not see it.
  const link =
    /<Link\s+href=\{`\/\$\{lang\}\/u\/\$\{username\}`\}\s+data-context-link[\s\S]*?>/.exec(
      parts,
    )?.[0];
  assert.ok(link, "the name's link");
  assert.doesNotMatch(link, /text-1[15]/);
  // The other rows where the mark follows a name rather than sitting in it.
  const journey = await readFile(
    "src/features/journal/components/journey-page.tsx",
    "utf8",
  );
  assert.match(
    journey,
    /className="mt-3 flex min-w-0 items-center gap-2 text-13"/,
  );
  const caseAuthor = await readFile(
    "src/features/moderation/components/case-author.tsx",
    "utf8",
  );
  assert.match(
    caseAuthor,
    /className="flex min-w-0 items-center gap-1 text-14">\s*<strong className="min-w-0 truncate text-14/,
  );
});
