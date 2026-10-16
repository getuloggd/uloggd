"use client";

import { Flag } from "lucide-react";
import { useState } from "react";
import {
  ReportDialog,
  type ReportSubject,
} from "@/components/shared/report-dialog";
import { Tooltip } from "@/components/ui/tooltip";
import { tri, uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { useStaff } from "./staff-context";

/**
 * "Denunciar" on a review or a session, wherever it is drawn.
 *
 * Reviews and sessions are the site's main writing, and the API took reports
 * about both from the start, but nothing on screen sent one: the only things
 * a reader could report were profiles, lists, screenshots and comments. Like
 * the staff removal, it decides for itself whether to appear, from the reader
 * the layout already knows: signed in, and not the author.
 *
 * Compact on a card, where it is an icon beside the like and the share; with
 * its word on the post's own page.
 */
export function ReportAction({
  kind,
  id,
  username,
  authorId,
  lang,
  compact,
  className,
}: {
  kind: Extract<ReportSubject["kind"], "REVIEW" | "DIARY">;
  id: string;
  username: string;
  authorId: string;
  lang: UiLang;
  compact?: boolean;
  className?: string;
}) {
  const { viewerId } = useStaff();
  const [open, setOpen] = useState(false);
  if (!viewerId || viewerId === authorId) return null;

  const label =
    kind === "REVIEW"
      ? tri(lang, "Denunciar avaliação", "Report review", "Denunciar reseña")
      : tri(lang, "Denunciar sessão", "Report session", "Denunciar sesión");
  const button = (
    <button
      type="button"
      className={cn(
        "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-8 border border-edge bg-transparent text-11 font-semibold text-dim",
        "transition-[background-color,border-color,color] duration-(--motion-quick)",
        "hover:border-line-strong hover:bg-hover hover:text-fg",
        "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
        "pointer-coarse:min-h-10",
        compact ? "min-w-8 px-0 pointer-coarse:min-w-10" : "px-2.5",
        className,
      )}
      data-context-action="report"
      aria-label={compact ? label : undefined}
      aria-haspopup="dialog"
      data-ui
      onClick={() => setOpen(true)}
    >
      <Flag size={14} aria-hidden />
      {!compact && uiText(lang).report}
    </button>
  );

  return (
    <>
      {compact ? <Tooltip label={label}>{button}</Tooltip> : button}
      <ReportDialog
        open={open}
        onOpenChange={setOpen}
        subject={{ kind, id, username }}
        lang={lang}
      />
    </>
  );
}
