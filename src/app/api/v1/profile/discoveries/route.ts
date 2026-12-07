import { jsonBody, requireOneOf } from "@/server/api/body";
import { apiRoute } from "@/server/api/route";
import { claimDiscovery } from "@/features/badges/server/badge-read";
import { DISCOVERY_KINDS } from "@/features/badges/badge-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Something the caller found in the browser, for a secret badge (migration
 * 0166): a page that does not exist, the Konami code, the branding page.
 * Recorded once per person; `new` says whether this was the first time.
 * Only the kinds of the list.
 */
export const POST = apiRoute({
  scope: "profile.write",
  bucket: "write",
  handle: async ({ request, db }) => {
    const body = await jsonBody(request);
    const kind = requireOneOf(body, "kind", DISCOVERY_KINDS);
    return { data: await db((client) => claimDiscovery(client, kind)) };
  },
});
