"use client";
import { getMediaUrl } from "@/features/media/media-url";

import { api, settle } from "@/shared/api/api-client";
import { localDate } from "@/shared/utils/dates";

import * as Dialog from "@/components/ui/dialog";
import { rootVeilClass } from "@/components/ui/dialog-skin";
import { eyebrowClass } from "@/components/ui/eyebrow";
import { cn } from "@/shared/utils/utils";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, X } from "lucide-react";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { useCallback, useEffect, useState, type RefObject } from "react";

export function VerifiedMark({ size = 18 }: { size?: number }) {
  return (
    <Image
      className="verified-mark"
      src="/verified-badge.svg"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
    />
  );
}

/**
 * The mark beside a name where it cannot be a button (inside a link or a
 * button), in the badge's box. Both are one em of the text they sit in, so
 * they go inside the name's element, or beside it in a row that carries the
 * name's size (identity.css): a row at the page's 16px drew a 16px mark
 * beside an 11px name. Their box takes no more room in the row than the
 * mark.
 */
export function VerifiedNameMark() {
  return (
    <span className="verified-name-mark" aria-hidden="true">
      <VerifiedMark />
    </span>
  );
}

export type Verifier = {
  username: string;
  display_name: string | null;
  avatar_url: string | null;
};

/**
 * `verifiedAt` is when the badge was granted and `verifiedBy` is the account
 * that granted it, read from `profiles.verified_by`.
 *
 * That account is a moderator, so this names a staff member on every profile
 * they have ever reviewed. It is what the product asked for, and it is worth
 * knowing it works that way. Grants with no recorded reviewer, including ones
 * whose reviewer account was deleted, credit uloggd instead.
 */
type Verification = {
  verified_at: string | null;
  verifier_username: string | null;
  verifier_display_name: string | null;
  verifier_avatar_url: string | null;
};

/**
 * Who granted a badge and when, read once the dialog opens.
 *
 * Read on open, not with the page. These used to be passed in, which only the
 * profile page could do, so the same account's badge credited a moderator
 * there and uloggd everywhere else.
 */
function useVerification(profileId: string) {
  const [details, setDetails] = useState<Verification | null>(null);
  // Whether the answer is in. Until it is, "verified by uloggd" (the credit
  // for a grant with no recorded reviewer) would show and then be replaced
  // by the moderator who granted it; a placeholder holds the spot instead.
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    if (details) return;
    const { data } = await settle(
      api.get<{ data: Verification | null }>(
        `/profiles/${profileId}/verification`,
      ),
    );
    if (data) setDetails(data);
    setLoaded(true);
  }, [details, profileId]);
  return { details, loaded, load };
}

type VerificationRead = ReturnType<typeof useVerification>;

/**
 * The check mark beside a name, opening what the badge means and who granted
 * it.
 *
 * It owns its dialog, except where it is given `onOpen`: inside the account
 * menu, whose closing would unmount a dialog living in it. There it only asks,
 * and the menu closes and opens `VerifiedDialog` beside itself, as the level
 * badge beside it does.
 */
export function VerifiedBadge({
  lang,
  profileId,
  onOpen,
}: {
  lang: UiLang;
  /** Whose badge this is. The dialog reads the details when it opens. */
  profileId: string;
  /** Open the dialog somewhere else instead of in one of its own. */
  onOpen?: () => void;
}) {
  const verification = useVerification(profileId);
  const badge = (
    <button
      className="verified-badge"
      type="button"
      data-ui
      aria-label={tri(
        lang,
        "Saiba mais sobre esta conta verificada",
        "Learn about this verified account",
        "Más sobre esta cuenta verificada",
      )}
      {...(onOpen && { "aria-haspopup": "dialog" as const, onClick: onOpen })}
    >
      <VerifiedMark />
    </button>
  );
  if (onOpen) return badge;
  return (
    <Dialog.Root
      onOpenChange={(open) => {
        if (open) void verification.load();
      }}
    >
      <Dialog.Trigger asChild>{badge}</Dialog.Trigger>
      <VerifiedDetails lang={lang} verification={verification} />
    </Dialog.Root>
  );
}

/**
 * What a verified badge means, with nothing to open it: for a badge given
 * `onOpen`, the account menu's. `finalFocus` is where focus goes when it
 * closes, since the badge that asked for it went with its menu.
 */
export function VerifiedDialog({
  lang,
  profileId,
  open,
  onOpenChange,
  finalFocus,
}: {
  lang: UiLang;
  profileId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  const verification = useVerification(profileId);
  const { load } = verification;
  // Opened from outside, so no trigger tells it; the read starts with it.
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <VerifiedDetails
        lang={lang}
        verification={verification}
        finalFocus={finalFocus}
      />
    </Dialog.Root>
  );
}

