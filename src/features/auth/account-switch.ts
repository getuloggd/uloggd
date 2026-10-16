import type { DeviceAccount } from "./device-accounts";

/**
 * Where "Mudar de conta" lands, and the way back to the account the browser
 * had before. Pure, so the menus, the code page and the login page agree,
 * and a unit test can read it without a browser.
 */

/**
 * Pages that exist only for the account that owns what they show: another
 * account would get a 404 there. A switch from one of them lands on the
 * section's own root instead, which the new account has too.
 */
const OWNER_SCOPED: [RegExp, (lang: string) => string][] = [
  // An application, its keys and its games, and a test play of one.
  [
    /^\/([^/]+)\/developers\/applications\/[^/]+(?:\/|$)/,
    (lang) => `/${lang}/developers/applications`,
  ],
  // A staff review play of a release.
  [/^\/([^/]+)\/moderation\/arcade\//, (lang) => `/${lang}/moderation`],
];

/**
 * The page to load after the active account changed: the same address, so
 * the new account sees what the old one was looking at, or the section's
 * root for a page only its owner has. The hash is dropped (it pointed into
 * the old account's page).
 */
export function switchDestination(pathname: string, search = "") {
  for (const [shape, root] of OWNER_SCOPED) {
    const match = pathname.match(shape);
    if (match) return root(match[1]);
  }
  return `${pathname}${search}`;
}

/**
 * Where a switch goes once it has answered: the code first when the account
 * owes its second factor (it is asked again on every switch), then the page.
 */
export function afterSwitch(
  lang: string,
  destination: string,
  secondFactorOwed: boolean,
) {
  return secondFactorOwed
    ? `/${lang}/auth/mfa?next=${encodeURIComponent(destination)}`
    : destination;
}

/**
 * The account that was active before a switch or an "Adicionar conta",
 * remembered for this tab only, so the code page and the login page can
 * offer "Continuar como @a" when the person gives up on the new one. A
 * handle names a session in this browser and nothing else, but it still
 * stays out of the address bar.
 */
const WAY_BACK_KEY = "uloggd:account-way-back";

export function rememberWayBack(handle: string | null) {
  try {
    if (handle) window.sessionStorage.setItem(WAY_BACK_KEY, handle);
    else window.sessionStorage.removeItem(WAY_BACK_KEY);
  } catch {
    // Storage refused: the page offers the other accounts instead.
  }
}

function rememberedWayBack() {
  try {
    return window.sessionStorage.getItem(WAY_BACK_KEY);
  } catch {
    return null;
  }
}

/**
 * The account to offer as the way back: the one remembered when it is still
 * here and not the active one, otherwise the first other account. Null when
 * there is none.
 */
export function wayBackAccount(
  accounts: DeviceAccount[],
  remembered: string | null = rememberedWayBack(),
) {
  const others = accounts.filter((account) => !account.active);
  return (
    others.find((account) => account.handle === remembered) ?? others[0] ?? null
  );
}

/** The name a person reads for an account: its display name, else @username. */
export function accountName(account: {
  display_name: string | null;
  username: string | null;
}) {
  return (
    account.display_name ||
    (account.username ? `@${account.username}` : "uloggd")
  );
}

/** "@username", or nothing for an account still choosing one. */
export function accountHandle(account: { username: string | null }) {
  return account.username ? `@${account.username}` : null;
}
