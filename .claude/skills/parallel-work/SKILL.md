---
name: parallel-work
description: Run several uloggd agents at once without them colliding: split the work, give each its own checkout when files overlap, merge back, verify once. Use when a request has independent parts (several bugs, a feature plus its review, fixes in different areas) or the user asks for many agents working together.
argument-hint: "[the parts to run in parallel]"
---

# Parallel work

More agents help only when their work does not touch the same files and does
not wait on each other. Split first, then fan out.

## 1. Split

Write the parts down, each with: owner agent, the files or folders it will
touch, what it depends on, and what "done" means. Then:

- **Independent and disjoint files** (a wallet fix, a search ranking bug, a
  docs page): run in parallel in the same checkout.
- **Independent but overlapping files** (two interface changes both touching
  `src/styles` or one component): give each its own worktree (section 2), or
  run them one after the other.
- **Dependent** (database, then API, then interface): run in order; while the
  first runs, others can do the parts that do not wait on it (the empty and
  loading states, the docs text, tests of the existing behaviour).
- **Verification beside building:** `uloggd-reviewer` can review a finished
  diff while new work starts anywhere. `browser-qa` builds and serves from the
  main checkout, so it runs beside other work only when that work happens in
  worktrees; with agents editing the main checkout it waits, because a build
  would pick up their half-written files.

Shared files are never edited by two agents at once: `src/proxy.ts`,
`src/features/docs/api-reference.ts`, `src/features/developers/app-scopes.ts`,
`src/styles/*`, `package.json`, `package-lock.json`, `AGENTS.md`,
`CLAUDE.md`, `.claude/*`, and migration numbers in `db/migrations`
(`data-guardian` claims the next number before writing).

## 2. Worktrees

```bash
npm run worktree -- add <name>      # ../uloggd-<name>, branch work/<name>
npm run worktree -- remove <name>   # after merging; the branch is kept
npm run worktree -- list
```

The script links `node_modules` and `.migration-artifacts` (the test
PostgreSQL), copies `.env.test.local` (never the production `.env.local`, so a
worktree cannot reach production) and generates `.source` and route types.
A worktree starts from the last commit: commit what the agents need first.
No `npm install`/`npm ci` inside one (it writes through the link into the
main checkout's packages); dependency changes happen in the main checkout.
`remove` refuses while the worktree has uncommitted changes. Typecheck, lint, unit and DB tests work there at
once. Tell the agent its working directory in the brief ("work only in
C:/Users/UeKei/Desktop/uloggd-<name>; commit there on work/<name>").

Prefer this over the Agent tool's own `isolation: "worktree"`, which creates a
checkout without `node_modules` or the test environment, so the agent cannot
run any check. Never delete a worktree folder by hand: the `node_modules`
link inside it points at the real packages.

Limits on this machine: one browser test server (port 3100) and one build at
a time (each takes gigabytes; the machine has about 16 GB and Claude Code
stops background work when memory runs low). Browser checks and builds
happen from the main checkout, after merging.

## 3. Merge and verify once

1. Each agent commits on its own branch (worktree) or leaves its changes in
   the main checkout (disjoint files). Read each report against its diff.
2. Merge worktree branches into the main branch one at a time
   (`git merge --no-ff work/<name>`); resolve conflicts yourself, with the
   owning agent if the conflict is in its area.
3. Run `verify-change` once over the combined result, the browser checks
   once, and `uloggd-reviewer` on the combined diff when anything sensitive
   is in it.
4. Remove the worktrees.

## 4. Brief template

```
Goal: <one sentence>
Area and files: <paths you may change>; do not touch <shared files>
Known: <findings, reproduction, decisions already made>
Working directory: <main checkout or ../uloggd-<name>>
Done when: <checks that pass, what to report>
Do not commit / Commit on work/<name>   (main session merges and deploys)
```
