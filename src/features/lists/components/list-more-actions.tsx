"use client";

import { CopyPlus, Flag, LoaderCircle, MoreHorizontal } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import * as Dialog from "@/components/ui/dialog";
import * as DropdownMenu from "@/components/ui/dropdown-menu";
import {
  dialogActionClass,
  dialogBackdropClass,
  dialogDescriptionClass,
  dialogFooterClass,
  dialogMarkClass,
  dialogPopupClass,
  dialogTitleClass,
} from "@/components/ui/dialog-skin";
import { Tooltip } from "@/components/ui/tooltip";
import { ReportDialog, reportTitle } from "@/components/shared/report-dialog";
import { api, settle } from "@/shared/api/api-client";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { listCopyName, listDuplicateFailure } from "./list-duplicate-words";

/**
 * The "..." trigger, at the height, corners and edge of the like and share
 * beside it (32px, `border-edge`), so the row stays one line of one kind of
 * button. Square: the dots say what it is, and the tooltip names it.
 */
export const listMoreTriggerClass =
  "inline-flex size-8 flex-none cursor-pointer items-center justify-center rounded-8 border border-edge bg-transparent text-dim transition-[background-color,border-color,color] duration-(--motion-quick) hover:border-line-strong hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright data-popup-open:border-line-strong data-popup-open:bg-hover data-popup-open:text-fg";

/**
 * A list's more menu, at the end of its like and share row on every kind
 * of list: "Duplicar" for every reader, and "Denunciar lista" for somebody
 * signed in who does not edit it.
 *
 * The row was full on a phone: a three-figure like count, "Compartilhar",
 * "Baixar" as its icon and "Denunciar" took 345.6px of the 348px a 360px
 * phone has, so a fourth button there would have wrapped it. The report
 * moved in here, as on a shot's, a clip's, a comment's and a profile's
 * pages, which keep their secondary actions behind the same dots; the
 * square trigger takes 32px where "Denunciar" took about 96, so the row is
 * shorter than before for the reader and holds one more control for the
 * owner.
 *
 * Duplicating asks first, in a small confirmation, because each press makes
 * a list: it says the copy is a private draft of the reader's own, and it
 * is where the wait and a refusal are said. Once made, the copy opens in
 * its editor. Signed out, "Duplicar" is the way in to sign in and back to
 * this page, as the like is.
 *
 * Somebody else's draft offers no "Duplicar": a collaborator can read one,
 * but duplicate_game_list refuses it as a source, so the item would only
 * ever end in "this list no longer exists". With nothing to offer (that
 * collaborator, who cannot report a list they edit either) there is no menu.
 */
export function ListMoreActions({
  listId,
  name,
  ownerUsername,
  signedIn,
  canDuplicate,
  canReport,
  lang,
}: {
  listId: string;
  /** The list's name, which the copy's is made from. */
  name: string;
  ownerUsername: string;
  signedIn: boolean;
  /** Not somebody else's draft, which cannot be copied. */
  canDuplicate: boolean;
  /** Signed in and not one of the people who edit the list. */
  canReport: boolean;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const pathname = usePathname();
  const [confirming, setConfirming] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const duplicateLabel = tri(lang, "Duplicar", "Duplicate", "Duplicar");
  const subject = {
    kind: "LIST" as const,
    id: listId,
    username: ownerUsername,
  };

  async function duplicate() {
    if (pending) return;
    setPending(true);
    setError(null);
    const { data, error: failure } = await settle(
      api.post<{ data: { public_id: string } }>(`/lists/${listId}/duplicate`, {
        name: listCopyName(name, lang),
      }),
    );
    if (failure || !data?.public_id) {
      setError(listDuplicateFailure(failure, lang));
      setPending(false);
      return;
    }
    // Pending until the copy's page takes over, so the button cannot make
    // a second copy while the editor loads.
    router.push(`/${lang}/lists/${data.public_id}?edit=1`);
  }

  if (!canDuplicate && !canReport) return null;

  return (
    <>
      <DropdownMenu.Root>
        <Tooltip label={t.moreActions}>
          <DropdownMenu.Trigger asChild>
            <button
              className={listMoreTriggerClass}
              data-ui
              data-context-action="more"
              data-list-more
              type="button"
              aria-label={t.moreActions}
            >
              <MoreHorizontal size={16} aria-hidden />
            </button>
          </DropdownMenu.Trigger>
        </Tooltip>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" sideOffset={6}>
            {!canDuplicate ? null : signedIn ? (
              <DropdownMenu.Item
                onSelect={() => {
                  setError(null);
                  setConfirming(true);
                }}
              >
                <CopyPlus size={14} aria-hidden />
                {duplicateLabel}
              </DropdownMenu.Item>
            ) : (
              <DropdownMenu.Item asChild>
                <Link
                  prefetch={false}
                  href={`/${lang}/login?next=${encodeURIComponent(pathname || `/${lang}`)}`}
                >
                  <CopyPlus size={14} aria-hidden />
                  {duplicateLabel}
                </Link>
              </DropdownMenu.Item>
            )}
            {canReport && (
              <DropdownMenu.Item onSelect={() => setReporting(true)}>
                <Flag size={14} aria-hidden />
                {reportTitle(subject, lang)}
              </DropdownMenu.Item>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      {signedIn && canDuplicate && (
        <Dialog.Root
          open={confirming}
          onOpenChange={(open) => {
            if (pending) return;
            setConfirming(open);
            if (!open) setError(null);
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={dialogPopupClass({ size: "sm" })}
              data-list-duplicate-dialog
            >
              <span className={dialogMarkClass()} aria-hidden>
                <CopyPlus size={20} />
              </span>
              <div>
                <Dialog.Title className={dialogTitleClass}>
                  {tri(
                    lang,
                    "Duplicar esta lista?",
                    "Duplicate this list?",
                    "¿Duplicar esta lista?",
                  )}
                </Dialog.Title>
                <Dialog.Description className={dialogDescriptionClass}>
                  {tri(
                    lang,
                    "A cópia fica como rascunho, só seu, com os mesmos jogos e notas, e abre no editor. Curtidas, comentários e colaboradores continuam na original.",
                    "The copy is a draft only you can see, with the same games and notes, and it opens in the editor. Likes, comments and collaborators stay with the original.",
                    "La copia queda como borrador, solo tuyo, con los mismos juegos y notas, y se abre en el editor. Los me gusta, los comentarios y los colaboradores siguen en la original.",
                  )}
                </Dialog.Description>
              </div>
              {error && (
                <p
                  className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-11 leading-normal text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}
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
                  className={dialogActionClass({ tone: "primary" })}
                  disabled={pending}
                  aria-busy={pending || undefined}
                  data-ui
                  onClick={() => void duplicate()}
                >
                  {pending ? (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  ) : (
                    <CopyPlus size={15} aria-hidden />
                  )}
                  {duplicateLabel}
                </button>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}

      {canReport && (
        <ReportDialog
          open={reporting}
          onOpenChange={setReporting}
          subject={subject}
          lang={lang}
        />
      )}
    </>
  );
}
