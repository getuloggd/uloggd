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
  // The account switcher's lines: on a row at the menu's 11px or the
  // dialog's 16px, the mark was an em of those beside a 12px name.
  const switcher = await readFile(
    "src/components/layout/account-switcher.tsx",
    "utf8",
  );
  assert.match(
    switcher,
    /<span className="flex min-w-0 items-center gap-1\.5 text-12">\s*<span className="min-w-0 truncate font-semibold text-fg">\s*\{accountName\(account\)\}\s*<\/span>\s*\{account\.verified && <VerifiedNameMark \/>\}/,
  );
});

/**
 * A shot's and a clip's page (owner, 2026-10-28): the mark stood beside the
 * link that held the avatar and both lines, so it sat centred on the name
 * and the handle together, and the header's 16px made it an em of that
 * rather than of the 12px name. It is on the name's own line now, in a row
 * at the name's size, with the handle under that line.
 */
test("a shot's header puts the mark on the name's line, at its size", async () => {
  const post = await readFile(
    "src/features/screenshots/components/screenshot-post.tsx",
    "utf8",
  );
  const header =
    /<header className="flex min-w-0 items-center gap-2">[\s\S]*?<\/header>/.exec(
      post,
    )?.[0];
  assert.ok(header, "the post's header");
  // The name's row, holding the name's link and the mark, then the handle.
  assert.match(
    header,
    /<span className="flex min-w-0 items-center gap-1\.5 text-12">\s*<Link[^>]*>\s*\{authorName\}\s*<\/Link>\s*\{profile\.verified && \(\s*<VerifiedBadge lang=\{lang\} profileId=\{shot\.profile_id\} \/>\s*\)\}\s*<\/span>[\s\S]*?\{authorHandle\}/,
  );
  // The mark appears once, and the size is on the row rather than the link.
  assert.equal(header.match(/<VerifiedBadge/g)?.length, 1);
  const nameLink = /<Link[^>]*>\s*\{authorName\}/.exec(header)?.[0];
  assert.ok(nameLink, "the name's link");
  assert.doesNotMatch(nameLink, /text-1\d/);
  // One stop for the keyboard: the picture and the handle lead to the
  // profile too, out of the tab order.
  assert.equal(header.match(/tabIndex=\{-1\}/g)?.length, 2);
  assert.doesNotMatch(nameLink, /tabIndex/);
});
