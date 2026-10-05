import { probeHealth } from "@/server/health/health-check";
import { authDatabaseAnswers } from "@/server/health/health-probes";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Whether authentication's database dependency answers. */
export function GET() {
  return probeHealth(authDatabaseAnswers);
}
