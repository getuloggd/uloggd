import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { routeEntries } from "../../../helpers/app-segments";
import { commentHref, postPath } from "@/features/comments/comment-paths";
import type { CommentOn } from "@/features/comments/comment-types";

/**
 * The routes a push notification can open.
 *
 * A wrong segment here is invisible until someone taps a notification on their
 * lock screen and lands on a 404, which is the worst place to discover it and
 * the least likely to be reported. TypeScript cannot help: every segment is a
 * string, and they are all equally valid strings.
 *
 * So each one is checked against the route tree on disk. Resolution itself was
 * verified separately against real rows, and each resulting URL requested
 * against a production build.
 */
const source = await readFile(
  path.join(process.cwd(), "src/features/notifications/push-target.ts"),
  "utf8",
);

/** Top-level segments that exist under `app/[lang]`, route groups seen through. */
async function routeSegments() {
  const root = path.join(process.cwd(), "src/app/[lang]");
  const entries = await routeEntries(root);
  return new Set(
    entries
      .filter(({ entry }) => entry.isDirectory())
      .map(({ entry }) => entry.name),
  );
}

/** The first segment of a path under `/{lang}/`, `clip` for `clip/x`. */
const segmentOf = (path: string) => path.split("/")[0];

test("every route a notification can open exists", async () => {
  const segments = await routeSegments();

  // Pulled out of the template literals rather than listed again, so the test
  // reads what the code will actually build; a screenshot's page and a
  // comment's come from the shared comment paths, asked for here.
  const used = new Set([
    ...[...source.matchAll(/`\/\$\{lang\}\/([a-z]+)\//g)].map(
      (match) => match[1],
    ),
    segmentOf(postPath("screenshot", "x")),
    segmentOf(postPath("screenshot", "x", "clip")),
    commentHref("en", "x").split("/")[2],
  ]);
  assert.ok(used.size > 3, "parsed no routes out of the resolver");

  const missing = [...used].filter((segment) => !segments.has(segment));
  assert.deepEqual(
    missing,
    [],
    `these notifications would open a 404: ${missing.join(", ")}`,
  );
});

test("the item routes cover every kind a comment can be on", async () => {
  // A comment's page links to its item through the shared map; a kind
  // missing from it would send the person who opened the notice from the
  // comment to a 404.
  const segments = await routeSegments();
  const kinds: CommentOn[] = [
    "review",
    "list",
    "screenshot",
    "diary",
    "award",
    "profile",
  ];
  for (const kind of kinds) {
    const segment = segmentOf(postPath(kind, "x"));
    assert.ok(
      segments.has(segment),
      `comments on ${kind} would open /${segment}, which is not a route`,
    );
  }
});

test("a notice about a comment opens the comment's own page", () => {
  // Where the comment is shown with what it answers and what answers it,
  // however deep in its thread; the item's page draws three levels inline.
  const branch = source.match(
    /case "profile_comment":[\s\S]*?commentHref\(lang, [a-z]+\)/,
  )?.[0];
  assert.ok(branch, "the comment kinds no longer open the comment's page");
  for (const kind of [
    "profile_comment",
    "profile_comment_like",
    "screenshot_comment",
    "screenshot_comment_like",
    "post_comment",
    "post_comment_like",
  ])
    assert.match(branch, new RegExp(`case "${kind}":`), kind);
  assert.doesNotMatch(source, /#comment-/);
});

test("a target that cannot be resolved falls back to the feed", () => {
  // A notification that opens nothing is a lost message; one that opens the
  // wrong page is only a nuisance. Every branch has to end somewhere.
  const branches = source.match(/return feed;/g) ?? [];
  assert.ok(
    branches.length >= 8,
    "some branch stopped falling back to the feed",
  );
  assert.ok(
    !/throw new/.test(source),
    "resolution throws, which would drop the notification entirely",
  );
});
