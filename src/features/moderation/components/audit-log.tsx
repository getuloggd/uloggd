"use client";

import {
  BadgeCheck,
  BadgeX,
  Ban,
  BookOpen,
  Building2,
  Camera,
  Check,
  Clock3,
  ExternalLink,
  FileX2,
  Flag,
  Gamepad2,
  KeyRound,
  Layers3,
  MessageSquareOff,
  RotateCcw,
  Search,
  ShieldCheck,
  TriangleAlert,
  Undo2,
  UserCheck,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Avatar } from "@/components/shared/avatar";
import { Pagination } from "@/components/shared/pagination";
import {
  AUDIT_ACTIONS,
  deletedAccountLabel,
  moderationActionLabel,
  type ModerationActionType,
} from "@/features/moderation/moderation";
import { moderationReasonText } from "@/features/moderation/infractions";
import { cleanHandle } from "@/features/moderation/queue-filters";
import type {
  ModerationAction,
  ModerationStaffMember,
} from "@/features/moderation/types";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import {
  consoleButtonClass,
  consoleFieldClass,
  consoleLinkClass,
  consolePanelClass,
} from "./console-classes";
import { ConsoleSelect } from "./console-select";
import { ModerationTime } from "./moderation-time";
import { auditContentLink } from "./report-target";

/**
 * A mark per kind of decision, coloured by what it did. Every line of the log
 * used to carry the same shield, a ban the same as a verification.
 */
const ACTION_MARK: Record<string, { icon: LucideIcon; tone: string }> = {
  REPORT_REVIEWING: { icon: Clock3, tone: "text-brand-bright" },
  REPORT_RELEASED: { icon: Undo2, tone: "text-muted" },
  REPORT_RESOLVED: { icon: Check, tone: "text-success" },
  REPORT_DISMISSED: { icon: X, tone: "text-muted" },
  REPORT_REOPENED: { icon: RotateCcw, tone: "text-brand-bright" },
  USER_WARNED: { icon: TriangleAlert, tone: "text-warning" },
  USER_BANNED: { icon: Ban, tone: "text-danger" },
  USER_UNBANNED: { icon: UserCheck, tone: "text-success" },
  USER_VERIFIED: { icon: BadgeCheck, tone: "text-brand-bright" },
  USER_UNVERIFIED: { icon: BadgeX, tone: "text-muted" },
  USER_ORG_REVOKED: { icon: Building2, tone: "text-muted" },
  COMMENT_REMOVED: { icon: MessageSquareOff, tone: "text-danger" },
  SCREENSHOT_REMOVED: { icon: Camera, tone: "text-danger" },
  REVIEW_REMOVED: { icon: FileX2, tone: "text-danger" },
  ENTRY_REMOVED: { icon: FileX2, tone: "text-danger" },
  LIST_REMOVED: { icon: FileX2, tone: "text-danger" },
  SPOILER_MARKED: { icon: BookOpen, tone: "text-warning" },
  SPOILER_UNMARKED: { icon: BookOpen, tone: "text-muted" },
  ARCADE_RELEASE_APPROVED: { icon: Gamepad2, tone: "text-success" },
  ARCADE_RELEASE_REJECTED: { icon: Gamepad2, tone: "text-danger" },
  ARCADE_LISTING_APPROVED: { icon: Gamepad2, tone: "text-success" },
  ARCADE_LISTING_REJECTED: { icon: Gamepad2, tone: "text-danger" },
  ARCADE_REREVIEW_PASSED: { icon: Gamepad2, tone: "text-success" },
  ARCADE_REREVIEW_SCHEDULED: { icon: Clock3, tone: "text-brand-bright" },
  ARCADE_APP_SUSPENDED: { icon: Ban, tone: "text-danger" },
  ARCADE_APP_RESTORED: { icon: RotateCcw, tone: "text-success" },
  ARCADE_FLAG_SET: { icon: Flag, tone: "text-danger" },
  ARCADE_FLAG_CLEARED: { icon: Flag, tone: "text-muted" },
  ARCADE_ACCESS_CHANGED: { icon: KeyRound, tone: "text-brand-bright" },
};

export type AuditFilters = {
  by: string | null;
  action: ModerationActionType | null;
  who: string;
};

/**
 * Who did what, in order, and searchable.
 *
 * Each line says what somebody did and to whom, by handle, with its own mark.
 * The log was a list paged twelve at a time with nothing to narrow it, so
 * "what happened to @x" or "what did this moderator do today" meant paging
 * blind; the moderator, the action and the account it touched now filter it,
 * in the address like the queue's own filters. A line also leads to what it
 * was about: the content, while it can still be opened, and the report it
 * decided, in whatever state that report is now.
 */
