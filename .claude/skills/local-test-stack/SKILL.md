---
name: local-test-stack
description: Run uloggd locally for browser checks without touching production. Starts the local test PostgreSQL, serves the production build in test mode, runs Playwright specs, takes screenshots at phone and desktop widths with seeded signed-in accounts, and cleans up afterwards. Use for any visual check, E2E spec, or "does it work in the browser" question.
argument-hint: "[spec files or pages to check]"
---

# Local test stack

Start with `npm run agent:env`. It says whether this is the owner's Windows
workstation or a sandbox, whether `.env.test.local` and the local database
exist, and whether port 3100 is taken.

- **Sandbox without `.env.test.local`**: there is no test database here.
  Unit tests, typecheck, lint and the build work; DB tests skip and signed-in
  browser specs skip. Say so in your report; never point anything at a
  remote database to fill the gap.
- **Owner's workstation**: production credentials live in `.env.local`.
  Everything below goes through `scripts/testing/load-test-environment.ts`,
  which loads `.env.test.local` first and refuses any non-test connection.
  It also withholds production's provider credentials (Square Blob, push,
  email, Steam, Twitch) from `.env.local`, so real uploads and the other
  external writes are off unless `.env.test.local` gives a test credential
  (a production one copied there is refused; see
  `docs/operations/test-database-guard.md`). Never `source` or export
  `.env.local`, and never weaken the guard.

## 1. Database

The test PostgreSQL runs on 127.0.0.1:5549 from a portable install.

```bash
P=.migration-artifacts/tools/pgsql/bin
$P/pg_ctl.exe -D .migration-artifacts/vanilla/data status \
  || $P/pg_ctl.exe -D .migration-artifacts/vanilla/data -o "-p 5549" -l "$TEMP/pg.log" start
```

Start without `-w` (it can hang the shell on Windows), then check `status`.
If `.env.test.local` is missing, stop and ask the owner rather than inventing
values.

## 2. Free the port and old processes

