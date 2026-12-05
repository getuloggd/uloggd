# Test database guard

`.env.local` holds the production connection strings, and most test entry points load it. Without a guard, a run that forgot to export the local fixture wrote test rows into production (and the Redis tests wrote keys into production Redis). The guard makes that impossible by default.

## Rule

Before anything opens a connection, every connection variable a test can read (`DATABASE_URL`, `DIRECT_URL`, `CATALOG_DATABASE_URL`, `CATALOG_TEST_DATABASE_URL`, `AUTH_TEST_DATABASE_URL`, `SOURCE_DATABASE_URL`, `REDIS_URL`, `REDIS_TEST_URL`) that is set must be:

1. **Not production**, checked first and regardless of any flag: not a production host or domain (`uloggd.com`, `*.squareweb.app`, `*.squarecloud.app`, Supabase), not a production database name (`uloggd_final*`, ...), and not a host named by the production configuration (`.env.production*`, `.env.local`).
2. Allowed explicitly by `ULOGGD_ALLOW_TEST_DATABASE=1`.
3. On a loopback host (`localhost`, `127.0.0.1`, `::1`), and that means every host the URL can send a client to: its own and each `host` or `hostaddr` query parameter, whose names are matched in any case. pg connects to a `host` parameter before the URL's host, so `postgresql://u@127.0.0.1:5549/legacy_fixture?host=db.example.net` goes to `db.example.net`, and passed this rule while it read only the hostname. A socket path, an empty value or a list is not loopback, and a `service` parameter (a host in a file the guard cannot see) is refused. The production checks of rule 1 read the parameters too. `loopbackPostgres` in `src/server/db/postgres-tls.js` applies the same reading to TLS (a loopback URL that names a remote host keeps verified TLS) and to the scripts that only accept a local database (`scripts/db/export-baseline.mts`, the Qirvox benchmarks).
4. For PostgreSQL, a database whose name says it is for tests (`test`, `fixture`, `e2e`, `ci`, `rehearsal`, `scratch`).

Anything ambiguous (unparseable, no host, remote, unknown protocol) is refused. The flag is necessary, never sufficient. A refusal ends the run with:

```
Refusing to run database tests against a non-test database. DIRECT_URL: <host:port/db> is a production host.
```

It names the variable and the host, never the credentials.

## Provider credentials

Guarding the connections was not enough: `.env.local` also holds production's provider credentials, and a browser QA run once sent its e2e uploads to the production Square Blob bucket. So the same loader settles these credentials after `.env.test.local` and before `.env.local` is applied, and a test run holds one only when the shell or `.env.test.local` sets it:

| Credential                                                                        | Why a test run must not hold production's                                                                                     | Without a test value of its own                                                                                                             |
| --------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `SQUARE_BLOB_ACCESS_KEY_ID`, `SQUARE_BLOB_SECRET_ACCESS_KEY`                      | Uploads, their rollbacks and the `media_delete_queue` drain after every `/api/v1` write put and delete objects in the bucket  | Empty: an upload is refused before anything is stored (`upload_unavailable` or `upload_failed`), and the specs skip their real-upload steps |
| `VAPID_PRIVATE_KEY`, `PUSH_DISPATCH_SECRET`                                       | They sign pushes to real devices                                                                                              | Empty: `/api/push/dispatch` answers 503 and the launcher's push worker does not start                                                       |
| `STEAM_API_KEY`                                                                   | The production key's Steam Web API quota                                                                                      | Empty: Steam still connects, without the name and current game, as designed                                                                 |
| `SQUARE_TOKEN`, `CLOUDFLARE_API_TOKEN`, `SUPABASE_SECRET_KEY`, `IMGCHEST_API_KEY` | Deploys and replica environments, the edge, legacy hosts that still accept writes                                             | Empty                                                                                                                                       |
| `XBOX_PRIVATE_KEY`, `XBOX_PREVIOUS_PRIVATE_KEY`, `XBOX_TOKEN_KEYS`                | The certificate key signs as uloggd at Microsoft; the token keys open the refresh tokens production stored                    | Empty: the Xbox link is off, and Conectar says it is unavailable                                                                            |
| `RESEND_API_KEY`                                                                  | Email from the production sender (fixture addresses bounce)                                                                   | Inert: `getAuth` does not start without a value; a send fails at Resend and nothing is delivered                                            |
| `TWITCH_CLIENT_SECRET`                                                            | App tokens minted on the production Twitch client (live status on profiles; IGDB itself is only called by the catalogue sync) | Inert: Better Auth's Twitch provider needs a value; Twitch refuses it and live status shows nothing                                         |

