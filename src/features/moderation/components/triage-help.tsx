"use client";

import { Keyboard, X } from "lucide-react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  TRIAGE_KEYS,
  triageActionLabel,
} from "@/features/moderation/triage-keys";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";

/** The "?" panel: every key the queue answers to, from the same map it uses. */
export function TriageHelp({
  open,
  onOpenChange,
  lang,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  lang: UiLang;
}) {
  const t = uiText(lang);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
          <header className={dialogHeaderClass}>
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={dialogMarkClass({ className: "size-10 rounded-10" })}
                aria-hidden
              >
                <Keyboard size={18} />
              </span>
              <div className="min-w-0">
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Atalhos do teclado",
                    "Keyboard shortcuts",
                    "Atajos de teclado",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    "Na fila de denúncias, fora de um campo de texto. Cada tecla faz o mesmo que o botão do cartão em foco.",
                    "In the report queue, outside a text field. Each key does what the focused card's button does.",
                    "En la cola de denuncias, fuera de un campo de texto. Cada tecla hace lo mismo que el botón de la tarjeta enfocada.",
                  )}
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <dl className="m-0 grid gap-1">
            {TRIAGE_KEYS.map(({ key, action }) => (
              <div
                key={key}
                className="flex min-h-9 items-center justify-between gap-4 rounded-8 px-2 text-12 text-dim odd:bg-inset"
              >
                <dt>{triageActionLabel(action, lang)}</dt>
                <dd className="m-0">
                  <kbd className="inline-grid min-w-7 place-items-center rounded-6 border border-control bg-raised px-1.5 py-0.5 font-mono text-11 text-fg shadow-[0_1px_0_var(--shell-line-strong)]">
                    {key}
                  </kbd>
                </dd>
              </div>
            ))}
          </dl>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
