"use client";

import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogCloseClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Checkbox } from "@/components/ui/checkbox";
import { leaveWithoutAsking } from "@/components/ui/unsaved-changes";
import { AlertTriangle, LoaderCircle, Trash2, X } from "lucide-react";
import { useState } from "react";
import { viewerFetch } from "@/shared/api/viewer-fetch";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { settingsDangerButtonClass } from "./settings-card";
import { settingsInputClass } from "./settings-parts";
import { cn } from "@/shared/utils/utils";
import {
  PresenceFields,
  presenceAsk,
  presenceBody,
  presenceReady,
  type PresenceAsk,
} from "./presence-proof";

/**
 * What is sent as the confirmation: the typed handle without the spaces
 * around it. The button already accepted "@name " (it compares trimmed), and
 * the server compares exactly, so sending the raw value failed with "type
 * exactly @name" while the screen showed exactly that.
 */
export function deletionConfirmation(typed: string) {
  return typed.trim();
}

export function DeleteAccount({
  username,
  lang,
  hasPassword,
}: {
  username: string;
  lang: UiLang;
  /**
   * Whether the account signs in with a password, when the page knows. With
   * one, the dialog asks for it from the start; without one, or unknown, the
   * server says what it needs on the first try (a password, a fresh sign-in
   * or a code) and the dialog asks for that.
   */
  hasPassword?: boolean | null;
}) {
  const t = uiText(lang);
  const expected = `@${username}`;
  const firstAsk: PresenceAsk | null = hasPassword
    ? { need: "password", wrong: false }
    : null;
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState<PresenceAsk | null>(firstAsk);
  const [asked, setAsked] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const ready =
    deletionConfirmation(confirmation) === expected &&
    understood &&
    presenceReady(ask, password, code) &&
    !pending;

  function reset() {
    if (pending) return;
    setOpen(false);
    setConfirmation("");
    setUnderstood(false);
    setError(null);
    setAsk(firstAsk);
    setAsked(false);
    setPassword("");
    setCode("");
  }

  async function removeAccount(event: React.FormEvent) {
    event.preventDefault();
    if (!ready) return;
    setPending(true);
    setError(null);
    try {
      const response = await viewerFetch("/api/account", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          confirmation: deletionConfirmation(confirmation),
          ...presenceBody(ask, password, code),
        }),
      });
      const result = (await response.json()) as {
        error?: string;
        second_factor?: boolean;
        retry_after?: number;
      };
      if (!response.ok) {
        // The server wants proof that it is the owner asking: the dialog
        // asks for that instead of reporting a failure.
        const needed = presenceAsk({ ...result, reason: result.error });
        if (needed) {
          setAsk(needed);
          setAsked(true);
          setPassword("");
          setCode("");
          setPending(false);
          return;
        }
        // A session that still owes its second factor (mfa_required) is
        // one of the asks above: it is sent to the code step from there.
        if (result.error === "confirmation_mismatch") {
          setError(
            tri(
              lang,
              `Digite exatamente ${expected} para confirmar.`,
              `Enter ${expected} exactly to confirm.`,
              `Escribe exactamente ${expected} para confirmar.`,
            ),
          );
        } else {
          setError(
            tri(
              lang,
              "Não foi possível apagar sua conta agora. Tente novamente.",
              "Your account could not be deleted right now. Try again.",
              "No se pudo eliminar tu cuenta ahora. Inténtalo de nuevo.",
            ),
          );
        }
        setPending(false);
        return;
      }
      // The account is gone, and with it any draft another tab still holds:
      // the browser's "Leave site?" must not keep the reader on a page whose
      // account no longer exists. The answer has already signed this account
      // alone out of the browser and made the next one active, if there is
      // one; signing out here would have taken every other account too.
      leaveWithoutAsking();
      window.location.replace(`/${lang}`);
    } catch {
      setError(
        tri(
          lang,
          "A conexão falhou. Confira sua internet e tente novamente.",
          "The connection failed. Check your internet and try again.",
          "La conexión falló. Revisa tu internet e inténtalo de nuevo.",
        ),
      );
      setPending(false);
    }
  }

  return (
    <section
      aria-labelledby="delete-account-title"
      className="flex min-w-0 flex-col gap-4 rounded-12 border border-danger/30 bg-danger/5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:p-5"
    >
      <div className="flex min-w-0 items-start gap-3.5">
        <span
          aria-hidden
          className="grid size-10 flex-none place-items-center rounded-10 border border-danger/30 bg-danger/10 text-danger"
        >
          <Trash2 size={18} />
        </span>
        <div className="min-w-0">
          <h2
            id="delete-account-title"
            className="m-0 text-15 font-[640] tracking-[-0.02em] text-fg"
          >
            {tri(lang, "Apagar conta", "Delete account", "Eliminar cuenta")}
          </h2>
          <p className="m-0 mt-1 text-11 leading-normal text-pretty text-muted">
            {tri(
              lang,
              "Remove permanentemente seu perfil e todo o histórico associado ao uloggd.",
              "Permanently removes your profile and all history associated with uloggd.",
              "Elimina permanentemente tu perfil y todo el historial asociado a uloggd.",
            )}
          </p>
        </div>
      </div>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => (next ? setOpen(true) : reset())}
      >
        <Dialog.Trigger asChild>
          <button
            className={cn(settingsDangerButtonClass, "w-full sm:w-auto")}
            type="button"
            data-ui
          >
            {tri(
              lang,
              "Apagar minha conta",
              "Delete my account",
              "Eliminar mi cuenta",
            )}
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({ size: "md", tone: "danger" })}
          >
            <header className="flex items-start justify-between gap-4">
              <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
                <AlertTriangle size={22} />
              </span>
              <Dialog.Close
                className={dialogCloseClass}
                aria-label={t.close}
                disabled={pending}
                data-ui
              >
                <X size={18} />
              </Dialog.Close>
            </header>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {tri(
                  lang,
                  "Apagar sua conta?",
                  "Delete your account?",
                  "¿Eliminar tu cuenta?",
                )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {tri(
                  lang,
                  "Esta ação é permanente. Não será possível recuperar sua conta depois da confirmação.",
                  "This action is permanent. Your account cannot be recovered after confirmation.",
                  "Esta acción es permanente. No podrás recuperar tu cuenta tras confirmar.",
                )}
              </Dialog.Description>
            </div>

            <div className="border-l-2 border-danger bg-danger/5 px-3.5 py-3">
              <strong className="text-11 font-[650] text-fg">
                {tri(
                  lang,
                  "O que será apagado",
                  "What will be deleted",
                  "Qué se eliminará",
                )}
              </strong>
              <p className="m-0 mt-1 text-11 leading-normal text-muted">
                {tri(
                  lang,
                  "Perfil, biblioteca, avaliações, listas, conexões sociais e métodos de acesso.",
                  "Profile, library, reviews, lists, social connections, and sign-in methods.",
                  "Perfil, biblioteca, reseñas, listas, conexiones sociales y métodos de acceso.",
                )}
              </p>
            </div>

            <form className="flex flex-col gap-4" onSubmit={removeAccount}>
              <label className="flex flex-col gap-1.5 text-11 text-muted">
                <span>
                  {tri(lang, "Digite", "Enter", "Escribe")}{" "}
                  <strong className="font-[650] text-fg">{expected}</strong>{" "}
                  {tri(lang, "para confirmar", "to confirm", "para confirmar")}
                </span>
                <input
                  value={confirmation}
                  onChange={(event) => setConfirmation(event.target.value)}
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  placeholder={expected}
                  disabled={pending}
                  className={settingsInputClass}
                />
              </label>
              <label className="flex cursor-pointer items-start gap-2.5 text-11 leading-normal text-muted">
                <Checkbox
                  className="mt-px"
                  checked={understood}
                  onCheckedChange={setUnderstood}
                  disabled={pending}
                />
                <span>
                  {tri(
                    lang,
                    "Entendo que todos os meus dados serão apagados permanentemente.",
                    "I understand that all my data will be permanently deleted.",
                    "Entiendo que todos mis datos se eliminarán permanentemente.",
                  )}
                </span>
              </label>
              {ask && (
                <PresenceFields
                  lang={lang}
                  ask={ask}
                  password={password}
                  onPassword={setPassword}
                  code={code}
                  onCode={setCode}
                  disabled={pending}
                  id="delete-account"
                  focus={asked}
                />
              )}
              {error && (
                <p
                  className="m-0 text-11 leading-normal text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}
              <div className={dialogFooterClass}>
                <button
                  type="button"
                  onClick={reset}
                  disabled={pending}
                  className={dialogActionClass({ tone: "neutral" })}
                  data-ui
                >
                  {tri(
                    lang,
                    "Manter minha conta",
                    "Keep my account",
                    "Mantener mi cuenta",
                  )}
                </button>
                <button
                  type="submit"
                  disabled={!ready}
                  className={dialogActionClass({ tone: "danger" })}
                  data-ui
                >
                  {pending && (
                    <LoaderCircle className="spin" size={16} aria-hidden />
                  )}
                  {pending
                    ? tri(lang, "Apagando…", "Deleting…", "Eliminando…")
                    : tri(
                        lang,
                        "Apagar permanentemente",
                        "Delete permanently",
                        "Eliminar permanentemente",
                      )}
                </button>
              </div>
            </form>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
