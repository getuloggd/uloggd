"use client";

import * as Dialog from "@/components/ui/dialog";
import { Check, Copy, Send, Share2, X } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import {
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

const subscribe = () => () => undefined;

/**
 * The dialog's two answers, a tile each: the icon over the words from 621px,
 * beside them in a row on a phone. A tile is raised over the dialog in the
 * dark themes and white inside the field's outline in light
 * (`--choice-tile-fill`, the library's view switch's chosen segment): on
 * the inset well, the look of a disabled control in light, "Copiar link"
 * read as switched off, and on the neutral button's grey it was still
 * greyer than the "Enviar para alguém" a browser without sharing really
 * switches off, which fades on the same surface. "Link copiado" stays
 * green under the pointer that copied it: the hover's edge and fill, and
 * light's outline, stand down while the button carries `data-success`,
 * rather than painting over it.
 */
const shareActionClass = cn(
  "group grid min-h-18 w-full min-w-0 cursor-pointer grid-cols-[34px_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5",
  "rounded-10 border border-control bg-(--choice-tile-fill) p-3.5 text-left text-muted [[data-theme=light]_&]:not-data-success:border-field",
  "sm:flex sm:min-h-31.5 sm:flex-col sm:items-start sm:gap-1",
  "transition-[background-color,border-color,scale] duration-(--motion-quick) ease-(--ease-out)",
  "hover:not-disabled:not-data-success:border-line-strong hover:not-disabled:not-data-success:bg-hover [[data-theme=light]_&]:hover:not-disabled:not-data-success:border-field-hover",
  "active:not-disabled:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50",
  "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
  "data-success:animate-[mfa-copy-confirm_320ms_var(--ease-out)] data-success:border-success/40 data-success:bg-success/8",
);

const shareIconClass =
  "row-span-2 grid size-8.5 place-items-center rounded-8 bg-brand-wash text-brand-bright sm:mb-auto group-data-success:bg-success/15 group-data-success:text-success";

const shareLabelClass =
  "col-start-2 min-w-0 text-12 font-semibold text-fg sm:col-start-auto";

const shareHintClass =
  "col-start-2 min-w-0 text-11 text-muted sm:col-start-auto";

export function ShareButton({
  title,
  text,
  label,
  copiedLabel,
  className,
  lang,
  open,
  onOpenChange,
}: {
  title: string;
  text: string;
  label: string;
  copiedLabel: string;
  className?: string;
  lang: UiLang;
  /** Controlled mode: the dialog is opened by something else (a menu item),
   *  so this component renders no trigger of its own. */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const t = uiText(lang);
  const [copied, setCopied] = useState(false);
  const canShare = useSyncExternalStore(
    subscribe,
    () => typeof navigator.share === "function",
    () => false,
  );
  async function copy() {
    const url = window.location.href;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }
  async function send() {
    const url = window.location.href;
    if (!navigator.share) return;
    try {
      await navigator.share({ title, text, url });
    } catch {
      return;
    }
  }
  const controlled = open !== undefined;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {!controlled && (
        <Dialog.Trigger asChild>
          <button
            className={["share-action-button", className]
              .filter(Boolean)
              .join(" ")}
            type="button"
            aria-label={label}
          >
            <Share2 size={15} />
            <span>{label}</span>
          </button>
        </Dialog.Trigger>
      )}
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content className={dialogPopupClass({ size: "sm" })}>
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <span className={eyebrowClass}>{label}</span>
              <Dialog.Title
                className={cn(
                  dialogTitleClass,
                  "mt-1 line-clamp-2 wrap-anywhere",
                )}
              >
                {title}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {text}
              </Dialog.Description>
            </div>
            <Dialog.Close
              className={dialogCloseClass}
              aria-label={t.close}
              data-ui
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </header>
          <div className="grid gap-2.5 sm:grid-cols-2">
            <button
              type="button"
              className={shareActionClass}
              onClick={copy}
              data-success={copied || undefined}
              data-ui
            >
              <span className={shareIconClass} aria-hidden>
                {copied ? (
                  // Drawn when the link is copied, so it pops in once each time.
                  <Check
                    size={19}
                    className="animate-[share-check-pop_var(--motion-normal)_var(--ease-out)]"
                  />
                ) : (
                  <Copy size={19} />
                )}
              </span>
              <strong className={shareLabelClass}>
                {copied ? copiedLabel : t.copyLink}
              </strong>
              <small className={shareHintClass}>
                {tri(
                  lang,
                  "URL desta página",
                  "This page URL",
                  "URL de esta página",
                )}
              </small>
            </button>
            <button
              type="button"
              className={shareActionClass}
              onClick={send}
              disabled={!canShare}
              data-ui
            >
              <span className={shareIconClass} aria-hidden>
                <Send size={19} />
              </span>
              <strong className={shareLabelClass}>
                {tri(
                  lang,
                  "Enviar para alguém",
                  "Send to someone",
                  "Enviar a alguien",
                )}
              </strong>
              <small className={shareHintClass}>
                {canShare
                  ? tri(
                      lang,
                      "Abrir opções do dispositivo",
                      "Open device sharing options",
                      "Abrir opciones del dispositivo",
                    )
                  : tri(
                      lang,
                      "Indisponível neste navegador",
                      "Unavailable in this browser",
                      "No disponible en este navegador",
                    )}
              </small>
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
