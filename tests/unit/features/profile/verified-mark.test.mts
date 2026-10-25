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
