@AGENTS.md

## Where you are running

Every session starts with an environment report from
`scripts/maintenance/agent-environment.mjs` (the SessionStart hook in
`.claude/settings.json`; run it again with `npm run agent:env`). Trust it
over assumptions:

- **The owner's Windows workstation** (`C:\Users\UeKei\Desktop\uloggd`):
  PowerShell and Git Bash, the local test PostgreSQL on 127.0.0.1:5549,
  production credentials in `.env.local`, deploys with `npm run deploy:local`,
  `codex`, `squarecloud`, `cargo`. About 16 GB of memory, often 3 GB free:
  heavy steps one at a time.
- **A cloud sandbox** (claude.ai/code or a fresh clone): Linux, no `.env*`
  files, no test database, no deploy. Code, typecheck, lint, unit tests and
  the build work; database and signed-in browser checks do not. Commit on a
  branch and say what must be verified on the workstation.

Knowledge lives in this repository, not in any session's memory: the rules
in `AGENTS.md`, the procedures in `.claude/skills`, the areas in
`.claude/agents`, the design in `docs/`. When a session learns something the
next one needs (a trap, a changed command, a decision), write it into the
file that owns it in the same change.

## The agent team

Standing instruction from the repository owner: the main session delegates
to these agents on its own judgement, following the criteria below, and runs
several at once when the work allows. It stays responsible for the result.

| Agent                     | Owns                                                                                                                                                    | Writes               |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- |
| `data-guardian`           | SQL migrations, RLS, grants, definer functions, request identity, Better Auth schema, quotas, `tests/db`                                                | yes                  |
| `api-steward`             | `/api/v1` routes and contract, `api-reference.ts`, `content/docs`, developer docs site and portal                                                       | yes                  |
| `search-catalog-engineer` | Qirvox (Rust and adapter), catalogue database and jobs, IGDB gate, Redis catalogue cache, search ranking                                                | yes                  |
| `interface-engineer`      | pages, components, Tailwind tokens, responsive and themes, skeletons, motion, interface text in 3 locales                                               | yes                  |
| `platform-engineer`       | launcher and workers, caches, media pipeline, push, health, packaging, local CI/deploy, workflows, security headers, the Arcade SDK, fetcher and worker | yes                  |
| `browser-qa`              | screenshots, Playwright runs and bug reproduction in the browser, with seeded data                                                                      | temporary specs only |
| `uloggd-reviewer`         | independent review against the project's invariants, with a Codex second opinion when available                                                         | no                   |

| Skill               | For                                                                       | Started by     |
| ------------------- | ------------------------------------------------------------------------- | -------------- |
| `verify-change`     | choosing and running the checks a change needs                            | Claude, user   |
| `local-test-stack`  | local PostgreSQL, serving the build, Playwright, seeded data, screenshots | Claude, user   |
| `db-migration`      | writing, applying locally and testing a migration                         | Claude, user   |
| `api-endpoint`      | adding or changing an `/api/v1` endpoint end to end                       | Claude, user   |
| `parallel-work`     | splitting work across agents in the one checkout, verifying once          | Claude, user   |
| `second-opinion`    | an independent Codex read of a design, diff or bug                        | Claude, user   |
| `deploy-production` | shipping a commit to the replicas, failures, reading production           | user's request |

An agent has no Skill tool of its own: it receives the skills named in its
`skills:` frontmatter, loaded when it starts.

## When to delegate

Match the effort to the change; most small tasks need no agent at all.

- **Trivial** (copy, a class, a one-line fix, a question): the main session,
  no agent, no review.
- **Contained, one area**: the main session, or that area's agent when the
  work is long enough that its exploration would crowd the main context.
  `verify-change` before saying it is done; `browser-qa` for visual changes.
- **Sensitive** (SQL, auth, API contract, media, launcher, packaging): the
  owning agent writes it, or reviews it if the main session wrote it, and
  `uloggd-reviewer` reviews the diff before the commit.
- **Cross-layer feature** (database, API and interface): the main session
  plans first (requirements, layers, migration compatibility, acceptance
  criteria), then delegates in dependency order (`data-guardian`,
  `api-steward`, `interface-engineer`), overlapping what does not depend on
  the previous step, integrates, verifies once, and sends the combined diff
  to `uloggd-reviewer` and the result to `browser-qa`.
- **Several independent requests** ("fix these four bugs", "improve these
  pages"): one agent per part at once, following `parallel-work`.
- **Investigation**: the main session or the built-in `Explore` agent finds
  the code; the owning specialist is brought in once the area is known.

## Coordination

- Brief every agent completely: the goal, what is already known (files,
  findings, reproduction), the files it may touch, its working directory,
  and what "done" means (the template is in `parallel-work`). Never ask an
  agent to rediscover what the session already established, and do not
  re-investigate what an agent reported unless something contradicts it.
- One writer per file at a time; agents run in parallel on disjoint files of
  this one checkout. No worktrees and no other `uloggd-*` folders: the owner
  does not want extra checkouts on the notebook (2026-10-24); work that must
  stay apart from `main` goes on a local branch in this folder. Shared files go through one
  agent and are then handed on: `src/proxy.ts`,
  `src/features/docs/api-reference.ts`,
  `src/features/developers/app-scopes.ts`, `src/features/arcade/contracts.ts`,
  `src/shared/security/content-security-policy.ts`, `next.config.ts`,
  `src/styles/*`, `package.json`,
  `AGENTS.md`, `CLAUDE.md`, `.claude/*`, and migration numbers in
  `db/migrations` (claimed by `data-guardian`).
- One build and one browser server (port 3100) at a time on the workstation.
- The main session alone merges, commits on the main branch, and deploys
  (through `deploy-production`, when the user asks). Agents leave their
  changes uncommitted for the main session to commit.
- An agent's report is a claim to check against its diff, not the result.
  What reaches the user distinguishes verified from assumed.
