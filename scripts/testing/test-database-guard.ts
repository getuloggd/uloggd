/**
 * Decides whether a test may connect to a database or Redis.
 *
 * Fail closed. `.env.local` holds the production connection strings, and most
 * test entry points load it, so a run that forgot to export the local fixture
 * would otherwise write test rows into production. A connection is accepted
 * only when every one of these holds:
 *
 * - `ULOGGD_ALLOW_TEST_DATABASE=1` says the run is a test run on purpose;
 * - the URL parses, every host a client could take from it is loopback (the
 *   URL's own and any `host` or `hostaddr` query parameter, see
 *   `connectionHosts`) and, for PostgreSQL, the database's name says it is
 *   for tests (test, fixture, e2e, rehearsal, ...);
 * - nothing about it looks like production: a known production host or
 *   domain, a production database name, or the same host as a connection the
 *   production configuration names.
 *
 * The flag is necessary, never sufficient: production stays refused with it.
 *
 * The same file holds the rule for provider credentials (`WITHHELD_CREDENTIALS`
 * below): a database guard alone let e2e uploads reach the production bucket.
 *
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

/**
 * Query parameters that name where a connection goes. pg reads its host from
 * a `host` parameter before the URL's own (pg-connection-string), so
 * `postgres://u@127.0.0.1:5549/x_test?host=remote.example.net` connects to
 * remote.example.net, and a socket path there connects to that socket;
 * libpq tools also read `hostaddr`, and `service`, which names a host in a
 * file this guard cannot see. Matched in any case, so a spelling a client
 * ignores is refused rather than reasoned about.
 */
const HOST_PARAMETERS = new Set(["host", "hostaddr"]);
const SERVICE_PARAMETER = "service";

/**
 * Every host a client could connect to from `url`, lowercased: the URL's own
 * and each host parameter's value. A connection is local only when all of
 * them are; an empty or repeated parameter, a list or a socket path is not
 * loopback, so each is refused.
 */
function connectionHosts(url: URL) {
  const hosts = [url.hostname.toLowerCase()];
  for (const [name, value] of url.searchParams)
    if (HOST_PARAMETERS.has(name.toLowerCase()))
      hosts.push(value.toLowerCase());
  return hosts;
}

function namesService(url: URL) {
  return [...url.searchParams.keys()].some(
    (name) => name.toLowerCase() === SERVICE_PARAMETER,
  );
}

/**
 * Host and database only, and the host parameters, which are where the
 * connection really goes: a refusal must never print a password (which can
 * also be a query parameter).
 */
function describe(url: URL) {
  const database = url.pathname.replace(/^\//, "");
  const redirected = [...url.searchParams]
    .filter(([name]) => HOST_PARAMETERS.has(name.toLowerCase()))
    .map(([name, value]) => `${name}=${value}`);
  return `${url.hostname}${url.port ? `:${url.port}` : ""}${database ? `/${database}` : ""}${redirected.length ? ` (${redirected.join(", ")})` : ""}`;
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
    if (!url) continue;
    for (const host of connectionHosts(url))
      if (host && !LOOPBACK.has(host)) hosts.add(host);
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
  // Every host the client could use, not only the URL's (`connectionHosts`).
  const hosts = connectionHosts(url);
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  const text = value.toLowerCase();

  // Production first, and regardless of the flag.
  if (
    hosts.some((host) =>
      PRODUCTION_HOSTS.some((pattern) => pattern.test(host)),
    ) ||
    text.includes("uloggd.com")
  )
    return {
      ok: false,
      reason: `${describe(url)} is a production host`,
    };
  if (hosts.some((host) => options.productionHosts?.has(host)))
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
  if (namesService(url))
    return {
      ok: false,
      reason: `${describe(url)} names a service, whose host this guard cannot see`,
    };
  if (!hosts.every((host) => LOOPBACK.has(host)))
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

export const TEST_CREDENTIAL_REFUSAL =
  "Refusing to run tests with a production credential.";

/**
 * Given where a server needs some value to start. No provider accepts it, so
 * a call fails at the provider instead of acting with production's account.
 */
export const INERT_CREDENTIAL = "withheld-by-the-test-guard";

/** The auth secret every test run signs with; never production's. */
export const TEST_AUTH_SECRET =
  "uloggd-test-runs-sign-with-this-never-production";

/**
 * Credentials that let a test run write to, or spend from, an external
 * production service, and what each becomes when the shell and
 * `.env.test.local` do not set it: empty (the feature is off), or inert where
 * the server refuses to start without a value.
 */
export const WITHHELD_CREDENTIALS: Readonly<Record<string, string>> = {
  // Uploads, their rollbacks and the media_delete_queue drain after every
  // /api/v1 write put and delete objects in the bucket.
  SQUARE_BLOB_ACCESS_KEY_ID: "",
  SQUARE_BLOB_SECRET_ACCESS_KEY: "",
  // Signs pushes to real devices; the dispatch route and worker need both.
  VAPID_PRIVATE_KEY: "",
  PUSH_DISPATCH_SECRET: "",
  // The retired Arcade's signing keys and dispatch secret (the feature was
  // removed on 2026-12-01): no code reads them, but production environments
  // may still hold them until the owner deletes them, so a run never sees them.
  ARCADE_ID_KEYS: "",
  ARCADE_DISPATCH_SECRET: "",
  // The production key's Steam Web API quota; the feature is optional.
  STEAM_API_KEY: "",
  // Deploys and replica environments, the edge, and legacy hosts that still
  // accept writes. Nothing under test needs them, wherever they are kept.
  SQUARE_TOKEN: "",
  CLOUDFLARE_API_TOKEN: "",
  SUPABASE_SECRET_KEY: "",
  IMGCHEST_API_KEY: "",
  // Better Auth does not start without these (`getAuth`, the Twitch
  // provider): email sent from the production sender, and app tokens minted
  // on the production Twitch client.
  RESEND_API_KEY: INERT_CREDENTIAL,
  TWITCH_CLIENT_SECRET: INERT_CREDENTIAL,
  // Signs session cookies, two-factor challenges and email verification
  // tokens, and encrypts TOTP secrets: with production's, a test run (or an
  // agent writing a spec) could mint tokens production accepts. Test runs
  // share this fixed value instead, so the E2E server and Playwright's
  // workers agree; Better Auth needs at least 32 characters.
  BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
};

/**
 * What each withheld credential becomes in a test run. `env` is what the
 * shell and `.env.test.local` set, read before `.env.local` is applied (after
 * it, a production value could not be told apart); `production` holds the
 * parsed production files. A value already set is kept, unless it is the
 * production value itself: exported or copied, it is still production's
 * account, so it is refused. Returns the values to set, and the names the
 * production files would have supplied, for the notice. Never a value.
 */
export function withheldCredentials(
  env: Record<string, string | undefined>,
  production: Array<Record<string, string | undefined>>,
) {
  const values: Record<string, string> = {};
  const withheld: string[] = [];
  for (const [name, replacement] of Object.entries(WITHHELD_CREDENTIALS)) {
    const productionValues = production
      .map((file) => file[name]?.trim())
      .filter(Boolean);
    const given = env[name];
    if (given === undefined) {
      values[name] = replacement;
      if (productionValues.length) withheld.push(name);
    } else if (given.trim() && productionValues.includes(given.trim()))
      throw new Error(
        `${TEST_CREDENTIAL_REFUSAL} ${name} has the value the production configuration uses.`,
      );
  }
  return { values, withheld };
}
