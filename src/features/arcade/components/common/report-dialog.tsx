"use client";

import { ReportDialog } from "@/components/shared/report-dialog";
import { ARCADE_REPORT_KIND } from "@/features/moderation/report-reasons";
import type { UiLang } from "@/shared/i18n/ui-text";

/** The game being reported, and the play it was reported from, if any. */
export type ArcadeReportSubject = {
  appId: string;
  name: string;
  /** The open play, from the player bar; null from the store page. */
  instanceId: string | null;
};

/**
 * Reporting a game, from its player bar or its store page: the site's one
 * report dialog (`components/shared/report-dialog.tsx`), with the game as its
 * subject. From the player it is a host dialog (`placement: "bar"`), hung
 * from the bar and portalled into the player.
 */
export function ArcadeReportDialog({
  open,
  onOpenChange,
  subject,
  lang,
  placement,
  container,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  subject: ArcadeReportSubject;
  lang: UiLang;
  placement: "bar" | "page";
  container?: HTMLElement | null;
}) {
  return (
    <ReportDialog
      open={open}
      onOpenChange={onOpenChange}
      subject={{
        kind: ARCADE_REPORT_KIND,
        id: subject.appId,
        name: subject.name,
        instanceId: subject.instanceId,
      }}
      lang={lang}
      placement={placement}
      container={container}
    />
  );
}
