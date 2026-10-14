import { escapeLiteral } from "pg";

export type DatabaseIdentity = {
  profileId: string;
  mfaVerified: boolean;
  /**
   * The session signed in with a passkey. Optional so a caller that does not
   * know (an API key, a background job) leaves it false by saying nothing.
   */
  passkeyVerified?: boolean;
} | null;

/** Values originate only from the verified server session or resolved API key. */
export function identityTransactionSql(
  identity: DatabaseIdentity,
  backend = false,
) {
  if (
    identity &&
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      identity.profileId,
    )
  )
    throw new Error("Invalid database identity");
  const role = backend
    ? "uloggd_backend"
    : identity
      ? "uloggd_authenticated"
      : "uloggd_anon";
  const profile = escapeLiteral(identity?.profileId ?? "");
  const mfa = escapeLiteral(identity?.mfaVerified === true ? "true" : "false");
  const passkey = escapeLiteral(
    identity?.passkeyVerified === true ? "true" : "false",
  );
  return `begin; set local role ${role}; set local statement_timeout='8s'; set local lock_timeout='8s'; select set_config('uloggd.profile_id', ${profile}, true), set_config('uloggd.mfa_verified', ${mfa}, true), set_config('uloggd.passkey_verified', ${passkey}, true)`;
}
