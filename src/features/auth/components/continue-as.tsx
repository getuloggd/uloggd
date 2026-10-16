"use client";

import { useState } from "react";
import { ChevronRight, LoaderCircle } from "lucide-react";
import { AccountAvatar } from "@/components/layout/account-switcher";
import { statusPillClass } from "@/components/ui/status-pill";
import type { DeviceAccount } from "@/features/auth/device-accounts";
import {
  DeviceAccountsError,
  switchDeviceAccount,
} from "@/features/auth/device-accounts-client";
import {
  accountHandle,
  accountName,
  afterSwitch,
} from "@/features/auth/account-switch";
import { accountSwitchText } from "@/features/auth/account-switch-text";
import type { UiLang } from "@/shared/i18n/ui-text";
import { cn } from "@/shared/utils/utils";

/**
 * "Continuar como @a": accounts this browser still holds while none of them
 * is active (a code step given up, the active account signed out of). Each
 * one is a switch, not a sign-in, so no password is asked; an account with
 * two-factor still asks for its code, as every switch does.
 */
export function ContinueAs({
  lang,
  accounts,
  next,
  className,
}: {
  lang: UiLang;
  accounts: DeviceAccount[];
  /** Where the page was going; checked by the caller. */
  next: string;
  className?: string;
}) {
  const text = accountSwitchText(lang);
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function choose(account: DeviceAccount) {
    if (pending) return;
    setPending(account.handle);
    setError(null);
    try {
      const answer = await switchDeviceAccount(account.handle);
      // Still pending while the page loads: nothing here is sent twice.
      window.location.replace(
        afterSwitch(lang, next, answer.account.second_factor_owed),
      );
    } catch (failure) {
      const refusal =
        failure instanceof DeviceAccountsError ? failure.refusal : "failed";
      setError(
        refusal === "rate_limited"
          ? text.switchLimited
          : refusal === "unknown_account"
            ? text.accountGone
            : text.switchFailed,
      );
      setPending(null);
    }
  }

  if (!accounts.length) return null;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {accounts.map((account) => {
        const name = accountName(account);
        const handle = accountHandle(account);
        return (
          <button
            key={account.handle}
            type="button"
            className="flex w-full min-w-0 cursor-pointer items-center gap-3 rounded-12 border border-line bg-raised p-3 text-left transition-[background-color,border-color,transform] duration-(--motion-quick) hover:not-disabled:border-brand/45 hover:not-disabled:bg-hover focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-bright active:not-disabled:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-50"
            disabled={pending !== null}
            onClick={() => void choose(account)}
            data-continue-as
            data-ui
          >
            <AccountAvatar account={account} size="md" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <strong className="flex min-w-0 items-center gap-2 text-14 font-semibold text-fg">
                <span className="min-w-0 truncate">
                  {text.continueAs(handle ?? name)}
                </span>
                {account.suspended && (
                  <span className={statusPillClass({ tone: "danger" })}>
                    {text.suspended}
                  </span>
                )}
              </strong>
              {account.display_name && (
                <small className="truncate text-12 text-dim">
                  {account.display_name}
                </small>
              )}
            </span>
            {pending === account.handle ? (
              <LoaderCircle
                className="spin flex-none text-muted"
                size={18}
                aria-hidden
              />
            ) : (
              <ChevronRight
                className="flex-none text-muted"
                size={18}
                aria-hidden
              />
            )}
          </button>
        );
      })}
      {error && (
        <p
          className="m-0 rounded-10 border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-13 leading-relaxed text-danger"
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
