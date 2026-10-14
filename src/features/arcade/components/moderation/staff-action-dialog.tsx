"use client";

import { LoaderCircle, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogHeaderClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import {
  consoleFieldClass,
  consoleLabelClass,
} from "@/features/moderation/components/console-classes";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  ArcadeSignInAgain,
  signInNeedFor,
  type SignInNeed,
} from "../portal/sign-in-again";
import { arcadeFailure, type ArcadeAnswer } from "./arcade-request";

/**
 * One staff action on a game, asked on the site's dialog skin: what it
 * does, a reason (required where the developer will read it), an internal
 * note when the action keeps one, and the button. A refusal is said inside
 * the dialog that caused it; a passkey refusal comes with the way to sign in
 * with one.
 */
export function StaffActionDialog({
  lang,
  trigger,
  title,
  description,
  confirm,
  tone = "primary",
  reasonLabel,
  reasonRequired = false,
  withNote = false,
  onConfirm,
}: {
  lang: UiLang;
  /** The button that opens it, rendered as the trigger. */
  trigger: ReactNode;
  title: string;
  description: string;
  confirm: string;
  tone?: "primary" | "danger";
  /** Omit for an action that takes no reason. */
  reasonLabel?: string;
  reasonRequired?: boolean;
  withNote?: boolean;
  onConfirm: (input: {
    reason: string | null;
    note: string | null;
  }) => Promise<ArcadeAnswer<unknown>>;
}) {
  const t = uiText(lang);
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [need, setNeed] = useState<SignInNeed | null>(null);
  const ready = !reasonRequired || reason.trim().length > 0;

  async function send() {
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    setNeed(null);
    const answer = await onConfirm({
      reason: reason.trim() || null,
      note: note.trim() || null,
    });
    setSending(false);
    if (answer.ok) return setOpen(false);
    setNeed(signInNeedFor(answer.reason));
    setError(arcadeFailure(answer, lang));
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setReason("");
          setNote("");
          setError(null);
          setNeed(null);
        }
      }}
    >
      <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({
            size: "md",
            tone: tone === "danger" ? "danger" : "default",
          })}
        >
          <header className={dialogHeaderClass}>
            <div className="min-w-0">
              <Dialog.Title className={dialogTitleClass}>{title}</Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {description}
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
          {reasonLabel && (
            <label className={consoleLabelClass} htmlFor={reasonId}>
              {reasonLabel}
              <textarea
                id={reasonId}
                className={consoleFieldClass}
                value={reason}
                maxLength={1000}
                required={reasonRequired}
                onChange={(event) => setReason(event.target.value)}
              />
            </label>
          )}
          {withNote && (
            <label className={consoleLabelClass}>
              {tri(
                lang,
                "Nota interna (só a equipe vê)",
                "Internal note (staff only)",
                "Nota interna (solo el equipo)",
              )}
              <textarea
                className={consoleFieldClass}
                value={note}
                maxLength={2000}
                onChange={(event) => setNote(event.target.value)}
              />
            </label>
          )}
          {error && (
            <p className="m-0 text-12 leading-normal text-danger" role="alert">
              {error}
            </p>
          )}
          {need && <ArcadeSignInAgain lang={lang} need={need} />}
          <footer className={dialogFooterClass}>
            <Dialog.Close className={dialogActionClass()} data-ui>
              {uiText(lang).cancel}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone })}
              disabled={!ready || sending}
              data-ui
              onClick={() => void send()}
            >
              {sending && (
                <LoaderCircle className="spin" size={15} aria-hidden />
              )}
              {confirm}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
