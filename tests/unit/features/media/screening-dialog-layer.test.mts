import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * The adult-content check's dialog opens from inside the editors: a journey
 * day's pictures and a capture in the game's studio. The editors moved onto
 * the dialog skin, on the dialog layer (1001), while this dialog kept the
 * verified badge's frame at 110 and 111. It opened behind the editor that
 * opened it, and the editor, inert under a modal nobody could see, took no
 * click. Every dialog on that frame now sits on the dialog layer, where the
 * one opened later is drawn on top.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");

const DIALOGS = [
  "src/features/media/components/image-screening.tsx",
  "src/features/profile/components/verified-badge.tsx",
];

// The classes a part names itself: a plain string, or the first string of a
// `cn(...)` that adds a shared class to them (the overlays' root veil).
const classesOf = (source: string, part: "Overlay" | "Content") =>
  [
    ...source.matchAll(
      new RegExp(
        `<Dialog\\.${part}\\s+className=(?:"([^"]*)"|\\{cn\\(\\s*"([^"]*)")`,
        "g",
      ),
    ),
  ].map((match) => (match[1] ?? match[2]).split(" "));

test("the screening dialog sits on the layer of the editors it opens from", async () => {
  const { editorDialogClass } =
    await import("@/components/shared/editor-dialog-class.ts");
  assert.ok(editorDialogClass().split(" ").includes("z-(--layer-dialog)"));
  for (const editor of [
    "src/features/journal/components/journal-image-editor.tsx",
    "src/features/screenshots/components/screenshot-studio-form.tsx",
  ])
    assert.match(await read(editor), /<ScreeningDialog\b/, editor);

  const source = await read(DIALOGS[0]);
  const [overlay] = classesOf(source, "Overlay");
  const [content] = classesOf(source, "Content");
  assert.ok(overlay?.includes("z-(--layer-dialog-backdrop)"));
  assert.ok(content?.includes("screening-dialog"));
  assert.ok(content?.includes("z-(--layer-dialog)"));
});

test("the verified frame's dialogs take their stacking from the layer tokens", async () => {
  for (const file of DIALOGS) {
    const source = await read(file);
    const overlays = classesOf(source, "Overlay").filter((classes) =>
      classes.includes("verified-dialog-overlay"),
    );
    const popups = classesOf(source, "Content").filter((classes) =>
      classes.includes("verified-dialog"),
    );
    assert.ok(overlays.length > 0 && popups.length > 0, file);
    for (const classes of overlays)
      assert.ok(classes.includes("z-(--layer-dialog-backdrop)"), file);
    // The frame's veil reaches the scrollbar's strip, as the skin's does.
    assert.match(
      source,
      /className=\{cn\(\s*"verified-dialog-overlay [^"]*",\s*rootVeilClass\("frame"\),?\s*\)\}/,
      file,
    );
    for (const classes of popups)
      assert.ok(classes.includes("z-(--layer-dialog)"), file);
  }

  // An unlayered z-index on the frame would beat those utilities, and put
  // the dialogs back under the editors.
  const css = (
    await readProjectCss(path.join(ROOT, "src/styles/globals.css"))
  ).replace(/\/\*[\s\S]*?\*\//g, "");
  const frame =
    /(^|[\s>+~])\.(verified-dialog|verified-dialog-overlay|screening-dialog)(\[[^\]]*\]|:[\w-]+)*$/;
  for (const [, selectors, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const framed = selectors
      .split(",")
      .some((selector) => frame.test(selector.trim()));
    if (framed) assert.doesNotMatch(body, /z-index\s*:/, selectors.trim());
  }
});

test("the dialogs that left the frame for the skin keep the dialog layer", async () => {
  // The two that left it, the level dialogs, went with the levels
  // (2026-10-21); the skin they moved to still carries both layers.
  const { dialogBackdropClass, dialogPopupClass } =
    await import("@/components/ui/dialog-skin.ts");
  assert.ok(
    dialogBackdropClass().split(" ").includes("z-(--layer-dialog-backdrop)"),
  );
  assert.ok(dialogPopupClass().split(" ").includes("z-(--layer-dialog)"));
});