A leftover server on 3100 answers from stale code, locks `.next/standalone`
(the next build fails with `EBUSY`) and holds `qirvox/node/*.node` (the
deploy's Linux napi build fails with `EPERM`).

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'playwright|next.*(dev|start)|standalone|start-server|serve-e2e' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

Only stop processes you or a previous test run started; another agent may be
using the server (ask the main session).

A worktree has no `.env.local` (on purpose), so `npm run build` there fails
collecting page data ("NEXT_PUBLIC_SITE_URL must be an absolute HTTP or
HTTPS origin"): the public values are inlined at build time. Typecheck, lint,
unit and DB tests work in a worktree; build and serve from the main checkout
after the merge, or for a browser check of a branch.

Stopping the background command that ran `npm run e2e:serve` (Claude Code's
TaskStop) ends only the shell: npm, tsx and `.next/standalone/server.js` live
on and keep 3100 and the standalone DLLs (the next build fails with `EPERM`
unlinking `sharp-win32-x64/lib/libvips-42.dll`). Check the port after
stopping, and end the whole tree from npm's process with
`taskkill /PID <npm pid> /T /F` or the command above. A PID read from
PowerShell in Git Bash ends in a carriage return: strip it (`tr -d '\r'`), or
taskkill answers that the process was not found and the server lives on.

## 3. Serve and run specs

Build once, serve it, run specs against it as many times as needed:

```bash
npm run build                    # Turbopack, as the deploy; after a source change; minutes, gigabytes
npm run e2e:serve                # in the background; guarded, ULOGGD_E2E=1, port 3100
npx playwright test tests/e2e/<a>.spec.ts tests/e2e/<b>.spec.ts --project=desktop-chromium
npx playwright test tests/e2e/<a>.spec.ts --project=mobile-chromium
```

Playwright's normal mode reuses the server on 3100. `npm run test:e2e:built`
also works but rebuilds on every invocation. While writing a spec,
`npm run test:e2e -- <spec>` starts Playwright's own dev server
(`next dev`, when 3100 is free) and picks up edits, but its first
hit on each route compiles for up to a minute and can fail on time alone.
Use the built server for anything you report. (Dev mode once failed on
`Can't resolve 'stream'` because `src/instrumentation.ts` let the Node-only
catalogue into the Edge bundle; keep its import inside the positive
`NEXT_RUNTIME === "nodejs"` block.)

- A few spec files per invocation, in the foreground; the whole suite at once
  is too heavy for this machine and gets killed.
- Never edit source while a run is in progress.
- If a run prints no "passed/failed" line, read the end of its output: the
  production guard aborts at config load with a clear message.
- Rebuild after every source change before believing a browser result.

## 4. Seeded data and signed-in pages

`tests/e2e/fixtures/account.ts`: `createAccount(label)`, `signIn(context,
account)`, `destroyAccount(account)`, plus `giveLibrary`,
`giveIgnoredGames`, `giveProfileImages`, `giveScreenshot`, `giveShowcase`,
`giveJourney`, `giveCopies`, `makeStaff`, `makePrivate`, `issueApiKey`,
`revokeApiKey`, `fileReport` and `unfinishAccount`. For anything else,
`fixtureQuery(account, sql, values)` runs SQL directly, with two rules: the
first argument is the account that owns the rows and `values[0]` must be its
id; and an enum column takes a plain string in `VALUES (...)` but not in
`SELECT`, so insert with `VALUES` (use `(select $2::uuid where $1::uuid is not
null)` to bind the owner when the row is keyed on something else).

**The catalogue under `ULOGGD_E2E=1`** (`src/integrations/igdb/igdb-e2e.ts`):
61 games, "E2E Game 01" onwards. Game 60 is released a year after the
harness starts, and game 61 on 2025-06-15. Their covers are numbered
gradients served by `/api/e2e/cover/<igdbId>` (`e2eCoverSvg`), which answers
404 outside the harness. No game has a hero picture, so the sign-in pages'
art stays the gradient fallback. The fixture companies are:

- `uloggd-e2e`, the developer of all 61;
- `e2e-publisher`, which publishes all 61;
- `e2e-archive`, defunct, with no shelf, for the company page's empty state.

**Arcade specs** also need the fixture game origins:

- **The fixture server**: `scripts/testing/arcade-fixture-server.ts` serves the developer origin at `http://arcade-fixture.localhost:3201`, the attacker origin at `http://arcade-evil.localhost:3202` and the development URL game at `http://arcade-dev.localhost:3203` (role `local`, no proof file, not in `ARCADE_E2E_ORIGINS`, used by `tests/e2e/arcade-override.spec.ts`). Playwright starts it as the second `webServer` entry, or reuses one already running. It probes only 3201, so a fixture server started before 3203 existed must be stopped first.
- **Not testable locally**: Chrome's Local Network Access prompt and mixed content on the development URL page. They are a manual check after deploy (`docs/operations/arcade.md`). `npm run e2e:serve` does not run the Arcade worker, so it never draws the weekly re-review sample.
- **The variables**: `npm run e2e:serve` generates a throwaway identity key and dispatch secret per run and sets `ARCADE_E2E_ORIGINS` and `ARCADE_E2E_HEARTBEAT_SECONDS=5`. These are honoured only under `ULOGGD_E2E=1`.
- **The shared secret**: the dispatch secret is shared with a Playwright run in another terminal through `uloggd-e2e-arcade.json` in the system temp directory, which is removed when the server stops.
- **The helpers**: `tests/e2e/fixtures/arcade.ts` seeds apps, switches the fixture's behaviour per scenario and reads what it recorded.
- **Migrations**: Arcade needs 0125 to 0129 applied to the local test database.

Every account a spec creates is destroyed in a `finally` (a unit test checks
this for committed specs). The cookie banner appears after hydration and
covers the foot of the page:
`await page.getByRole("button", { name: "Continuar com necessários" }).click({ timeout: 5_000 }).catch(() => {})`.

Theme: `await page.addInitScript(() => localStorage.setItem("uloggd:theme", "dark"))`
before `goto`.

## 5. Screenshots for a visual check

A temporary spec `tests/e2e/zz-preview.spec.ts` that seeds and signs in, then
saves screenshots outside the repository (the session scratchpad): at least
390x844 and 1440x900, 1920 wide for layout edges, both themes when colours
changed, owner and visitor when the page differs. Read every image yourself
before describing it. For layout changes also run
`npx playwright test tests/e2e/responsive-overflow.spec.ts --project=desktop-chromium -g "no page scrolls sideways"` (about 5 minutes).

## 6. Clean up, always

- Delete `tests/e2e/zz-*.spec.ts`; they must never be committed.
- Stop the servers you started (step 2).
- Leave `.env.test.local` and the database running; they are the owner's.

Memory: the machine has about 16 GB. A build, the server, Playwright and a
Rust compile at once can exhaust it, and Claude Code then stops background
commands (the deploy, the database) while the session is idle. Run heavy
steps one at a time and stop what you no longer need.

Report which specs ran on which project and their result, and what the
screenshots showed.
