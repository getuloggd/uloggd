import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  commentAvatarBoxClass,
  commentElbowClass,
  commentFrameClass,
  commentRailClass,
  commentRepliesClass,
  commentTrunkClass,
  commentVacantAvatarClass,
} from "@/features/comments/components/comment-thread-classes.ts";

/**
 * Every comment thread is drawn by one component (`CommentThread`) in
 * utilities, and its lines meet: the line under an avatar starts at the
 * avatar's centre, each reply's elbow leaves from that line and ends 4px
 * before the reply's avatar at the avatar's middle (docs/architecture/
 * frontend-styling.md, "Comment threads"). The look used to be unlayered
 * rules in profile.css and four other sheets, which beat any utility, and
 * under an item's thread the line started below the comment, unattached to
 * anyone.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

async function stylesheets() {
  const found: string[] = [];
  for (const entry of await readdir(path.join(ROOT, "src"), {
    recursive: true,
  }))
    if (entry.endsWith(".css")) found.push(path.join("src", entry));
  return found;
}

test("no stylesheet names the thread's old classes", async () => {
  const named: string[] = [];
  for (const file of await stylesheets()) {
    const css = (await read(file)).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const match of css.matchAll(
      /\.(profile-comments?(?:-[\w-]+)?|content-comments|comment-identity|profile-reply-form)\b/g,
    ))
      named.push(`${file}: ${match[0]}`);
  }
  assert.deepEqual(named, []);
});

test("the classes the specs find a thread by stay in the markup", async () => {
  const source = (
    await Promise.all(
      [
        "comment-parts.tsx",
        "comment-branch.tsx",
        "comment-composer.tsx",
        "content-comments.tsx",
        "profile-comments.tsx",
      ].map((file) => read(`src/features/comments/components/${file}`)),
    )
  ).join("\n");
  for (const hook of [
    '"profile-comments content-comments"',
    '"profile-comments"',
    '"profile-comment-composer"',
    '"profile-comment-actions ',
    '"profile-comment-more"',
    '"profile-comment-reply-action"',
    '"profile-comment-pending"',
    '"comment-identity ',
    'data-context-kind="comment"',
  ])
    assert.ok(source.includes(hook), hook);
});

test("every thread is drawn by CommentThread", async () => {
  for (const file of ["content-comments.tsx", "profile-comments.tsx"]) {
    const source = await read(`src/features/comments/components/${file}`);
    assert.match(source, /<CommentThread\b/, file);
    assert.match(source, /useCommentThread\(\{/, file);
    // The per-comment drawing lived in each list, and drifted apart.
    assert.doesNotMatch(
      source,
      /function renderComment|<CommentArticle\b/,
      file,
    );
  }
  const parts = await read(
    "src/features/comments/components/comment-parts.tsx",
  );
  assert.doesNotMatch(parts, /buildCommentTree/);
});

/** The rem in a class like `left-[calc(-0.75rem-1px)]` or `pl-7`. */
function rem(classes: string, utility: string, variant = "") {
  for (const name of classes.split(/\s+/)) {
    if (!name.startsWith(`${variant}${utility}-`)) continue;
    const value = name.slice(variant.length + utility.length + 1);
    const calc = /^\[calc\((-?[\d.]+)rem[+-]1px\)\]$/.exec(value);
    if (calc) return Number(calc[1]);
    const step = /^(-?[\d.]+)$/.exec(value);
    if (step) return Number(step[1]) / 4;
  }
  throw new Error(`no ${variant}${utility} in ${classes}`);
}

test("the line under a comment's avatar runs on into its replies", () => {
  // The trunk's left edge is the avatar's centre less 1px (the 2px line
  // centred); a reply list steps in, and its line sits that far back.
  const cases = [
    { parent: "md" as const, level: 0, variant: "" },
    { parent: "md" as const, level: 0, variant: "sm:" },
    { parent: "reply" as const, level: 1, variant: "" },
    { parent: "reply" as const, level: 1, variant: "sm:" },
  ];
  for (const { parent, level, variant } of cases) {
    const trunk = commentTrunkClass[parent];
    const trunkX =
      variant && trunk.includes(`${variant}left-`)
        ? rem(trunk, "left", variant)
        : rem(trunk, "left");
    const steps = commentRepliesClass(level);
    const step =
      variant && steps.includes(`${variant}pl-`)
        ? rem(steps, "pl", variant)
        : rem(steps, "pl");
    const line =
      variant && commentRailClass.includes(`${variant}left-`)
        ? rem(commentRailClass, "left", variant)
        : rem(commentRailClass, "left");
    assert.equal(step + line, trunkX, `${parent} ${variant || "phone"}`);
  }
  // The steps: 28px under a first comment on a phone, 24px under a reply,
  // 32px from 621px.
  assert.match(commentRepliesClass(0), /\bpl-7\b.*\bsm:pl-8\b/);
  assert.match(commentRepliesClass(1), /\bpl-6\b.*\bsm:pl-8\b/);
  // A reply's avatar: 24px on a phone, 32px from 621px.
  assert.equal(commentAvatarBoxClass.reply, "size-6 sm:size-8");
});

test("each elbow ends 4px before the reply's avatar, at its middle", () => {
  for (const variant of ["", "sm:"]) {
    const elbow = commentElbowClass("comment", true);
    const pick = (utility: string) =>
      variant && elbow.includes(`${variant}${utility}-`)
        ? rem(elbow, utility, variant)
        : rem(elbow, utility);
    // Left edge plus width: 0.25rem before the reply's own edge.
    assert.equal(pick("left") + pick("w"), -0.25, variant || "phone");
    // Its 2px foot centred on the avatar: the frame's top padding and half
    // the avatar, as tall as that and 1px.
    const frame = commentFrameClass.reply;
    const top = rem(frame, "py");
    const avatar =
      variant && commentAvatarBoxClass.reply.includes(`${variant}size-`)
        ? rem(commentAvatarBoxClass.reply, "size", variant)
        : rem(commentAvatarBoxClass.reply, "size");
    assert.equal(pick("h"), top + avatar / 2, variant || "phone");
  }
  // The last reply has no rail below its elbow; one before another leaves
  // the rail's 2px to the rail, so the translucent lines never overlap.
  assert.doesNotMatch(commentElbowClass("comment", true), /clip-path/);
  assert.match(
    commentElbowClass("comment", false),
    /\[clip-path:inset\(0_0_0_2px\)\]/,
  );
});

test("the lines are 2px in the theme's strong line colour, and nothing else", () => {
  const lines = [
    commentTrunkClass.md,
    commentTrunkClass.reply,
    commentRailClass,
    commentElbowClass("comment", false),
    commentElbowClass("row", true),
    commentVacantAvatarClass("md"),
  ];
  for (const classes of lines) {
    assert.match(classes, /\b(bg|border)-line-strong\b/, classes);
    // No colour of its own: no hex, rgb or stock palette.
    assert.doesNotMatch(
      classes,
      /#[0-9a-f]{3,8}\b|rgb\(|-(gray|slate|zinc|neutral|stone|white|black)(-|\b)/i,
      classes,
    );
  }
  for (const classes of [commentTrunkClass.md, commentRailClass])
    assert.match(classes, /\bw-\[2px\]/);
  assert.match(
    commentElbowClass("row", true),
    /\bborder-b-2\b.*\bborder-l-2\b/,
  );
});
