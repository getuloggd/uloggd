import { apiRoute } from "@/server/api/route";
import {
  PublicFetchError,
  resolvePublicAddresses,
} from "@/server/net/public-fetch";
import { requestSiteHosts } from "@/shared/security/content-security-policy";
import {
  devOverrideInputSchema,
  type DevOverrideResponse,
} from "@/features/arcade/contracts";
import { parseOverrideUrl } from "@/features/arcade/url-rules";
import { readDevOverride } from "@/features/arcade/server/readers";
import {
  claimOverrideLookup,
  clearDevOverride,
  setDevOverride,
} from "@/features/arcade/server/arcade-calls";
import { appIdFrom, bodyOf } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The owner's development URL (`arcade.md` 7): one per app, for 24 hours,
 * that only its owner opens in the player, with what a base release of the
 * same app may ask for. Session only, never cached; the database decides
 * who may read, save or clear it, and says which rule refused. The URL is
 * never fetched from here and never logged.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }): Promise<DevOverrideResponse> => {
    const appId = appIdFrom(request);
    return {
      data: { override: await db((client) => readDevOverride(client, appId)) },
    };
  },
});

/**
 * Saves the development URL, or saves it again to renew its 24 hours (20
 * saves per app a day).
 *
 * The address check resolves a name somebody typed, from this replica, so it
 * runs only for the owner of the app on a session that passed its second
 * factor: the read before it refuses anyone else as the database would, and
 * the write after it checks all of it again. A signed-in stranger never gets
 * a replica to look a name up. A public host has to resolve to public
 * addresses only, as a release's does before it is fetched; loopback is the
 * owner's own machine and is not looked up at all.
 *
 * The 20 saves are claimed by the write, after every check passes, so a
 * refused name costs the owner no save, and a session spends no key bucket.
 * The lookups have a ceiling of their own instead (0130): 60 an hour per
 * account, claimed in the database before the name is resolved, whatever
 * the lookup then finds. With open publishing anyone may become an owner,
 * so the read and the second factor alone no longer bound how often a
 * replica looks a name up. The claim also refuses, before any lookup, what
 * the save would: a ban, a publisher block.
 */
export const PUT = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, identity, db }): Promise<DevOverrideResponse> => {
    const appId = appIdFrom(request);
    const asked = await bodyOf(request, devOverrideInputSchema);

    await db((client) => readDevOverride(client, appId));
    // The flag the database reads for its own `mfa_required` is this one,
    // set from the same session, so the write would refuse it anyway: this
    // only keeps the lookup below from running for a session that owes it.
    if (identity.kind !== "session" || !identity.mfaVerified)
      throw arcadeFailure("mfa_required");

    const verdict = parseOverrideUrl(asked.url, {
      siteHost: requestSiteHosts(
        request.headers,
        new URL(request.url).hostname,
      ),
    });
    if (!verdict.ok) throw arcadeFailure(verdict.reason, { field: "url" });
    if (!verdict.loopback) {
      // Its own transaction, committed before the lookup: a lookup that
      // fails, or a save refused after it, still counts.
      await db((client) => claimOverrideLookup(client, appId));
      try {
        await resolvePublicAddresses(new URL(verdict.href).hostname);
      } catch (error) {
        if (!(error instanceof PublicFetchError)) throw error;
        throw arcadeFailure(
          error.code === "address_refused" ? "url_denied" : "url_invalid",
          { field: "url" },
        );
      }
    }

    const override = await db((client) =>
      setDevOverride(client, appId, asked.release_id, verdict.href),
    );
    return { data: { override } };
  },
});

/** Clears it; nothing to clear is not an error. Never limited. */
export const DELETE = apiRoute({
  sessionOnly: true,
  bucket: "write",
  noStore: true,
  refusal: arcadeRefusal,
  handle: async ({ request, db }): Promise<DevOverrideResponse> => {
    const appId = appIdFrom(request);
    await db((client) => clearDevOverride(client, appId));
    return { data: { override: null } };
  },
});
