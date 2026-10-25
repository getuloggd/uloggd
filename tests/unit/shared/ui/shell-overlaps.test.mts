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

  // From 621px the tray sits higher, at the mineral notice's 24px, and the footer
  // keeps that much more, beside the play bar from 901px too.
  const wide = px(tray, /sm:bottom-\[calc\((\d+)px\+var\(--bottom-notice/);
  const wideRoom = px(
    footer,
    /sm:\[body:has\(\[data-upload-tray\]\)_&\]:pb-\[calc\((\d+)px\+env\(safe-area-inset-bottom\)\)\]/,
  );
  const besideBar = px(
    footer,
    /min-\[901px\]:\[body:has\(\.play-bar\):has\(\[data-upload-tray\]\)_&\]:pb-\[calc\((\d+)px\+env/,
  );
  const wideCovered = covered - bottom + wide;
  assert.ok(wideRoom >= wideCovered + 12, `${wideRoom}px for ${wideCovered}`);
  assert.ok(besideBar >= wideCovered + 12, `${besideBar}px for ${wideCovered}`);
});

test("the upload tray and the mineral notice share their corner: the same edges and width from 621px", async () => {
  const tray = await read(
    "src/features/screenshots/components/gallery-upload-tray.tsx",
  );
  // The notice's frame, in utilities (it was `.xp-feedback` in
  // navigation.css until the levels left, 2026-10-21).
  const notices = await read(
    "src/features/wallet/components/mineral-notices.tsx",
  );
  const frame = notices.match(/const noticeClass = cn\(([\s\S]*?)\);/);
  assert.ok(frame, "the notice keeps its frame in one class list");
  const card = frame[1];
  // Tailwind's spacing step is 4px: right-6 is 24px, w-90 is 360px.
  const right = px(tray, /sm:right-(\d+) /) * 4;
  const bottom = px(tray, /sm:bottom-\[calc\((\d+)px\+var\(--bottom-notice/);
  const width = px(tray, /sm:w-(\d+)"/) * 4;
  assert.equal(right, px(card, /sm:right-(\d+) /) * 4);
  assert.equal(
    bottom,
    px(card, /sm:bottom-\[max\(calc\((\d+)px\+env\(safe-area-inset-bottom\)\)/),
  );
  assert.equal(width, px(card, /sm:w-\[min\((\d+)px,/));
  // And it sits 12px above the tray while the tray is up, at every width,
  // over the play bar too (on a phone, from 621px, and over the bar under
  // and from 901px).
  assert.equal(
    card.match(/calc\(var\(--bottom-upload-tray,0px\)\+12px\)/g)?.length,
    4,
  );
  // Beside an open play session's bar from 901px, the room left between
  // the bar (the sidebar, 18px and 430px) and the tray's own edge, 12px
  // clear of the bar.
  assert.equal(
    px(tray, /calc\(100%-var\(--sidebar-width\)-(\d+)px\)/),
    18 + 430 + 12 + right,
  );
  // The notice steps over the bar: it covered the bar's stop button for
  // its 7.6 seconds from 621 to about 1064px. Over the closed bar at the
  // tray's height where the bar runs edge to edge, and at that same height
  // from 901px too (the room beside the bar left 55px for its words at
  // 901px, so it does not narrow into it as the tray does); not over the
  // opened bar.
  const over = px(
    tray,
    /max-\[900px\]:\[body:has\(\.play-bar\)_&\]:bottom-\[calc\((\d+)px\+var/,
  );
  for (const width of ["max-[900px]", "min-[901px]"])
    assert.equal(
      px(
        card,
        new RegExp(
          `${width.replace(/[[\]]/g, "\\$&")}:\\[body:has\\(\\.play-bar\\)_&\\]:bottom-\\[max\\(calc\\((\\d+)px\\+var\\(--bottom-notice`,
        ),
      ),
      over,
      `the notice at ${width}`,
    );
  const hidden = "max-[900px]:[body:has(.play-bar[data-open])_&]:hidden";
  assert.ok(tray.includes(hidden), `the tray: ${hidden}`);
  assert.ok(card.includes(hidden), `the notice: ${hidden}`);
  assert.doesNotMatch(card, /min-\[901px\]:\[body:has\(\.play-bar\)_&\]:w-/);
});

test("the modals drawn by their own stylesheets sit over the notices and under the dialogs", async () => {
  const tokens = await read("src/styles/tokens.css");
  const layer = (name: string) =>
    px(tokens, new RegExp(`--layer-${name}: (\\d+);`));
  assert.ok(layer("toast") < layer("sheet-backdrop"));
  assert.ok(layer("sheet-backdrop") < layer("sheet"));
  // A dialog opened from one of them (the accounts sheet from the phone
  // menu's account row) covers it with its veil.
  assert.ok(layer("sheet") < layer("dialog-backdrop"));

  const rule = (css: string, selector: string) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at >= 0, selector);
    return css.slice(at, css.indexOf("}", at));
  };
  const sheets: [string, string, string][] = [
    [
      "src/components/layout/styles/mobile-drawer.css",
      ".drawer-backdrop",
      "sheet-backdrop",
    ],
    [
      "src/features/search/styles/global-search.css",
      ".search-modal-backdrop",
      "sheet-backdrop",
    ],
    [
      "src/features/search/styles/global-search.css",
      ".mobile-search-modal",
      "sheet",
    ],
    [
      "src/features/search/styles/global-search.css",
      ".cover-modal-backdrop",
      "sheet-backdrop",
    ],
    ["src/features/search/styles/global-search.css", ".cover-modal", "sheet"],
    [
      "src/features/cookies/styles/consent.css",
      ".cookie-modal-backdrop",
      "sheet-backdrop",
    ],
    ["src/features/cookies/styles/consent.css", ".cookie-modal", "sheet"],
  ];
  for (const [file, selector, name] of sheets)
    assert.match(
      rule(await read(file), selector),
      new RegExp(`z-index: var\\(--layer-${name}\\);`),
      selector,
    );
  const drawer = await read("src/components/layout/mobile-sidebar.tsx");
  assert.match(
    drawer,
    /className="mobile-drawer fixed inset-y-0 left-0 z-\(--layer-sheet\) /,
  );

  // The notifications were one of these sheets until they became the bell's
  // dropdown (2026-10-25): the menus' panel, on the popovers' layer, which is
  // over the notices too, and the moderation reason they open is a dialog.
  assert.ok(layer("toast") < layer("popover"));
  const inbox = await read(
    "src/features/notifications/components/notification-center.tsx",
  );
  assert.match(inbox, /const PANEL = menuPanelClass\(/);
  assert.match(inbox, /<Popover\.Content\b[^>]*\bclassName=\{PANEL\}/);
  const layout = await read("src/styles/layout.css");
  assert.doesNotMatch(layout, /\.notification-(dialog|backdrop)\b/);
  assert.match(
    rule(layout, ".notification-detail-backdrop"),
    /z-index: var\(--layer-dialog-backdrop\);/,
  );

  // The notices: the tray and the mineral notice on the toast layer, the
  // cookie notice under it, all of them under an open sheet's veil.
  const tray = await read(
    "src/features/screenshots/components/gallery-upload-tray.tsx",
  );
  assert.match(tray, /"fixed z-\(--layer-toast\) /);
  const notices = await read(
    "src/features/wallet/components/mineral-notices.tsx",
  );
  assert.match(notices, /"fixed z-\(--layer-toast\) /);
  // Nothing in a stylesheet places it any more, to outrank the utilities.
  const navigation = await read("src/components/layout/styles/navigation.css");
  assert.doesNotMatch(navigation, /\.xp-feedback/);
  const consent = await read("src/features/cookies/styles/consent.css");
  assert.ok(
    px(rule(consent, ".cookie-banner"), /z-index: (\d+);/) <
      layer("sheet-backdrop"),
  );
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
