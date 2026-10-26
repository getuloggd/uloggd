"use client";

import { Ban, LoaderCircle, UserRoundX } from "lucide-react";
import { useState } from "react";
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
import { api, settle } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import type { CommentMenuExtras } from "./comment-branch";

/** Whose comment the reader chose to block from. */
export type BlockedAuthor = { id: string; username: string };

/**
 * A wall's "Bloquear usuário": the row its comments' more menu adds beside
 * "Denunciar comentário" for another signed-in reader (`menuExtras`), the
 * question it asks and the block itself. The wall and a wall comment's own
 * page both offer it, so a comment's menu is the same wherever it is
 * opened. `onBlocked` says what the surface shows afterwards: the wall
 * reads itself again, a comment's page goes where the author's words no
 * longer are.
 */
export function useCommentBlock({
  lang,
  viewerId,
  onBlocked,
}: {
  lang: UiLang;
  viewerId: string | null;
  onBlocked: (author: BlockedAuthor) => void;
}) {
  const [blocking, setBlocking] = useState<BlockedAuthor | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const menuExtras: CommentMenuExtras = (comment) =>
    viewerId && viewerId !== comment.author_id
      ? [
          {
            key: "block",
            label: tri(
              lang,
              "Bloquear usuário",
              "Block user",
              "Bloquear usuario",
            ),
            icon: <UserRoundX size={14} />,
            danger: true,
            context: "block",
            onSelect: () =>
              setBlocking({
                id: comment.author_id,
                username: comment.username,
              }),
          },
        ]
      : [];

  async function confirm() {
    if (!blocking || pending) return;
    setPending(true);
    setError(null);
    const { error: failed } = await settle(
      api.put<{ data: unknown }>(`/social/blocks/${blocking.username}`),
    );
    if (failed) {
      setError(
        tri(
          lang,
          "Não foi possível bloquear este usuário.",
          "Could not block this user.",
          "No se pudo bloquear a este usuario.",
        ),
      );
    } else {
      setBlocking(null);
      onBlocked(blocking);
    }
    setPending(false);
  }

  return {
    menuExtras,
    /** The failed block, for the surface's own alert. */
    error,
    dialog: {
      lang,
      blocking,
      pending,
      confirm,
      close: () => setBlocking(null),
    },
  };
}

/**
 * The question before the block: the one the profile's own "Bloquear" asks
 * (profile-actions.tsx), here from a comment's menu.
 */
export function CommentBlockDialog({
  lang,
  blocking,
  pending,
  confirm,
  close,
}: ReturnType<typeof useCommentBlock>["dialog"]) {
  const t = uiText(lang);
  return (
    <Dialog.Root
      open={Boolean(blocking)}
      onOpenChange={(open) => !open && !pending && close()}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={dialogBackdropClass()} />
        <Dialog.Content
          className={dialogPopupClass({ size: "sm", tone: "danger" })}
        >
          <span className={dialogMarkClass({ tone: "danger" })} aria-hidden>
            <Ban size={20} />
          </span>
          <div className="min-w-0">
            <Dialog.Title className={cn(dialogTitleClass, "wrap-anywhere")}>
              {tri(
                lang,
                `Bloquear @${blocking?.username ?? ""}?`,
                `Block @${blocking?.username ?? ""}?`,
                `¿Bloquear a @${blocking?.username ?? ""}?`,
              )}
            </Dialog.Title>
            <Dialog.Description className={dialogDescriptionClass}>
              {tri(
                lang,
                "Vocês deixarão de se seguir e não poderão ver o conteúdo nem interagir um com o outro.",
                "You will unfollow each other and will no longer see or interact with each other's content.",
                "Dejaréis de seguiros y no podréis ver el contenido ni interactuar entre vosotros.",
              )}
            </Dialog.Description>
          </div>
          <footer className={dialogFooterClass}>
            <Dialog.Close
              className={dialogActionClass()}
              disabled={pending}
              data-ui
            >
              {t.cancel}
            </Dialog.Close>
            <button
              type="button"
              className={dialogActionClass({ tone: "danger" })}
              disabled={pending}
              data-ui
              onClick={() => void confirm()}
            >
              {pending && (
                <LoaderCircle className="animate-spin" size={15} aria-hidden />
              )}
              {pending
                ? tri(lang, "Bloqueando…", "Blocking…", "Bloqueando…")
                : t.block}
            </button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
