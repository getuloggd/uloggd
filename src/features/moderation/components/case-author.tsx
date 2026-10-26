"use client";

import { Ban, ExternalLink, TriangleAlert, UserCheck } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/shared/avatar";
import { statusPillClass } from "@/components/ui/status-pill";
import {
  authorStanding,
  caseTitle,
  partyHandle,
  partyName,
  reasonSummary,
  shortAge,
} from "@/features/moderation/cases";
import { moderationRoleLabel } from "@/features/moderation/moderation";
import type {
  ModerationCase,
  ModerationCaseDetail,
  ProfileAction,
} from "@/features/moderation/types";
import { VerifiedNameMark } from "@/features/profile/components/verified-badge";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { localDate } from "@/shared/utils/dates";
import { cn } from "@/shared/utils/utils";
import { accountAgeShort } from "./account-record";
import {
  consoleButtonClass,
  consoleEyebrowClass,
  consoleLinkClass,
} from "./console-classes";
import type { ActionTarget } from "./moderation-dialogs";
import { PriorityMark } from "./priority-mark";

/**
 * Who the case is about, and what they have done before: the picture and
 * name, how old the account is, its role and seal, whether it is suspended
 * and until when, the warnings, suspensions and removals on its record, the
 * upheld ones of the last 90 days, and its other open cases, each one click
 * away. Warning and suspending live here, beside the record that decides
 * between them, and never as the loudest buttons of the case.
 */
