"use client";

import { useRef, type ReactNode } from "react";
import {
  PUSH_ENDPOINT_FIELD,
  browserPushEndpoint,
} from "@/features/notifications/push-endpoint";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * "Sair" on one account's own page (the suspension page, onboarding): only
 * this account leaves the browser, and the account used last becomes active
 * (`/auth/signout?scope=current`).
 *
 * A plain form, so it signs out before the page's script has loaded. The
 * browser's push endpoint is known only to its service worker, which only
 * script can ask, so once the script runs the form looks it up first and
 * sends it along (`sendWithPushEndpoint`): an account that turned
 * notifications on here stops being pushed to here when it leaves, as it
 * does from the account menu.
 */
export function LeaveAccountForm({
  lang,
  className,
  children,
}: {
  lang: UiLang;
  className?: string;
  /** The page's own "Sair" button, in its own style. */
  children?: ReactNode;
}) {
  const field = useRef<HTMLInputElement>(null);
  const sending = useRef(false);
  return (
    <form
      action={`/${lang}/auth/signout?scope=current`}
      method="post"
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        if (sending.current) return;
        sending.current = true;
        void sendWithPushEndpoint(event.currentTarget, field.current);
      }}
    >
      <input ref={field} type="hidden" name={PUSH_ENDPOINT_FIELD} />
      {children}
    </form>
  );
}

/**
 * Puts this browser's push endpoint in the form's field, when it has one,
 * and sends the form. `submit()` fires no submit event, so this runs once.
 * The lookup gives up after a moment (`browserPushEndpoint`), and then the
 * form goes without it, as it would without script.
 */
export async function sendWithPushEndpoint(
  form: Pick<HTMLFormElement, "submit">,
  field: { value: string } | null,
  lookup: () => Promise<string | null> = browserPushEndpoint,
) {
  const endpoint = await lookup().catch(() => null);
  if (endpoint && field) field.value = endpoint;
  form.submit();
}
