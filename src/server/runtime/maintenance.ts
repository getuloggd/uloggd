import { timingSafeEqual } from "node:crypto";

/** Operations may inspect a candidate while public traffic remains frozen. */
export function maintenanceBlocked(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
) {
  if (env.ULOGGD_MAINTENANCE !== "1") return false;
  const expected = env.ULOGGD_MAINTENANCE_SECRET;
  const supplied = headers.get("x-uloggd-maintenance");
  if (!expected || expected.length < 32 || !supplied || supplied.length > 256)
    return true;
  const a = Buffer.from(expected),
    b = Buffer.from(supplied);
  return a.length !== b.length || !timingSafeEqual(a, b);
}
