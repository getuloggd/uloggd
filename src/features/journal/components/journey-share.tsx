"use client";

import { Share2 } from "lucide-react";
import { useState } from "react";
import { buttonClass } from "@/components/ui/button";
import { ShareButton } from "@/components/shared/share-button";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * The journey's share, as a button of the site's own (`buttonClass`) beside
 * the owner's "Registrar sessão", opening the shared dialog. The dialog's own
 * trigger wears an unlayered stylesheet look (`.share-action-button`) that a
 * utility cannot reach, so beside a 40px button it stood 38px tall in a
 * lighter type; the dialog is the same one every share opens.
 */
export function JourneyShare({
  title,
  text,
  label,
  copiedLabel,
  lang,
}: {
  title: string;
  text: string;
  label: string;
  copiedLabel: string;
  lang: UiLang;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        data-ui
        data-journey-share
        className={buttonClass({ tone: "neutral", size: "md" })}
        onClick={() => setOpen(true)}
      >
        <Share2 size={15} aria-hidden />
        {label}
      </button>
      <ShareButton
        open={open}
        onOpenChange={setOpen}
        title={title}
        text={text}
        label={label}
        copiedLabel={copiedLabel}
        lang={lang}
      />
    </>
  );
}
