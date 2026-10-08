"use client";

import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { forwardRef } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

function widgetTheme() {
  if (typeof document === "undefined") return "auto" as const;
  return document.documentElement.dataset.theme === "light"
    ? ("light" as const)
    : ("dark" as const);
}

export const AuthTurnstile = forwardRef<
  TurnstileInstance,
  { onToken: (token: string | null) => void; language: UiLang }
>(function AuthTurnstile({ onToken, language }, ref) {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  if (!siteKey) {
    return (
      <p className="field-error">
        {tri(
          language,
          "O Turnstile não está configurado.",
          "Turnstile is not configured.",
          "Turnstile no está configurado.",
        )}
      </p>
    );
  }
  return (
    <div className="turnstile-wrap">
      <Turnstile
        ref={ref}
        siteKey={siteKey}
        onSuccess={(token) => onToken(token)}
        onExpire={() => onToken(null)}
        onError={() => onToken(null)}
        // The widget follows the site theme (data-theme), not the system
        // one: a dark box on the light theme looked like an error.
        options={{ theme: widgetTheme(), language, size: "flexible" }}
      />
    </div>
  );
});
