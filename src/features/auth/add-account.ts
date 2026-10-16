import {
  MAX_DEVICE_ACCOUNTS,
  deviceAccountCookieCount,
} from "@/integrations/better-auth/cookies";

/**
 * The login page's "Adicionar conta" mode, `/<lang>/login?add=1`: the one way
 * a signed-in visitor reaches the sign-in form, so another account can join
 * this browser ("Mudar de conta"). Any other visit to /login while signed in
 * still goes on to the site.
 */
export const ADD_ACCOUNT_PARAM = "add";

/** Where "Adicionar conta" leads, with the page to come back to after it. */
export function addAccountPath(lang: string, next?: string | null) {
  const query = new URLSearchParams({ [ADD_ACCOUNT_PARAM]: "1" });
  if (next) query.set("next", next);
  return `/${lang}/login?${query}`;
}

/**
 * Whether a request to the login page asks for the add mode, from the
 * proxy's `URLSearchParams` or a page's `searchParams` record alike.
 */
export function isAddAccountRequest(
  query: URLSearchParams | Record<string, string | string[] | undefined>,
) {
  const value =
    query instanceof URLSearchParams
      ? query.get(ADD_ACCOUNT_PARAM)
      : query[ADD_ACCOUNT_PARAM];
  return value === "1";
}

/**
 * Whether this browser may take one more account, by its device cookies
 * counted the way the multi-session plugin counts them (a dead one too,
 * until reading the list expires it). Only decides whether the form opens:
 * the sign-in itself is what refuses a fifth account
 * (`DEVICE_ACCOUNTS_FULL`), so a stale count here costs a redirect, never an
 * account.
 */
export function mayAddDeviceAccount(cookie: string | null) {
  return deviceAccountCookieCount(cookie) < MAX_DEVICE_ACCOUNTS;
}
