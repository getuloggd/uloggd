"use client";

import { RotateCcw, ShieldAlert, Undo2 } from "lucide-react";
import { menuPanelClass } from "@/components/ui/dropdown-menu";
import * as Popover from "@/components/ui/popover";
import { statusPillClass } from "@/components/ui/status-pill";
import type {
  ArcadePublishedItem,
  ArcadeReportHold,
  ArcadeReportHoldCapStanding,
  ArcadeReportHoldCaps,
  ArcadeReportHoldKind,
  ArcadeReportHoldMode,
} from "@/features/arcade/contracts";
import { consoleButtonClass } from "@/features/moderation/components/console-classes";
import { ModerationTime } from "@/features/moderation/components/moderation-time";
import { reportReasonLabel } from "@/features/moderation/report-reasons";
import { useNow } from "@/shared/hooks/use-now";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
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
 * Publicados and Acesso also say when a daily cap stopped the holds
 * (`ReportHoldCapsPill`, `ReportHoldCapsNotice`).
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

/**
 * The kinds of hold each mode lets hide a game, child safety first, as the
 * database weighs them. A kind the mode leaves off hides nothing, so its cap
 * is not worth a word even when the day filled it before the mode changed.
 */
const KINDS_IN_FORCE: Record<
  ArcadeReportHoldMode,
  readonly ArcadeReportHoldKind[]
> = {
  off: [],
  child_safety: ["child_safety"],
  all: ["child_safety", "volume"],
};

export type ReportHoldCapLine = {
  kind: ArcadeReportHoldKind;
  standing: ArcadeReportHoldCapStanding;
  /** The cap stops holds at `now`. */
  full: boolean;
};

/**
 * The caps worth a word at `now`: each kind in force that is full, or that
 * left a reported game up in the last 24 hours. Fullness is read again
 * against `now`, because `room_at` passes while the page stays open and the
 * read is not repeated; a cap of 0 has no `room_at` and stays full until the
 * setting changes.
 */
export function reportHoldCapLines(
  caps: ArcadeReportHoldCaps | null | undefined,
  now: number,
): ReportHoldCapLine[] {
  if (!caps) return [];
  const lines: ReportHoldCapLine[] = [];
  for (const kind of KINDS_IN_FORCE[caps.mode] ?? []) {
    const standing = caps[kind];
    if (!standing) continue;
    const full =
      standing.full &&
      !(standing.room_at !== null && Date.parse(standing.room_at) <= now);
    if (full || standing.stopped > 0) lines.push({ kind, standing, full });
  }
  return lines;
}

function capKindTitle(kind: ArcadeReportHoldKind, lang: UiLang) {
  return kind === "child_safety"
    ? tri(
        lang,
        "Ocultação por segurança infantil",
        "Child safety holds",
        "Ocultación por seguridad infantil",
      )
    : tri(
        lang,
        "Ocultação por volume",
        "Volume holds",
        "Ocultación por volumen",
      );
}

/** What hides a game, as the sentences put it after "esconde um jogo". */
function capKindReason(kind: ArcadeReportHoldKind, lang: UiLang) {
  return kind === "child_safety"
    ? tri(
        lang,
        "por segurança infantil",
        "for child safety",
        "por seguridad infantil",
      )
    : tri(lang, "por volume", "by volume", "por volumen");
}

function capPillText(line: ReportHoldCapLine, lang: UiLang) {
  if (line.full && line.standing.cap === 0)
    return tri(lang, "Limite em 0", "Cap at 0", "Límite en 0");
  return line.full
    ? tri(lang, "Limite cheio", "Cap full", "Límite lleno")
    : tri(lang, "Com vaga", "Has room", "Con cupo");
}

/**
 * How one kind stands, in plain words: whether its cap stops holds now and
 * when it has room again, then the reported games it left up in the last 24
 * hours and when it last did. `stopped_at` is the newest of those, not the
 * first, so the sentence says "o último". Each moment is the console's own
 * (`ModerationTime`): relative, and exact on hover.
 */
