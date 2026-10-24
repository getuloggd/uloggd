---
name: parallel-work
description: Run several uloggd agents at once without them colliding: split the work on disjoint files of the one checkout, run overlapping parts one after the other, verify once. Use when a request has independent parts (several bugs, a feature plus its review, fixes in different areas) or the user asks for many agents working together.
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
  `src/styles` or one component): run them one after the other.
- **Dependent** (database, then API, then interface): run in order; while the
  first runs, others can do the parts that do not wait on it (the empty and
  loading states, the docs text, tests of the existing behaviour).
- **Verification beside building:** `uloggd-reviewer` can review a finished
  diff while new work starts. `browser-qa` builds and serves from this
  checkout, so it waits while agents are editing it: a build would pick up
  their half-written files.

Shared files are never edited by two agents at once: `src/proxy.ts`,
`src/features/docs/api-reference.ts`, `src/features/developers/app-scopes.ts`,
`src/styles/*`, `package.json`, `package-lock.json`, `AGENTS.md`,
`CLAUDE.md`, `.claude/*`, and migration numbers in `db/migrations`
(`data-guardian` claims the next number before writing).

## 2. One checkout, no worktrees

The owner does not want extra checkouts (2026-10-24: about thirty
`uloggd-*` worktree folders had piled up on the notebook's Desktop). Every
agent works in `C:/Users/UeKei/Desktop/uloggd` on the files its brief names
and leaves its changes uncommitted; `npm run worktree -- add` refuses. Work
that must stay apart from `main` while a long phase runs (so a hotfix can
still ship from `main`) goes on a local branch in this same folder
(`git switch -c work/<name>`), switched only when no agent is editing.

`npm run worktree -- remove <name>` and `-- list` remain, to clean up an old
worktree: `remove` refuses while one has uncommitted changes, and unlinks the
shared `node_modules` before git removes the rest. Never delete such a folder
by hand: a `node_modules` link (or a Turbopack `.next/node_modules` junction)
inside it points at the real packages; remove each link on its own first.

Do not use the Agent tool's `isolation: "worktree"` either: it creates a
checkout as well.

Limits on this machine: one browser test server (port 3100) and one build at
a time (each takes gigabytes; the machine has about 16 GB and Claude Code
stops background work when memory runs low).

## 3. Merge and verify once

1. Each agent leaves its changes in the checkout (disjoint files). Read each
   report against its diff, then commit each part on its own.
2. A local branch kept apart from `main` is merged back with
   `git merge --no-ff work/<name>`; resolve conflicts yourself, with the
   owning agent if the conflict is in its area.
3. Run `verify-change` once over the combined result, the browser checks
   once, and `uloggd-reviewer` on the combined diff when anything sensitive
   is in it.

## 4. Brief template

```
Goal: <one sentence>
Area and files: <paths you may change>; do not touch <shared files>
Known: <findings, reproduction, decisions already made>
Working directory: <main checkout or ../uloggd-<name>>
Done when: <checks that pass, what to report>
Do not commit / Commit on work/<name>   (main session merges and deploys)
```
