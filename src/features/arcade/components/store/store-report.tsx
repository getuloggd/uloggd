"use client";

import { Flag } from "lucide-react";
import { useState } from "react";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";
import { ArcadeReportDialog } from "../common/report-dialog";

/** Denunciar on a store page, for a signed-in visitor. */
export function StoreReport({
  lang,
  appId,
  name,
  className,
}: {
  lang: UiLang;
  appId: string;
  name: string;
  className: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        data-ui
      >
        <Flag size={15} aria-hidden />
        {uiText(lang).report}
      </button>
      <ArcadeReportDialog
        open={open}
        onOpenChange={setOpen}
        subject={{ appId, name, instanceId: null }}
        lang={lang}
        placement="page"
      />
    </>
  );
}
