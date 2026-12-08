"use client";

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
import {
  Ban,
  Flag,
  LoaderCircle,
  MoreHorizontal,
  Share2,
  ShieldOff,
  Sparkles,
} from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/shared/api/api-client";
import { ReportDialog } from "@/components/shared/report-dialog";
import { ShareButton } from "@/components/shared/share-button";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { recapSeason } from "@/features/profile/recap-season";

export function ProfileActions({
  profileId,
  viewerId,
  username,
  lang,
  viewerBlocked = false,
  blockedByTarget = false,
}: {
  profileId: string;
  viewerId: string | null;
  username: string;
  lang: UiLang;
  viewerBlocked?: boolean;
  blockedByTarget?: boolean;
}) {
  const t = uiText(lang);
  const [shareOpen, setShareOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [blockPending, setBlockPending] = useState(false);
  // The block's own failure, shown inside its dialog. It shared one error
  // with the report form and was drawn only once both dialogs were closed,
  // so a failed block left the dialog open with nothing said at all.
  const [blockError, setBlockError] = useState<string | null>(null);
  const router = useRouter();
  const season = recapSeason();

  const isSelf = viewerId === profileId;
  const canReport = !isSelf && !viewerBlocked && !blockedByTarget;
  const canBlock = Boolean(viewerId) && !isSelf && !blockedByTarget;

  async function updateBlock() {
    if (!viewerId || blockPending) return;
    setBlockPending(true);
    setBlockError(null);
    try {
      const path = `/social/blocks/${username}`;
      if (viewerBlocked) await api.delete(path);
      else await api.put(path);
      setBlockOpen(false);
      router.refresh();
    } catch {
      setBlockError(
        tri(
          lang,
          "Não foi possível atualizar o bloqueio. Tente de novo.",
          "Could not update the block. Try again.",
          "No se pudo actualizar el bloqueo. Inténtalo de nuevo.",
        ),
      );
    }
    setBlockPending(false);
  }

  // Reporting needs an account; signed-out visitors are sent to log in first.
  function openReport() {
    if (viewerId) setReportOpen(true);
    else router.push(`/${lang}/login?next=/${lang}/u/${username}`);
  }

  return (
    <div className="profile-secondary-actions">
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            className="profile-more-trigger"
            data-context-action="more"
            type="button"
            aria-label={t.moreActions}
          >
            <MoreHorizontal size={17} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={7}
            collisionPadding={12}
          >
            {/* December and January: the year this profile played, which
                the home page invites its owner to. The menu is drawn only
                when opened, so the date is the browser's, never the
                server's. */}
            {season && (
              <DropdownMenu.Item
                onSelect={() =>
                  router.push(
                    `/${lang}/u/${encodeURIComponent(username)}/year/${season.year}`,
                  )
                }
              >
                <Sparkles size={15} />
                {tri(
                  lang,
                  `Retrospectiva ${season.year}`,
                  `${season.year} recap`,
                  `Resumen ${season.year}`,
                )}
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item onSelect={() => setShareOpen(true)}>
              <Share2 size={15} />
              {t.share}
            </DropdownMenu.Item>
            {canReport && (
              <DropdownMenu.Item onSelect={openReport}>
                <Flag size={15} />
                {t.report}
              </DropdownMenu.Item>
            )}
            {canBlock && (
              <>
                <DropdownMenu.Separator />
                <DropdownMenu.Item
                  tone={viewerBlocked ? undefined : "danger"}
                  onSelect={() => setBlockOpen(true)}
                >
                  {viewerBlocked ? <ShieldOff size={15} /> : <Ban size={15} />}
                  {viewerBlocked ? t.unblock : t.block}
                </DropdownMenu.Item>
              </>
            )}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>

      <ShareButton
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={`@${username} · uloggd`}
        text={tri(
          lang,
          "Veja este perfil no uloggd",
          "See this profile on uloggd",
          "Mira este perfil en uloggd",
        )}
        label={t.share}
        copiedLabel={t.linkCopied}
        lang={lang}
      />

      <ReportDialog
        open={reportOpen}
        onOpenChange={setReportOpen}
        subject={{ kind: "PROFILE", id: null, username }}
        lang={lang}
      />

      <Dialog.Root
        open={blockOpen}
        onOpenChange={(open) => {
          if (blockPending) return;
          setBlockOpen(open);
          if (!open) setBlockError(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className={dialogBackdropClass()} />
          <Dialog.Content
            className={dialogPopupClass({
              size: "sm",
              tone: viewerBlocked ? "default" : "danger",
            })}
          >
            <span
              className={dialogMarkClass({
                tone: viewerBlocked ? "default" : "danger",
              })}
              aria-hidden
            >
              {viewerBlocked ? <ShieldOff size={20} /> : <Ban size={20} />}
            </span>
            <div>
              <Dialog.Title className={dialogTitleClass}>
                {viewerBlocked
                  ? tri(
                      lang,
                      `Desbloquear @${username}?`,
                      `Unblock @${username}?`,
                      `¿Desbloquear a @${username}?`,
                    )
                  : tri(
                      lang,
                      `Bloquear @${username}?`,
                      `Block @${username}?`,
                      `¿Bloquear a @${username}?`,
                    )}
              </Dialog.Title>
              <Dialog.Description className={dialogDescriptionClass}>
                {viewerBlocked
                  ? tri(
                      lang,
                      "Essa pessoa poderá encontrar e interagir com você novamente. Seguir não será restaurado automaticamente.",
                      "This person will be able to find and interact with you again. Follows will not be restored automatically.",
                      "Esta persona podrá encontrarte e interactuar contigo otra vez. El seguimiento no se restaura automáticamente.",
                    )
                  : tri(
                      lang,
                      "Vocês deixarão de se seguir. A pessoa não poderá seguir, comentar ou interagir com você, e não será avisada.",
                      "You will unfollow each other. They will not be able to follow, comment, or interact with you, and will not be notified.",
                      "Dejaréis de seguiros. Esa persona no podrá seguirte, comentar ni interactuar contigo, y no será avisada.",
                    )}
              </Dialog.Description>
            </div>
            {blockError && (
              <p
                className="m-0 rounded-9 border border-danger/30 bg-danger/10 px-3 py-2.5 text-11 leading-normal text-danger"
                role="alert"
              >
                {blockError}
              </p>
            )}
            <footer className={dialogFooterClass}>
              <Dialog.Close
                className={dialogActionClass()}
                disabled={blockPending}
                data-ui
              >
                {t.cancel}
              </Dialog.Close>
              <button
                type="button"
                className={dialogActionClass({
                  tone: viewerBlocked ? "primary" : "danger",
                })}
                disabled={blockPending}
                data-ui
                onClick={() => void updateBlock()}
              >
                {blockPending && (
                  <LoaderCircle className="spin" size={15} aria-hidden />
                )}
                {viewerBlocked ? t.unblock : t.block}
              </button>
            </footer>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
