"use client";

import { Avatar } from "@/components/shared/avatar";
import { buttonClass } from "@/components/ui/button";
import { LoaderCircle, Users } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { api, settle } from "@/shared/api/api-client";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import {
  invitationDaysLeft,
  invitationRefusal,
  type AcceptedListInvitation,
  type ListViewerInvitation,
} from "@/features/lists/list-invitations";

/**
 * The reader's own invitation to edit the list they are looking at, answered
 * on the page as in the inbox (0155). Accepting opens the list for editing;
 * declining tells nobody and only takes the invitation away. A private list
 * cannot be read before accepting, so this only ever shows on one the reader
 * could open anyway.
 */
export function ListInvitationBanner({
  listId,
  invitation,
  lang,
}: {
  listId: string;
  invitation: ListViewerInvitation;
  lang: UiLang;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [busy, setBusy] = useState<"accept" | "decline" | null>(null);
  const [gone, setGone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (gone) return null;

  const inviter = invitation.invited_by;
  const name = inviter.display_name || `@${inviter.username}`;
  const days = invitationDaysLeft(invitation.expires_at);

  async function answer(accept: boolean) {
    setBusy(accept ? "accept" : "decline");
    setError(null);
    const path = `/lists/invitations/${listId}`;
    const { error: failed } = accept
      ? await settle(api.post<{ data: AcceptedListInvitation }>(path))
      : await settle(api.delete<{ data: { declined: boolean } }>(path));
    setBusy(null);
    if (failed) {
      const refusal = invitationRefusal(failed);
      if (refusal === "not_found") {
        setGone(true);
        router.refresh();
        return;
      }
      setError(
        refusal === "limit"
          ? tri(
              lang,
              "A lista já tem o máximo de pessoas.",
              "The list already has as many people as it can.",
              "La lista ya tiene el máximo de personas.",
            )
          : tri(
              lang,
              "Não foi possível responder. Tente de novo.",
              "Could not answer. Try again.",
              "No se pudo responder. Inténtalo de nuevo.",
            ),
      );
      return;
    }
    setGone(true);
    if (accept) router.replace(`${pathname}?edit=1`);
    router.refresh();
  }

  return (
    <section
      className="mt-3 flex flex-col gap-3 rounded-10 border border-brand/30 bg-brand-wash p-3 sm:flex-row sm:items-center sm:justify-between"
      aria-label={tri(
        lang,
        "Convite para colaborar",
        "Invitation to collaborate",
        "Invitación para colaborar",
      )}
      data-list-invitation
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="relative flex-none">
          <Avatar person={inviter} size="lg" />
          <span className="absolute -right-0.75 -bottom-0.75 grid size-5 place-items-center rounded-full border-2 border-canvas bg-brand text-white">
            <Users size={11} aria-hidden />
          </span>
        </span>
        <p className="m-0 grid min-w-0 gap-0.5 text-12 leading-[1.45] text-dim">
          <span>
            <strong className="font-[650] text-fg">{name}</strong>{" "}
            {tri(
              lang,
              "convidou você para colaborar nesta lista.",
              "invited you to collaborate on this list.",
              "te invitó a colaborar en esta lista.",
            )}
          </span>
          <small className="text-10 text-muted">
            {invitation.role === "EDITOR"
              ? tri(
                  lang,
                  "Ao aceitar, como editor, você adiciona jogos, organiza a ordem e cuida de todos os jogos, e a lista aparece no seu perfil.",
                  "Once you accept, as an editor, you add games, arrange the order and look after every game, and the list shows on your profile.",
                  "Al aceptar, como editor, añades juegos, ordenas la lista y cuidas todos los juegos, y la lista aparece en tu perfil.",
                )
              : tri(
                  lang,
                  "Ao aceitar, você adiciona jogos e cuida dos que escolher, e a lista aparece no seu perfil.",
                  "Once you accept, you add games and look after your picks, and the list shows on your profile.",
                  "Al aceptar, añades juegos y cuidas los que elijas, y la lista aparece en tu perfil.",
                )}{" "}
            {tri(
              lang,
              days === 1
                ? "O convite expira em 1 dia."
                : `O convite expira em ${days} dias.`,
              days === 1
                ? "The invitation expires in 1 day."
                : `The invitation expires in ${days} days.`,
              days === 1
                ? "La invitación caduca en 1 día."
                : `La invitación caduca en ${days} días.`,
            )}
          </small>
          {error && (
            <span className="text-11 text-danger" role="alert">
              {error}
            </span>
          )}
        </p>
      </div>
      <div className="flex flex-none gap-2">
        <button
          type="button"
          className={buttonClass({ tone: "quiet", size: "md" })}
          onClick={() => void answer(false)}
          disabled={busy !== null}
          data-ui
        >
          {busy === "decline" && (
            <LoaderCircle className="spin" size={14} aria-hidden />
          )}
          {tri(lang, "Recusar", "Decline", "Rechazar")}
        </button>
        <button
          type="button"
          className={buttonClass({ tone: "primary", size: "md" })}
          onClick={() => void answer(true)}
          disabled={busy !== null}
          data-ui
        >
          {busy === "accept" && (
            <LoaderCircle className="spin" size={14} aria-hidden />
          )}
          {tri(
            lang,
            "Aceitar convite",
            "Accept invitation",
            "Aceptar invitación",
          )}
        </button>
      </div>
    </section>
  );
}
