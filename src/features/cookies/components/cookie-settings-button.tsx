"use client";

import { openCookieSettings } from "./cookie-consent";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/** Reopens the consent choices; it reads as one more link where it is placed. */
export function CookieSettingsButton({
  lang,
  className,
}: {
  lang: UiLang;
  className?: string;
}) {
  return (
    <button
      className={className}
      type="button"
      onClick={openCookieSettings}
      data-ui
    >
      {tri(
        lang,
        "Configurações de cookies",
        "Cookie settings",
        "Ajustes de cookies",
      )}
    </button>
  );
}
