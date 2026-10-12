"use client";

import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import {
  caseBelongsToQueue,
  caseOutcomes,
  caseRefusal,
  reportsToDecide,
  withCaseDecision,
  type DecisionTarget,
} from "@/features/moderation/cases";
import {
  MODERATION_BULK_LIMIT,
  reportStatusLabel,
} from "@/features/moderation/moderation";
import {
  heldDecisions,
  withDecision,
  type QueueDecision,
  type QueueState,
} from "@/features/moderation/queue-filters";
import type {
  BulkOutcome,
  CaseReport,
  ModerationCase,
  ModerationParty,
} from "@/features/moderation/types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { busyMessage, decideInChunks } from "./moderation-request";
import { refreshOpenReportCount } from "./open-reports";

type Move = QueueDecision["status"];

/** How long "Desfazer" stays offered after a case is closed. */
export const UNDO_MS = 8000;

export type Undo = {
  key: string;
  status: "RESOLVED" | "DISMISSED";
  /** The reports the decision closed, which the undo reopens. */
  reports: string[];
  n: number;
};

/**
 * Deciding cases: one at a time from the case, many at once from the list,
 * and undoing the last one for eight seconds.
 *
 * Every decision is drawn at once and asks for a fresh read. A decision is
 * held until a read that started after it committed is on screen
 * (`heldDecisions`), and let go in the render that draws that read, so a
 * read taken before it cannot bring its case back.
 *
 * Where a refusal is said is where the moderator is looking: a decision that
 * met somebody else's (or a case that is gone) at the foot of the window,
 * which outlives the refresh that takes the case away; anything else that
 * leaves the case where it was, on the case.
 */