export function AuditLog({
  lang,
  actions,
  staff,
  filters,
  page,
  pageCount,
  total,
  busy,
  onGo,
  onFilter,
  onOpenReport,
  hidden = false,
}: {
  lang: UiLang;
  actions: ModerationAction[];
  staff: ModerationStaffMember[];
  filters: AuditFilters;
  page: number;
  pageCount: number;
  total: number;
  busy: boolean;
  onGo: (page: number) => void;
  onFilter: (next: Partial<AuditFilters>) => void;
  /** Opens the case the report belongs to. */
  onOpenReport: (reportId: string) => void;
  hidden?: boolean;
}) {
  const t = uiText(lang);
  const [who, setWho] = useState(filters.who);
  // The box follows the address when it changes from outside (a "só esta
  // conta" link, the back button), and keeps what is being typed otherwise.
  const [lastWho, setLastWho] = useState(filters.who);
  if (filters.who !== lastWho) {
    setLastWho(filters.who);
    setWho(filters.who);
  }
  const filtered = Boolean(filters.by || filters.action || filters.who);
  const ALL = "*";

  return (
    <section
      className="grid min-w-0 content-start gap-3"
      hidden={hidden}
      data-pagination-scope
      aria-labelledby="moderation-audit-title"
      data-audit
    >
      <h2 id="moderation-audit-title" className="sr-only">
        {tri(lang, "Auditoria", "Audit log", "Auditoría")}
      </h2>
      <div className={consolePanelClass}>
        <div className="grid min-w-0 gap-2 border-b border-line px-2.5 py-2 sm:flex sm:flex-wrap sm:items-center sm:px-3">
          <ConsoleSelect
            label={tri(lang, "Quem", "Who", "Quién")}
            value={filters.by ?? ALL}
            options={[
              {
                value: ALL,
                label: tri(
                  lang,
                  "Toda a equipe",
                  "Whole team",
                  "Todo el equipo",
                ),
              },
              ...staff.map((member) => ({
                value: member.id,
                label: member.username
                  ? `@${member.username}`
                  : deletedAccountLabel(lang),
              })),
            ]}
            onChange={(value) => onFilter({ by: value === ALL ? null : value })}
          />
          <ConsoleSelect
            label={tri(lang, "Ação", "Action", "Acción")}
            value={filters.action ?? ALL}
            // Each action with the mark and colour its lines below carry.
            options={[
              {
                value: ALL,
                label: t.allFeminine,
                icon: <Layers3 size={14} aria-hidden />,
              },
              ...AUDIT_ACTIONS.map((action) => {
                const mark = ACTION_MARK[action];
                return {
                  value: action,
                  label: moderationActionLabel(action, lang),
                  icon: mark && (
                    <mark.icon size={14} aria-hidden className={mark.tone} />
                  ),
                };
              }),
            ]}
            onChange={(value) =>
              onFilter({
                action: value === ALL ? null : (value as ModerationActionType),
              })
            }
          />
          <form
            role="search"
            className="flex min-w-0 items-center gap-1.5 sm:w-64"
            onSubmit={(event) => {
              event.preventDefault();
              onFilter({ who: cleanHandle(who) });
            }}
          >
            <input
              type="search"
              value={who}
              maxLength={33}
              onChange={(event) => setWho(event.target.value)}
              aria-label={tri(
                lang,
                "Filtrar por conta afetada",
                "Filter by affected account",
                "Filtrar por cuenta afectada",
              )}
              placeholder={tri(
                lang,
                "@conta afetada",
                "@affected account",
                "@cuenta afectada",
              )}
              className={cn(
                consoleFieldClass,
                "min-h-9 flex-1 py-0 text-12 pointer-coarse:min-h-10",
              )}
            />
            <button
              type="submit"
              className={consoleButtonClass({
                className: "min-h-9 px-3 pointer-coarse:min-h-10",
              })}
              aria-label={t.search}
              data-ui
            >
              <Search size={14} aria-hidden />
            </button>
          </form>
          {filtered && (
            <button
              type="button"
              className={consoleButtonClass({ tone: "quiet" })}
              data-ui
              onClick={() => onFilter({ by: null, action: null, who: "" })}
            >
              {t.clearFilters}
            </button>
          )}
        </div>

        <p
          className="m-0 border-b border-line px-3.5 py-2 text-11 text-muted tabular-nums"
          data-pagination-start
        >
          {total === 1
            ? tri(lang, "1 decisão", "1 decision", "1 decisión")
            : tri(
                lang,
                `${total.toLocaleString(lang)} decisões`,
                `${total.toLocaleString(lang)} decisions`,
                `${total.toLocaleString(lang)} decisiones`,
              )}
        </p>

        {actions.length === 0 ? (
          <p className="m-0 grid min-h-40 place-items-center px-5 py-10 text-center text-13 text-dim">
            {filtered
              ? tri(
                  lang,
                  "Nenhuma decisão com esses filtros.",
                  "No decisions match these filters.",
                  "Ninguna decisión con estos filtros.",
                )
              : tri(
                  lang,
                  "Nenhuma decisão registrada.",
                  "No decisions recorded yet.",
                  "Ninguna decisión registrada.",
                )}
          </p>
        ) : (
          <ol
            className={cn(
              "m-0 grid list-none p-0 transition-opacity duration-(--motion-quick)",
              busy && "opacity-55",
            )}
            aria-busy={busy}
          >
            {actions.map((action) => {
              const mark = ACTION_MARK[action.action] ?? {
                icon: ShieldCheck,
                tone: "text-muted",
              };
              const Icon = mark.icon;
              const reason = moderationReasonText(action.reason, lang);
              const content = auditContentLink(action.content ?? null, lang);
              const reportId = action.report_id;
              return (
                <li
                  key={action.id}
                  className="grid min-w-0 grid-cols-[18px_minmax(0,1fr)] gap-2.5 border-b border-line px-3.5 py-3 transition-colors duration-(--motion-quick) last:border-b-0 hover:bg-hover"
                >
                  <Icon
                    size={15}
                    aria-hidden
                    className={cn("mt-0.5", mark.tone)}
                  />
                  <div className="grid min-w-0 gap-1">
                    <p className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-1.5 text-13 text-dim">
                      <strong className="font-semibold text-fg">
                        {moderationActionLabel(action.action, lang)}
                      </strong>
                      {action.target_username && (
                        <Link
                          href={`/${lang}/u/${action.target_username}`}
                          target="_blank"
                          className={cn(consoleLinkClass, "min-w-0 truncate")}
                          data-ui
                        >
                          @{action.target_username}
                        </Link>
                      )}
                    </p>
                    {reason && (
                      <q className="block text-12 leading-normal text-muted [overflow-wrap:anywhere]">
                        {reason}
                      </q>
                    )}
                    <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-12 text-muted">
                      {/* Who did it, by name and handle: a handle alone made
                        the team hard to tell apart down the log. */}
                      <span className="inline-flex min-w-0 items-center gap-1.5">
                        <Avatar
                          person={
                            action.moderator_deleted ||
                            !action.moderator_username
                              ? null
                              : {
                                  username: action.moderator_username,
                                  display_name: action.moderator_display_name,
                                  avatar_url: action.moderator_avatar_url,
                                }
                          }
                          size="xs"
                        />
                        <span className="min-w-0 truncate">
                          {action.moderator_deleted ||
                          !action.moderator_username
                            ? deletedAccountLabel(lang)
                            : action.moderator_display_name
                              ? `${action.moderator_display_name} (@${action.moderator_username})`
                              : `@${action.moderator_username}`}
                        </span>
                      </span>
                      <ModerationTime value={action.created_at} lang={lang} />
                      {content && (
                        <Link
                          href={content.href}
                          target="_blank"
                          className={cn(
                            consoleLinkClass,
                            "text-12 font-semibold",
                          )}
                          data-ui
                        >
                          {content.removed
                            ? tri(
                                lang,
                                "Abrir onde estava",
                                "Open where it was",
                                "Abrir donde estaba",
                              )
                            : tri(
                                lang,
                                "Abrir o conteúdo",
                                "Open the content",
                                "Abrir el contenido",
                              )}
                          <ExternalLink size={11} aria-hidden />
                        </Link>
                      )}
                      {reportId && (
                        <button
                          type="button"
                          className={cn(
                            consoleLinkClass,
                            "text-12 font-semibold",
                          )}
                          data-ui
                          onClick={() => onOpenReport(reportId)}
                        >
                          {tri(
                            lang,
                            "Ver o caso",
                            "View the case",
                            "Ver el caso",
                          )}
                        </button>
                      )}
                      {/* Narrowing from a line: everything done to this account,
                        or everything this moderator did. */}
                      {action.target_username &&
                        filters.who !== action.target_username && (
                          <button
                            type="button"
                            className={cn(
                              consoleLinkClass,
                              "text-12 font-semibold",
                            )}
                            data-ui
                            onClick={() =>
                              onFilter({ who: action.target_username ?? "" })
                            }
                          >
                            <Flag size={11} aria-hidden />
                            {tri(
                              lang,
                              "Só esta conta",
                              "This account only",
                              "Solo esta cuenta",
                            )}
                          </button>
                        )}
                      {action.moderator_id &&
                        filters.by !== action.moderator_id && (
                          <button
                            type="button"
                            className={cn(
                              consoleLinkClass,
                              "text-12 font-semibold",
                            )}
                            data-ui
                            onClick={() =>
                              onFilter({ by: action.moderator_id })
                            }
                          >
                            {tri(
                              lang,
                              "Só esta pessoa da equipe",
                              "This moderator only",
                              "Solo esta persona del equipo",
                            )}
                          </button>
                        )}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
        )}

        <div className="px-3 pb-4">
          <Pagination
            jump={false}
            page={page}
            totalPages={pageCount}
            pending={busy}
            lang={lang}
            onGo={onGo}
          />
        </div>
      </div>
      <p className="m-0 text-center text-11 text-muted">
        {tri(
          lang,
          "Cada decisão entra na auditoria com seu nome.",
          "Every decision enters the audit log under your name.",
          "Cada decisión entra en la auditoría con tu nombre.",
        )}
      </p>
    </section>
  );
}
