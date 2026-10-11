"use client";

import { Flag } from "lucide-react";
import { useState } from "react";
import { ReportDialog } from "@/components/shared/report-dialog";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * Report control for a list (collection or tierlist). The form is the one
 * every report opens; the console shows the list's name, its owner and a way
 * to remove it. Only shown to a signed-in non-owner.
 */
export function ListReport({
  listId,
  ownerUsername,
  lang,
}: {
  listId: string;
  ownerUsername: string;
  lang: UiLang;
}) {
  const t = uiText(lang);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="list-report-trigger"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <Flag size={14} aria-hidden />
        {t.report}
      </button>
      <ReportDialog
        open={open}
        onOpenChange={setOpen}
        subject={{ kind: "LIST", id: listId, username: ownerUsername }}
        lang={lang}
      />
    </>
  );
}
