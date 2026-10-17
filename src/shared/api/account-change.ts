/**
 * How a tab learns that the browser's active account is no longer the one
 * it shows ("Mudar de conta").
 *
 * Every page load writes the account it was rendered for (VIEWER_META) under
 * ACCOUNT_STORAGE_KEY. A page renders for the account active at that moment,
 * so a new value there means the browser moved to another account (a switch,
 * "Sair", an account added, a sign-out), and every other tab still showing
 * the old one hears it through the `storage` event and reloads. A page
 * always writes what it was rendered for and never what it was told, so two
 * tabs cannot keep correcting each other.
 */
export const ACCOUNT_STORAGE_KEY = "uloggd:account";

/**
 * Fired on `window`, cancelable, just before a tab reloads because another
 * account became active elsewhere. A page that has something better to do
 * than reload (the Arcade player ends its play and says why) cancels it.
 */
export const ACCOUNT_SWITCHED_EVENT = "uloggd:account-switched";

/**
 * Fired on `window` when the server refused a write because the page shows
 * another account than the active one (409 `account_changed`). Nothing was
 * written; the interface offers a reload.
 */
export const ACCOUNT_STALE_EVENT = "uloggd:account-stale";

/** Says that a write from this page was refused as `account_changed`. */
export function reportStaleAccount() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(ACCOUNT_STALE_EVENT));
}
