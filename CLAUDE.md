@AGENTS.md

## The agent team

The project's subagents live in `.claude/agents`, its procedures in
`.claude/skills`. Standing instruction from the repository owner: the main
session may delegate to these agents on its own judgement, following the
criteria below, without being asked each time. It stays responsible for the
result.

| Agent                     | Owns                                                                                                      | Writes |
| ------------------------- | --------------------------------------------------------------------------------------------------------- | ------ |
| `data-guardian`           | SQL migrations, RLS, grants, definer functions, request identity, Better Auth schema, quotas, `tests/db`  | yes    |
| `api-steward`             | `/api/v1` routes and contract, `api-reference.ts`, `content/docs`, developer docs site and portal         | yes    |
| `search-catalog-engineer` | Qirvox (Rust and adapter), catalogue database and jobs, IGDB gate, Redis catalogue cache, search ranking  | yes    |
| `interface-engineer`      | pages, components, Tailwind tokens, responsive and themes, skeletons, motion, interface text in 3 locales | yes    |
| `platform-engineer`       | launcher and workers, caches, media pipeline, push, health, packaging, local CI/deploy, workflows         | yes    |
| `uloggd-reviewer`         | independent review against the project's invariants                                                       | no     |

| Skill               | For                                                              | Started by     |
| ------------------- | ---------------------------------------------------------------- | -------------- |
| `verify-change`     | choosing and running the checks a change needs                   | Claude, user   |
| `local-test-stack`  | local PostgreSQL, built-server Playwright, screenshots, clean-up | Claude, user   |
| `db-migration`      | writing, applying locally and testing a migration                | Claude, user   |
| `api-endpoint`      | adding or changing an `/api/v1` endpoint end to end              | Claude, user   |
| `deploy-production` | shipping a commit to the replicas and handling a failed run      | user's request |

An agent has no Skill tool of its own: it receives the skills named in its
`skills:` frontmatter, loaded when it starts.

## When to delegate

Match the effort to the change; most tasks need no agent at all.

- **Trivial** (copy, a class, a one-line fix, a question): do it in the main
  session. No agent, no review.
- **Contained, one area**: do it in the main session, or delegate to that
  area's agent when the work is long enough that its exploration would crowd
  the main context. Run `verify-change`.
- **Sensitive** (SQL, auth, API contract, media, launcher, packaging): the
  owning agent writes it, or reviews it if the main session wrote it, and
  `uloggd-reviewer` reviews the diff before the commit.
- **Cross-layer feature** (database plus API plus interface): the main
  session plans first (requirements, layers, migration compatibility,
  acceptance criteria), then delegates in dependency order (`data-guardian`,
  then `api-steward`, then `interface-engineer`), integrates, verifies, and
  sends the whole diff to `uloggd-reviewer`.
- **Investigation**: the main session or the built-in `Explore` agent finds
  the code; the owning specialist is brought in once the area is known.

## Coordination

- Give an agent a complete brief: the goal, what is already known (files,
  findings, reproduction), constraints, and what "done" means. Never ask an
  agent to rediscover what the session already established, and do not
  re-investigate what an agent reported unless something contradicts it.
- One writer per file at a time. Agents run in parallel only on disjoint
  files. Shared files are edited by one agent and then handed on:
  `src/proxy.ts`, `src/features/docs/api-reference.ts`,
  `src/features/developers/app-scopes.ts`, `src/styles/*`, `package.json`,
  `AGENTS.md`, and migration numbers in `db/migrations` (claimed by
  `data-guardian`).
- The main session alone commits, and deploys only through
  `deploy-production` when the user asks. Agents do not commit or deploy.
- Treat an agent's report as a claim to check against the diff, not as the
  result. What reaches the user distinguishes verified from assumed.
