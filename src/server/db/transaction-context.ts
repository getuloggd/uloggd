import { escapeLiteral } from "pg";

export type DatabaseIdentity = {
  profileId: string;
  mfaVerified: boolean;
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
  return `begin; set local role ${role}; set local statement_timeout='8s'; set local lock_timeout='8s'; select set_config('uloggd.profile_id', ${profile}, true), set_config('uloggd.mfa_verified', ${mfa}, true)`;
}
