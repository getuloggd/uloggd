import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { staffRemoveClass } from "@/features/moderation/components/staff-remove.tsx";
import {
  reactionClass,
  reactionsClass,
} from "@/components/shared/reaction-classes";

/**
 * The staff removal, drawn by utilities wherever it appears: under a post,
 * beside a comment's actions, and in a card's row of buttons. Its look used
 * to live in reviews/detail.css, and the comment footer and the gallery each
 * had an unlayered rule aimed at it; any of those left behind would now beat
 * the utilities.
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

test("on a card it is the shield alone, at the card buttons' size, still red", () => {
  // Decided 2026-10-22: the pill over a card's picture moved into the card's
  // row, after the like, the comment and the report flag.
  const icon = classes(staffRemoveClass({ icon: true }));
  const card = classes(reactionClass({ size: "card", kind: "comment" }));
  for (const utility of ["h-6", "rounded-6", "relative", "z-2"])
    assert.ok(card.includes(utility), `the card's buttons have ${utility}`);
  for (const utility of [
    "size-6",
    "rounded-6",
    "relative",
    "z-2",
    "flex-none",
    "px-0",
    "text-danger",
    "border-danger/35",
    "data-armed:bg-danger/18",
    "focus-visible:outline-2",
  ])
    assert.ok(icon.includes(utility), `icon has ${utility}`);
  // One height on every pointer, as the like and the comment beside it.
  for (const utility of [
    "min-h-8",
    "pointer-coarse:min-h-10",
    "rounded-8",
    "px-2.5",
  ])
    assert.ok(!icon.includes(utility), `icon drops ${utility}`);
  // Nothing hangs over a picture any more, and nothing has its own scrim.
  for (const options of [{}, { compact: true }, { icon: true }])
    for (const name of classes(staffRemoveClass(options)))
      assert.doesNotMatch(
        name,
        /^(?:absolute|top-|right-|opacity-0$|bg-black\/|text-\[#)/,
      );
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
  // The comment footer's own buttons are utilities too (comment-branch.tsx),
  // with no rule of the footer's left to reach them.
  assert.doesNotMatch(css, /\.profile-comment-actions\b/);
  const source = await read(
    "src/features/moderation/components/staff-remove.tsx",
  );
  // The hooks the e2e specs find it by stay; the look is the utilities.
  assert.match(source, /"staff-remove-action",\s*staffRemoveClass\(/);
  assert.match(source, /data-armed=\{open \|\| undefined\}/);
  assert.match(source, /data-context-action="moderate"[\s\S]*?data-ui\s*>/);
  // Icon-only, it is named and hinted by the word the compact one shows.
  assert.match(source, /aria-label=\{icon \? word : undefined\}/);
  assert.match(source, /<Tooltip label=\{word\}>\{trigger\}<\/Tooltip>/);
  // The overlay over a linked card is gone, with its wrapper.
  assert.doesNotMatch(source, /function StaffOverlay|group\/staff|overlay=/);
});

test("a comment offers it in its more menu, and the thread asks in a dialog", async () => {
  // Every action on a comment is in its more menu (2026-10-26), staff's
  // removal among them: "Moderar" in the danger tone, for staff and never
  // on their own comment, opening the same confirmation as a dialog held
  // once for the whole thread.
  const menu = await read(
    "src/features/comments/components/comment-branch.tsx",
  );
  assert.doesNotMatch(menu, /<StaffRemove\b/);
  assert.match(menu, /const staff = useStaffRemovable\(comment\.author_id\);/);
  assert.match(
    menu,
    /key: "moderate",\s*label: tri\(lang, "Moderar", "Moderate", "Moderar"\),[\s\S]{0,120}?danger: true,\s*context: "moderate",/,
  );
  const thread = await read(
    "src/features/comments/components/comment-thread.tsx",
  );
  assert.match(
    thread,
    /<StaffRemoveDialog\s+open=\{Boolean\(moderating\)\}[\s\S]*?kind=\{commentKind\}\s+id=\{moderating\?\.id \?\? null\}[\s\S]*?onRemoved=\{\(\) => void controller\.refresh\(\)\}/,
  );
  const source = await read(
    "src/features/moderation/components/staff-remove.tsx",
  );
  // One check for the popover and the menu, one set of words, one request.
  assert.match(
    source,
    /export function useStaffRemovable\(authorId\?: string \| null\) \{\s*const \{ staff, viewerId \} = useStaff\(\);\s*return staff && !\(authorId && viewerId && authorId === viewerId\);/,
  );
  assert.match(
    source,
    /export function StaffRemove\(props: StaffRemoveProps\) \{\s*if \(!useStaffRemovable\(props\.authorId\)\) return null;/,
  );
  assert.equal(source.match(/await moderate\(/g)?.length, 1);
  // The dialog is the site's confirmation, with the popover's reason and
  // saved reasons, and a hook of its own for the specs.
  assert.match(source, /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/);
  assert.match(source, /data-staff-remove-dialog/);
  assert.equal(
    source.match(/<StaffRemoveFields removal=\{removal\} lang=\{lang\} \/>/g)
      ?.length,
    2,
  );
});

test("the list, review and gallery cards keep it in their row, after the report", async () => {
  for (const [file, kind] of [
    ["src/features/lists/components/list-preview-card.tsx", "LIST"],
    ["src/features/reviews/components/review-preview-card.tsx", "REVIEW"],
    ["src/features/screenshots/components/shots-gallery.tsx", "SCREENSHOT"],
  ] as const) {
    const source = await read(file);
    assert.doesNotMatch(source, /<StaffOverlay\b|\boverlay="/);
    // The like and the comment, then the flag, then the shield, all at the
    // card's size, in the row's `tools`.
    assert.match(
      source,
      new RegExp(
        `tools=\\{[\\s\\S]*?<ReportAction\\s+kind="${kind}"[\\s\\S]*?\\bcard\\s*\\/>[\\s\\S]*?<StaffRemove\\s+kind="${kind}"[\\s\\S]*?\\bicon\\s*\\/>`,
      ),
      file,
    );
  }
  // The row draws the tools after the pair, in the pair's group and gap.
  const caption = await read("src/components/shared/card-caption.tsx");
  assert.match(
    caption,
    /<span className=\{reactionsClass\("card"\)\}>\s*\{reactions\}\s*\{tools\}\s*<\/span>/,
  );
  assert.ok(classes(reactionsClass("card")).includes("gap-1"));
  // Four buttons and the facts' 10px overflowed the narrowest cards (143px
  // gallery tiles at 320px): with the shield there, under 11rem, the facts
  // step aside, gap and all (out of the flow, so the row's gap goes with
  // them), still read by a screen reader. A row without tools is untouched.
  assert.match(caption, /tools && "group\/facts @container\/facts"/);
  assert.match(
    caption,
    /tools &&\s*"@max-\[11rem\]\/facts:group-has-\[\[data-context-action=moderate\]\]\/facts:sr-only"/,
  );
});
