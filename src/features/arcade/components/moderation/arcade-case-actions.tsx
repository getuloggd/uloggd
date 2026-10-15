"use client";

import { Ban, Gamepad2, LoaderCircle, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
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
  consoleButtonClass,
  consoleFieldClass,
  consoleLabelClass,
} from "@/features/moderation/components/console-classes";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import type { ArcadePublishedItem } from "@/features/arcade/contracts";
import {
  ARCADE_ACTION_REPORTS,
  arcadeAct,
  arcadeFailure,
  readArcadePublished,
} from "./arcade-request";
import {
  ReleaseHoldAction,
  ReportHoldPill,
  reportHoldState,
  reportHoldText,
} from "./report-hold";

/**
 * What a case about an Arcade game offers beyond deciding its reports: the
 * game in the console's Arcade view (its checks, releases and timeline), and
 * suspending it, which closes running frames within a minute and resolves
 * the case's open reports in the same transaction. A suspension is a
 * restrictive action, so it never waits on a passkey (`arcade.md` 10.2).
 *
 * A game a report hold hid, or is about to hide (0132), says so here as
 * Publicados does, with the same action to put it back or cancel the hide,
 * which dismisses this case's open reports when asked to. The case's
 * snapshot knows the game's state but not the hold, so a game that is live
 * or hidden is read once from the published list, by its id.
 */
export function ArcadeCaseActions({
  lang,
  appId,
  status,
  reports,
  busy,
}: {
  lang: UiLang;
  appId: string;
  /** The game's state, from the case's snapshot. */
  status: string | null;
  /** The case's open reports, when the reader may decide them. */
  reports: string[];
  busy: boolean;
}) {
  const t = uiText(lang);
  const router = useRouter();
  const reasonId = useId();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const suspendable =
    reports.length > 0 && status !== "suspended" && status !== "removed";
  const holdable = status === "listed" || status === "hidden";
  const [game, setGame] = useState<ArcadePublishedItem | null>(null);
  const [reading, setReading] = useState(0);

  useEffect(() => {
    if (!holdable) return;
    const controller = new AbortController();
    void readArcadePublished(appId, null, "all", controller.signal)
      .catch(() => null)
      .then((answer) => {
        if (answer?.ok && !controller.signal.aborted)
          setGame(answer.data.data.find((one) => one.app_id === appId) ?? null);
      });
    return () => controller.abort();
  }, [appId, holdable, reading]);
  const hold = holdable && game ? reportHoldState(game) : null;

  async function suspend() {
    if (!reason.trim() || sending) return;
    setSending(true);
    setError(null);
    const answer = await arcadeAct({
      do: "arcade_app",
      app_id: appId,
      action: "suspend",
      reason: reason.trim(),
      note: note.trim() || null,
      report_ids: reports.slice(0, ARCADE_ACTION_REPORTS),
    });
    setSending(false);
    if (!answer.ok) return setError(arcadeFailure(answer, lang));
    setOpen(false);
    router.refresh();
  }

  return (
    <div className="flex min-w-0 flex-wrap gap-2">
      {hold && game && (
        // A row of its own above the buttons.
        <p
          className="m-0 flex min-w-0 basis-full flex-wrap items-center gap-x-2 gap-y-1 text-12 leading-normal text-warning"
          data-arcade-case-hold={hold}
        >
          <ReportHoldPill state={hold} lang={lang} />
          <span className="min-w-0">
            {reportHoldText(hold, game.report_hold, lang)}
          </span>
        </p>
      )}
      <Link
        href={`/${lang}/moderation?view=arcade&arcade=published&app=${appId}`}
        className={consoleButtonClass({ size: "sm" })}
        data-ui
      >
        <Gamepad2 size={13} aria-hidden />
        {tri(lang, "Ver no Arcade", "Open in Arcade", "Ver en Arcade")}
      </Link>
      {suspendable && (
        <Dialog.Root
          open={open}
          onOpenChange={(next) => {
            setOpen(next);
            if (next) {
              setReason("");
              setNote("");
              setError(null);
            }
          }}
        >
          <Dialog.Trigger asChild>
            <button
              type="button"
              className={consoleButtonClass({ tone: "danger", size: "sm" })}
              disabled={busy}
              data-ui
            >
              <Ban size={13} aria-hidden />
              {tri(
                lang,
                "Suspender no Arcade",
                "Suspend on Arcade",
                "Suspender en Arcade",
              )}
            </button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className={dialogBackdropClass()} />
            <Dialog.Content
              className={dialogPopupClass({ size: "md", tone: "danger" })}
            >
              <header className={dialogHeaderClass}>
                <div className="min-w-0">
                  <Dialog.Title className={dialogTitleClass}>
                    {tri(
                      lang,
                      "Suspender o jogo no Arcade?",
                      "Suspend the game on Arcade?",
                      "¿Suspender el juego en Arcade?",
                    )}
                  </Dialog.Title>
                  <Dialog.Description className={dialogDescriptionClass}>
                    {tri(
                      lang,
                      `Ninguém mais abre o jogo, e as partidas em andamento fecham em até um minuto. As ${Math.min(reports.length, ARCADE_ACTION_REPORTS)} denúncias abertas deste caso são resolvidas junto. Restaurar depois exige uma sessão com passkey.`,
                      `Nobody can open the game any more, and running plays close within a minute. This case's ${Math.min(reports.length, ARCADE_ACTION_REPORTS)} open reports are resolved with it. Restoring it later needs a passkey session.`,
                      `Nadie más puede abrir el juego, y las partidas en curso se cierran en menos de un minuto. Las ${Math.min(reports.length, ARCADE_ACTION_REPORTS)} denuncias abiertas de este caso se resuelven con él. Restablecerlo después requiere una sesión con passkey.`,
                    )}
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
              <label className={consoleLabelClass} htmlFor={reasonId}>
                {tri(
                  lang,
                  "Motivo, que o desenvolvedor lê",
                  "Reason, which the developer reads",
                  "Motivo, que lee el desarrollador",
                )}
                <textarea
                  id={reasonId}
                  className={consoleFieldClass}
                  value={reason}
                  maxLength={1000}
                  required
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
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
              {error && (
                <p
                  className="m-0 text-12 leading-normal text-danger"
                  role="alert"
                >
                  {error}
                </p>
              )}
              <footer className={dialogFooterClass}>
                <Dialog.Close className={dialogActionClass()} data-ui>
                  {uiText(lang).cancel}
                </Dialog.Close>
                <button
                  type="button"
                  className={dialogActionClass({ tone: "danger" })}
                  disabled={!reason.trim() || sending}
                  data-ui
                  onClick={() => void suspend()}
                >
                  {sending && (
                    <LoaderCircle className="spin" size={15} aria-hidden />
                  )}
                  {tri(lang, "Suspender", "Suspend", "Suspender")}
                </button>
              </footer>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {hold && (
        <ReleaseHoldAction
          lang={lang}
          appId={appId}
          state={hold}
          reports={reports}
          disabled={busy}
          onDone={() => {
            setReading((count) => count + 1);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