- **Not set by the shell or `.env.test.local`**: set by the loader, empty or to the inert value `withheld-by-the-test-guard`. dotenv and Next's own env loading never override a variable that is already set, empty included, and child processes inherit it (the E2E server, Playwright's workers, each `node --test` file). One line names what production would have supplied: `Test environment: production credentials withheld (...)`.
- **Set by the shell or `.env.test.local`**: kept, so a test account (a test bucket, a test Twitch application) works.
- **Set to the value the production files hold**, copied into `.env.test.local` or exported: refused, naming the variable, never the value.

`BETTER_AUTH_SECRET` is replaced, not kept: a test run signs with the fixed `TEST_AUTH_SECRET` (`scripts/testing/test-database-guard.ts`), shared by the E2E server and Playwright's workers, unless `.env.test.local` sets a test value of its own. Production's would let a test run mint email verification tokens and two-factor challenges that production accepts, and read the TOTP secrets it encrypts (changed on 2026-10-14; it used to be kept as "signs this server's own cookies").

Kept on purpose, because none writes to or spends from a service in a test run: the TLS material of the guarded connections, `TURNSTILE_SECRET_KEY`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_SECRET` and `IGDB_WEBHOOK_SECRET`. A unit test fails when a secret in `scripts/deploy/production-env.mjs` is in none of these lists, so a new provider needs a decision here before it can reach a test run.

## Where it runs

- `npm run test:db` preloads `scripts/testing/require-test-database.ts` in every test process, and every `tests/db/*.test.mts` imports it on its first line, so a file run on its own is guarded too.
- `playwright.config.ts` runs it before a fixture connects or the E2E server starts.
- `tests/e2e/fixtures/account.ts`, `tests/db/harness.mts`, `tests/helpers/real-redis.mts` and `npm run e2e:clean` run it themselves.
- A unit test (`tests/unit/server/testing/test-database-guard.test.mts`) fails if any of these stops calling it, and `tests/unit/server/testing/load-test-environment.test.mts` runs the loader against throwaway env files to check what a run finally sees.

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

To exercise a provider for real, give the run its own credential here, never production's (that is refused). Real uploads, for instance, need a test bucket's `SQUARE_BLOB_ACCESS_KEY_ID` and `SQUARE_BLOB_SECRET_ACCESS_KEY` (with `SQUARE_BLOB_ENDPOINT` and `SQUARE_BLOB_BUCKET` if they differ); its images are served from the `NEXT_PUBLIC_MEDIA_BASE_URL` the build inlined, so they show broken unless that build used the test bucket's address.

`npm run e2e:clean` is test tooling and is guarded like the rest: it cannot clean production. Removing leftover fixture accounts from production would be a deliberate operation, not a test command.

## A local copy of production for an audit

Some checks need production's real texts, never production itself: the rich text audit and round trip (`docs/architecture/rich-text.md`). They run against a local copy, made in two steps:

1. `npm run db:portable:export` reads production (only when the owner asks for it) into `.migration-artifacts/` (git-ignored; `PORTABLE_DATABASE_DIR` names a folder of its own). The script prefers `SOURCE_DATABASE_URL` over `DIRECT_URL`, and `.env.local` still sets it to the provider production left in 2026 (it fails with "tenant/user ... not found"), so run it with `SOURCE_DATABASE_URL=` set empty to read the current `DIRECT_URL`.
2. `npm run db:portable:restore` with `TARGET_DATABASE_URL` naming an empty local database whose name passes the guard (`uloggd_rehearsal` on 127.0.0.1:5549). It ends with "Restored schema integrity differs" when the local PostgreSQL differs from production's; the rows are all there (their counts are checked first), and the copy stays local and read-only for the audit.

Then run the audit with `DIRECT_URL` pointing at that copy and `ULOGGD_ALLOW_TEST_DATABASE=1`. Delete the export folder and the database when done with them: they hold every account's data.
