"use client";

import { RotateCcw, Undo2 } from "lucide-react";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadePublishedItem,
  ArcadeReportHold,
} from "@/features/arcade/contracts";
import { consoleButtonClass } from "@/features/moderation/components/console-classes";
import { reportReasonLabel } from "@/features/moderation/report-reasons";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { hiddenReasonLabel, reportHoldLabel } from "./arcade-labels";
import {
  ARCADE_ACTION_REPORTS,
  arcadeAct,
  readArcadeOpenReports,
  type ArcadeAnswer,
} from "./arcade-request";
import { StaffActionDialog } from "./staff-action-dialog";

/**
 * A report hold in the console (0132), the same in Publicados and in a
 * game's case: the pill, the sentence that says who reported it and why,
 * and the one action that ends it. A hold `applied` hid the game until
 * staff put it back ("Devolver ao ar"); a hold `due` hides it within
 * minutes unless staff cancel it first, which the developer never learns.
 */

export type ReportHoldState = "applied" | "due";

/** The hold a game is under, from its state and the reader's `report_hold`. */
export function reportHoldState(
  item: Pick<ArcadePublishedItem, "status" | "hidden_reason" | "report_hold">,
): ReportHoldState | null {
  if (item.status === "hidden" && item.hidden_reason === "reports")
    return "applied";
  return item.report_hold?.state === "due" ? "due" : null;
}

export function ReportHoldPill({
  state,
  lang,
}: {
  state: ReportHoldState;
  lang: UiLang;
}) {
  return (
    <span
      className={statusPillClass({ tone: "warning" })}
      data-report-hold={state}
    >
      {reportHoldLabel(state, lang)}
    </span>
  );
}

const people = (count: number, lang: UiLang) =>
  count === 1
    ? tri(lang, "1 pessoa", "1 person", "1 persona")
    : tri(lang, `${count} pessoas`, `${count} people`, `${count} personas`);

const hours = (count: number, lang: UiLang) =>
  count === 1
    ? tri(lang, "1 hora", "1 hour", "1 hora")
    : tri(lang, `${count} horas`, `${count} hours`, `${count} horas`);

/**
 * Who reported the game and why, as a hold recorded it: how many people in
 * how many hours, and the reason most of them gave, in the reader's words
 * for that reason. Null when the hold says nothing of its reports (they
 * were dismissed meanwhile), so the plain sentence stands.
 */
function reportsClause(hold: ArcadeReportHold | null, lang: UiLang) {
  if (!hold || hold.reporters < 1 || !hold.window_hours) return null;
  const who = people(hold.reporters, lang);
  const when = hours(hold.window_hours, lang);
  const reason = hold.top_reason
    ? reportReasonLabel(hold.top_reason, lang).toLocaleLowerCase(lang)
    : null;
  const why = !reason
    ? ""
    : hold.reporters > 1
      ? tri(
          lang,
          `, a maioria por ${reason}`,
          `, most of them for ${reason}`,
          `, la mayoría por ${reason}`,
        )
      : tri(lang, `, por ${reason}`, `, for ${reason}`, `, por ${reason}`);
  return { who, when, why };
}

/** The sentence under the pill: why the game is hidden, or about to be. */
export function reportHoldText(
  state: ReportHoldState,
  hold: ArcadeReportHold | null,
  lang: UiLang,
) {
  const clause = reportsClause(hold, lang);
  if (state === "applied")
    return clause
      ? tri(
          lang,
          `Escondido automaticamente por denúncias de ${clause.who} em ${clause.when}${clause.why}. Volta ao ar só por decisão da moderação.`,
          `Hidden automatically by reports from ${clause.who} in ${clause.when}${clause.why}. It returns only by a moderation decision.`,
          `Ocultado automáticamente por denuncias de ${clause.who} en ${clause.when}${clause.why}. Vuelve solo por decisión de la moderación.`,
        )
      : (hiddenReasonLabel("reports", lang) ?? "");
  return clause
    ? tri(
        lang,
        `As denúncias de ${clause.who} em ${clause.when}${clause.why} vão esconder o jogo em poucos minutos, a menos que a moderação cancele antes. O desenvolvedor não é avisado.`,
        `Reports from ${clause.who} in ${clause.when}${clause.why} will hide the game within minutes, unless moderation cancels it first. The developer is not told.`,
        `Las denuncias de ${clause.who} en ${clause.when}${clause.why} ocultarán el juego en pocos minutos, salvo que la moderación lo cancele antes. No se avisa al desarrollador.`,
      )
    : tri(
        lang,
        "Uma ocultação por denúncias vai esconder o jogo em poucos minutos, a menos que a moderação cancele antes. O desenvolvedor não é avisado.",
        "A report hold will hide the game within minutes, unless moderation cancels it first. The developer is not told.",
        "Una ocultación por denuncias ocultará el juego en pocos minutos, salvo que la moderación la cancele antes. No se avisa al desarrollador.",
      );
}

