"use client";

import { useEffect, useRef, useState, type ReactElement } from "react";
import { ArrowUpRight, FileCheck2, LoaderCircle } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import * as Dialog from "@/components/ui/dialog";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import type { TermsAcceptResponse } from "@/features/arcade/contracts";
import { formError } from "@/features/developers/components/portal/portal-ui";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-versions";
import { api } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import {
  portalFailure,
  useArcadePortal,
  type PortalFailure,
} from "./arcade-portal-data";
import {
  ArcadeSignInAgain,
  refusalStepBox,
  refusalStepButton,
} from "./sign-in-again";

/** `POST /terms`, the Arcade terms of the account, not of one app. */
const TERMS_PATH = "/account/arcade/terms";

/**
 * Accepting the Arcade developer terms again after they changed, without
 * enabling anything: until then the database refuses submitting releases and
 * store pages (`terms_required`). The version named is the one this build
 * shows at the link, the text whose hash the route records; a database
 * already on a newer version refuses it, and the dialog then asks for a
 * reload, which brings the new text.
 */
export function ArcadeTermsDialog({
  lang,
  accepted,
  onAccepted,
  children,
}: {
  lang: UiLang;
  /** The newest version the account accepted, said beside the new one. */
  accepted: string | null;
  /** After the terms were accepted and the dialog closed. */
  onAccepted?: () => void;
  /** The button that opens the dialog. */
  children: ReactElement;
}) {
  const { storeTerms } = useArcadePortal();
  const [open, setOpen] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<PortalFailure | null>(null);
  const t = (pt: string, en: string, es: string) => tri(lang, pt, en, es);
  const version = ARCADE_DEVELOPER_TERMS_VERSION;

  async function accept(event: React.FormEvent) {
    event.preventDefault();
    // The dialog is portalled out of the page's DOM but not out of its React
    // tree: opened from the store page's form, its submit would also save
    // the draft there.
    event.stopPropagation();
    if (!agreed || sending) return;
    setSending(true);
    setFailure(null);
    try {
      const { data } = await api.post<TermsAcceptResponse>(TERMS_PATH, {
        terms_version: version,
      });
      storeTerms(data.terms);
      setOpen(false);
      onAccepted?.();
    } catch (error) {
      const failed = portalFailure(error, lang);
      setFailure(
        failed.reason === "terms_required"
          ? {
              ...failed,
              message: t(
                "Esta versão dos termos já não é a atual. Recarregue a página para ler a nova.",
                "This version of the terms is no longer the current one. Reload the page to read the new one.",
                "Esta versión de los términos ya no es la actual. Recarga la página para leer la nueva.",
              ),
            }
          : failed,
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setAgreed(false);
          setFailure(null);
        }
      }}
    >
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm" })}
          data-arcade-terms-dialog
        >
          <div className="min-w-0">
            <Dialog.Title className={dialogTitleClass}>
              {t(
                "Aceitar os novos termos",
                "Accept the new terms",
                "Aceptar los nuevos términos",
              )}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {/* A page read before the terms moved still holds the
                  version as accepted: then naming it says nothing. */}
              {accepted && accepted !== version
                ? t(
                    `Você aceitou a versão ${accepted}. Leia a versão ${version} antes de aceitar.`,
                    `You accepted version ${accepted}. Read version ${version} before you accept.`,
                    `Aceptaste la versión ${accepted}. Lee la versión ${version} antes de aceptar.`,
                  )
                : t(
                    `Leia a versão ${version} antes de aceitar.`,
                    `Read version ${version} before you accept.`,
                    `Lee la versión ${version} antes de aceptar.`,
                  )}
            </Dialog.Description>
          </div>
          <form className="flex flex-col gap-4" onSubmit={accept}>
            <label className="flex min-w-0 cursor-pointer items-start gap-3 text-13 leading-relaxed text-dim">
              <Checkbox
                checked={agreed}
                onCheckedChange={(value) => setAgreed(value === true)}
                className="mt-0.5 flex-none"
              />
              <span>
                {t(
                  "Li e aceito os ",
                  "I have read and accept the ",
                  "He leído y acepto los ",
                )}
                <a
                  href={`/${lang}/legal/arcade-developer-terms`}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-0.5 font-semibold text-brand-bright no-underline hover:underline"
                  data-ui
                >
                  {t(
                    "Termos do Arcade para desenvolvedores",
                    "Arcade developer terms",
                    "Términos de Arcade para desarrolladores",
                  )}
                  <ArrowUpRight size={13} aria-hidden />
                </a>
                {t(
                  `, versão ${version}.`,
                  `, version ${version}.`,
                  `, versión ${version}.`,
                )}
              </span>
            </label>
            {failure && (
              <p className={formError} role="alert">
                {failure.message}
              </p>
            )}
            {failure?.need && (
              <ArcadeSignInAgain lang={lang} need={failure.need} />
            )}
            <div className={dialogFooterClass}>
              <Dialog.Close asChild>
                <button type="button" className={dialogActionClass()} data-ui>
                  {uiText(lang).cancel}
                </button>
              </Dialog.Close>
              <button
                type="submit"
                className={dialogActionClass({ tone: "primary" })}
                disabled={!agreed || sending}
                data-ui
              >
                {sending ? (
                  <LoaderCircle className="spin" size={16} />
                ) : (
                  <FileCheck2 size={16} aria-hidden />
                )}
                {t(
                  "Aceitar os termos",
                  "Accept the terms",
                  "Aceptar los términos",
                )}
              </button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/**
 * The way to accept changed terms where a submission or a go-live was just
 * refused for them (`terms_required`), under the refusal's words, as
 * `ArcadeSignInAgain` stands under a refusal that asks to sign in: the
 * overview's banner is a page away from the button that was refused.
 */
export function ArcadeTermsAgain({
  lang,
  onAccepted,
}: {
  lang: UiLang;
  /** After the terms were accepted, so the caller drops the refusal. */
  onAccepted: () => void;
}) {
  const { state } = useArcadePortal();
  const accepted =
    state.phase === "ready" ? state.eligibility.terms.accepted : null;
  const box = useRef<HTMLDivElement>(null);

  // Drawn by a refusal, as the sign-in step is: the button takes the focus.
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, []);

  return (
    <div ref={box} className={refusalStepBox} data-arcade-terms-again>
      <p
        className="m-0 flex items-start gap-2 text-13 leading-relaxed text-fg"
        role="status"
      >
        <FileCheck2
          size={16}
          className="mt-0.5 flex-none text-warning"
          aria-hidden
        />
        <span>
          {tri(
            lang,
            "Os termos do Arcade para desenvolvedores mudaram desde que você os aceitou. Leia e aceite a nova versão aqui, depois tente de novo.",
            "The Arcade developer terms changed since you accepted them. Read and accept the new version here, then try again.",
            "Los términos de Arcade para desarrolladores cambiaron desde que los aceptaste. Lee y acepta la nueva versión aquí, y luego inténtalo de nuevo.",
          )}
        </span>
      </p>
      <ArcadeTermsDialog
        lang={lang}
        accepted={accepted}
        onAccepted={onAccepted}
      >
        <button type="button" className={refusalStepButton} data-ui>
          <FileCheck2 size={15} aria-hidden />
          {tri(lang, "Ler e aceitar", "Read and accept", "Leer y aceptar")}
        </button>
      </ArcadeTermsDialog>
    </div>
  );
}
