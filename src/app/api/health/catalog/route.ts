import { probeHealth } from "@/server/health/health-check";
import { catalogAnswers } from "@/server/health/health-probes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whether the local game catalogue answers. Never IGDB, never Redis. */
export function GET() {
  return probeHealth(catalogAnswers);
}