/**
 * The box beside ending a hold: dismissing every open report of the game,
 * not only those the hold counted, which is what `release_hold` is sent
 * (the case's `reports`, or else those its case lists, read when the action
 * is sent). A dismissal weighs against its reporter in the next hold
 * (0132), so it starts ticked only in the case, where those reports are on
 * screen; Publicados (`reports` null) shows none of them. A case whose
 * reports the reader may not decide (about staff, for a moderator) passes
 * none: the hold can still end, its reports stay, and there is no box.
 */
export function releaseHoldOption(
  reports: readonly string[] | null,
  lang: UiLang,
): { label: string; defaultChecked: boolean } | undefined {
  if (reports !== null && reports.length === 0) return undefined;
  return {
    label: tri(
      lang,
      "Descartar todas as denúncias abertas do jogo",
      "Dismiss all of the game's open reports",
      "Descartar todas las denuncias abiertas del juego",
    ),
    defaultChecked: reports !== null,
  };
}

/**
 * "Devolver ao ar" for a game a hold hid, "Cancelar ocultação" for one
 * due: `release_hold`, on a passkey session, dismissing the game's open
 * reports with it when its box is ticked (`releaseHoldOption`).
 */
export function ReleaseHoldAction({
  lang,
  appId,
  state,
  reports,
  disabled = false,
  onDone,
}: {
  lang: UiLang;
  appId: string;
  state: ReportHoldState;
  /** The open reports to dismiss, when the caller has them; null reads them. */
  reports: readonly string[] | null;
  disabled?: boolean;
  onDone: () => void;
}) {
  const applied = state === "applied";
  const label = applied
    ? tri(lang, "Devolver ao ar", "Relist", "Volver a publicar")
    : tri(lang, "Cancelar ocultação", "Cancel the hide", "Cancelar ocultación");
  const immunity = tri(
    lang,
    "Por 7 dias, o volume de denúncias não o esconde de novo; uma denúncia de segurança infantil ainda pode. Exige uma sessão com passkey.",
    "For 7 days the volume of reports does not hide it again; a child safety report still can. Needs a passkey session.",
    "Durante 7 días, el volumen de denuncias no lo oculta de nuevo; una denuncia de seguridad infantil todavía puede. Requiere una sesión con passkey.",
  );

  async function release({
    reason,
    note,
    option,
  }: {
    reason: string | null;
    note: string | null;
    option: boolean;
  }): Promise<ArcadeAnswer<unknown>> {
    let reportIds: string[] = [];
    if (option) {
      if (reports) reportIds = reports.slice(0, ARCADE_ACTION_REPORTS);
      else {
        const open = await readArcadeOpenReports(appId);
        if (!open.ok) return open;
        reportIds = open.data;
      }
    }
    const answer = await arcadeAct({
      do: "arcade_app",
      app_id: appId,
      action: "release_hold",
      reason,
      note,
      report_ids: reportIds,
    });
    if (answer.ok) onDone();
    return answer;
  }

  return (
    <StaffActionDialog
      lang={lang}
      trigger={
        <button
          type="button"
          className={consoleButtonClass({
            size: "sm",
            tone: applied ? "primary" : "neutral",
          })}
          disabled={disabled}
          data-ui
          data-release-hold={state}
        >
          {applied ? (
            <RotateCcw size={13} aria-hidden />
          ) : (
            <Undo2 size={13} aria-hidden />
          )}
          {label}
        </button>
      }
      title={
        applied
          ? tri(
              lang,
              "Devolver o jogo ao ar?",
              "Relist the game?",
              "¿Volver a publicar el juego?",
            )
          : tri(
              lang,
              "Cancelar a ocultação?",
              "Cancel the hide?",
              "¿Cancelar la ocultación?",
            )
      }
      description={
        applied
          ? tri(
              lang,
              `O jogo volta a abrir para os jogadores e é verificado de novo no próximo minuto. ${immunity}`,
              `Players can open the game again, and it is checked again within the minute. ${immunity}`,
              `Los jugadores pueden volver a abrir el juego, y se verifica de nuevo en el próximo minuto. ${immunity}`,
            )
          : tri(
              lang,
              `O jogo continua no ar, e o desenvolvedor não fica sabendo. ${immunity}`,
              `The game stays live, and the developer never learns of it. ${immunity}`,
              `El juego sigue publicado, y el desarrollador no se entera. ${immunity}`,
            )
      }
      confirm={label}
      reasonLabel={
        applied
          ? tri(
              lang,
              "Motivo, que o desenvolvedor lê",
              "Reason, which the developer reads",
              "Motivo, que lee el desarrollador",
            )
          : uiText(lang).reason
      }
      withNote
      option={releaseHoldOption(reports, lang)}
      onConfirm={release}
    />
  );
}