function CapSentences({
  line,
  lang,
}: {
  line: ReportHoldCapLine;
  lang: UiLang;
}) {
  const { kind, standing, full } = line;
  const reason = capKindReason(kind, lang);
  const stopped = standing.stopped;
  return (
    <>
      {full && standing.cap === 0 ? (
        tri(
          lang,
          `Com o limite em 0, nenhuma denúncia esconde um jogo ${reason}. Só mudar o limite abre vaga.`,
          `With the cap at 0, no report hides a game ${reason}. Only changing the cap makes room.`,
          `Con el límite en 0, ninguna denuncia oculta un juego ${reason}. Solo cambiar el límite abre cupo.`,
        )
      ) : full ? (
        <>
          {tri(
            lang,
            `O limite de ${standing.cap} em 24 horas está cheio, e nenhuma denúncia esconde um jogo ${reason} agora.`,
            `The cap of ${standing.cap} in 24 hours is full, and no report hides a game ${reason} now.`,
            `El límite de ${standing.cap} en 24 horas está lleno, y ninguna denuncia oculta un juego ${reason} ahora.`,
          )}
          {standing.room_at && (
            <>
              {" "}
              {tri(
                lang,
                "Volta a ter vaga ",
                "There is room again ",
                "Vuelve a haber cupo ",
              )}
              <ModerationTime value={standing.room_at} lang={lang} />.
            </>
          )}
        </>
      ) : (
        tri(
          lang,
          "O limite tem vaga de novo.",
          "The cap has room again.",
          "El límite vuelve a tener cupo.",
        )
      )}
      {stopped > 0 && (
        <>
          {" "}
          {stopped === 1
            ? tri(
                lang,
                "Nas últimas 24 horas, o limite deixou 1 jogo denunciado no ar",
                "In the last 24 hours, the cap left 1 reported game up",
                "En las últimas 24 horas, el límite dejó 1 juego denunciado publicado",
              )
            : tri(
                lang,
                `Nas últimas 24 horas, o limite deixou ${stopped} jogos denunciados no ar`,
                `In the last 24 hours, the cap left ${stopped} reported games up`,
                `En las últimas 24 horas, el límite dejó ${stopped} juegos denunciados publicados`,
              )}
          {standing.stopped_at ? (
            <>
              {stopped === 1
                ? " "
                : tri(lang, ", o último ", ", the latest ", ", el último ")}
              <ModerationTime value={standing.stopped_at} lang={lang} />.
            </>
          ) : (
            "."
          )}{" "}
          {stopped === 1
            ? tri(
                lang,
                "O histórico do jogo registra isso.",
                "The game's timeline records it.",
                "El historial del juego lo registra.",
              )
            : tri(
                lang,
                "O histórico de cada jogo registra isso.",
                "Each game's timeline records it.",
                "El historial de cada juego lo registra.",
              )}
        </>
      )}
    </>
  );
}

/** Whether a kind's cap stops holds now, by a full day or a cap of 0. */
const capState = (line: ReportHoldCapLine) =>
  line.full ? (line.standing.cap === 0 ? "zero" : "full") : "room";

