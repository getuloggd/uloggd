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

test("the footer keeps room for the gallery's upload tray, and for it over the play bar", async () => {
  const footer = await read("src/components/layout/platform-footer.tsx");
  const room = px(
    footer,
    /\[body:has\(\[data-upload-tray\]\)_&\]:pb-\[calc\((\d+)px\+env\(safe-area-inset-bottom\)\)\]/,
  );
  const stacked = px(
    footer,
    /max-\[900px\]:\[body:has\(\.play-bar\):has\(\[data-upload-tray\]\)_&\]:pb-\[calc\((\d+)px\+env\(safe-area-inset-bottom\)\)\]/,
  );
  const tray = await read(
    "src/features/screenshots/components/gallery-upload-tray.tsx",
  );
  // The phone's offset, and the tray's line while it works: its padding
  // and 44px toggle, the bar under it with its padding, and the border.
  const bottom = px(
    tray,
    /"inset-x-3 bottom-\[calc\((\d+)px\+var\(--bottom-notice/,
  );
  assert.match(tray, /items-center gap-1 p-1\.5/);
  assert.match(tray, /flex min-h-11 min-w-0 flex-1/);
  assert.match(tray, /<div className="px-3\.5 pb-3">/);
  const covered = bottom + 6 * 2 + 44 + 12 + 6 + 2;
  assert.ok(
    room >= covered + 12,
    `the footer keeps ${room}px; the tray covers ${covered}px`,
  );
  // Over the play bar where that bar runs edge to edge.
  const lifted = px(
    tray,
    /max-\[900px\]:\[body:has\(\.play-bar\)_&\]:bottom-\[calc\((\d+)px\+var/,
  );
  assert.ok(stacked >= lifted + covered - bottom + 12, `${stacked}px`);
  assert.match(tray, /data-upload-tray/);
});

test("a copied link stays green under the pointer that copied it", async () => {
  // The dialog wears the skin and its answers are utilities in the
  // component. The hover's edge and fill stand down while the button says it
  // copied, so they cannot paint over the green, whichever comes later in the
  // generated sheet.
  const source = await read("src/components/shared/share-button.tsx");
  const action = source.match(/const shareActionClass = cn\(([\s\S]*?)\);/);
  assert.ok(action, "the share actions keep one class list");
  const classes: string[] = action[1].match(/[^\s"`,]+/g) ?? [];
  const hovers = classes.filter((one) => one.startsWith("hover:"));
  assert.ok(hovers.length > 0);
  for (const hover of hovers)
    assert.ok(
      hover.startsWith("hover:not-disabled:not-data-success:"),
      `${hover} would paint over the copied state`,
    );
  assert.ok(classes.includes("data-success:border-success/40"));
  assert.ok(classes.includes("data-success:bg-success/8"));
  // No stylesheet rule is left to outrank the utilities.
  const css = await readProjectCss(path.join(ROOT, "src/styles/globals.css"));
  assert.doesNotMatch(css, /\.share-dialog/);
});
