"use client";

import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  deletedAccountLabel,
  moderationActionLabel,
} from "@/features/moderation/moderation";
import { suspensionCount } from "@/features/moderation/accounts";
import { moderationReasonText } from "@/features/moderation/infractions";
import type {
  ModerationAccountRecord,
  ModerationHistoryEntry,
} from "@/features/moderation/types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { consoleEyebrowClass, consoleLinkClass } from "./console-classes";
import { ModerationTime } from "./moderation-time";

function count(
  lang: UiLang,
  value: number,
  pt: [string, string],
  en: [string, string],
  es: [string, string],
) {
  const n = value.toLocaleString(lang);
  const pick = (pair: [string, string]) => (value === 1 ? pair[0] : pair[1]);
  return tri(lang, `${n} ${pick(pt)}`, `${n} ${pick(en)}`, `${n} ${pick(es)}`);
}

function ageParts(days: number): [number, "day" | "month" | "year"] {
  return days < 60
    ? [days, "day"]
    : days < 730
      ? [Math.floor(days / 30.44), "month"]
      : [Math.floor(days / 365.25), "year"];
}

/** "2 anos", "5 dias", "criada hoje": how old an account is, for a fact list. */
export function accountAgeShort(days: number, lang: UiLang) {
  if (days < 1) return tri(lang, "criada hoje", "created today", "creada hoy");
  const [value, unit] = ageParts(days);
  const n = value.toLocaleString(lang);
  const one = value === 1;
  if (unit === "day")
    return tri(
      lang,
      `${n} ${one ? "dia" : "dias"}`,
      `${n} ${one ? "day" : "days"}`,
      `${n} ${one ? "día" : "días"}`,
    );
  if (unit === "month")
    return tri(
      lang,
      `${n} ${one ? "mês" : "meses"}`,
      `${n} ${one ? "month" : "months"}`,
      `${n} ${one ? "mes" : "meses"}`,
    );
  return tri(
    lang,
    `${n} ${one ? "ano" : "anos"}`,
    `${n} ${one ? "year" : "years"}`,
    `${n} ${one ? "año" : "años"}`,
  );
}

/** "Conta de 2 anos", "Conta de 5 dias": how long the account has existed. */
export function accountAgeLabel(days: number, lang: UiLang) {
  if (days < 1)
    return tri(
      lang,
      "Conta criada hoje",
      "Account created today",
      "Cuenta creada hoy",
    );
  const age = accountAgeShort(days, lang);
  return tri(lang, `Conta de ${age}`, `Account ${age} old`, `Cuenta de ${age}`);
}

/**
 * What the account has on its record, in a line of short facts.
 *
 * Whether to warn or to ban depends on history, and the console never showed
 * it: a moderator deciding a report could not see that the account had been
 * warned twice last week without leaving the report, searching the name and
 * finding the card. The compact form sits on every report card; the full
 * form, with each entry's date, reason and moderator, on the account card.
 */
