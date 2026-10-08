import { NextResponse } from "next/server";
import { catalogSearchStatus } from "@/features/catalog/server/persistent-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Which engine this worker's catalogue search uses, the state of its Qirvox
 * index, and its counters since the last summary: paths, fallbacks by
 * reason, latencies. Never queries, never people. Each worker answers for
 * itself.
 */
export function GET() {
  return NextResponse.json(catalogSearchStatus(), {
    headers: { "Cache-Control": "no-store" },
  });
}
