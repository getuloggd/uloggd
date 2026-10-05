# Test database guard

`.env.local` holds the production connection strings, and most test entry points load it. Without a guard, a run that forgot to export the local fixture wrote test rows into production (and the Redis tests wrote keys into production Redis). The guard makes that impossible by default.

## Rule

Before anything opens a connection, every connection variable a test can read (`DATABASE_URL`, `DIRECT_URL`, `CATALOG_DATABASE_URL`, `CATALOG_TEST_DATABASE_URL`, `AUTH_TEST_DATABASE_URL`, `SOURCE_DATABASE_URL`, `REDIS_URL`, `REDIS_TEST_URL`) that is set must be:

1. **Not production**, checked first and regardless of any flag: not a production host or domain (`uloggd.com`, `*.squareweb.app`, `*.squarecloud.app`, Supabase), not a production database name (`uloggd_final*`, ...), and not a host named by the production configuration (`.env.production*`, `.env.local`).
2. Allowed explicitly by `ULOGGD_ALLOW_TEST_DATABASE=1`.
3. On a loopback host (`localhost`, `127.0.0.1`, `::1`).
4. For PostgreSQL, a database whose name says it is for tests (`test`, `fixture`, `e2e`, `ci`, `rehearsal`, `scratch`).

Anything ambiguous (unparseable, no host, remote, unknown protocol) is refused. The flag is necessary, never sufficient. A refusal ends the run with:

```
Refusing to run database tests against a non-test database. DIRECT_URL: <host:port/db> is a production host.
```

It names the variable and the host, never the credentials.

## Where it runs

- `npm run test:db` preloads `scripts/testing/require-test-database.ts` in every test process, and every `tests/db/*.test.mts` imports it on its first line, so a file run on its own is guarded too.
- `playwright.config.ts` runs it before a fixture connects or the E2E server starts.
- `tests/e2e/fixtures/account.ts`, `tests/db/harness.mts`, `tests/helpers/real-redis.mts` and `npm run e2e:clean` run it themselves.
- A unit test (`tests/unit/server/testing/test-database-guard.test.mts`) fails if any of these stops calling it.

## Running tests locally

Put local test connections in `.env.test.local` (git-ignored; loaded before `.env.local`, and dotenv never overrides an earlier value). Give an empty value to any connection the run does not need, so the production value from `.env.local` is never picked up:

```dotenv
ULOGGD_ALLOW_TEST_DATABASE=1
DATABASE_URL=postgresql://uloggd_test@127.0.0.1:5549/legacy_fixture
DIRECT_URL=postgresql://uloggd_test@127.0.0.1:5549/legacy_fixture
CATALOG_DATABASE_URL=postgresql://uloggd_test@127.0.0.1:5549/uloggd_catalog_test
CATALOG_TEST_DATABASE_URL=postgresql://uloggd_test@127.0.0.1:5549/uloggd_catalog_test
AUTH_TEST_DATABASE_URL=
SOURCE_DATABASE_URL=
REDIS_URL=
REDIS_TEST_URL=
```

Exported shell variables win over both files. With Redis empty, the Redis-backed tests skip instead of borrowing production.

`npm run e2e:clean` is test tooling and is guarded like the rest: it cannot clean production. Removing leftover fixture accounts from production would be a deliberate operation, not a test command.
