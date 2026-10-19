"use client";

import { X } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import * as Dialog from "@/components/ui/dialog";
import { dialogBackdropClass } from "@/components/ui/dialog-skin";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { consoleIconButtonClass } from "./console-classes";

/**
 * The case, on a phone and a tablet: the whole screen on a phone, a panel
 * from the right edge on a tablet, over the list it was opened from. It is
 * closed with its X (or Escape, or the system's back gesture through the
 * dialog), and the list is where it was, scrolled where it was, with focus
 * back on the row.
 */
export function CaseSheet({
  open,
  lang,
  onClose,
  returnFocus,
  labelledBy,
  children,
}: {
  open: boolean;
  lang: UiLang;
  onClose: () => void;
  /** The row the case was opened from, to go back to. */
  returnFocus: RefObject<HTMLElement | null>;
  /** The case's heading, which names the sheet. */
  labelledBy?: string;
  children: (close: ReactNode) => ReactNode;
}) {
  const t = uiText(lang);
  const close = (
    <Dialog.Close
      className={consoleIconButtonClass("-mr-1.5")}
      aria-label={t.close}
      data-ui
    >
      <X size={18} aria-hidden />
    </Dialog.Close>
  );
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        {/* The sheet stands against the right edge at every width it shows
            (the whole window on a phone, a panel on a tablet): the
            scrollbar's strip beside it takes its surface, not the veil's. */}
        <Dialog.Overlay className={dialogBackdropClass("lg:hidden", "panel")} />
        <Dialog.Content
          className={cn(
            "fixed inset-0 z-(--layer-dialog) flex flex-col bg-panel text-fg outline-none lg:hidden",
            "transition-[opacity,translate] duration-(--motion-normal) ease-(--ease-out)",
            "data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0",
            "data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0",
            // A tablet keeps the list in sight beside it.
            "sm:left-auto sm:w-[min(680px,calc(100vw-48px))] sm:border-l sm:border-control",
            "sm:shadow-[0_28px_80px_var(--shadow-modal)]",
            "sm:data-[ending-style]:translate-x-6 sm:data-[ending-style]:translate-y-0",
            "sm:data-[starting-style]:translate-x-6 sm:data-[starting-style]:translate-y-0",
          )}
          finalFocus={returnFocus}
          aria-labelledby={labelledBy}
          data-case-sheet
        >
          {children(close)}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