export function useCaseDecisions({
  lang,
  state,
  cases,
  readAt,
  me,
  viewerId,
  onLeave,
}: {
  lang: UiLang;
  state: Pick<QueueState, "status" | "mine">;
  /** The read on screen. */
  cases: readonly ModerationCase[];
  /** When the read on screen started, by the server's clock. */
  readAt: string | null;
  me: NonNullable<ModerationParty>;
  viewerId: string;
  /**
   * A case this session decided is leaving the tab on screen (or, for a
   * refusal, may be): the view moves the selection and focus on.
   */
  onLeave: (key: string, keepIfStays: boolean) => void;
}) {
  const router = useRouter();
  const [decisions, setDecisions] = useState<Map<string, QueueDecision>>(
    () => new Map(),
  );
  // Every write asks for a fresh read. Each decision is held until a read
  // that started after it committed is on screen, and let go in the render
  // that draws that read. Held by the read's own time, not by the refresh's
  // transition: Next ends that before the refreshed page lands, and a
  // decided case came back as open in the gap.
  const [refreshing, startRefresh] = useTransition();
  const held = heldDecisions(decisions, readAt);
  if (held !== decisions) setDecisions(held);
  // The read on screen now. A decision's answer can arrive after a fresher
  // read has replaced the one it was clicked on, and where it lands is worked
  // out from that fresher read. In the commit itself, so no answer can land
  // between a read being drawn and this knowing about it.
  const currentRead = useRef(cases);
  const currentReadAt = useRef(readAt);
  useLayoutEffect(() => {
    currentRead.current = cases;
    currentReadAt.current = readAt;
  }, [cases, readAt]);

  const [pending, setPending] = useState<string | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [caseErrors, setCaseErrors] = useState<Map<string, string>>(
    () => new Map(),
  );
  const [undo, setUndo] = useState<Undo | null>(null);
  const [notice, setNotice] = useState<{ text: string; n: number } | null>(
    null,
  );

  const announce = useCallback((text: string) => {
    setNotice((current) => ({ text, n: (current?.n ?? 0) + 1 }));
  }, []);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  /** A fresh read after a write, which the held decisions wait for. */
  function refreshQueue() {
    startRefresh(() => router.refresh());
  }

  function caseError(key: string, message: string | null) {
    setCaseErrors((current) => {
      const map = new Map(current);
      if (message) map.set(key, message);
      else map.delete(key);
      return map;
    });
  }

  function goneMessage() {
    return tri(
      lang,
      "Este caso não existe mais. A fila foi atualizada.",
      "This case no longer exists. The queue was refreshed.",
      "Este caso ya no existe. La cola se actualizó.",
    );
  }

  /** A case about the reader, or about staff when the reader moderates. */
  function outOfReachMessage() {
    return tri(
      lang,
      "Este caso é sobre você ou sobre alguém da equipe, e não cabe a você decidir.",
      "This case is about you or about someone on the team, and is not yours to decide.",
      "Este caso es sobre ti o sobre alguien del equipo, y no te corresponde decidirlo.",
    );
  }

  /**
   * An undo the database refused as a conflict: a report moved on since it
   * was decided, or its reporter filed again about the same thing, and that
   * newer report is the open one (a person keeps one open report per item).
   */
  function undoConflictMessage() {
    return tri(
      lang,
      "Não foi possível desfazer: o caso mudou desde a decisão, ou quem denunciou abriu outra denúncia sobre o mesmo item. A fila foi atualizada.",
      "Could not undo: the case changed since the decision, or a reporter filed again about the same item. The queue was refreshed.",
      "No se pudo deshacer: el caso cambió desde la decisión, o quien denunció abrió otra denuncia sobre lo mismo. La cola se actualizó.",
    );
  }

  function conflictMessage(current: string | null) {
    return tri(
      lang,
      `Outra pessoa já decidiu este caso${current ? ` (agora: ${reportStatusLabel(current, lang)})` : ""}. A fila foi atualizada.`,
      `Someone else already decided this case${current ? ` (now: ${reportStatusLabel(current, lang)})` : ""}. The queue was refreshed.`,
      `Otra persona ya decidió este caso${current ? ` (ahora: ${reportStatusLabel(current, lang)})` : ""}. La cola se actualizó.`,
    );
  }

  function partialMessage(done: number, total: number) {
    return tri(
      lang,
      `${done} de ${total} denúncias do caso foram decididas; as outras tinham mudado. A fila foi atualizada.`,
      `${done} of the case's ${total} reports were decided; the others had changed. The queue was refreshed.`,
      `Se decidieron ${done} de ${total} denuncias del caso; las otras habían cambiado. La cola se actualizó.`,
    );
  }

  /** Why the parts after one stopped: the same words as a whole failure. */
  function stopReason(error: string | null) {
    return error === "network"
      ? tri(
          lang,
          "a conexão caiu",
          "the connection dropped",
          "la conexión se cortó",
        )
      : error === "busy"
        ? tri(
            lang,
            "outra ação mexia nos mesmos dados",
            "another action was changing the same data",
            "otra acción modificaba los mismos datos",
          )
        : tri(
            lang,
            "o resto foi recusado",
            "the rest was refused",
            "el resto fue rechazado",
          );
  }

  /**
   * A case decided in parts, stopped part way: the parts before stand, the
   * rest of its reports are still open, and trying again decides those.
   */
  function stoppedMessage(done: number, total: number, error: string | null) {
    return tri(
      lang,
      `${done} de ${total} denúncias do caso foram decididas antes que ${stopReason(error)}; as outras continuam abertas. Tente de novo para decidir o resto.`,
      `${done} of the case's ${total} reports were decided before ${stopReason(error)}; the others are still open. Try again to decide the rest.`,
      `Se decidieron ${done} de ${total} denuncias del caso antes de que ${stopReason(error)}; las otras siguen abiertas. Inténtalo de nuevo para decidir el resto.`,
    );
  }

  /**
   * A sanction or a removal resolves up to `MODERATION_CASE_ACTION_LIMIT` of
   * the case's reports with it; the rest are resolved right after, and when
   * that fails the case says how many are still open.
   */
  function restMessage(open: number) {
    return tri(
      lang,
      `A ação foi aplicada, mas ${open} ${open === 1 ? "denúncia deste caso continua aberta" : "denúncias deste caso continuam abertas"}. Resolva o caso para fechá-las.`,
      `The action was applied, but ${open} of this case's reports ${open === 1 ? "is" : "are"} still open. Resolve the case to close them.`,
      `La acción se aplicó, pero ${open} ${open === 1 ? "denuncia de este caso sigue abierta" : "denuncias de este caso siguen abiertas"}. Resuelve el caso para cerrarlas.`,
    );
  }

  function nothingToDecide(next: Move, item: ModerationCase) {
    if (next === "REVIEWING" && item.claimed_by_me)
      return tri(
        lang,
        "Este caso já está em análise com você.",
        "You are already reviewing this case.",
        "Ya estás revisando este caso.",
      );
    if (next === "OPEN")
      return tri(
        lang,
        "Nenhuma denúncia deste caso está com você para devolver. A fila foi atualizada.",
        "None of this case's reports is yours to release. The queue was refreshed.",
        "Ninguna denuncia de este caso está contigo para devolverla. La cola se actualizó.",
      );
    return tri(
      lang,
      "As denúncias deste caso já foram decididas. A fila foi atualizada.",
      "This case's reports were already decided. The queue was refreshed.",
      "Las denuncias de este caso ya se decidieron. La cola se actualizó.",
    );
  }

  function failedMessage(error: string | null) {
    return error === "network"
      ? tri(
          lang,
          "A conexão caiu antes da resposta. Tente de novo.",
          "The connection dropped before an answer. Try again.",
          "La conexión se cortó antes de la respuesta. Inténtalo de nuevo.",
        )
      : error === "busy"
        ? busyMessage(lang)
        : tri(
            lang,
            "Não foi possível atualizar o caso.",
            "Could not update the case.",
            "No se pudo actualizar el caso.",
          );
  }

  function settledLabel(status: Move) {
    switch (status) {
      case "RESOLVED":
        return tri(lang, "Caso resolvido.", "Case resolved.", "Caso resuelto.");
      case "DISMISSED":
        return tri(
          lang,
          "Caso descartado.",
          "Case dismissed.",
          "Caso descartado.",
        );
      case "REVIEWING":
        return tri(
          lang,
          "Caso em análise com você.",
          "You are now reviewing this case.",
          "Ahora revisas este caso.",
        );
      default:
        return tri(
          lang,
          "Caso devolvido à fila.",
          "Case released to the queue.",
          "Caso devuelto a la cola.",
        );
    }
  }

  /**
   * Records a decision over the server's read, and moves on if it leaves.
   * `at` is when it committed, by the server's clock, or null when the
   * server did not say; then the next read lets it go (`heldDecisions`).
   */
  function land(
    key: string,
    status: Move,
    note: string | null,
    at: string | null,
  ) {
    const read = currentRead.current;
    const server = read.find((item) => item.case_key === key);
    const leaves = server
      ? !caseBelongsToQueue(
          state,
          withCaseDecision(server, { status, note, at: null }, me),
        )
      : false;
    if (leaves) onLeave(key, false);
    setDecisions((map) =>
      withDecision(map, key, {
        status,
        note,
        at,
        readBefore: currentReadAt.current,
      }),
    );
  }

  /**
   * One move over a whole case: every open report of it, each against the
   * status it was seen in, sent in parts of at most a decision's worth (an
   * account reported by a crowd has more). `reports` is the case as it was
   * opened; without it the row's own statuses are used.
   */
  async function decideCase(
    item: ModerationCase,
    reports: readonly CaseReport[] | null,
    next: Move,
    note: string | null,
  ) {
    if (pending) return false;
    const targets = reportsToDecide(item, reports, next, viewerId);
    if (!targets.length) {
      // Nothing of this case is left to move: what was read of it is newer
      // than its row (every report already decided, or already the
      // reader's). Said on the case, and the row read again, rather than a
      // button that does nothing.
      caseError(item.case_key, nothingToDecide(next, item));
      refreshQueue();
      return false;
    }
    setPending(`case-${item.case_key}-${next}`);
    setDecisionError(null);
    caseError(item.case_key, null);
    const answer = await decideInChunks(
      targets,
      next,
      note,
      MODERATION_BULK_LIMIT,
    );
    setPending(null);
    if (!answer.ok && !answer.outcomes.length) {
      // Nothing was decided. Nothing refreshes this case away, so its own
      // alert says it, once: announcing it in the status region as well read
      // it out twice.
      const message =
        answer.error === "refused"
          ? outOfReachMessage()
          : failedMessage(answer.error);
      caseError(item.case_key, message);
      return false;
    }
    const outcomes = answer.outcomes as BulkOutcome[];
    const owners = new Map(targets.map((one) => [one.report, item.case_key]));
    const outcome = caseOutcomes(owners, outcomes).get(item.case_key);
    const done = outcome?.done ?? [];
    if (!answer.ok) {
      // A part after the first failed: the parts before it stand and the rest
      // of the case is still open, so the refresh keeps it, with this said on
      // it. Nothing is drawn as decided.
      caseError(
        item.case_key,
        stoppedMessage(done.length, targets.length, answer.error),
      );
      refreshOpenReportCount();
      refreshQueue();
      return false;
    }
    if (!done.length) {
      // Somebody got there first, or the case is gone. The refresh this asks
      // for takes the case away, or redraws it as decided without the footer
      // an alert there sat in, so a message on the case lasted one round trip
      // and a screen reader lost it. The alert at the foot of the window
      // outlives the refresh, in view wherever the case was. Focus stays on
      // the case if it is still there, or goes to the one that took its place.
      const why = caseRefusal(outcome);
      const refusal =
        why === "out_of_reach"
          ? outOfReachMessage()
          : why === "gone"
            ? goneMessage()
            : conflictMessage(outcome?.conflicts[0] ?? null);
      onLeave(item.case_key, true);
      setDecisionError(refusal);
      refreshQueue();
      return false;
    }
    if (done.length < targets.length)
      setDecisionError(partialMessage(done.length, targets.length));
    land(item.case_key, next, note, answer.at);
    announce(settledLabel(next));
    if (next === "RESOLVED" || next === "DISMISSED")
      setUndo({
        key: item.case_key,
        status: next,
        reports: done,
        n: Date.now(),
      });
    refreshOpenReportCount();
    refreshQueue();
    return true;
  }

  /** Reopens what was just closed, every report of it, for a mis-click at speed. */
  async function undoDecision() {
    if (!undo || pending) return;
    const { key, status, reports } = undo;
    setUndo(null);
    setDecisionError(null);
    setPending(`case-${key}-undo`);
    const answer = await decideInChunks(
      reports.map((report) => ({ report, expected: status })),
      "REVIEWING",
      null,
      MODERATION_BULK_LIMIT,
    );
    setPending(null);
    if (!answer.ok && !answer.outcomes.length) {
      if (answer.error === "busy") {
        // Nothing changed, so the undo is offered again, for its full time,
        // and the alert says to use it.
        setUndo({ key, status, reports, n: Date.now() });
        setDecisionError(
          tri(
            lang,
            "Não foi possível desfazer agora: outra ação estava mexendo nos mesmos dados. O caso continua decidido; tente de novo.",
            "Could not undo just now: another action was changing the same data. The case stays decided; try again.",
            "No se pudo deshacer ahora: otra acción estaba modificando los mismos datos. El caso sigue decidido; inténtalo de nuevo.",
          ),
        );
        return;
      }
      // The alert at the foot says it; the status region stays quiet.
      setDecisionError(
        tri(
          lang,
          "Não foi possível desfazer. O caso continua decidido.",
          "Could not undo. The case stays decided.",
          "No se pudo deshacer. El caso sigue decidido.",
        ),
      );
      refreshQueue();
      return;
    }
    const outcomes = answer.outcomes as BulkOutcome[];
    const reopened = outcomes.filter((outcome) => outcome.ok).length;
    if (!reopened) {
      setDecisionError(undoConflictMessage());
      refreshQueue();
      return;
    }
    if (!answer.ok)
      // Stopped part way: what reopened stays reopened, the rest decided.
      setDecisionError(
        tri(
          lang,
          `Só ${reopened} de ${reports.length} denúncias voltaram para análise antes que ${stopReason(answer.error)}; as outras continuam decididas. A fila foi atualizada.`,
          `Only ${reopened} of ${reports.length} reports went back under review before ${stopReason(answer.error)}; the others stay decided. The queue was refreshed.`,
          `Solo ${reopened} de ${reports.length} denuncias volvieron a revisión antes de que ${stopReason(answer.error)}; las otras siguen decididas. La cola se actualizó.`,
        ),
      );
    else if (reopened < outcomes.length)
      setDecisionError(undoConflictMessage());
    land(key, "REVIEWING", null, answer.at);
    announce(
      tri(
        lang,
        "Decisão desfeita. O caso voltou para análise com você.",
        "Decision undone. The case is back under your review.",
        "Decisión deshecha. El caso volvió a revisión contigo.",
      ),
    );
    refreshOpenReportCount();
    refreshQueue();
  }

  /**
   * One move and one note for every case picked. Each case brings all of its
   * open reports, sent in parts of at most a decision's worth; a case
   * somebody else moved is skipped and named on itself, and the rest still
   * land. A part that fails stops the ones after it: what was decided stands,
   * and what was not stays selected.
   */
  async function decideSelected(
    picked: readonly ModerationCase[],
    next: Exclude<Move, "OPEN">,
    note: string | null,
  ) {
    if (pending || !picked.length) return false;
    const owners = new Map<string, string>();
    const wanted = new Map<string, number>();
    const targets: DecisionTarget[] = [];
    for (const item of picked) {
      // Taking what is already the reader's would only write it again.
      if (next === "REVIEWING" && item.claimed_by_me) continue;
      for (const one of reportsToDecide(item, null, next, viewerId)) {
        owners.set(one.report, item.case_key);
        wanted.set(item.case_key, (wanted.get(item.case_key) ?? 0) + 1);
        targets.push(one);
      }
    }
    if (!targets.length) return true;
    setPending(`bulk-${next}`);
    setDecisionError(null);
    const answer = await decideInChunks(
      targets,
      next,
      note,
      MODERATION_BULK_LIMIT,
    );
    setPending(null);
    if (!answer.ok && !answer.outcomes.length) {
      // The first part, rolled back whole: nothing was decided. A busy answer
      // met another write and can be tried again as it is: the selection
      // stays.
      setDecisionError(
        answer.error === "busy"
          ? tri(
              lang,
              "Nada foi decidido: outra ação estava mexendo nos mesmos dados. Os casos continuam selecionados para tentar de novo.",
              "Nothing was decided: another action was changing the same data. The cases are still selected to try again.",
              "No se decidió nada: otra acción estaba modificando los mismos datos. Los casos siguen seleccionados para intentarlo de nuevo.",
            )
          : answer.error === "refused"
            ? outOfReachMessage()
            : tri(
                lang,
                "Não foi possível decidir os casos selecionados. Nada foi alterado.",
                "Could not decide the selected cases. Nothing was changed.",
                "No se pudieron decidir los casos seleccionados. No se cambió nada.",
              ),
      );
      return false;
    }
    const outcomes = caseOutcomes(owners, answer.outcomes as BulkOutcome[]);
    let done = 0;
    let skipped = 0;
    let gone = 0;
    let refused = 0;
    for (const [key, outcome] of outcomes) {
      // A case a failed part cut through is still open: said on it, and not
      // drawn as decided. One no part reached is left as it was, selected.
      const all = wanted.get(key) ?? outcome.total;
      if (outcome.total < all) {
        if (outcome.total)
          caseError(
            key,
            stoppedMessage(outcome.done.length, all, answer.error),
          );
        continue;
      }
      if (outcome.done.length) {
        done += 1;
        land(key, next, note, answer.at);
        if (outcome.done.length < outcome.total)
          caseError(key, partialMessage(outcome.done.length, outcome.total));
      } else if (outcome.refused) {
        refused += 1;
        caseError(key, outOfReachMessage());
      } else if (outcome.gone && !outcome.conflicts.length) gone += 1;
      else {
        skipped += 1;
        caseError(key, conflictMessage(outcome.conflicts[0] ?? null));
      }
    }
    const verb =
      next === "RESOLVED"
        ? tri(
            lang,
            done === 1 ? "resolvido" : "resolvidos",
            "resolved",
            done === 1 ? "resuelto" : "resueltos",
          )
        : next === "DISMISSED"
          ? tri(
              lang,
              done === 1 ? "descartado" : "descartados",
              "dismissed",
              done === 1 ? "descartado" : "descartados",
            )
          : tri(
              lang,
              done === 1 ? "assumido" : "assumidos",
              "taken",
              done === 1 ? "asumido" : "asumidos",
            );
    announce(
      tri(
        lang,
        `${done} ${done === 1 ? "caso" : "casos"} ${verb}${skipped ? `; ${skipped} já ${skipped === 1 ? "decidido" : "decididos"} por outra pessoa` : ""}${gone ? `; ${gone} não ${gone === 1 ? "existe" : "existem"} mais` : ""}${refused ? `; ${refused} sobre você ou a equipe` : ""}.`,
        `${done} ${done === 1 ? "case" : "cases"} ${verb}${skipped ? `; ${skipped} already decided by someone else` : ""}${gone ? `; ${gone} no longer exist${gone === 1 ? "s" : ""}` : ""}${refused ? `; ${refused} about you or the team` : ""}.`,
        `${done} ${done === 1 ? "caso" : "casos"} ${verb}${skipped ? `; ${skipped} ya ${skipped === 1 ? "decidido" : "decididos"} por otra persona` : ""}${gone ? `; ${gone} ya no ${gone === 1 ? "existe" : "existen"}` : ""}${refused ? `; ${refused} sobre ti o el equipo` : ""}.`,
      ),
    );
    if (!answer.ok)
      setDecisionError(
        tri(
          lang,
          `Nem todos os casos selecionados foram decididos: ${stopReason(answer.error)}. Os que faltaram continuam abertos e selecionados para tentar de novo.`,
          `Not every selected case was decided: ${stopReason(answer.error)}. The rest are still open and selected to try again.`,
          `No se decidieron todos los casos seleccionados: ${stopReason(answer.error)}. Los que faltaron siguen abiertos y seleccionados para intentarlo de nuevo.`,
        ),
      );
    refreshOpenReportCount();
    refreshQueue();
    return answer.ok;
  }

  /**
   * The rest of a case after a sanction or a removal resolved what one call
   * may name: resolved too, with the action's reason as their note. A report
   * somebody else closed meanwhile is closed all the same; anything left
   * open is said on the case, which then stays open.
   */
  async function resolveRest(
    key: string,
    rest: readonly string[],
    note: string | null,
  ) {
    if (!rest.length) return { closed: true, at: null };
    setPending(`case-${key}-RESOLVED`);
    const answer = await decideInChunks(
      rest.map((report) => ({ report, expected: null })),
      "RESOLVED",
      note,
      MODERATION_BULK_LIMIT,
    );
    setPending(null);
    const closed = (answer.outcomes as BulkOutcome[]).filter(
      (outcome) =>
        outcome.ok ||
        outcome.gone ||
        outcome.current === "RESOLVED" ||
        outcome.current === "DISMISSED",
    ).length;
    if (answer.ok && closed === rest.length)
      return { closed: true, at: answer.at };
    caseError(key, restMessage(rest.length - closed));
    return { closed: false, at: answer.at };
  }

  return {
    decisions,
    pending,
    setPending,
    decisionError,
    setDecisionError,
    caseErrors,
    caseError,
    undo,
    setUndo,
    undoDecision,
    notice,
    announce,
    settledLabel,
    land,
    decideCase,
    decideSelected,
    resolveRest,
    refreshQueue,
    refreshing,
  };
}
