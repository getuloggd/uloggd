---
name: deploy-production
description: Ship a committed uloggd build to the production replicas with the local deploy script, watch it, and handle a failed run. Load it only when the user has asked, in the current turn, for a deploy of a specific commit ("faz o deploy", "pode rodar por mim"); never on your own initiative, and never to finish a task.
argument-hint: "[commit, default HEAD]"
---

# Deploy to production

GitHub Actions is unavailable for this repository (pushes are refused), so
production is deployed from this machine with `npm run deploy:local`
(`scripts/local/deploy.ps1`, documented in
`docs/operations/local-ci-and-deploy.md`). It reads `.env.deploy.local`;
never print or open that file's values.

## Before

0. `npm run agent:env` says `deploy: configured`. Only the owner's Windows
   workstation can deploy (it has `.env.deploy.local`, zig, the Linux
   targets). In a cloud sandbox, stop: commit, and tell the owner to run
   `npm run deploy:local` on the workstation, or ask them to start this
   skill there.
1. The user asked for this deploy in the current conversation turn, for this
   commit. A deploy approved earlier does not cover a new commit.
2. `git status --short` is empty: the artifact reports HEAD, so the tree must
   be exactly HEAD. Do not stash or discard the user's work to get there; ask.
3. Pending database migrations needed by this commit have been applied to
   production by the user (`npm run db:apply` for `db/migrations`,
   `npm run catalog:migrate` for `db/catalog`) and are compatible with the
   build still running.
4. No local server or Playwright run is alive (the `local-test-stack` skill,
   step 2): a running server locks `qirvox/node/*.node` and the Linux cross
   build fails with `EPERM` on `.napi-rs-filesystem-transaction.swp`.
5. Memory: the deploy builds Next.js and compiles Rust twice. With only a
   few GB free, Claude Code may stop it as a background command while the
   session is idle (it happened on 2026-10-09, during the checks, before any
   upload). Stop local servers and other heavy work first; check free
   memory (`(Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory`). If
   it is stopped, read where: before "deploy the first replica" nothing was
   uploaded, and a retry is the user's call.

## Run

```bash
npm run deploy:local -- -ConfirmCommit <first 8 characters of HEAD> > "$TEMP/deploy.log" 2>&1; echo "exit $?" >> "$TEMP/deploy.log"
```

Run it in the background and watch the log with a filter that matches every
end state, not only success:

```bash
tail -n +1 -f "$TEMP/deploy.log" | grep -v --line-buffered "✔" \
  | grep -E --line-buffered "^==> (deploy|search|every)|✖|ℹ fail [1-9]|FAILED|Internal Error|healthy:|^deployed|^exit "
```

Passing unit tests whose names contain "failed" are filtered out by the `✔`
exclusion; do not widen the pattern back to bare `failed`.

Order of events: CI checks, Linux Qirvox cross build, packaging, archive,
read-only replica checks, the first replica alone until its search reports
`qirvox/ready`, then the others, then "every replica on <commit>".
`degraded` with `search qirvox/starting` right after a restart is normal.

## If it fails

- `turbopack-externals: ENOENT ... lstat 'C:\c\Users...'` right after the build: the shell that started the deploy sets `MSYS_NO_PATHCONV=1` or `MSYS2_ARG_CONV_EXCL=*` (some agent shells do), so Git Bash hands node a `/c/Users/...` path unconverted. Nothing was uploaded; run it again as `env -u MSYS_NO_PATHCONV -u MSYS2_ARG_CONV_EXCL npm run deploy:local -- ...`.
- Before upload (checks, build, packaging): production is untouched. Read the
  failing step's own error, fix the cause, and run again.
- `turbopack-externals:` in the packaging or the deploy-tree check: the
  Turbopack build's server externals would not load on Square Cloud (a link
  left in the tree, a hashed name or an external package that does not
  resolve inside it, or a link to another copy of a package than its name
  finds). Read the line it names; `docs/operations/local-ci-and-deploy.md`,
  "The bundler", has the mechanism. Never ship around it, and never go back
  to `--webpack` in one script alone: the deploy and the browser suite build
  with the same bundler (a unit test holds them together).
- `EPERM ... .napi-rs-filesystem-transaction.swp`: stop leftover local
  servers, inspect then remove the untracked
  `qirvox/node/.napi-rs-filesystem-transaction.swp/` (check `git status`
  shows tracked files untouched), retry.
- The deploy waits on the first replica with
  `down: the catalogue lacks a migration this build needs (catalog:migrate)`:
  its health reports `checks.catalogSchema: false`
  (`docs/operations/local-ci-and-deploy.md`, "Migrations come first").
  Running `catalog:migrate` is the owner's call; within the 15-minute wait
  the deploy then goes on by itself. `down: the catalogue does not answer`
  is a connection problem, not a migration.
- The same for the product database (since sub-phase 2b):
  `down: the database lacks a migration this build needs (db:apply)` means
  `checks.databaseSchema: false` (the `PRODUCT_SCHEMA` sentinels in
  `src/server/health/health-probes.ts`); running `db:apply` is the owner's
  call, and within the 15 minutes the deploy goes on by itself.
  `down: the database does not answer` is a connection problem. When both
  are behind, the line names `db:apply` and `catalog:migrate`.
- After the first replica: the script stops before touching the next one and
  says which replicas run which build. Report that exactly; rolling back is
  redeploying the previous commit, and it is the user's decision.
- Rolling back past the Galeria clips build leaves the files of every clip
  deleted meanwhile in Blob (the older build's cleanup drops `clips/` keys
  from the queue without deleting them). Say so to the user before rolling
  back, and once every replica is back on a build that knows `clips/`, run
  the sweep in `docs/operations/square-blob-media.md` ("Builds before
  clips").

## After

Report the commit, each replica's final state from the log, and anything
unusual.

## Reading production (read-only)

Production is two replicas behind Square Cloud's load balancer on
uloggd.com: `uloggd-atlas` (nasa-cluster) and `uloggd-orbit` (iara-cluster).
Cloudflare answers scripted requests and automated browsers on uloggd.com
with a challenge page, so:

- Health, build and search state of each replica:
  `curl -s https://uloggd-atlas.squareweb.app/api/health/replica` and the same
  for `uloggd-orbit`. A single 408 from Square's edge happens; retry before
  concluding anything.
- Both at once, with drift: `npm run deploy:replicas -- status` (asks for
  permission; read-only subcommand).
- Logs: the `squarecloud` CLI, if installed and logged in
  (`squarecloud app status <id>`, `squarecloud app logs <id>`). Application
  ids (identifiers, not credentials): atlas `df63a502ace84ac5a81908ce9714e5f7`,
  orbit `1a91624d9bd34b3c99dcd5835fe0af7b`. Useful log events:
  `qirvox.index`, `search.engine`. `restart`, `stop`, `env` and `commit`
  change production and need the user's request.
- Anything that needs the rendered page: ask the owner to open it.
