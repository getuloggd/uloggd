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
const LISTS = [
  "src/features/comments/components/content-comments.tsx",
  "src/features/comments/components/profile-comments.tsx",
];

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
  for (const file of LISTS) {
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
      /<Tooltip\s+label=\{tri\(\s*lang,\s*"Mais ações do comentário"[\s\S]{0,200}?<DropdownMenu\.Trigger asChild>\s*<button\s+className="profile-comment-more"/,
      file,
    );
  }
});

test("no stylesheet gives the comment's tools a row of their own", async () => {
  const css = (await read("src/features/profile/styles/profile.css")).replace(
    /\/\*[\s\S]*?\*\//g,
    "",
  );
  assert.doesNotMatch(css, /\.profile-comment-actions \.activity-entry-tools/);
  // The footer's own buttons still leave migrated controls alone.
  assert.match(css, /\.profile-comment-actions button:not\(\[data-ui\]\) \{/);
});
