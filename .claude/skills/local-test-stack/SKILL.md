---
name: local-test-stack
description: Run uloggd locally for browser checks without touching production. Starts the local test PostgreSQL, runs Playwright specs against a built server, takes screenshots at phone and desktop widths with a signed-in test account, and cleans up afterwards. Use for any visual check, E2E spec, or "does it work in the browser" question.
argument-hint: "[spec files or pages to check]"
---

# Local test stack

Production credentials live in `.env.local`. Everything here goes through
`scripts/testing/load-test-environment.ts`, which loads `.env.test.local`
first and refuses any non-test connection. Never `source` or export
`.env.local` before Playwright, and never weaken the guard.

## 1. Database

The test PostgreSQL runs on 127.0.0.1:5549 from a portable install.

```bash
P=.migration-artifacts/tools/pgsql/bin
$P/pg_ctl.exe -D .migration-artifacts/vanilla/data status \
  || $P/pg_ctl.exe -D .migration-artifacts/vanilla/data -o "-p 5549" -l "$TEMP/pg.log" start
```

`start -w` can hang the shell on Windows; start without it, then poll
`status`. `.env.test.local` must exist (local URLs only, Redis empty); if it
is missing, stop and ask the user rather than inventing values.

## 2. Free the port and old processes

A server left on port 3100 is reused by dev-mode Playwright and answers from
stale code; a leftover server also locks `.next/standalone` (build `EBUSY`)
and `qirvox/node/*.node` (the deploy's napi build fails with `EPERM`).

```powershell
Get-CimInstance Win32_Process -Filter "Name='node.exe'" |
  Where-Object { $_.CommandLine -match 'playwright|next.*(dev|start)|standalone|start-server' } |
  ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
```

Only stop processes you or a previous test run started; ask before stopping
anything else.

## 3. Run specs

Believable results come from a built server (`ULOGGD_E2E_BUILT=1`, it builds
and serves on 3100):

```bash
npm run test:e2e:built -- tests/e2e/<a>.spec.ts tests/e2e/<b>.spec.ts --project=desktop-chromium
npm run test:e2e:built -- tests/e2e/<a>.spec.ts --project=mobile-chromium
```

Run a few named specs per invocation, never the whole suite at once (long
runs get killed). While writing a spec, `npm run test:e2e -- <spec>` uses
`next dev` and picks up edits, but its first hit on each route compiles and
can fail on time alone.

Signed-in specs use `tests/e2e/fixtures/account.ts` (`createAccount`,
`signIn`, `destroyAccount`) and must destroy what they create (a unit test
enforces it). The cookie banner appears after hydration and covers the foot
of the page: `await page.getByRole("button", { name: "Continuar com necessários" }).click({ timeout: 5_000 }).catch(() => {})`.

## 4. Screenshots for a visual check

Write a temporary spec `tests/e2e/zz-preview.spec.ts` that signs in a fixture
account, visits the pages, and saves screenshots outside the repository (the
session scratchpad), at least 390x844 and 1440x900, plus 1920 wide for
layout edges and both themes when colours changed. Destroy the account in a
`finally`. Then look at every image yourself before describing it.

## 5. Clean up, always

- Delete temporary specs (`tests/e2e/zz-*.spec.ts`) and any temporary
  launcher you created; they must never be committed.
- Stop the servers from step 2.
- Leave `.env.test.local` and the database running; they are the user's.

Report which specs ran on which project and their result, and what the
screenshots showed.
