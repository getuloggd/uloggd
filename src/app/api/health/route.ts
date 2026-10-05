import { healthResponse } from "@/server/health/health-check";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * The web/API process itself. Answering is the check: no database, Redis,
 * media or IGDB call, so this stays up for as long as the process can serve.
 */
export function GET() {
  return healthResponse("ok");
}
