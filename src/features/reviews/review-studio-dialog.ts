import { editorDialogClass } from "@/components/shared/editor-dialog-class";

/**
 * The review studio's popup, from the game page's studio and from editing a
 * review: wider than the other editors, and on a phone a sheet of a definite
 * height that its sections scroll inside. `review-studio-dialog` stays as
 * the hook its form's rules (reviews/styles/composer.css) are scoped under.
 * A plain module, so the browser spec that measures the sheet reads the
 * same classes.
 */
export const reviewStudioDialogClass = editorDialogClass({
  className:
    "review-studio-dialog h-[min(88dvh,760px)] max-h-[calc(100dvh-max(24px,env(safe-area-inset-top)))] sm:h-auto sm:w-[min(780px,calc(100vw-32px))]",
});

/** Its header on a phone: a tighter bar, the game's name on one line. */
export const reviewStudioHeaderClass = "max-sm:px-4 max-sm:py-3.5";
export const reviewStudioTitleClass = "max-sm:truncate max-sm:text-16";
