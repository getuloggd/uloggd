import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  commentActionWordClass,
  commentToolsClass,
} from "@/features/comments/components/comment-parts.tsx";

/**
 * The actions under a comment the reader wrote: like, Responder, a divider,
 * Editar, Excluir and the more menu. On a 390px phone the words wrapped them
 * onto three rows (like and Responder, then Editar and Excluir under a line,
 * then the more menu alone), from a phone rule in profile.css that gave the
 * author's controls a row of their own. They hold one row now: below 700px
 * an action named by a word shows its icon, with the word kept for screen
 * readers and the context menu and shown as a tooltip.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
// Both lists, an item's and the wall, draw their comments through
// `CommentThread`, whose rows come from here (comment-thread-style.test.mts
// holds that they do).
const ROW = "src/features/comments/components/comment-branch.tsx";

test("below 700px a comment action's word is read out rather than drawn", () => {
  assert.equal(commentActionWordClass, "max-[700px]:sr-only");
  // The divider before the author's and staff's controls, on the same row,
  // and nothing when the reader has none of them.
  for (const utility of [
    "inline-flex",
    "border-l",
    "border-line",
    "pl-2.5",
    "[&:not(:has(button,a))]:hidden",
  ])
    assert.ok(commentToolsClass.split(" ").includes(utility), utility);
  assert.doesNotMatch(commentToolsClass, /basis-full|border-t/);
});

test("the tooltip names an icon-only action, and only where it is icon-only", async () => {
  const parts = await read(
    "src/features/comments/components/comment-parts.tsx",
  );
  assert.match(
    parts,
    /<Tooltip label=\{label\} className="min-\[700px\]:hidden">/,
  );
  const tooltip = await read("src/components/ui/tooltip.tsx");
  assert.match(
    tooltip,
    /className=\{cn\("app-tooltip-positioner", className\)\}/,
  );
});

test("both comment lists draw one row of actions at every width", async () => {
  const file = ROW;
  const source = await read(file);
  // No phone order that sent the author's controls to a row of their own,
  // and no more menu pushed to the end of a row above them.
  assert.doesNotMatch(source, /max-\[700px\]:(order-1|ml-auto)/, file);
  assert.match(source, /<span className=\{commentToolsClass\}>/, file);
  // Responder and Editar: the icon, then the word that gives way on a
  // phone, inside the tooltip that says it there.
  for (const word of ["t.reply", "t.edit"])
    assert.match(
      source,
      new RegExp(
        `<CommentActionTip label=\\{${word.replace(".", "\\.")}\\}>[\\s\\S]{0,700}?<span className=\\{commentActionWordClass\\}>\\s*\\{${word.replace(".", "\\.")}\\}\\s*</span>`,
      ),
      `${file}: ${word}`,
    );
  // Excluir gives way too, but armed its question stays on screen: a red
  // bin alone would not say that a second press deletes.
  assert.match(
    source,
    /<CommentActionTip label=\{deleteWord\}>[\s\S]{0,1600}?className=\{\s*deleteArmed \? undefined : commentActionWordClass\s*\}/,
    file,
  );
  // The more menu is icon-only everywhere, with its name and a tooltip.
  assert.match(
    source,
    /const moreLabel = tri\(\s*lang,\s*"Mais ações do comentário",\s*"More comment actions",\s*"Más acciones del comentario",?\s*\);/,
    file,
  );
  assert.match(
    source,
    /<Tooltip label=\{moreLabel\}>\s*<DropdownMenu\.Trigger asChild>\s*<button\s+className=\{cn\(\s*"profile-comment-more",[\s\S]{0,200}?aria-label=\{moreLabel\}/,
    file,
  );
});

test("no stylesheet gives the comment's tools a row of their own", async () => {
  const css = (await read("src/features/profile/styles/profile.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.doesNotMatch(css, /\.profile-comment-actions\b/);
  // The row's buttons are migrated controls, drawn by their utilities, so
  // the legacy control rules leave them alone as they leave the staff
  // removal beside them.
  const row = await read(ROW);
  for (const action of ["reply", "edit", "delete", "more"])
    assert.match(
      row,
      new RegExp(`data-context-action="${action}"\\s+data-ui`),
      action,
    );
});

test("an item's thread counts its likes as numbers before a like adds to them", async () => {
  // The list answers a post's like count as text (PostgreSQL's bigint); the
  // like button adds to it at once, so "2" turned 21 and an unlike drew no
  // count at all until the like's own answer arrived.
  const file = "src/features/comments/components/content-comments.tsx";
  const source = await read(file);
  assert.match(
    source,
    /api\.get<\{ data: CommentRow\[\] \}>\(`\/comments\?\$\{query\}`\)[\s\S]{0,600}?like_count: Number\(row\.like_count\)/,
    file,
  );
});
