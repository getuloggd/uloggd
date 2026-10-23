"use client";

import { Flag } from "lucide-react";
import { useState } from "react";
import {
  ReportDialog,
  reportTitle,
  type ReportSubject,
} from "@/components/shared/report-dialog";
import {
  REACTION_ICON,
  reactionClass,
} from "@/components/shared/reaction-classes";
import { Tooltip } from "@/components/ui/tooltip";
import type { ScreenshotKind } from "@/features/screenshots/screenshot-types";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";
import { useStaff } from "./staff-context";

/**
 * "Denunciar" on a review, a session, a list or a shot, wherever it is
 * drawn.
 *
 * Reviews and sessions are the site's main writing, and the API took reports
 * about both from the start, but nothing on screen sent one: the only things
 * a reader could report were profiles, lists, screenshots and comments. Like
 * the staff removal, it decides for itself whether to appear, from the reader
 * the layout already knows: signed in, and not the author.
 *
 * Compact on a post in the feed, where it is an icon beside the like and the
 * comment; with its word on the post's own page. On a card (`card`) it is the
 * flag alone at the card's 24px, after the card's like and comment and
 * before the staff's shield (decided 2026-10-22), in the card buttons' look
 * and their neutral hover (`reactionClass`, the card size), over the card's
 * link layer as they are. Its name and its hint are the dialog's title
 * ("Denunciar lista", `reportTitle`).
 */
export function ReportAction({
  kind,
  id,
  username,
  authorId,
  media,
  lang,
  compact,
  card,
  className,
}: {
  kind: Extract<
    ReportSubject["kind"],
    "REVIEW" | "DIARY" | "LIST" | "SCREENSHOT"
  >;
  id: string;
  username: string;
  /**
   * The author, so nobody is offered a report about their own post. Left
   * out where the page already knows the reader is somebody else (a
   * visitor's view of a gallery).
   */
  authorId?: string | null;
  /** A shot or a clip, for a `SCREENSHOT`'s name and its dialog's title. */
  media?: ScreenshotKind;
  lang: UiLang;
  compact?: boolean;
  card?: boolean;
  className?: string;
}) {
  const { viewerId } = useStaff();
  const [open, setOpen] = useState(false);
  if (!viewerId || viewerId === authorId) return null;

  const subject = { kind, id, username, media };
  const label = reportTitle(subject, lang);
  const iconOnly = compact || card;
  const button = (
    <button
      type="button"
      className={
        card
          ? reactionClass({
              size: "card",
              kind: "comment",
              className: cn("w-6 px-0", className),
            })
          : cn(
              "inline-flex min-h-8 items-center justify-center gap-1.5 rounded-8 border border-edge bg-transparent text-11 font-semibold text-dim",
              "transition-[background-color,border-color,color] duration-(--motion-quick)",
              "hover:border-line-strong hover:bg-hover hover:text-fg",
              "focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright",
              "pointer-coarse:min-h-10",
              compact ? "min-w-8 px-0 pointer-coarse:min-w-10" : "px-2.5",
              className,
            )
      }
      data-context-action="report"
      aria-label={iconOnly ? label : undefined}
      aria-haspopup="dialog"
      data-ui
      onClick={() => setOpen(true)}
    >
      <Flag size={card ? REACTION_ICON.card : 14} aria-hidden />
      {!iconOnly && uiText(lang).report}
    </button>
  );

  return (
    <>
      {iconOnly ? <Tooltip label={label}>{button}</Tooltip> : button}
      <ReportDialog
        open={open}
        onOpenChange={setOpen}
        subject={subject}
        lang={lang}
      />
    </>
  );
}
