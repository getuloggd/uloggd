/**
 * The health of one replica, for the deploy and for whoever operates it.
 *
 * /api/health stays what the external monitor reads: a fixed status word.
 * This one says what a replica can do and which build it runs, so a rolling
 * deploy can wait for each replica in turn and notice two running different
 * commits.
 *
 *   up        it serves everything: the product database, the catalogue,
 *             search, Redis
 *   degraded  it serves, with less: search on PostgreSQL while Qirvox warms
 *             or failed, Redis down while the fallbacks hold. Not a reason
 *             to stop a deploy or take the replica out.
 *   down      it cannot serve: the product database or the catalogue does
 *             not answer. Every replica shares them, so this is rarely one
 *             replica's fault, and a deploy stops rather than spread it.
 *
 * Pure (the probes are passed in), so the rules are tested without a
 * database. Nothing secret: no hosts, no errors, no connection strings.
 */
export type ReplicaStatus = "up" | "degraded" | "down";

export type ReplicaChecks = {
  database: boolean;
  catalog: boolean;
  /** null when Redis is not configured. */
  redis: boolean | null;
  search: {
    engine: "qirvox" | "postgres";
    /** The Qirvox index's state, null when the engine is PostgreSQL. */
    index: string | null;
  };
};

export function classifyReplica(checks: ReplicaChecks): ReplicaStatus {
  if (!checks.database || !checks.catalog) return "down";
  if (checks.redis === false) return "degraded";
  if (checks.search.engine === "qirvox" && checks.search.index !== "ready")
    return "degraded";
  return "up";
}