/** The dialog's content, inside whichever root opened it. */
function VerifiedDetails({
  lang,
  verification,
  finalFocus,
}: {
  lang: UiLang;
  verification: VerificationRead;
  finalFocus?: RefObject<HTMLElement | null>;
}) {
  const t = uiText(lang);
  const { details, loaded } = verification;
  const verifiedAt = details?.verified_at ?? null;
  const verifiedBy: Verifier | null = details?.verifier_username
    ? {
        username: details.verifier_username,
        display_name: details.verifier_display_name,
        avatar_url: details.verifier_avatar_url,
      }
    : null;
  const grantedOn = verifiedAt ? localDate(verifiedAt, lang, "long") : null;

  return (
    <Dialog.Portal>
      {/* Forced for the account menu's, which opens from inside the
          phone's drawer, itself a dialog. */}
      <Dialog.Overlay
        className={cn(
          "verified-dialog-overlay z-(--layer-dialog-backdrop)",
          rootVeilClass("frame"),
        )}
        forceRender
      />
      <Dialog.Content
        className="verified-dialog z-(--layer-dialog)"
        finalFocus={finalFocus}
      >
        <Dialog.Close className="verified-dialog-close" aria-label={t.close}>
          <X size={18} />
        </Dialog.Close>

        <div className="verified-dialog-mark" aria-hidden="true">
          <VerifiedMark size={46} />
        </div>
        <Dialog.Title>
          {tri(
            lang,
            "Esta conta é verificada",
            "This account is verified",
            "Esta cuenta está verificada",
          )}
        </Dialog.Title>
        <Dialog.Description>
          {tri(
            lang,
            "O uloggd confirmou que esta conta representa a pessoa, marca ou organização indicada no perfil.",
            "uloggd confirmed that this account represents the person, brand, or organization shown on the profile.",
            "uloggd confirmó que esta cuenta representa a la persona, marca u organización indicada en el perfil.",
          )}
        </Dialog.Description>

        {!loaded ? (
          <div
            className="verified-dialog-source verified-dialog-source-loading"
            aria-busy="true"
            aria-label={tri(lang, "Carregando", "Loading", "Cargando")}
          >
            <span className="verified-dialog-source-mark skeleton-block" />
            <p>
              <span className="skeleton-block" />
              <span className="skeleton-block" />
            </p>
          </div>
        ) : (
          <div className="verified-dialog-source">
            <span className="verified-dialog-source-mark" aria-hidden>
              {verifiedBy?.avatar_url ? (
                // A remote avatar the Next optimizer is configured to skip.
                // eslint-disable-next-line @next/next/no-img-element
                <img src={getMediaUrl(verifiedBy.avatar_url)} alt="" />
              ) : (
                <VerifiedMark size={20} />
              )}
            </span>
            <p>
              <strong className={eyebrowClass}>
                {tri(lang, "Verificado por", "Verified by", "Verificado por")}
              </strong>
              {verifiedBy ? (
                <Link
                  className="verified-dialog-source-account"
                  href={`/${lang}/u/${verifiedBy.username}`}
                >
                  {verifiedBy.display_name || `@${verifiedBy.username}`}
                  <small>@{verifiedBy.username}</small>
                </Link>
              ) : (
                <span>uloggd</span>
              )}
              {grantedOn && <small>{grantedOn}</small>}
            </p>
          </div>
        )}

        <div className="verified-dialog-facts">
          <div>
            <p>
              <strong>
                {tri(
                  lang,
                  "Identidade confirmada",
                  "Identity confirmed",
                  "Identidad confirmada",
                )}
              </strong>
              <span>
                {tri(
                  lang,
                  "A badge é atribuída pela moderação após análise.",
                  "The badge is assigned by moderation after review.",
                  "La insignia la asigna la moderación tras revisar.",
                )}
              </span>
            </p>
          </div>
          <div>
            <p>
              <strong>
                {tri(
                  lang,
                  "Sinal de autenticidade",
                  "Authenticity signal",
                  "Señal de autenticidad",
                )}
              </strong>
              <span>
                {tri(
                  lang,
                  "A verificação identifica a conta; ela não endossa o conteúdo publicado.",
                  "Verification identifies the account; it does not endorse published content.",
                  "La verificación identifica la cuenta; no respalda el contenido publicado.",
                )}
              </span>
            </p>
          </div>
        </div>

        <Link className="verified-dialog-learn" href={`/${lang}/verification`}>
          {tri(
            lang,
            "Saiba mais sobre verificação",
            "Learn more about verification",
            "Más sobre la verificación",
          )}
          <ArrowRight size={14} />
        </Link>
        <Dialog.Close className="verified-dialog-confirm">
          {t.gotIt}
        </Dialog.Close>
      </Dialog.Content>
    </Dialog.Portal>
  );
}
