import { readProjectCss } from "../../../helpers/project-css";
import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * Dialogs moved onto the shared skin (`components/ui/dialog-skin.ts`), held
 * there. Once a dialog wears the skin, an unlayered rule left behind for its
 * old class would beat every utility it now has, so the old rules have to be
 * gone too.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
// The global cascade, and the profile stylesheet the settings, profile and
// Studio routes add to it.
const globals = async () =>
  (await readProjectCss(path.join(ROOT, "src/styles/globals.css"))) +
  (await read("src/features/profile/styles/profile.css"));

test("the image crop dialog wears the skin, with a definite height for its stage", async () => {
  const source = await read(
    "src/features/settings/components/image-crop-dialog.tsx",
  );
  assert.match(
    source,
    /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
  );
  // A height, not only the skin's maximum: the stage is a size container.
  assert.match(
    source,
    /dialogPopupClass\(\{\s*size: "lg",\s*className: "h-\[calc\(100dvh-20px\)\] sm:h-\[min\(88dvh,760px\)\]",\s*\}\)/,
  );
  assert.match(source, /<header className=\{dialogHeaderClass\}>/);
  assert.match(source, /className=\{dialogCloseClass\}/);
  assert.match(
    source,
    /<footer className=\{cn\(dialogFooterClass, "flex-none"\)\}>/,
  );
  assert.match(source, /dialogActionClass\(\{ tone: "primary" \}\)/);
  // The stage keeps its class (the e2e locator, and the cropper's rules)
  // and fills what the header and footer leave.
  const stage = source.match(/className="(profile-crop-stage [^"]+)"/)?.[1];
  assert.ok(stage, "the stage keeps profile-crop-stage");
  for (const utility of ["@container-size", "min-h-0", "flex-auto"])
    assert.ok(stage.split(" ").includes(utility), `the stage has ${utility}`);
  assert.doesNotMatch(source, /profile-crop-(modal|backdrop|error)/);
  // Unmounted once the exit has finished, not after a guessed delay.
  assert.match(
    source,
    /onOpenChangeComplete=\{\(next\) => !next && onClose\(\)\}/,
  );
  assert.doesNotMatch(source, /setTimeout\(onClose/);

  const css = await globals();
  assert.doesNotMatch(css, /\.profile-crop-(modal|backdrop|error)\b/);
  assert.doesNotMatch(css, /\.profile-crop-stage \{/);
  assert.doesNotMatch(css, /\.profile-crop-progress \{/);
  // What stays sizes react-image-crop's own elements against the stage.
  assert.match(
    css,
    /\.profile-crop-stage > \.ReactCrop \{\s*max-width: 100cqw;\s*max-height: 100cqh;/,
  );
});

test("leaving with unsaved edits asks on the skin, not in the unfollow dialog's classes", async () => {
  const source = await read("src/components/ui/unsaved-changes.tsx");
  assert.doesNotMatch(source, /recent-unfollow/);
  assert.match(
    source,
    /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
  );
  assert.match(source, /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/);
  assert.match(source, /dialogMarkClass\(\{ tone: "danger" \}\)/);
  assert.match(
    source,
    /<Dialog\.Close className=\{dialogActionClass\(\)\} data-ui>/,
  );
  assert.match(
    source,
    /className=\{dialogActionClass\(\{ tone: "danger" \}\)\}/,
  );
  // The names the e2e spec finds it by, in every language.
  assert.match(
    source,
    /"Sair sem salvar\?",\s*"Leave without saving\?",\s*"¿Salir sin guardar\?"/,
  );
  assert.match(
    source,
    /"Sair mesmo assim",\s*"Leave anyway",\s*"Salir de todos modos"/,
  );
});

test("undoing a recent mutual follow asks on the skin, in all three languages", async () => {
  const source = await read(
    "src/features/connections/components/follow-button.tsx",
  );
  assert.doesNotMatch(source, /recent-unfollow/);
  assert.match(
    source,
    /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
  );
  assert.match(source, /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/);
  assert.match(source, /dialogActionClass\(\{ tone: "danger" \}\)/);
  // The sentence used to switch on `pt ? ... : ...`, so Spanish read English.
  assert.doesNotMatch(source, /\bpt \?/);
  assert.match(source, /`Tú y \$\{profileName \?\? "esta persona"\}/);

  // Nothing is left wearing the old classes, so their rules are gone.
  const css = await globals();
  assert.doesNotMatch(css, /\.recent-unfollow-/);
});

test("the portal and Arcade dialogs wear the skin, a sheet on a phone like the rest", async () => {
  // They had their own popup, always centred and with no phone sheet, and
  // their own title and button sizes.
  const dialogs = {
    "src/features/developers/components/portal/new-app-dialog.tsx": "",
    "src/features/developers/components/portal/app-general-form.tsx": "danger",
    "src/features/arcade/components/portal/terms-dialog.tsx": "",
    "src/features/arcade/components/portal/arcade-overview.tsx": "danger",
  };
  for (const [file, tone] of Object.entries(dialogs)) {
    const source = await read(file);
    assert.match(
      source,
      /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
      file,
    );
    assert.match(
      source,
      tone
        ? /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/
        : /dialogPopupClass\(\{ size: "sm" \}\)/,
      file,
    );
    assert.match(
      source,
      /className=\{cn\(dialogTitleClass|className=\{dialogTitleClass\}/,
      file,
    );
    assert.match(source, /className=\{dialogDescriptionClass\}/, file);
    assert.match(source, /className=\{dialogFooterClass\}/, file);
    assert.match(
      source,
      tone
        ? /dialogActionClass\(\{ tone: "danger" \}\)/
        : /dialogActionClass\(\{ tone: "primary" \}\)/,
      file,
    );
    assert.doesNotMatch(source, /\bdialog(Overlay|Popup)\b/, file);
  }
  // Nothing is left to draw the old popup with.
  const ui = await read(
    "src/features/developers/components/portal/portal-ui.ts",
  );
  assert.doesNotMatch(ui, /export const dialog(Overlay|Popup)\b/);
});

test("sharing and the list's members open on the skin, with the old frame gone", async () => {
  // Both wore `.share-dialog`: a 12px card on the raised surface with its
  // own sheet, close button and motion.
  const share = await read("src/components/shared/share-button.tsx");
  const members = await read(
    "src/features/lists/components/list-members-dialog.tsx",
  );
  for (const [file, source] of [
    ["share-button", share],
    ["list-members-dialog", members],
  ] as const) {
    assert.match(
      source,
      /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
      file,
    );
    assert.match(
      source,
      /<Dialog\.Content className=\{dialogPopupClass\(\{ size: "sm" \}\)\}>/,
      file,
    );
    assert.match(source, /<header className=\{dialogHeaderClass\}>/, file);
    assert.match(source, /className=\{dialogCloseClass\}/, file);
    assert.doesNotMatch(source, /share-dialog|drawer-backdrop/, file);
  }
  // The members are the shared avatar, a circle with the person's letter
  // when they have no picture, and the owner's word is the site's pill.
  assert.match(members, /<Avatar person=\{person\} size="md" \/>/);
  assert.match(members, /className=\{statusPillClass\(\)\}/);
  assert.doesNotMatch(members, /list-members|<img\b/);

  const css = await globals();
  assert.doesNotMatch(css, /\.share-dialog/);
  assert.doesNotMatch(css, /\.list-members\b/);
  assert.doesNotMatch(css, /@keyframes share-dialog-(in|out)\b/);
});

test("a comment wall's notice and block question open on the skin, in all three languages", async () => {
  // Reporting a comment was already the shared ReportDialog; the two
  // dialogs left still wore the old report frame and its notice box.
  const source = await read(
    "src/features/comments/components/profile-comments.tsx",
  );
  assert.doesNotMatch(
    source,
    /"report-dialog|profile-comment-(report|removed-notice)/,
  );
  assert.equal(
    source.match(/<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/g)
      ?.length,
    2,
  );
  assert.match(source, /dialogPopupClass\(\{ size: "sm" \}\)/);
  assert.match(source, /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/);
  assert.match(source, /dialogActionClass\(\{ tone: "danger" \}\)/);
  // The block question switched on `pt ? ... : ...`, so Spanish read English.
  assert.doesNotMatch(source, /\bpt \?/);
  assert.match(source, /`¿Bloquear a @\$\{blocking\?\.author\.username/);

  const css = await globals();
  assert.doesNotMatch(css, /\.report-dialog\b/);
  assert.doesNotMatch(css, /\.profile-comment-(report|removed-notice)\b/);
});

test("making a list and the awards' dialogs open on the skin, the old frame gone", async () => {
  // They wore `.create-list-dialog`, a 14px card whose phone sheet the
  // awards' own width rule kept undoing.
  const createList = await read(
    "src/features/lists/components/create-list-form.tsx",
  );
  assert.match(createList, /dialogPopupClass\(\{ size: "md" \}\)/);
  assert.match(createList, /<header className=\{dialogHeaderClass\}>/);
  assert.match(createList, /className=\{fieldClass\(\)\}/);
  assert.match(createList, /<footer className=\{dialogFooterClass\}>/);
  assert.match(createList, /<ListRankSwitch\b/);
  // The format cards are the radio items themselves, with utilities.
  assert.match(createList, /className=\{formatOptionClass\}/);
  assert.match(createList, /data-checked:bg-brand-wash/);
  assert.doesNotMatch(
    createList,
    /create-list-(dialog|overlay|form|mode|hint|draft)/,
  );

  // The awards' editors keep their own 20px insets inside a flush popup,
  // between a header bar and a footer bar.
  for (const file of [
    "src/features/awards/components/award-create.tsx",
    "src/features/awards/components/award-detail.tsx",
    "src/features/awards/components/award-nominee-picker.tsx",
    "src/features/awards/components/award-source-picker.tsx",
  ]) {
    const source = await read(file);
    assert.match(
      source,
      /dialogPopupClass\(\{ size: "lg", inset: "flush" \}\)/,
      file,
    );
    assert.match(source, /<header className=\{dialogHeaderBarClass\}>/, file);
    assert.match(source, /dialogFooterBarClass/, file);
    assert.doesNotMatch(
      source,
      /create-list-(dialog|overlay)|awards-(create|picker)-dialog/,
      file,
    );
  }
  // Deleting an edition asks as every other removal does.
  const detail = await read("src/features/awards/components/award-detail.tsx");
  assert.match(detail, /dialogPopupClass\(\{ size: "sm", tone: "danger" \}\)/);
  assert.match(
    await read("src/features/awards/components/award-settings.tsx"),
    /className="awards-settings"/,
  );

  const css =
    (await globals()) + (await read("src/features/awards/styles/awards.css"));
  assert.doesNotMatch(
    css,
    /\.create-list-(dialog|overlay|form|mode|hint)\b|\.awards-(create|picker)-dialog\b/,
  );
  assert.doesNotMatch(css, /@keyframes lists-sheet-in\b/);
});

test("a flush popup is the skin's frame without its padding, its bars inset by 20px", async () => {
  const skin = await import("@/components/ui/dialog-skin.ts");
  const flush = skin
    .dialogPopupClass({ size: "lg", inset: "flush" })
    .split(" ");
  for (const kept of ["fixed", "rounded-t-16", "sm:rounded-16", "bg-panel"])
    assert.ok(flush.includes(kept), kept);
  for (const gone of ["px-4.5", "pt-5", "sm:p-6", "gap-4"])
    assert.ok(!flush.includes(gone), gone);
  assert.ok(flush.includes("p-0") && flush.includes("sm:p-0"));
  // The padded popup is unchanged.
  assert.ok(skin.dialogPopupClass().split(" ").includes("sm:p-6"));
  assert.match(skin.dialogHeaderBarClass, /\bborder-b\b.*\bp-5\b/);
  // On a phone the footer bar is the sheet's last row, above the home
  // indicator.
  assert.match(
    skin.dialogFooterBarClass,
    /pb-\[max\(18px,env\(safe-area-inset-bottom\)\)\]/,
  );
});

test("the editors open on the skin, keeping social-editor-dialog only as a hook", async () => {
  // Thirteen editors wore `.social-editor-dialog`: a 14px card with its own
  // phone sheet, which per-dialog widths in later stylesheets undid three
  // times. Each is the skin's flush popup now, its width a utility.
  const editors: Record<string, RegExp> = {
    "src/features/activity/components/activity-entry-actions.tsx":
      /editorDialogClass\(\)/,
    "src/features/journal/components/game-log-actions.tsx":
      /reviewStudioDialogClass[\s\S]*editorDialogClass\(\{[\s\S]*"journey-studio-dialog sm:w-\[min\(720px,calc\(100vw-32px\)\)\]"/,
    "src/features/journal/components/journey-details.tsx":
      /editorDialogClass\(\{\s*size: "md",\s*className: "journey-details-dialog",?\s*\}\)/,
    "src/features/library/components/game-copies.tsx":
      /editorDialogClass\(\{\s*size: "md",\s*className: "game-copy-dialog",?\s*\}\)/,
    "src/features/lists/components/add-game-to-list-dialog.tsx":
      /editorDialogClass\(\{ className: "game-list-dialog" \}\)/,
    "src/features/lists/components/list-add-game.tsx":
      /editorDialogClass\(\{ className: "list-add-game-dialog" \}\)/,
    "src/features/lists/components/list-collaborators.tsx":
      /editorDialogClass\(\{ className: "list-collab-dialog" \}\)/,
    "src/features/lists/components/list-folders-bar.tsx":
      /"list-folders-dialog grid grid-rows-\[auto_minmax\(0,1fr\)_auto\]"/,
    "src/features/lists/components/list-item-tools.tsx":
      /editorDialogClass\(\)/,
    "src/features/lists/components/list-owner-controls.tsx":
      /editorDialogClass\(\)/,
    "src/features/play/components/play-session-bar.tsx":
      /editorDialogClass\(\{\s*size: "md",\s*className: "play-close-dialog",?\s*\}\)/,
    "src/features/reviews/components/edit-review-dialog.tsx":
      /className=\{reviewStudioDialogClass\}/,
    "src/features/wallet/components/send-minerals.tsx":
      /editorDialogClass\(\{\s*size: "md",\s*className: "send-minerals-dialog",?\s*\}\)/,
  };
  for (const [file, frame] of Object.entries(editors)) {
    const source = await read(file);
    assert.match(
      source,
      /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} \/>/,
      file,
    );
    assert.match(source, frame, file);
    assert.match(source, /<EditorDialogHeader\b/, file);
    assert.doesNotMatch(
      source,
      /drawer-backdrop|className="social-editor-dialog|social-editor-year/,
      file,
    );
  }
  // The list's settings rank the way a new list does.
  assert.match(
    await read("src/features/lists/components/list-owner-controls.tsx"),
    /<ListRankSwitch\b/,
  );

  // The hook stays on every editor's popup, flush and never scrolling.
  const { editorDialogClass } =
    await import("@/components/shared/editor-dialog-class.ts");
  const popup = editorDialogClass().split(" ");
  for (const one of ["social-editor-dialog", "p-0", "overflow-hidden"])
    assert.ok(popup.includes(one), one);
  assert.ok(!popup.includes("overflow-y-auto"));
  const studio = await import("@/features/reviews/review-studio-dialog.ts");
  const review = studio.reviewStudioDialogClass.split(" ");
  for (const one of [
    "review-studio-dialog",
    "h-[min(88dvh,760px)]",
    "sm:h-auto",
    "sm:w-[min(780px,calc(100vw-32px))]",
  ])
    assert.ok(review.includes(one), one);
  // Its own width replaces the skin's, rather than both applying.
  assert.ok(!review.includes("sm:w-[min(650px,calc(100vw-32px))]"));

  // No stylesheet draws an editor's frame or header any more; the form's
  // rules scoped under the hook stay.
  const css = await globals();
  const frames =
    /(^|\n)\s*\.(social-editor-dialog|review-studio-dialog|journey-studio-dialog|journey-details-dialog|game-copy-dialog|game-list-dialog|list-add-game-dialog|list-collab-dialog|list-folders-dialog|play-close-dialog|send-minerals-dialog)(\.[\w-]+)*(\[[^\]]+\])?\s*(\{|,)/;
  assert.doesNotMatch(css, frames);
  assert.doesNotMatch(
    css,
    /\.(social-editor-dialog|review-studio-dialog) > header\b/,
  );
  assert.doesNotMatch(
    css,
    /\.game-list-dialog-backdrop|\.create-list-rank-toggle/,
  );
  assert.match(css, /\.social-editor-dialog \.social-editor-form \{/);
});

test("Studio keeps its own centred dialog, at the 16px every dialog has", async () => {
  const { dialogClass } =
    await import("@/features/profile/studio/studio-ui.ts");
  const classes = dialogClass.split(" ");
  assert.ok(classes.includes("rounded-16"));
  assert.ok(!classes.includes("rounded-14"));
});

test("both level dialogs wear the skin, with one head and one bar, and no rule names them", async () => {
  // The XP breakdown and reaching a level were the verified badge's frame,
  // grey in light, each with its own panel, title and button (2026-10-20).
  const breakdown = await read(
    "src/features/profile/components/profile-level-badge.tsx",
  );
  const levelUp = await read(
    "src/features/profile/components/level-up-dialog.tsx",
  );
  // The breakdown's backdrop is forced: the account menu opens it from inside
  // the phone's drawer, and Base UI skips a nested dialog's backdrop.
  assert.match(
    breakdown,
    /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\} forceRender \/>/,
  );
  for (const [name, source] of Object.entries({ breakdown, levelUp })) {
    assert.match(
      source,
      /<Dialog\.Overlay className=\{dialogBackdropClass\(\)\}( forceRender)? \/>/,
      name,
    );
    assert.match(
      source,
      /dialogPopupClass\(\{\s*size: "sm",\s*className: "level(-up)?-dialog gap-5 text-left",\s*\}\)/,
      name,
    );
    assert.match(
      source,
      /<LevelProgress lang=\{lang\} standing=\{\w+\} \/>/,
      name,
    );
    assert.doesNotMatch(
      source,
      /verified-dialog|level-dialog-(?!ring)|level-up-(?!dialog)/,
      name,
    );
    // Nothing in them pops, fades or fills in past the skin's own opening.
    assert.doesNotMatch(source, /initial=\{\{/, name);
  }
  // One head for the two, the skin's header row with its close button.
  assert.match(
    breakdown,
    /export function LevelDialogHeader\b[\s\S]*?<header className=\{dialogHeaderClass\}>[\s\S]*?className=\{dialogCloseClass\}/,
  );
  assert.match(
    breakdown,
    /<LevelDialogHeader lang=\{lang\} standing=\{standing\}>/,
  );
  assert.match(levelUp, /<LevelDialogHeader\b/);
  assert.match(levelUp, /dialogActionClass\(\{ tone: "primary" \}\)/);

  // The two classes are hooks for the specs; a rule on either, or on any of
  // the old parts, would beat the utilities. The ring's size is the one rule
  // they keep, since the ring beside a name is sized by an unlayered rule.
  const css = (await globals()).replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(
    css,
    /\.level-dialog(?!-ring\b)|\.level-up-|\.level-source-/,
  );
  assert.match(
    css,
    /\.level-dialog-ring \.level-ring \{\s*width: 100%;\s*height: 100%;/,
  );
});
