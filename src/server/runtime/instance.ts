import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import cluster from "node:cluster";

/**
 * Who this process is, for logs, metrics and health only.
 *
 * uloggd runs as N identical replicas behind Square Cloud's load balancer
 * (docs/operations/horizontal-scaling.md). Nothing a replica does may depend
 * on which one it is: these values describe a process to whoever operates
 * it and are never read by product code, authorisation, routing or feature
 * decisions (scripts/maintenance/check-architecture.mjs enforces where they
 * may be read). Every field is optional; a replica without them works the
 * same.
 *
 *   ULOGGD_INSTANCE_ID     the Square Cloud application name of the replica
 *   ULOGGD_SQUARE_CLUSTER  the Square Cloud cluster it runs in
 *
 * Both are written per application by the deploy (scripts/deploy/replicas.mjs)
 * from Square Cloud's API, not typed by hand.
 */
export type InstanceInfo = {
  id: string | null;
  cluster: string | null;
  worker: number | null;
  pid: number;
};

const clean = (value: string | undefined) => {
  const trimmed = value?.trim();
  // Metadata, so bounded and plain: a name, not a payload.
  return trimmed && /^[\w.-]{1,64}$/.test(trimmed) ? trimmed : null;
};

export function instanceInfo(env = process.env): InstanceInfo {
  return {
    id: clean(env.ULOGGD_INSTANCE_ID),
    cluster: clean(env.ULOGGD_SQUARE_CLUSTER),
    worker: cluster.worker?.id ?? null,
    pid: process.pid,
  };
}

/** The fields a log line carries so it can be told apart from other replicas'. */
export function instanceFields() {
  const info = instanceInfo();
  return { instance: info.id ?? undefined, worker: info.worker ?? undefined };
}

export type BuildInfo = {
  commit: string | null;
  builtAt: string | null;
  version: string | null;
  qirvox: string | null;
};

let build: BuildInfo | undefined;

/**
 * The artifact this process runs: written once by the packaging step
 * (scripts/deploy/package-square.sh) into the standalone tree, so every
 * replica of one deploy reports the same commit. Absent in development.
 */
export function buildInfo(): BuildInfo {
  if (build) return build;
  try {
    const parsed = JSON.parse(
      readFileSync(join(process.cwd(), "build-info.json"), "utf8"),
    ) as Partial<BuildInfo>;
    build = {
      commit: typeof parsed.commit === "string" ? parsed.commit : null,
      builtAt: typeof parsed.builtAt === "string" ? parsed.builtAt : null,
      version: typeof parsed.version === "string" ? parsed.version : null,
      qirvox: typeof parsed.qirvox === "string" ? parsed.qirvox : null,
    };
  } catch {
    build = { commit: null, builtAt: null, version: null, qirvox: null };
  }
  return build;
}
