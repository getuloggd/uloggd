/**
 * The site's answers about the accounts in this browser ("Mudar de conta"),
 * from `GET /api/account/accounts`, `POST /api/account/accounts/switch` and
 * `POST /api/account/accounts/leave` (`src/server/auth/device-accounts.ts`).
 *
 * An account is named by its handle, the id of its session in this browser,
 * which is not a credential: only a session this browser holds a signed
 * cookie for answers to it. No session token and no email address is ever in
 * these answers.
 */

export type DeviceAccount = {
  handle: string;
  /** The profile id. */
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  /** Listed and selectable all the same; switching in lands on /suspended. */
  suspended: boolean;
  active: boolean;
  /** Switching into it asks for its second factor (the code) first. */
  second_factor: boolean;
};

export type DeviceAccounts = {
  accounts: DeviceAccount[];
  /** The active account's handle, or null when none is (a code owed, a sign-out). */
  active: string | null;
  /** A password sign-in in this browser is waiting for its code. */
  pending: boolean;
  /** The most accounts the browser may hold. */
  limit: number;
};

/** The account that became active. */
export type ActivatedAccount = {
  handle: string;
  id: string;
  /**
   * The account has two-factor on and this session has not given the code
   * since the switch: protected pages go to /auth/mfa, and writes are refused
   * until it is given.
   */
  second_factor_owed: boolean;
};

export type SwitchAnswer = { account: ActivatedAccount };

export type LeaveAnswer = {
  /** The account signed out of this browser, or null when there was none. */
  left: { handle: string | null; id: string | null } | null;
  active: ActivatedAccount | null;
};

/** What `then` does when the account left is the active one. */
export type LeaveThen = "next" | "none";

export type DeviceAccountsRefusal =
  | "invalid_origin"
  | "session_only"
  | "invalid_request"
  | "unknown_account"
  | "account_changed"
  | "rate_limited"
  | "failed";
