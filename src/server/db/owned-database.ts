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

/**
 * `uloggd_backend` with an owner's identity. It has no RLS bypass and inherits
 * nothing from `uloggd_authenticated`, so it sees only what the owner-bound
 * `backend_owned_*` policies give it (0106: the owner's screenshots, drafts,
 * diary images and imports, in any state, for every command) and what its own
 * grants and functions allow. Use it only with an identity the server
 * established, never one taken from a request body: the session (account
 * deletion, the Steam, Twitch and Xbox callbacks, the Xbox sync), the Xbox
 * presence of a profile whose owner left it on (the same sync, for the
 * profile's own account, docs/operations/xbox-live.md), the media and import uploader,
 * and a claimed push job's recipient (one removed screenshot's `media_kind`,
 * docs/operations/web-push.md). The callback runs fixed queries; a new caller
 * names itself here.
 */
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
