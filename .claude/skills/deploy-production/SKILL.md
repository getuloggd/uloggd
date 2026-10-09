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

1. The user asked for this deploy in the current conversation turn, for this
   commit. A deploy approved earlier does not cover a new commit.
2. `git status --short` is empty: the artifact reports HEAD, so the tree must
   be exactly HEAD. Do not stash or discard the user's work to get there; ask.
3. Pending database migrations needed by this commit have been applied to
   production by the user (`npm run db:apply`) and are compatible with the
   build still running.
4. No local server or Playwright run is alive (the `local-test-stack` skill,
   step 2): a running server locks `qirvox/node/*.node` and the Linux cross
   build fails with `EPERM` on `.napi-rs-filesystem-transaction.swp`.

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

- Before upload (checks, build, packaging): production is untouched. Read the
  failing step's own error, fix the cause, and run again.
- `EPERM ... .napi-rs-filesystem-transaction.swp`: stop leftover local
  servers, inspect then remove the untracked
  `qirvox/node/.napi-rs-filesystem-transaction.swp/` (check `git status`
  shows tracked files untouched), retry.
- After the first replica: the script stops before touching the next one and
  says which replicas run which build. Report that exactly; rolling back is
  redeploying the previous commit, and it is the user's decision.

## After

Report the commit, each replica's final state from the log, and anything
unusual. Production checks go to `<app>.squareweb.app/api/health/replica`;
Cloudflare blocks scripted requests to uloggd.com itself.
