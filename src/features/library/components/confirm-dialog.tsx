"use client";

import type { ReactNode } from "react";
import { LoaderCircle, RotateCcw } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * A question before something goes: deleting a copy, a session, a run or a
 * day, removing a game from the library, or closing an editor with changes in
 * it.
 *
 * One drawing of it, on the site's dialog skin, so the library, the diary and
 * the run page ask the same way: what goes, what stays, and whether it can be
 * undone, with the safe answer on the left and the action where the thumb is
 * on a phone. It may open over another dialog; Base UI stacks it above.
 */
export function ConfirmDialog({
  open,
  onOpenChange,
  lang,
  icon,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  busy = false,
  error = null,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: UiLang;
  icon: ReactNode;
  title: ReactNode;
  description: ReactNode;
  /** Anything past the sentence, such as the list of what goes with it. */
  children?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel?: ReactNode;
  busy?: boolean;
  error?: string | null;
  onConfirm: () => void;
}) {
  const t = uiText(lang);
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm", tone: "danger" })}
        >
          <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
            {icon}
          </span>
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>{title}</Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {description}
            </Dialog.Description>
            {children}
          </div>
          {error && (
            <p className="m-0 text-12 leading-relaxed text-danger" role="alert">
              {error}
            </p>
          )}
          <footer className={dialogFooterClass}>
            <Dialog.Close
              className={dialogActionClass()}
              disabled={busy}
              data-ui
            >
              {cancelLabel ?? t.cancel}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone: "danger" })}
              disabled={busy}
              aria-busy={busy || undefined}
              onClick={onConfirm}
              data-ui
            >
              {busy && <LoaderCircle className="spin" size={15} aria-hidden />}
              {confirmLabel}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * Closing an editor that holds changes nobody saved: a copy, a session, a run.
 * Escape and a click on the backdrop used to throw them away without a word.
 */
export function DiscardChangesDialog({
  open,
  onOpenChange,
  lang,
  onDiscard,
  description,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: UiLang;
  onDiscard: () => void;
  /**
   * What is lost, when the editor knows better than "what you changed": the
   * gallery's form names an item already being sent, which the server may
   * still publish.
   */
  description?: string;
}) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      lang={lang}
      icon={<RotateCcw size={20} />}
      title={tri(
        lang,
        "Descartar as alterações?",
        "Discard your changes?",
        "¿Descartar los cambios?",
      )}
      description={
        description ??
        tri(
          lang,
          "O que você mudou aqui ainda não foi salvo e vai se perder.",
          "What you changed here has not been saved and will be lost.",
          "Lo que cambiaste aquí todavía no se guardó y se perderá.",
        )
      }
      cancelLabel={tri(
        lang,
        "Continuar editando",
        "Keep editing",
        "Seguir editando",
      )}
      confirmLabel={tri(lang, "Descartar", "Discard", "Descartar")}
      onConfirm={onDiscard}
    />
  );
}

/** The list of what goes, or what stays, under a confirmation's sentence. */
export function ConfirmList({ items }: { items: string[] }) {
  return (
    <ul className="mt-2 mb-0 grid list-disc gap-1 pl-5 text-12 leading-relaxed text-dim">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}
