/**
 * Decides whether a test may connect to a database or Redis.
 *
 * Fail closed. `.env.local` holds the production connection strings, and most
 * test entry points load it, so a run that forgot to export the local fixture
 * would otherwise write test rows into production. A connection is accepted
 * only when every one of these holds:
 *
 * - `ULOGGD_ALLOW_TEST_DATABASE=1` says the run is a test run on purpose;
 * - the URL parses, names a loopback host and, for PostgreSQL, a database
 *   whose name says it is for tests (test, fixture, e2e, rehearsal, ...);
 * - nothing about it looks like production: a known production host or
 *   domain, a production database name, or the same host as a connection the
 *   production configuration names.
 *
 * The flag is necessary, never sufficient: production stays refused with it.
 * Pure on purpose (no env reads, no files), so every rule is unit tested.
 */

export const TEST_DATABASE_REFUSAL =
  "Refusing to run database tests against a non-test database.";

/** The flag a run must set to touch any database at all. */
export const TEST_DATABASE_FLAG = "ULOGGD_ALLOW_TEST_DATABASE";

/**
 * Every variable a test, fixture or test script can read a connection from.
 * Checked whenever set, whether by the shell or by an env file.
 */
export const GUARDED_CONNECTION_VARIABLES = [
  "DATABASE_URL",
  "DIRECT_URL",
  "CATALOG_DATABASE_URL",
  "CATALOG_TEST_DATABASE_URL",
  "AUTH_TEST_DATABASE_URL",
  "SOURCE_DATABASE_URL",
  "REDIS_URL",
  "REDIS_TEST_URL",
] as const;

/** Hosts and domains that only ever serve production. */
const PRODUCTION_HOSTS = [
  /(^|\.)uloggd\.com$/i,
  /(^|\.)squareweb\.app$/i,
  /(^|\.)squarecloud\.app$/i,
  /(^|\.)supabase\.(co|com)$/i,
];
/** Database names production uses or has used. */
const PRODUCTION_DATABASES = [/^uloggd_final/i, /^uloggd_prod/i, /^uloggd$/i];
const LOOPBACK = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
/** A word in the name that says the database exists for tests. */
const TEST_DATABASE_NAME =
  /(^|[_-])(test|tests|testing|fixture|fixtures|e2e|ci|rehearsal|scratch)([_-]|$)/i;

export type GuardVerdict = { ok: true } | { ok: false; reason: string };

/** Host and database only: a refusal must never print a password. */
function describe(url: URL) {
  const database = url.pathname.replace(/^\//, "");
  return `${url.hostname}${url.port ? `:${url.port}` : ""}${database ? `/${database}` : ""}`;
}

function parse(value: string) {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

/**
 * Hosts the production configuration connects to (from `.env.production*`
 * and `.env.local`), minus loopback: a local URL there is a developer's
 * setup, not production.
 */
export function productionHostsFrom(values: Array<string | undefined>) {
  const hosts = new Set<string>();
  for (const value of values) {
    const url = value ? parse(value) : null;
    if (url?.hostname && !LOOPBACK.has(url.hostname.toLowerCase()))
      hosts.add(url.hostname.toLowerCase());
  }
  return hosts;
}

export function checkTestConnection(
  value: string,
  options: { flag: string | undefined; productionHosts?: Set<string> },
): GuardVerdict {
  const url = parse(value);
  if (!url || !url.hostname)
    return { ok: false, reason: "the connection string has no readable host" };
  const host = url.hostname.toLowerCase();
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const text = value.toLowerCase();

  // Production first, and regardless of the flag.
  if (
    PRODUCTION_HOSTS.some((pattern) => pattern.test(host)) ||
    text.includes("uloggd.com")
  )
    return {
      ok: false,
      reason: `${describe(url)} is a production host`,
    };
  if (options.productionHosts?.has(host))
    return {
      ok: false,
      reason: `${describe(url)} is a host the production configuration uses`,
    };
  if (PRODUCTION_DATABASES.some((pattern) => pattern.test(database)))
    return {
      ok: false,
      reason: `${describe(url)} is a production database name`,
    };

  if (options.flag !== "1")
    return {
      ok: false,
      reason: `${TEST_DATABASE_FLAG}=1 is not set`,
    };
  if (!LOOPBACK.has(host))
    return {
      ok: false,
      reason: `${describe(url)} is not a local host`,
    };

  const protocol = url.protocol.replace(/:$/, "").toLowerCase();
  if (protocol === "postgres" || protocol === "postgresql") {
    if (!database || !TEST_DATABASE_NAME.test(database))
      return {
        ok: false,
        reason: `${describe(url)} does not name a test database`,
      };
    return { ok: true };
  }
  if (protocol === "redis" || protocol === "rediss") return { ok: true };
  return {
    ok: false,
    reason: `${describe(url)} uses an unknown protocol`,
  };
}

/**
 * Checks every guarded variable that is set and throws on the first refusal,
 * naming the variable. An empty environment passes: with no connection the
 * suites skip their database tests, and nothing can be written anywhere.
 */
export function assertTestEnvironment(
  env: Record<string, string | undefined>,
  productionHosts: Set<string> = new Set(),
) {
  for (const name of GUARDED_CONNECTION_VARIABLES) {
    const value = env[name];
    if (!value) continue;
    const verdict = checkTestConnection(value, {
      flag: env[TEST_DATABASE_FLAG],
      productionHosts,
    });
    if (!verdict.ok)
      throw new Error(`${TEST_DATABASE_REFUSAL} ${name}: ${verdict.reason}.`);
  }
}
