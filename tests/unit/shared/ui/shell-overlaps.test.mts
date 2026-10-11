import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Things in the shell that sit over other things.
 *
 * The play bar floats over the bottom edge while a session is open; when the
 * phone footer stopped keeping room for the old floating create button, it
 * stopped keeping room for the bar as well, and the copyright row and the
 * status link ended under it. The share dialog's copied state lost to its own
 * hover when its rules changed files, because the pointer is still on the
 * button that was just pressed.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const px = (source: string, pattern: RegExp) => {
  const match = source.match(pattern);
  assert.ok(match, `no match for ${pattern}`);
  return Number(match[1]);
};

test("the footer keeps room for the play bar only while it is on screen", async () => {
  const footer = await read("src/components/layout/platform-footer.tsx");
  const room = px(
    footer,
    /\[body:has\(\.play-bar\)_&\]:pb-\[calc\((\d+)px\+env\(safe-area-inset-bottom\)\)\]/,
  );
  // Without the bar, the phone footer ends 24px above the inset.
  assert.match(footer, / pb-\[calc\(24px\+env\(safe-area-inset-bottom\)\)\] /);
  // The closed bar: its offset from the bottom, the cover that sets the
  // head's height, the head's padding and the border.
  const sessions = await read("src/features/play/styles/sessions.css");
  const bar = sessions.slice(sessions.indexOf(".play-bar {"));
  const bottom = px(bar, /bottom: calc\((\d+)px \+ var\(--bottom-notice/);
  const cover = px(
    sessions.slice(sessions.indexOf(".play-bar-cover {")),
    /height: (\d+)px;/,
  );
  const padding = px(
    sessions,
    /\.play-bar:not\(\[data-open\]\) \.play-bar-head \{\s*padding-block: (\d+)px;/,
  );
  const covered = bottom + cover + padding * 2 + 2;
  assert.ok(
    room >= covered + 12,
    `the footer keeps ${room}px; the closed bar covers ${covered}px of the bottom edge`,
  );
  // The bar's root carries the class the footer looks for.
  const component = await read(
    "src/features/play/components/play-session-bar.tsx",
  );
  assert.match(component, /className="play-bar"/);
});

test("a copied link stays green under the pointer that copied it", async () => {
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  // The whole cascade in import order: the copied state's colours come after
  // the hover's, at the same specificity, so they win while both apply.
  const hover = css.lastIndexOf(".share-dialog-actions > button:hover {");
  const success = css.lastIndexOf(
    ".share-dialog-actions > button[data-success] {",
  );
  assert.ok(hover > 0 && success > 0);
  assert.ok(
    success > hover,
    "the hover rule comes after the copied state and paints over it",
  );
  assert.match(
    css.slice(success),
    /^\.share-dialog-actions > button\[data-success\] \{\s*border-color: [^;]+;\s*background: [^;]+;/,
  );
  // One home for the dialog's rules.
  const account = await read("src/features/settings/styles/account.css");
  assert.doesNotMatch(account, /\.share-dialog/);
});
