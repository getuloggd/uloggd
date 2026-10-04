import "server-only";
import { withRequestDatabase } from "./request-context";
import { domainDatabase } from "./domain-database";

type Owner = { id: string; mfaVerified: boolean } | null;
type DomainDatabase = ReturnType<typeof domainDatabase>;

export function ownedDatabase<T>(
  owner: Owner,
  run: (database: DomainDatabase) => Promise<T>,
) {
  return withRequestDatabase(
    owner ? { profileId: owner.id, mfaVerified: owner.mfaVerified } : null,
    (client) => run(domainDatabase(client)),
  );
}

/** Only server media/import services use this role, scoped by verified identity and RLS. */
export function backendOwnedDatabase<T>(
  owner: Exclude<Owner, null>,
  run: (database: DomainDatabase) => Promise<T>,
) {
  return withRequestDatabase(
    { profileId: owner.id, mfaVerified: owner.mfaVerified },
    (client) => run(domainDatabase(client)),
    true,
  );
}
