import { apiRoute } from "@/server/api/route";
import {
  suggestPeople,
  suggestionTerm,
} from "@/features/search/server/people-suggest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The people an `@` in a text field offers (`docs/architecture/rich-text.md`
 * section 5), and deliberately not v1: its ranking follows the editor that
 * asks, and publishing it would make that ranking a contract. An integration
 * looking for people has `GET /api/v1/search/people`.
 *
 * Only a signed-in session asks, since only someone writing has an `@` to
 * fill in; a key is refused outright, and a session still owing its second
 * factor is nobody. Like the site's other reads it spends no allowance of its
 * own. The answer is ranked by whom the viewer follows and filtered by whom
 * they have blocked, so nothing between may keep it.
 */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  personal: () => true,
  handle: async ({ request, identity, db }) => {
    const term = suggestionTerm(request);
    if (!term) return { data: [] };
    return {
      data: await db((client) =>
        suggestPeople(client, identity.profileId, term),
      ),
    };
  },
});
