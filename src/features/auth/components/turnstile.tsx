"use client";

import { Turnstile, type TurnstileInstance } from "@marsidev/react-turnstile";
import { forwardRef } from "react";
import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { authFieldErrorClass } from "./auth-ui";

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
      <p className={authFieldErrorClass}>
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
    // The widget's height before it has drawn, so the button under it does
    // not jump when it arrives.
    <div className="min-h-[65px] overflow-hidden rounded-8">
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
