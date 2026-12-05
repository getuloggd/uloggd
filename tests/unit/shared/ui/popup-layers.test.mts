import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import {
  dialogBackdropClass,
  dialogPopupClass,
} from "@/components/ui/dialog-skin.ts";
import { filesUnder, openingTags, squash } from "../../../helpers/jsx-source";

/**
 * A modal sits over everything that was open before it, and a popup over
 * the dialog it was opened in.
 *
 * The level dialog opened from the account menu left that menu bright over
 * its veil, beside the dialog, as if the dialog were under it (2026-10-20):
 * the popovers were on a layer over the dialogs, so that a select in a
 * dialog would open over it, and a fixed order cannot also put a dialog
 * over the menu it came from. Every popup Base UI portals is on one layer
 * now, and the order on screen is the order in the page: a portal is added
 * at the end of the body when it mounts, or of the portal of the popup it
 * is rendered inside, after that popup.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

const rule = (css: string, selector: string) => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, selector);
  return css.slice(at, css.indexOf("}", at));
};

/** The opening tag of an element, formatting taken out. */
async function tagIn(file: string, element: string) {
  const name = new RegExp(`<${element.replace(".", "\\.")}\\b`, "g");
  const [found] = openingTags(await read(file), name);
  assert.ok(found, `${element} in ${file}`);
  return squash(found.tag);
}

test("every portaled popup shares one layer, between the sheets and what floats over them", async () => {
  const tokens = await read("src/styles/tokens.css");
  const layer = (name: string) => {
    const found = new RegExp(`--layer-${name}: (\\d+);`).exec(tokens);
    assert.ok(found, `--layer-${name}`);
    return Number(found[1]);
  };
  const shared = layer("dialog-backdrop");
  for (const name of ["dialog", "popover", "tooltip", "context-menu"])
    assert.equal(layer(name), shared, `--layer-${name}`);
  // The notices dim under a modal's veil with the page, and the sheets
  // drawn by their own stylesheets are under a dialog opened from them.
  assert.ok(layer("toast") < layer("sheet-backdrop"));
  assert.ok(layer("sheet") < shared);
  // Only what nothing opens from rides over the popups, and the splash and
  // the takeover over that.
  assert.ok(shared < layer("float"));
  assert.ok(layer("float") < layer("splash"));
  assert.ok(layer("splash") < layer("takeover"));
});

test("each kind of popup is drawn on that layer", async () => {
  const has = (value: string, one: string) =>
    assert.ok(value.split(/\s+/).includes(one), `${one} in "${value}"`);
  has(dialogBackdropClass(), "z-(--layer-dialog-backdrop)");
  has(dialogPopupClass(), "z-(--layer-dialog)");
  assert.ok(
    (
      await tagIn("src/components/ui/dropdown-menu.tsx", "BaseMenu.Positioner")
    ).includes('className={popupPositionerClass("z-(--layer-popover)")}'),
  );
  assert.ok(
    (
      await tagIn(
        "src/features/settings/components/settings-search.tsx",
        "Autocomplete.Positioner",
      )
    ).includes('className="z-(--layer-popover)'),
  );
  const sheets: [string, string, string][] = [
    ["src/styles/tokens.css", ".ui-select-positioner", "popover"],
    [
      "src/features/journal/styles/resume.css",
      ".ui-popover-positioner",
      "popover",
    ],
    [
      "src/components/ui/styles/tooltips.css",
      ".app-tooltip-positioner",
      "tooltip",
    ],
    [
      "src/features/search/styles/global-search.css",
      ".site-context-positioner",
      "context-menu",
    ],
    // The answer to an action just taken from the context menu, perhaps in
    // a dialog: over it rather than dimmed under its veil.
    [
      "src/features/search/styles/global-search.css",
      ".site-context-notice",
      "float",
    ],
  ];
  for (const [file, selector, name] of sheets)
    assert.match(
      rule(await read(file), selector),
      new RegExp(`z-index: var\\(--layer-${name}\\);`),
      selector,
    );
});

test("a dialog draws its veil before its popup, which on one layer puts the popup over it", async () => {
  let dialogs = 0;
  const throughChild: string[] = [];
  for (const file of await filesUnder("src", /\.tsx$/)) {
    const source = await read(file);
    for (const block of source.matchAll(
      /<Dialog\.Portal\b[\s\S]*?<\/Dialog\.Portal>/g,
    )) {
      const at = `${file}:${source.slice(0, block.index).split("\n").length}`;
      const veil = block[0].search(/<Dialog\.Overlay\b/);
      let popup = block[0].search(/<Dialog\.Content\b/);
      if (popup < 0) {
        // The popup drawn by a component of the same file, rendered in the
        // portal: that component, once, and its own popup.
        const children = [...block[0].matchAll(/<([A-Z]\w*)\b(?!\.)/g)].filter(
          ([, name]) => !["Dialog"].includes(name),
        );
        const drawn = children.find(([, name]) => {
          const body = new RegExp(`function ${name}\\b[\\s\\S]*?\\n}\\n`).exec(
            source,
          )?.[0];
          return body !== undefined && /<Dialog\.Content\b/.test(body);
        });
        assert.ok(drawn, `${at}: a dialog whose popup this check cannot find`);
        popup = drawn.index;
        throughChild.push(`${at} (${drawn[1]})`);
      }
      dialogs += 1;
      assert.ok(veil >= 0, `${at}: a dialog without its veil`);
      assert.ok(veil < popup, `${at}: the popup comes before its veil`);
    }
  }
  assert.ok(dialogs > 50, `only ${dialogs} dialogs found`);
  // Named, so a new one is seen rather than passed over. None is left: the
  // tier editor's was the last, and a popup drawn by a component that may
  // not be there is what kept its veil over the page
  // (dialog-popup-mounted.test.mts).
  assert.deepEqual(
    throughChild.map((one) => one.replace(/:\d+ /, " ")),
    [],
  );
});