export function CaseAuthor({
  lang,
  item,
  detail,
  loading,
  viewerId,
  actorRole,
  now,
  busy,
  decidable,
  onAct,
  onOpenCase,
  onAccounts,
}: {
  lang: UiLang;
  item: ModerationCase;
  detail: ModerationCaseDetail | null;
  loading: boolean;
  viewerId: string;
  actorRole: "MODERATOR" | "ADMIN";
  now: number;
  busy: boolean;
  /** Whether the reader may decide this case at all. */
  decidable: boolean;
  onAct: (account: ActionTarget, action: ProfileAction) => void;
  onOpenCase: (key: string) => void;
  onAccounts: (handle: string) => void;
}) {
  const author = item.author;
  const record = detail?.author_record ?? null;
  const standing = authorStanding(record);
  const profileCase = (item.content_type ?? "PROFILE") === "PROFILE";
  const titleId = `case-author-${item.case_key}`;
  const suspended = standing?.suspended ?? Boolean(author?.suspended);
  const verified = record?.verified ?? false;
  const role = record?.role ?? author?.role ?? "USER";
  // The same hierarchy the database enforces, so the buttons are not offered
  // where they would only be refused.
  const reachable =
    Boolean(author) &&
    author?.id !== viewerId &&
    role !== "ADMIN" &&
    !(actorRole === "MODERATOR" && role !== "USER");
  const account: ActionTarget | null = author
    ? { id: author.id, username: author.username, verified }
    : null;
  const others = detail?.author_other_cases ?? [];

  const facts: { key: string; label: string; value: string; tone?: string }[] =
    standing
      ? [
          {
            key: "age",
            label: tri(lang, "Conta", "Account", "Cuenta"),
            value: accountAgeShort(standing.accountAgeDays, lang),
          },
          {
            key: "warnings",
            label: tri(lang, "Avisos", "Warnings", "Avisos"),
            value: standing.warnings.toLocaleString(lang),
            tone: standing.warnings > 0 ? "text-warning" : undefined,
          },
          {
            key: "suspensions",
            label: tri(lang, "Suspensões", "Suspensions", "Suspensiones"),
            value: standing.suspensions.toLocaleString(lang),
            tone: standing.suspensions > 0 ? "text-danger" : undefined,
          },
          {
            key: "removals",
            label: tri(lang, "Remoções", "Removals", "Eliminaciones"),
            value: standing.removals.toLocaleString(lang),
          },
          {
            key: "upheld",
            label: tri(
              lang,
              "Procedentes em 90 dias",
              "Upheld in 90 days",
              "Procedentes en 90 días",
            ),
            value: (
              standing.upheld90d ?? item.author_upheld_90d
            ).toLocaleString(lang),
          },
          {
            key: "open",
            label: tri(
              lang,
              "Outros casos abertos",
              "Other open cases",
              "Otros casos abiertos",
            ),
            value: item.author_open_cases.toLocaleString(lang),
          },
        ]
      : [];

  return (
    <aside
      className="grid min-w-0 content-start gap-3.5 rounded-10 border border-edge bg-raised p-3.5"
      aria-labelledby={titleId}
      data-case-author
    >
      <h3 id={titleId} className={cn(consoleEyebrowClass, "m-0")}>
        {profileCase
          ? tri(
              lang,
              "Conta denunciada",
              "Reported account",
              "Cuenta denunciada",
            )
          : tri(lang, "Autor", "Author", "Autor")}
      </h3>

      {author ? (
        <div className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5">
          <Avatar person={author} size="lg" />
          <div className="grid min-w-0">
            {/* The name's size on the row, which the verified mark after
                it is one em of. */}
            <span className="flex min-w-0 items-center gap-1 text-14">
              <strong className="min-w-0 truncate text-14 font-semibold text-fg">
                {partyName(author, lang)}
              </strong>
              {verified && <VerifiedNameMark />}
            </span>
            {author.username && (
              <Link
                href={`/${lang}/u/${author.username}`}
                target="_blank"
                className={cn(consoleLinkClass, "text-12 text-muted")}
                data-ui
              >
                <span className="min-w-0 truncate">@{author.username}</span>
                <ExternalLink size={11} aria-hidden className="flex-none" />
              </Link>
            )}
          </div>
          {(role !== "USER" || suspended) && (
            <div className="col-span-2 flex min-w-0 flex-wrap gap-1.5">
              {role !== "USER" && (
                <span className={statusPillClass({ tone: "brand" })}>
                  {moderationRoleLabel(role, lang)}
                </span>
              )}
              {suspended && (
                <span className={statusPillClass({ tone: "danger" })}>
                  {standing?.suspendedUntil
                    ? tri(
                        lang,
                        `Suspensa até ${localDate(standing.suspendedUntil, lang, "dayMonth")}`,
                        `Suspended until ${localDate(standing.suspendedUntil, lang, "dayMonth")}`,
                        `Suspendida hasta ${localDate(standing.suspendedUntil, lang, "dayMonth")}`,
                      )
                    : tri(lang, "Suspensa", "Suspended", "Suspendida")}
                </span>
              )}
            </div>
          )}
        </div>
      ) : (
        <p className="m-0 text-12 text-muted italic">
          {tri(
            lang,
            "A conta não existe mais.",
            "The account no longer exists.",
            "La cuenta ya no existe.",
          )}
        </p>
      )}

      {author &&
        (loading && !standing ? (
          <div className="grid grid-cols-2 gap-2" aria-hidden>
            {Array.from({ length: 6 }, (_, index) => (
              <span key={index} className="skeleton-block h-8 rounded-6" />
            ))}
          </div>
        ) : standing ? (
          <dl className="m-0 grid grid-cols-2 gap-x-3 gap-y-2.5">
            {facts.map((fact) => (
              <div key={fact.key} className="grid min-w-0 gap-0.5">
                <dt className="truncate text-11 text-muted">{fact.label}</dt>
                <dd
                  className={cn(
                    "m-0 truncate text-13 font-semibold text-fg tabular-nums",
                    fact.tone,
                  )}
                >
                  {fact.value}
                </dd>
              </div>
            ))}
          </dl>
        ) : null)}

      {others.length > 0 && (
        <div className="grid min-w-0 gap-1">
          <span className="text-11 text-muted">
            {tri(
              lang,
              "Outros casos abertos sobre esta conta",
              "Other open cases about this account",
              "Otros casos abiertos sobre esta cuenta",
            )}
          </span>
          <ul className="m-0 grid list-none gap-0.5 p-0">
            {others.map((other) => {
              const summary = reasonSummary(other.reasons, lang);
              return (
                <li key={other.case_key}>
                  <button
                    type="button"
                    className="grid min-h-9 w-full min-w-0 grid-cols-[16px_minmax(0,1fr)_auto] items-center gap-2 rounded-6 px-1.5 text-left text-12 text-dim transition-colors duration-(--motion-quick) hover:bg-hover hover:text-fg focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-brand-bright pointer-coarse:min-h-10"
                    data-ui
                    onClick={() => onOpenCase(other.case_key)}
                  >
                    <PriorityMark level={other.priority_level} lang={lang} />
                    <span className="min-w-0 truncate">
                      {caseTitle(
                        {
                          content_type: other.content_type,
                          target: {
                            kind: other.content_type ?? "PROFILE",
                            id: null,
                            exists: false,
                          },
                          author,
                        },
                        lang,
                      )}
                      <span className="text-muted">
                        {" · "}
                        {summary.label}
                        {summary.more > 0 && ` +${summary.more}`}
                      </span>
                    </span>
                    <span
                      className="text-11 text-muted tabular-nums"
                      suppressHydrationWarning
                    >
                      {shortAge(other.last_reported_at, now, lang)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {author && decidable && (
        <div className="grid min-w-0 gap-2">
          {reachable && account ? (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                className={consoleButtonClass({ size: "sm" })}
                disabled={busy}
                data-triage="warn"
                data-ui
                onClick={() => onAct(account, "WARN")}
              >
                <TriangleAlert size={13} aria-hidden />
                {tri(lang, "Avisar", "Warn", "Avisar")}
              </button>
              <button
                type="button"
                className={consoleButtonClass({
                  size: "sm",
                  tone: suspended ? "neutral" : "danger",
                })}
                disabled={busy}
                data-triage="ban"
                data-ui
                onClick={() => onAct(account, suspended ? "UNBAN" : "BAN")}
              >
                {suspended ? (
                  <UserCheck size={13} aria-hidden />
                ) : (
                  <Ban size={13} aria-hidden />
                )}
                {suspended
                  ? tri(lang, "Desbanir", "Unban", "Desbanear")
                  : tri(lang, "Banir", "Ban", "Banear")}
              </button>
            </div>
          ) : (
            <p className="m-0 text-12 text-muted italic">
              {author.id === viewerId
                ? tri(
                    lang,
                    "Esta é a sua conta.",
                    "This is your account.",
                    "Esta es tu cuenta.",
                  )
                : tri(
                    lang,
                    "Conta da equipe: fora do seu alcance.",
                    "Staff account: beyond your reach.",
                    "Cuenta del equipo: fuera de tu alcance.",
                  )}
            </p>
          )}
        </div>
      )}

      {author?.username && (
        <button
          type="button"
          className={cn(
            consoleLinkClass,
            "justify-self-start text-12 font-semibold",
          )}
          data-ui
          onClick={() => onAccounts(author.username!)}
        >
          {tri(
            lang,
            `Ver ${partyHandle(author, lang)} em Contas`,
            `Open ${partyHandle(author, lang)} in Accounts`,
            `Ver ${partyHandle(author, lang)} en Cuentas`,
          )}
        </button>
      )}
    </aside>
  );
}
