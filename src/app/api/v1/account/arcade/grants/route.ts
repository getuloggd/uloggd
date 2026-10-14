import { apiRoute } from "@/server/api/route";
import { readGrants } from "@/features/arcade/server/readers";
import { arcadeRefusal } from "@/features/arcade/server/refusals";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The games the caller let know who they are, for Settings > Arcade. */
export const GET = apiRoute({
  sessionOnly: true,
  bucket: "read",
  refusal: arcadeRefusal,
  handle: async ({ db }) => ({ data: await db(readGrants) }),
});
