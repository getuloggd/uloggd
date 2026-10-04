import "server-only";
import { apiPool } from "@/server/db/pool";
import { RATE_CEILINGS as CEILING, type RateBucket } from "./api-rate-policy";

export type { RateBucket } from "./api-rate-policy";

const WINDOW = "1 hour";

export type RateVerdict = {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetAt: Date;
};

type ClaimRow = { allowed: boolean; remaining: number; reset_at: string };

export async function claimRate(
  keyId: string,
  bucket: RateBucket,
): Promise<RateVerdict> {
  const row = (
    await apiPool().query<ClaimRow>(
      "select * from public.claim_api_rate_limit(key_ref=>$1,bucket_name=>$2,allowance=>$3,window_size=>$4::interval)",
      [keyId, bucket, CEILING[bucket], WINDOW],
    )
  ).rows[0];
  if (!row) throw new Error("rate limit unavailable");

  return {
    allowed: row.allowed,
    limit: CEILING[bucket],
    remaining: row.remaining,
    resetAt: new Date(row.reset_at),
  };
}

export function rateHeaders(verdict: RateVerdict): Record<string, string> {
  return {
    "X-RateLimit-Limit": String(verdict.limit),
    "X-RateLimit-Remaining": String(verdict.remaining),
    "X-RateLimit-Reset": String(Math.floor(verdict.resetAt.getTime() / 1000)),
  };
}

export function retryAfterSeconds(verdict: RateVerdict) {
  return Math.max(
    1,
    Math.ceil((verdict.resetAt.getTime() - Date.now()) / 1000),
  );
}
