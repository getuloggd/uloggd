"use client";

import {
  Camera,
  Flag,
  Gamepad2,
  ListChecks,
  MessageSquare,
  MessageSquareText,
  NotebookPen,
  Star,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/shared/avatar";
import { Checkbox } from "@/components/ui/checkbox";
import { Tooltip } from "@/components/ui/tooltip";
import {
  caseTitle,
  isOpenStatus,
  isOverdue,
  partyHandle,
  partyName,
  reasonSummary,
  shortAge,
} from "@/features/moderation/cases";
import {
  reportContentLabel,
  targetMedia,
} from "@/features/moderation/moderation";
import type { ModerationCase } from "@/features/moderation/types";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { PriorityMark } from "./priority-mark";

const KIND_ICON: Record<string, LucideIcon> = {
  PROFILE: UserRound,
  REVIEW: Star,
  DIARY: NotebookPen,
  LIST: ListChecks,
  SCREENSHOT: Camera,
  // Two kinds of comment, told apart in the queue's "Tipo" select too:
  // one on a profile, one under a piece of content.
  PROFILE_COMMENT: MessageSquareText,
  CONTENT_COMMENT: MessageSquare,
  ARCADE_APP: Gamepad2,
};

/** The mark of what a case is about: a person, a review, a comment... */
export function CaseKindIcon({
  kind,
  size,
  className,
}: {
  kind: string | null;
  size: number;
  className?: string;
}) {
  const Icon = KIND_ICON[kind ?? "PROFILE"] ?? Flag;
  return <Icon size={size} aria-hidden className={className} />;
}

/**
 * The grid every row and the list's header share, so the columns line up:
 * two lines in a narrow list (the pane beside the case, a phone), one line
 * of aligned columns once the list is wide enough to hold them.
 */
export const CASE_ROW_GRID =
  "grid grid-cols-[16px_minmax(0,1fr)_auto] gap-x-2.5 @2xl/list:grid-cols-[16px_minmax(0,1fr)_minmax(0,11rem)_3rem_minmax(0,9rem)_3.5rem_1.25rem]";

/**
 * One case in the list: how urgent, what it is about, why, how many reports,
 * whose, how long it has waited and who has it. A row, not a card: the queue
 * is read down a column, and a card per report held one and a half of them
 * per screen.
 *
 * The row is a link to the case (`?case=`), so it opens in place on a click
 * and in a new tab on a middle click; the checkbox beside it is its own
 * control, for a decision about several at once.
 */
export function CaseRow({
  item,
  lang,
  now,
  selected,
  checked,
  checkable,
  href,
  onOpen,
  onCheck,
}: {
  item: ModerationCase;
  lang: UiLang;
  now: number;
  /** The case open beside the list. */
  selected: boolean;
  checked: boolean;
  /** Whether the reader may decide it, and so put it in a bulk decision. */
  checkable: boolean;
  href: string;
  onOpen: () => void;
  onCheck: (checked: boolean, range: boolean) => void;
}) {
  const open = isOpenStatus(item.status);
  const { label: reason, more } = reasonSummary(item.reasons, lang);
  const title = caseTitle(item, lang);
  const age = open
    ? item.first_reported_at
    : (item.decided_at ?? item.last_reported_at);
  const overdue = open && isOverdue(item.first_reported_at, now);
  const claimed = open ? item.claimed_by : null;
  return (
    <li
      className={cn(
        "relative grid min-w-0 grid-cols-[auto_minmax(0,1fr)] border-b border-line",
        "transition-colors duration-(--motion-quick) hover:bg-hover",
        selected &&
          "bg-raised shadow-[inset_2px_0_0_var(--brand-blurple)] hover:bg-raised",
        checked && !selected && "bg-brand-wash/50",
      )}
      data-case-key={item.case_key}
      data-status={item.status}
      data-priority={item.priority_level}
    >
      <label
        className={cn(
          "grid w-10 place-items-center self-stretch pl-1",
          checkable ? "cursor-pointer" : "pointer-events-none",
        )}
      >
        {checkable && (
          <Checkbox
            checked={checked}
            onClick={(event) => {
              // Shift picks everything between this row and the last one
              // picked, the way a mail client does.
              if (event.shiftKey) {
                event.preventDefault();
                onCheck(!checked, true);
              }
            }}
            onCheckedChange={(next) => onCheck(Boolean(next), false)}
            aria-label={tri(
              lang,
              `Selecionar: ${title}`,
              `Select: ${title}`,
              `Seleccionar: ${title}`,
            )}
            data-triage="select"
          />
        )}
      </label>
      {/* No prefetch: every row is the same page with another case in its
          address, read when it is opened, and a page of rows would ask the
          server for twenty-five of them. */}
      <Link
        href={href}
        scroll={false}
        prefetch={false}
        className={cn(
          CASE_ROW_GRID,
          "min-w-0 items-center gap-y-0.5 rounded-6 py-2.5 pr-3 pl-0.5 text-fg no-underline outline-none",
          "focus-visible:shadow-[inset_0_0_0_2px_var(--brand-blurple)]",
          // A shadow, so base.css's gray ring rule cannot reach it: gray's
          // accent is under 3:1 on gray's surfaces, its bright step is not.
          "[:root[data-theme=gray]_&]:focus-visible:shadow-[inset_0_0_0_2px_var(--brand-blurple-bright)]",
        )}
        aria-current={selected || undefined}
        data-case-row
        data-ui
        onClick={(event) => {
          if (
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          onOpen();
        }}
      >
        <PriorityMark
          level={item.priority_level}
          lang={lang}
          className="row-span-2 self-start mt-0.5 @2xl/list:row-span-1 @2xl/list:mt-0 @2xl/list:self-center"
        />
        <span className="col-start-2 row-start-1 flex min-w-0 items-center gap-1.5 @2xl/list:row-start-auto">
          <CaseKindIcon
            kind={item.content_type}
            size={14}
            className="flex-none text-muted"
          />
          <span className="sr-only">
            {reportContentLabel(
              item.content_type,
              lang,
              targetMedia(item.target),
            )}
            :{" "}
          </span>
          <span
            className={cn(
              "min-w-0 truncate text-13 font-medium",
              open ? "text-fg" : "text-dim",
            )}
          >
            {title}
          </span>
        </span>
        <span className="col-start-2 row-start-2 flex min-w-0 items-center gap-1.5 text-11 text-muted @2xl/list:contents">
          {/* The reason before the handle: on a phone the handle gives way
              first, and "Automutil..." is no reason. */}
          <span
            className={cn(
              "max-w-[70%] flex-none truncate @2xl/list:col-start-3 @2xl/list:row-start-1 @2xl/list:max-w-none @2xl/list:flex-initial",
              item.critical && "font-semibold text-danger",
            )}
          >
            {reason}
            {more > 0 && <span className="text-muted"> +{more}</span>}
          </span>
          <span aria-hidden className="@2xl/list:hidden">
            ·
          </span>
          <span className="inline-flex flex-none items-center gap-1 tabular-nums @2xl/list:col-start-4 @2xl/list:row-start-1">
            <Flag size={11} aria-hidden />
            {item.report_count.toLocaleString(lang)}
            <span className="sr-only">
              {tri(
                lang,
                item.report_count === 1 ? " denúncia" : " denúncias",
                item.report_count === 1 ? " report" : " reports",
                item.report_count === 1 ? " denuncia" : " denuncias",
              )}
            </span>
          </span>
          <span aria-hidden className="@2xl/list:hidden">
            ·
          </span>
          <span className="min-w-0 truncate @2xl/list:col-start-5 @2xl/list:row-start-1">
            {partyHandle(item.author, lang)}
          </span>
        </span>
        <time
          dateTime={age}
          className={cn(
            "col-start-3 row-start-1 justify-self-end text-11 whitespace-nowrap tabular-nums @2xl/list:col-start-6",
            overdue ? "font-semibold text-warning" : "text-muted",
          )}
          suppressHydrationWarning
        >
          {shortAge(age, now, lang)}
          {overdue && (
            <span className="sr-only">
              {tri(
                lang,
                " (mais de um dia)",
                " (over a day)",
                " (más de un día)",
              )}
            </span>
          )}
        </time>
        <span className="col-start-3 row-start-2 flex h-4.5 justify-end @2xl/list:col-start-7 @2xl/list:row-start-1">
          {claimed && (
            <Tooltip
              label={tri(
                lang,
                `Em análise com ${partyName(claimed, lang)}`,
                `In review with ${partyName(claimed, lang)}`,
                `En revisión con ${partyName(claimed, lang)}`,
              )}
            >
              <span className="grid">
                <Avatar person={claimed} size="xs" />
                <span className="sr-only">
                  {item.claimed_by_me
                    ? tri(lang, "Com você", "With you", "Contigo")
                    : tri(
                        lang,
                        `Com ${partyHandle(claimed, lang)}`,
                        `With ${partyHandle(claimed, lang)}`,
                        `Con ${partyHandle(claimed, lang)}`,
                      )}
                </span>
              </span>
            </Tooltip>
          )}
        </span>
      </Link>
    </li>
  );
}