/** Each kind worth a word: its name, its pill and its sentences. */
function CapLines({
  lines,
  lang,
}: {
  lines: ReportHoldCapLine[];
  lang: UiLang;
}) {
  return (
    <div className="grid min-w-0 flex-1 gap-2.5">
      {lines.map((line) => (
        <div
          key={line.kind}
          className="grid min-w-0 gap-1"
          data-report-hold-cap={line.kind}
          data-cap-state={capState(line)}
        >
          <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <span className="min-w-0 font-semibold text-fg">
              {capKindTitle(line.kind, lang)}
            </span>
            <span
              className={statusPillClass({
                tone: line.full ? "warning" : "neutral",
              })}
            >
              {capPillText(line, lang)}
            </span>
          </p>
          <p className="m-0 text-dim">
            <CapSentences line={line} lang={lang} />
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * The report holds against their daily caps (0132, `report_holds`), in
 * Acesso: said only while the mode is on and a kind in force is full or
 * left a reported game up in the last 24 hours, since a cap is cheap to
 * fill on purpose and staff must learn that auto-hide has stopped without
 * opening a game. Nothing otherwise. A box in the report holds card, beside
 * the caps that set it; Publicados says the same in its toolbar
 * (`ReportHoldCapsPill`).
 */
export function ReportHoldCapsNotice({
  caps,
  lang,
}: {
  caps: ArcadeReportHoldCaps | null | undefined;
  lang: UiLang;
}) {
  const now = useNow();
  const lines = reportHoldCapLines(caps, now);
  if (lines.length === 0) return null;
  return (
    <div
      className="flex min-w-0 items-start gap-2 rounded-8 border border-warning/30 bg-warning/6 px-3.5 py-3 text-12 leading-relaxed"
      role="status"
      data-report-hold-caps="box"
    >
      <ShieldAlert
        size={15}
        className="mt-0.5 flex-none text-warning"
        aria-hidden
      />
      <CapLines lines={lines} lang={lang} />
    </div>
  );
}

/**
 * What Publicados' toolbar says of the caps, by the gravest kind: a full
 * cap before one at 0 (which stops holds too, by a setting), and either
 * before a cap with room again that left a game up.
 */
export function reportHoldCapsSummary(
  lines: readonly ReportHoldCapLine[],
  lang: UiLang,
) {
  const line =
    lines.find((one) => capState(one) === "full") ??
    lines.find((one) => capState(one) === "zero") ??
    lines[0];
  return {
    state: capState(line),
    name: tri(lang, "Ocultação", "Report holds", "Ocultación"),
    value: capPillText(line, lang),
  };
}

/**
 * The caps in Publicados: a compact control at the end of the toolbar's
 * row, the details (each kind, when it has room again, what it left up) in
 * a popover. Rendered with the first rows, under the same rule as Acesso's
 * box; the row was drawn before and keeps its height, so the list and the
 * pane stay where they are. A strip under the toolbar used to push both
 * down by its own height whenever a cap was full.
 */
export function ReportHoldCapsPill({
  caps,
  lang,
  className,
}: {
  caps: ArcadeReportHoldCaps | null | undefined;
  lang: UiLang;
  className?: string;
}) {
  const now = useNow();
  const lines = reportHoldCapLines(caps, now);
  if (lines.length === 0) return null;
  const summary = reportHoldCapsSummary(lines, lang);
  const stops = summary.state !== "room";
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button
          type="button"
          className={consoleButtonClass({
            size: "sm",
            className: cn(
              "flex-initial",
              stops &&
                "border-warning/40 bg-warning/10 text-fg hover:not-disabled:border-warning hover:not-disabled:bg-warning/18 hover:not-disabled:text-fg data-popup-open:border-warning",
              className,
            ),
          })}
          data-ui
          data-report-hold-caps="pill"
          data-cap-state={summary.state}
        >
          <ShieldAlert
            size={13}
            className={cn("flex-none", stops ? "text-warning" : "text-muted")}
            aria-hidden
          />
          <span className="flex-none text-muted">{summary.name}</span>{" "}
          <span className="min-w-0 truncate">{summary.value}</span>
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          className={menuPanelClass(
            "grid w-[min(360px,calc(100vw-24px))] gap-3 p-3.5 text-12 leading-relaxed",
          )}
          data-report-hold-caps="popover"
        >
          <Popover.Title className="m-0 flex items-center gap-2 text-13 font-[640] text-fg">
            <ShieldAlert
              size={15}
              className="flex-none text-warning"
              aria-hidden
            />
            {tri(
              lang,
              "Ocultação por denúncias",
              "Report holds",
              "Ocultación por denuncias",
            )}
          </Popover.Title>
          <CapLines lines={lines} lang={lang} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
