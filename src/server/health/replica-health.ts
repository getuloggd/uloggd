/**
 * The health of one replica, for the deploy and for whoever operates it.
 *
 * /api/health stays what the external monitor reads: a fixed status word.
 * This one says what a replica can do and which build it runs, so a rolling
 * deploy can wait for each replica in turn and notice two running different
 * commits.
 *
 *   up        it serves everything: the product database, the catalogue,
 *             search, Redis, clip uploads
 *   degraded  it serves, with less: search on PostgreSQL while Qirvox warms
 *             or failed, Redis down while the fallbacks hold, clips refused
 *             because the uloggd-media module did not load or decode. Not a
 *             reason to stop a deploy or take the replica out.
 *   down      it cannot serve: the product database or the catalogue does
 *             not answer. Every replica shares them, so this is rarely one
 *             replica's fault, and a deploy stops rather than spread it.
 *             Also down when the catalogue lacks a table this build writes,
 *             or the product database an object this build calls: the build
 *             went out before its migration, and what needs it fails. Then
 *             it is the build's fault, and the deploy stops at the first
 *             replica for that reason.
 *
 * Pure (the probes are passed in), so the rules are tested without a
 * database. Nothing secret: no hosts, no errors, no connection strings.
 */
export type ReplicaStatus = "up" | "degraded" | "down";

export type ReplicaChecks = {
  database: boolean;
  /**
   * The product database has the object of every migration this build
   * needs (PRODUCT_SCHEMA in health-probes.ts).
   */
  databaseSchema: boolean;
  catalog: boolean;
  /** Every catalogue table this build writes exists (health-probes.ts). */
  catalogSchema: boolean;
  /** null when Redis is not configured. */
  redis: boolean | null;
  search: {
    engine: "qirvox" | "postgres";
    /** The Qirvox index's state, null when the engine is PostgreSQL. */
    index: string | null;
  };
  /**
   * The uloggd-media module loaded and both its decoders passed their self
   * test (src/integrations/media-native/native.ts): clips can be uploaded.
   * Optional so the shape of a replica on an earlier build still checks.
   */
  clips?: boolean;
};

export function classifyReplica(checks: ReplicaChecks): ReplicaStatus {
  if (
    !checks.database ||
    !checks.databaseSchema ||
    !checks.catalog ||
    !checks.catalogSchema
  )
    return "down";
  if (checks.redis === false) return "degraded";
  if (checks.search.engine === "qirvox" && checks.search.index !== "ready")
    return "degraded";
  if (checks.clips === false) return "degraded";
  return "up";
}
