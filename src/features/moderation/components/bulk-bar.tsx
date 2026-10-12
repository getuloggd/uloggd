"use client";

import { Check, Clock3, LoaderCircle, NotebookPen, X } from "lucide-react";
import { useState } from "react";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  consoleButtonClass,
  consoleFieldClass,
  consoleIconButtonClass,
} from "./console-classes";

export type BulkMove = "REVIEWING" | "RESOLVED" | "DISMISSED";

/**
 * One decision for every case picked, with one note: the spam wave decided
 * once. Each case brings all of its open reports, so the bar counts both;
 * they go in parts of a hundred, the most one call carries.
 *
 * Drawn in two places by width: at the head of the list beside the case on
 * a desktop, where it covers nothing, and at the foot of the window below
 * that, where the thumb is. It used to float over the cards on every width,
 * 150px of it on a phone.
 */
export function BulkBar({
  lang,
  variant,
  cases,
  reports,
  note,
  onNote,
  pending,
  busy,
  onDecide,
  onCancel,
}: {
  lang: UiLang;
  variant: "inline" | "floating";
  cases: number;
  reports: number;
  note: string;
  onNote: (note: string) => void;
  /** The move on its way, if any. */
  pending: BulkMove | null;
  busy: boolean;
  onDecide: (move: BulkMove) => void;
  onCancel: () => void;
}) {
  const [noteOpen, setNoteOpen] = useState(false);
  const disabled = busy;
  const floating = variant === "floating";
  const spin = (move: BulkMove, Icon: typeof Check) =>
    pending === move ? (
      <LoaderCircle className="spin" size={13} aria-hidden />
    ) : (
      <Icon size={13} aria-hidden />
    );
  const summary = tri(
    lang,
    `${cases} ${cases === 1 ? "caso" : "casos"} · ${reports} ${reports === 1 ? "denúncia" : "denúncias"}`,
    `${cases} ${cases === 1 ? "case" : "cases"} · ${reports} ${reports === 1 ? "report" : "reports"}`,
    `${cases} ${cases === 1 ? "caso" : "casos"} · ${reports} ${reports === 1 ? "denuncia" : "denuncias"}`,
  );

  return (
    <div
      className={cn(
        "grid min-w-0 gap-2",
        floating
          ? "pointer-events-auto w-full max-w-[560px] rounded-12 border border-control bg-overlay p-2.5 shadow-[0_10px_30px_var(--overlay-shadow)]"
          : "border-b border-line bg-raised px-3 py-2.5",
      )}
      role="region"
      aria-label={tri(
        lang,
        "Decisão em lote",
        "Bulk decision",
        "Decisión en lote",
      )}
      data-bulk-bar={variant}
    >
      <div className="flex min-w-0 items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-12 font-semibold text-fg tabular-nums">
          {summary}
        </span>
        <Tooltip
          label={tri(lang, "Nota interna", "Internal note", "Nota interna")}
        >
          <button
            type="button"
            className={consoleIconButtonClass(
              noteOpen || note ? "text-fg" : undefined,
            )}
            aria-label={tri(
              lang,
              "Nota interna",
              "Internal note",
              "Nota interna",
            )}
            aria-expanded={noteOpen}
            data-ui
            onClick={() => setNoteOpen((value) => !value)}
          >
            <NotebookPen size={15} aria-hidden />
          </button>
        </Tooltip>
        <Tooltip
          label={tri(
            lang,
            "Desmarcar todos",
            "Clear the selection",
            "Desmarcar todos",
          )}
        >
          <button
            type="button"
            className={consoleIconButtonClass()}
            aria-label={tri(
              lang,
              "Desmarcar todos",
              "Clear the selection",
              "Desmarcar todos",
            )}
            disabled={busy}
            data-ui
            onClick={onCancel}
          >
            <X size={15} aria-hidden />
          </button>
        </Tooltip>
      </div>
      {noteOpen && (
        <input
          type="text"
          value={note}
          maxLength={1000}
          onChange={(event) => onNote(event.target.value)}
          aria-label={tri(
            lang,
            "Nota interna para todos",
            "Internal note for all of them",
            "Nota interna para todos",
          )}
          placeholder={tri(
            lang,
            "Nota interna para todos (opcional)",
            "Internal note for all (optional)",
            "Nota interna para todos (opcional)",
          )}
          className={cn(
            consoleFieldClass,
            "min-h-9 py-0 text-12 pointer-coarse:min-h-10",
          )}
        />
      )}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          className={consoleButtonClass({ size: floating ? "md" : "sm" })}
          disabled={disabled}
          data-ui
          onClick={() => onDecide("REVIEWING")}
        >
          {spin("REVIEWING", Clock3)}
          {tri(lang, "Assumir", "Take", "Asumir")}
        </button>
        <button
          type="button"
          className={consoleButtonClass({ size: floating ? "md" : "sm" })}
          disabled={disabled}
          data-ui
          onClick={() => onDecide("DISMISSED")}
        >
          {spin("DISMISSED", X)}
          {tri(lang, "Descartar", "Dismiss", "Descartar")}
        </button>
        <button
          type="button"
          className={consoleButtonClass({
            tone: "solid",
            size: floating ? "md" : "sm",
          })}
          disabled={disabled}
          data-ui
          onClick={() => onDecide("RESOLVED")}
        >
          {spin("RESOLVED", Check)}
          {tri(lang, "Resolver", "Resolve", "Resolver")}
        </button>
      </div>
    </div>
  );
}
