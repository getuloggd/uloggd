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
