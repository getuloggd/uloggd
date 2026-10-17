---
name: db-migration
description: Write, apply locally and test a uloggd database migration (db/migrations SQL with RLS, grants, functions and triggers), without ever touching production. Use whenever a change needs a new table, column, policy, function, trigger or grant.
argument-hint: "[what the schema change is for]"
---

# Database migration

Read `docs/architecture/database.md` first. The database is where
authorisation lives; a migration is a security change even when it looks
like a data change.

## 1. Write it

- Next number: `ls db/migrations | tail -1`, then
  `db/migrations/NNNN_short_name.sql` with the following number. If another
  change in progress already claimed that number, coordinate through the main
  session; two files with one number break the runner's checksums.
- Native auth model changes go through Drizzle in `db/drizzle` instead.
- Open with a comment that says what the change is for, what it keeps working
  and "Forward only." (see `db/migrations/0114_developer_apps.sql`). Explain
  the reasons in comments, as the existing migrations do.
- In the same file: table, constraints, indexes for the reads that will run,
  `ENABLE ROW LEVEL SECURITY`, policies per role, column grants, functions
  and triggers. `security definer` functions check the caller
  (`private.current_profile_id()`, `private.is_moderator()` as fits), pin
  `SET search_path`, and `REVOKE ... FROM PUBLIC` before granting to
  `uloggd_authenticated` / `uloggd_anon` / `uloggd_backend` explicitly.
- Refusals use the codes the API maps (`src/server/api/route.ts`):
  `42501` forbidden, `22023` invalid with a readable message, `53400` with
  the retry seconds in `HINT`, `55006` conflict with the caller's resource.
- A table that stores media keys: `valid_media_reference` check, the cleanup
  trigger, and add it to `media_is_referenced`.
- Idempotent where possible (`IF NOT EXISTS`, `CREATE OR REPLACE`).
- **Rolling compatibility:** the previous build keeps serving while replicas
  roll. Add before you remove; a rename is add, backfill, switch code, drop in
  a later migration.

## 2. Apply it to the local test database only

No test database where you are (`npm run agent:env`, a cloud sandbox)? Write
the migration and its `tests/db` cases anyway, commit on a branch, and hand
over with "not applied or run yet: needs the workstation". Never apply it
anywhere else to find out.

`npm run db:apply` and `npm run db:migrate` load `.env.local`, which is
PRODUCTION. Never run them for testing. Apply through the test guard, which
loads `.env.test.local` first and refuses anything that is not a local test
database:

```bash
npx tsx --import ./scripts/testing/require-test-database.ts scripts/db/apply-migrations.ts
```

The local PostgreSQL must be running (see `local-test-stack`, step 1). If the
guard refuses, stop and report the message; do not work around it.

**Line endings decide the checksum.** The runner hashes each file's raw bytes,
and the local ledger (like production's) holds the hashes of the main
checkout's working copies: `db/migrations`, `db/drizzle` and
`db/baseline` as LF; `db/catalog` 0000-0005 LF, 0006 and 0007 CRLF. A
worktree from `npm run worktree` (core.autocrlf=true) checks the older files
out as CRLF, so the guarded command fails with "Applied migration was changed"
there. Rewrite those working copies to the main checkout's line endings
(uncommitted; the content does not change), write new migrations as LF, and
after merging a branch into the main checkout make its new migration files LF
again before `db:apply` (a merge writes them CRLF). Then `git add` those files:
the blob does not change, but it clears the stale stat that keeps them listed
as modified, which a deploy would refuse. The quickest worktree setup is to
copy every `db/` `.sql` file byte for byte from the main checkout. Never commit
a line-ending change to an applied migration.

## 3. Test it as the roles would

Add or extend `tests/db/<topic>.test.mts`:

- first line `import "../../scripts/testing/require-test-database";`
- `withRollback`, `makeProfile`, `tx.become("authenticated", profile)` from
  `tests/db/harness.mts`; skip with `hasDatabase` like the existing files.
- Cover the allowed path and each refusal: stranger, anonymous, blocked,
  suspended, over the limit, and the moderator/admin hierarchy if relevant.

Run the file, then the suite:

```bash
npx tsx --import ./scripts/testing/require-test-database.ts --test tests/db/<topic>.test.mts
npm run test:db
```

## 4. Hand over

Report: the file, what each role can now do, what the previous build does
against the new schema, test results. Production application is the user's
step, run by them before the deploy that needs it:
`npm run db:apply` (it reads production from `.env.local`). Never run it
yourself unless the user explicitly asks in the current request.
