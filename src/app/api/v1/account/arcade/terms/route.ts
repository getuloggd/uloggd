import { apiRoute } from "@/server/api/route";
import { ARCADE_DEVELOPER_TERMS_VERSION } from "@/features/legal/legal-content";
import {
  termsAcceptRequestSchema,
  type TermsAcceptResponse,
} from "@/features/arcade/contracts";
import { acceptArcadeTerms } from "@/features/arcade/server/arcade-calls";
import { bodyOf } from "@/features/arcade/server/route-input";
import {
  arcadeFailure,
  arcadeRefusal,
} from "@/features/arcade/server/refusals";
import { arcadeTermsSha256 } from "@/features/arcade/server/terms";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The version named is the one input a `terms_required` here is about. */
const notCurrent = () =>
  arcadeFailure("terms_required", { field: "terms_version" });

function termsRefusal(error: unknown) {
  const refusal = arcadeRefusal(error);
  return refusal?.extra?.reason === "terms_required" ? notCurrent() : refusal;
}

/**
 * Accepts the Arcade developer terms again, after they changed (0130), so
 * the account can submit and go live once more without enabling anything.
 * Session only, as every Arcade write that is the developer's own: a key
 * never accepts terms for a person. The body names the version the
 * developer read; the hash is of the text this build shows, worked out
 * here, so a client never vouches for a text it was not shown. A build
 * that shows another version than the one named (a deploy half done)
 * refuses rather than record this text under that version's name. The
 * database checks the rest (the current version, the second factor, a ban)
 * and counts ten a day.
 */
export const POST = apiRoute({
  sessionOnly: true,
  bucket: "write",
  refusal: termsRefusal,
  handle: async ({ request, db }): Promise<TermsAcceptResponse> => {
    const asked = await bodyOf(request, termsAcceptRequestSchema);
    const sha256 = arcadeTermsSha256();
    if (!sha256 || asked.terms_version !== ARCADE_DEVELOPER_TERMS_VERSION)
      throw notCurrent();
    const terms = await db((client) =>
      acceptArcadeTerms(client, { version: asked.terms_version, sha256 }),
    );
    return { data: { terms } };
  },
});