/** The stacking a stylesheet or a component writes that no layer names. */
function stackingProblems(source: string, kind: "css" | "tsx") {
  const problems: string[] = [];
  const computed = /calc\(|[+*]|\d\s*-\s*\d/;
  const tooHigh = (value: string) =>
    /^\d+$/.test(value) && Number(value) >= 990;
  if (kind === "css")
    for (const [, raw] of source
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .matchAll(/z-index:\s*([^;}]+)/g)) {
      const value = raw.trim();
      if (computed.test(value) || tooHigh(value)) problems.push(value);
    }
  else
    for (const [utility, arbitrary, variable, number] of source.matchAll(
      /(?<![\w-])z-(?:\[([^\]\s"'`]+)\]|\(([^\s"'`]+)\)|(\d+)(?![\w.-]))/g,
    )) {
      const value = arbitrary ?? variable ?? number ?? "";
      if (computed.test(value) || tooHigh(value)) problems.push(utility);
    }
  return problems;
}

test("nothing in a page names or computes a layer over the popups'", async () => {
  // A number would sit over every popup and dialog whatever was opened last,
  // and so would a sum on a layer; what has to is on the float layer, by
  // name. The check catches what it is for:
  assert.deepEqual(
    stackingProblems(
      ".a { z-index: calc(var(--layer-context-menu) + 10); } .b { z-index: 1200; } .c { z-index: var(--layer-float); } .d { z-index: 3; }",
      "css",
    ),
    ["calc(var(--layer-context-menu) + 10)", "1200"],
  );
  assert.deepEqual(
    stackingProblems(
      'className="z-[calc(var(--layer-popover)+1)] z-[1200] z-1200 z-(--layer-float) z-10 z-[2]"',
      "tsx",
    ),
    ["z-[calc(var(--layer-popover)+1)]", "z-[1200]", "z-1200"],
  );
  for (const file of await filesUnder("src", /\.css$/))
    assert.deepEqual(stackingProblems(await read(file), "css"), [], file);
  for (const file of await filesUnder("src", /\.tsx?$/))
    assert.deepEqual(stackingProblems(await read(file), "tsx"), [], file);
  // The studio's drag line and ghost, and its notice over its own sheet.
  const workspace = await read(
    "src/features/profile/studio/studio-workspace.tsx",
  );
  assert.equal(workspace.match(/z-\(--layer-float\)/g)?.length, 2);
  assert.match(
    await read("src/features/profile/studio/studio-chrome.tsx"),
    /_&\]:z-\(--layer-float\)"/,
  );
});

test("a layer drawn with React's createPortal holds no popup it would cover", async () => {
  // A React portal is not a Base UI one: what opens inside it still goes to
  // the Base UI portal around it, or the body, and on one layer that came
  // first. The Markdown editor's full screen opened its menus and tooltips
  // under itself inside the review editor and the studio's sheet. The long
  // editor that replaced it draws its full screen inside that Base UI
  // portal, after the dialog's popup and before anything opened from it.
  const editors = ["src/components/shared/rich-text/full-editor.tsx"];
  for (const file of editors) {
    const editor = squash(await read(file));
    assert.ok(
      editor.includes("setFrameHost(fullScreenHost(event.currentTarget))"),
      file,
    );
    assert.ok(editor.includes("frameHost??document.body"), file);
    assert.ok(
      editor.includes(
        'functionfullScreenHost(from:Element){returnfrom.closest<HTMLElement>("[data-base-ui-portal]");}',
      ),
      file,
    );
  }
  // Base UI marks its portals so, and nests one in the nearest portal.
  const portal = await read(
    "node_modules/@base-ui/react/floating-ui-react/components/FloatingPortal.mjs",
  );
  assert.match(portal, /const attr = createAttribute\('portal'\);/);
  assert.match(portal, /\?\? parentPortalNode \?\? document\.body/);
  assert.match(
    await read(
      "node_modules/@base-ui/react/floating-ui-react/utils/createAttribute.mjs",
    ),
    /return `data-base-ui-\$\{name\}`;/,
  );

  // Every other React portal on the site, and why no popup opens in it.
  const others: Record<string, string> = {
    // The mineral notice: on the toast layer, a link and a close button,
    // no menu or hint, drawn in the body so the play bar never covers it.
    "src/features/wallet/components/mineral-notices.tsx": "notice",
    // The studio's drag line and ghost: they follow the pointer, nothing opens.
    "src/features/profile/studio/studio-workspace.tsx": "drag",
    // The tier list's, the lists' and the bingo card's ghost and drop line
    // are no React portal: the shared drag engine draws them in the body
    // as plain copies (`components/shared/drag/drag-layer.ts`), inert, so
    // nothing can open from them.
  };
  const found: string[] = [];
  for (const file of await filesUnder("src", /\.tsx?$/)) {
    if ((await read(file)).includes("createPortal(")) found.push(file);
  }
  assert.deepEqual(found.sort(), [...editors, ...Object.keys(others)].sort());
});
