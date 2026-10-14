import "server-only";
import { withRequestDatabase } from "./request-context";
import { domainDatabase } from "./domain-database";

/**
 * Who the transaction acts as. `passkeyVerified` is optional so a caller that
 * builds its own owner (a background job, a push) says nothing and gets
 * false; an `AuthUser` carries it from the session.
 */
type Owner = {
  id: string;
  mfaVerified: boolean;
  passkeyVerified?: boolean;
} | null;
type DomainDatabase = ReturnType<typeof domainDatabase>;

export function ownedDatabase<T>(
  owner: Owner,
  run: (database: DomainDatabase) => Promise<T>,
) {
  return withRequestDatabase(
    owner
      ? {
          profileId: owner.id,
          mfaVerified: owner.mfaVerified,
          passkeyVerified: owner.passkeyVerified === true,
        }
      : null,
    (client) => run(domainDatabase(client)),
  );
}

/** Only server media/import services use this role, scoped by verified identity and RLS. */
export function backendOwnedDatabase<T>(
  owner: Exclude<Owner, null>,
  run: (database: DomainDatabase) => Promise<T>,
) {
  return withRequestDatabase(
    {
      profileId: owner.id,
      mfaVerified: owner.mfaVerified,
      passkeyVerified: owner.passkeyVerified === true,
    },
    (client) => run(domainDatabase(client)),
    true,
  );
}