export function AccountRecord({
  record,
  lang,
  compact = false,
}: {
  record: ModerationAccountRecord;
  lang: UiLang;
  compact?: boolean;
}) {
  const facts = [
    {
      key: "age",
      text: accountAgeLabel(record.account_age_days, lang),
      tone: "neutral" as const,
      show: true,
    },
    {
      key: "warnings",
      text: count(
        lang,
        record.warning_count,
        ["aviso", "avisos"],
        ["warning", "warnings"],
        ["aviso", "avisos"],
      ),
      tone: "warning" as const,
      show: record.warning_count > 0,
    },
    {
      key: "bans",
      text: count(
        lang,
        record.ban_count,
        ["suspensão", "suspensões"],
        ["suspension", "suspensions"],
        ["suspensión", "suspensiones"],
      ),
      tone: "danger" as const,
      show: record.ban_count > 0,
    },
    {
      key: "removals",
      text: count(
        lang,
        record.removal_count,
        ["remoção", "remoções"],
        ["removal", "removals"],
        ["eliminación", "eliminaciones"],
      ),
      tone: "neutral" as const,
      show: record.removal_count > 0,
    },
    {
      key: "open",
      text: count(
        lang,
        record.open_reports_against,
        ["denúncia aberta", "denúncias abertas"],
        ["open report", "open reports"],
        ["denuncia abierta", "denuncias abiertas"],
      ),
      tone: "danger" as const,
      show: record.open_reports_against > 0,
    },
  ].filter((fact) => fact.show);

  const clean =
    record.warning_count === 0 &&
    record.ban_count === 0 &&
    record.removal_count === 0;

  return (
    <div className="grid min-w-0 gap-2">
      <ul
        className="m-0 flex min-w-0 list-none flex-wrap items-center gap-1.5 p-0"
        aria-label={tri(
          lang,
          "Ficha da conta",
          "Account record",
          "Historial de la cuenta",
        )}
      >
        {record.suspended && (
          <li className={statusPillClass({ tone: "danger" })}>
            {tri(lang, "Suspensa agora", "Suspended now", "Suspendida ahora")}
          </li>
        )}
        {facts.map((fact) => (
          <li key={fact.key} className={statusPillClass({ tone: fact.tone })}>
            {fact.text}
          </li>
        ))}
        {clean && (
          <li className={statusPillClass({ tone: "success" })}>
            {tri(lang, "Ficha limpa", "Clean record", "Historial limpio")}
          </li>
        )}
      </ul>
      {!compact && (
        <>
          <p className="m-0 text-12 leading-normal text-muted">
            {tri(
              lang,
              `Denúncias recebidas: ${record.reports_received.toLocaleString(lang)}. Feitas: ${record.reports_filed.toLocaleString(lang)}, das quais ${record.reports_filed_dismissed.toLocaleString(lang)} descartadas.`,
              `Reports received: ${record.reports_received.toLocaleString(lang)}. Filed: ${record.reports_filed.toLocaleString(lang)}, ${record.reports_filed_dismissed.toLocaleString(lang)} of them dismissed.`,
              `Denuncias recibidas: ${record.reports_received.toLocaleString(lang)}. Hechas: ${record.reports_filed.toLocaleString(lang)}, de las cuales ${record.reports_filed_dismissed.toLocaleString(lang)} descartadas.`,
            )}
          </p>
          <History
            lang={lang}
            label={tri(lang, "Avisos", "Warnings", "Avisos")}
            entries={record.warnings}
          />
          {/* The unbans are listed with the suspensions they ended, but
              counted they are not more suspensions: "Suspensões 2" stood
              beside a badge saying one. */}
          <History
            lang={lang}
            label={tri(lang, "Suspensões", "Suspensions", "Suspensiones")}
            entries={record.bans}
            total={suspensionCount(record.bans)}
          />
          <History
            lang={lang}
            label={tri(
              lang,
              "Remoções e spoilers",
              "Removals and spoilers",
              "Eliminaciones y spoilers",
            )}
            entries={record.removals}
          />
        </>
      )}
    </div>
  );
}

/** One kind of entry, folded until asked for. */
function History({
  lang,
  label,
  entries,
  total = entries.length,
}: {
  lang: UiLang;
  label: string;
  entries: ModerationHistoryEntry[];
  /** How many the heading counts, when not every entry is one of them. */
  total?: number;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  if (!entries.length) return null;
  return (
    <div className="min-w-0">
      <button
        type="button"
        className={cn(
          consoleLinkClass,
          "min-h-8 gap-1.5 text-12 font-semibold pointer-coarse:min-h-10",
        )}
        aria-expanded={open}
        aria-controls={id}
        data-ui
        onClick={() => setOpen((value) => !value)}
      >
        <ChevronDown
          size={13}
          aria-hidden
          className={cn(
            "transition-transform duration-(--motion-quick)",
            open && "rotate-180",
          )}
        />
        <span className={consoleEyebrowClass}>{label}</span>
        <span className="text-muted tabular-nums">
          {total.toLocaleString(lang)}
        </span>
      </button>
      <ol
        id={id}
        hidden={!open}
        className="m-0 mt-1.5 grid list-none gap-1.5 p-0"
      >
        {entries.map((entry) => (
          <li
            key={entry.id}
            className="grid min-w-0 gap-0.5 rounded-8 border border-edge bg-inset px-3 py-2 text-12 leading-normal"
          >
            <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <strong className="font-semibold text-fg">
                {moderationActionLabel(entry.action, lang)}
              </strong>
              <ModerationTime
                value={entry.created_at}
                lang={lang}
                className="text-muted"
              />
              {entry.action === "USER_BANNED" && (
                <span className="text-muted">
                  {banLength(entry.metadata, lang)}
                </span>
              )}
            </span>
            {entry.reason && (
              <span className="text-dim [overflow-wrap:anywhere]">
                {moderationReasonText(entry.reason, lang)}
              </span>
            )}
            <span className="text-muted">
              {entry.moderator_deleted || !entry.moderator_username
                ? deletedAccountLabel(lang)
                : `@${entry.moderator_username}`}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** "7 dias", "Permanente": how long a ban in the record was for. */
function banLength(metadata: Record<string, unknown> | null, lang: UiLang) {
  const days = Number(metadata?.duration_days);
  if (!Number.isFinite(days) || days <= 0)
    return tri(lang, "Permanente", "Permanent", "Permanente");
  return count(lang, days, ["dia", "dias"], ["day", "days"], ["día", "días"]);
}
