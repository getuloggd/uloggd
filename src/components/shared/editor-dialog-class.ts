import { dialogPopupClass } from "@/components/ui/dialog-skin";
import { cn } from "@/shared/utils/utils";

/**
 * The editors' dialog: a review, a journey and its days, a copy, a list's
 * settings and notes, its collaborators and folders, adding to a list,
 * closing a session, sending minerals. The dialog skin, flush: a header bar
 * (`EditorDialogHeader`) over a body that scrolls on its own
 * (`.social-editor-form`, its sticky footer bleeding to the edges), so the
 * frame never scrolls.
 *
 * They wore `.social-editor-dialog`, a 14px card with its own phone sheet,
 * whose per-dialog widths undid that sheet three times. The class stays on
 * the popup as the hook the specs find an editor by, and the one the form's
 * own rules (`lists/styles/editor-controls.css`) are scoped under; nothing
 * draws the frame with it. A dialog's own width goes in `className`
 * (`sm:w-[...]`), never in a stylesheet, where an unlayered rule would beat
 * the sheet. A plain module, so a spec can read the same classes.
 */
export function editorDialogClass({
  size = "lg",
  className,
}: { size?: "sm" | "md" | "lg"; className?: string } = {}) {
  return cn(
    "social-editor-dialog",
    dialogPopupClass({
      size,
      inset: "flush",
      className: cn("overflow-hidden", className),
    }),
  );
}
