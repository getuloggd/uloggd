import { X } from "lucide-react";
import type { ReactNode } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderBarClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";

/**
 * An editor's header bar (on `editorDialogClass`'s popup): what is being
 * done in small capitals over the title ("Editar avaliação · 1998"), or a
 * line under it, and the close button.
 */
export function EditorDialogHeader({
  kicker,
  title,
  description,
  note,
  closeLabel,
  disabled,
  className,
  titleClassName,
}: {
  /** Over the title: what the editor does, and the game's year. */
  kicker?: ReactNode;
  title: ReactNode;
  /** Under the title, as the dialog's accessible description. */
  description?: ReactNode;
  /** Under the title, a plain line (the dialog keeps no description). */
  note?: ReactNode;
  closeLabel: string;
  /** While a save is under way, the dialog cannot be closed. */
  disabled?: boolean;
  className?: string;
  titleClassName?: string;
}) {
  return (
    <header className={cn(dialogHeaderBarClass, className)}>
      <div className="min-w-0">
        {kicker != null && (
          <span className={cn(eyebrowClass, "block")}>{kicker}</span>
        )}
        <Dialog.Title
          className={cn(
            dialogTitleClass,
            kicker != null && "mt-1",
            titleClassName,
          )}
        >
          {title}
        </Dialog.Title>
        {description != null && (
          <Dialog.Description className={dialogDescriptionClass}>
            {description}
          </Dialog.Description>
        )}
        {note != null && <p className={dialogDescriptionClass}>{note}</p>}
      </div>
      <Dialog.Close
        className={dialogCloseClass}
        aria-label={closeLabel}
        disabled={disabled}
        data-ui
      >
        <X size={18} aria-hidden />
      </Dialog.Close>
    </header>
  );
}
