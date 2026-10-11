import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { staffRemoveClass } from "@/features/moderation/components/staff-remove.tsx";

/**
 * The staff removal, drawn by utilities wherever it appears: under a post,
 * beside a comment's actions, over a picture in the gallery and over a card
 * that is one big link. Its look used to live in reviews/detail.css, and the
 * comment footer and the gallery each had an unlayered rule aimed at it; any
 * of those left behind would now beat the utilities.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const classes = (value: string) => value.split(/\s+/);

test("the staff removal is red from the start, and 40px on a touch screen", () => {
  const inline = classes(staffRemoveClass());
  for (const utility of [
    "text-danger",
    "border-danger/35",
    "data-armed:bg-danger/18",
    "min-h-8",
    "pointer-coarse:min-h-10",
    "focus-visible:outline-2",
  ])
    assert.ok(inline.includes(utility), `inline has ${utility}`);
  assert.ok(!inline.includes("absolute"));
  // Compact replaces the height and type rather than adding to them.
  const compact = classes(staffRemoveClass({ compact: true }));
  assert.ok(compact.includes("min-h-7"));
  assert.ok(!compact.includes("min-h-8"));
  assert.ok(compact.includes("text-10"));
  assert.ok(compact.includes("pointer-coarse:min-h-10"));
});

test("over a picture it sits in the corner, and over a card it waits for the pointer", () => {
  const gallery = classes(
    staffRemoveClass({ compact: true, overlay: "always" }),
  );
  for (const utility of ["absolute", "top-2", "right-2", "bg-black/65"])
    assert.ok(gallery.includes(utility), `gallery has ${utility}`);
  assert.ok(!gallery.includes("opacity-0"), "the gallery's is always shown");
  assert.ok(!gallery.includes("text-danger"));
  const card = classes(staffRemoveClass({ compact: true, overlay: "hover" }));
  for (const utility of [
    "opacity-0",
    "group-hover/staff:opacity-100",
    "focus-visible:opacity-100",
    "data-armed:opacity-100",
    // No hover to wait for on a touch screen.
    "[@media(hover:none)]:opacity-100",
  ])
    assert.ok(card.includes(utility), `card has ${utility}`);
});

test("no stylesheet rule reaches the staff removal any more", async () => {
  // The global cascade, and the profile stylesheet that the comment footers'
  // routes add to it.
  const css =
    (await readProjectCss(path.join(ROOT, "src/styles/globals.css"))) +
    (await read("src/features/profile/styles/profile.css"));
  assert.doesNotMatch(
    css,
    /\.staff-remove-action|\.staff-overlay|\.screenshot-gallery-staff/,
  );
  // The comment footer's own buttons leave migrated controls alone.
  assert.match(css, /\.profile-comment-actions button:not\(\[data-ui\]\) \{/);
  assert.match(
    css,
    /\.profile-comment-actions button\[data-armed\]:not\(\[data-ui\]\) \{/,
  );
  const source = await read(
    "src/features/moderation/components/staff-remove.tsx",
  );
  // The hooks the e2e specs find it by stay; the look is the utilities.
  assert.match(source, /"staff-remove-action",\s*staffRemoveClass\(/);
  assert.match(source, /data-armed=\{open \|\| undefined\}/);
  assert.match(source, /data-context-action="moderate"[\s\S]*?data-ui\s*>/);
  assert.match(source, /className="group\/staff relative block min-w-0"/);
  assert.match(source, /compact\s*overlay="hover"/);
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  assert.match(
    gallery,
    /<StaffRemove\s+kind="SCREENSHOT"[^/]*gallery\.reload\(\)\}\s+compact\s+overlay="always"\s*\/>/,
  );
});
