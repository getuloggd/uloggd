import "server-only";
import type { PoolClient } from "pg";
import { withRequestDatabase } from "@/server/db/request-context";

export async function asOwner<T>(
  profileId: string | null,
  run: (client: PoolClient) => Promise<T>,
  mfaVerified = false,
  passkeyVerified = false,
): Promise<T> {
  return withRequestDatabase(
    profileId ? { profileId, mfaVerified, passkeyVerified } : null,
    run,
  );
}
