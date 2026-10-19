<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Delivery workflow

- At the end of completed implementation work, create a commit and push it to the current branch using the repository's existing Git configuration. A subagent delegated part of a task follows its brief and `CLAUDE.md` instead: in a worktree it commits on its own `work/<name>` branch; in the main checkout it leaves its changes for the main session to commit.
- Do not change Git remotes, credentials, identity, hooks, or other Git configuration.

## Architecture

- Read `docs/architecture/project-structure.md` before adding or moving application code.
- `src/app` owns Next routing and composition. Preserve public route paths and metadata conventions.
- Product UI, contracts, hooks, server readers and styles belong to `src/features/<domain>`.
- Put external SDKs and protocols in `src/integrations/<provider>`. Authentication is Better Auth in `src/integrations/better-auth` (no Supabase code remains); the request identity built from its sessions belongs to `src/server/auth`.
- Generic server infrastructure belongs to `src/server`; it must not import feature UI. Domain queries belong to the domain's `server` folder.
- `src/components/ui` contains generic primitives. Layout belongs to `components/layout`; cross-domain widgets belong to `components/shared`.
- `src/shared` must remain independent of features, server code and providers. Do not create a new catch-all `lib` directory or default to barrels.
- Production is N identical replicas (`docs/operations/horizontal-scaling.md`). Durable state goes to PostgreSQL, Redis or Blob; process memory and local disk are caches; once-only work is claimed with a lease. Instance identity is for logs, health and the footer only: never branch on it or name a replica in code.
- Keep runtime secrets server-only. Extract serializable contracts instead of importing component props into server modules. Preserve `use client` directive prologues and `server-only` boundaries.
- Styling is Tailwind-first and mobile-first: layout, spacing, type, colour, responsive behaviour and states go in the markup as utilities reading the design tokens (`bg-panel`, `text-muted`, `text-11`). Do not add feature stylesheets, classes that only point at CSS, `@apply`, or Tailwind's stock palette. Read `docs/architecture/frontend-styling.md` before styling anything.
- Keep the global stylesheet import order of what remains. Later overrides are deliberate; moving rules together by selector can change the cascade.
- Place scripts by responsibility and retain existing npm entrypoints. Unit discovery is recursive; never remove or skip tests to make a move pass.
- Preserve `supabase/migrations`, root `public` URLs, `.source` generation, and Square standalone packaging unless explicitly asked to change them.
- Validate lint, unit, database, build and relevant desktop/mobile browser flows. Keep mechanical Prettier formatting in a separate commit after structural work.

## Engineering rules

- Find the root cause before changing code: reproduce it, read the code path, the policy or the test involved. Fix the cause at the layer that owns it; do not patch the symptom in a caller.
- Make the smallest change that fully solves the problem, in the style of the code around it. No rewrites, new abstractions or new dependencies without a demonstrated need. Comments explain why, in plain prose, as the existing ones do.
- Plan in proportion: a one-file fix needs none; a feature that crosses the database, the API and the interface needs its requirements, affected layers, migration compatibility and acceptance criteria agreed before code.
- Test at the level that would catch the failure: database rules in `tests/db`, contracts and policies in unit tests, flows in Playwright. Choose checks in proportion to what changed (`.claude/skills/verify-change/SKILL.md` lists them). Never remove, skip or weaken a test to get a pass.
- Report verified results separately from hypotheses: say what was run and what it showed, and name what was not checked.
- Record a decision that changes how the system works in the owning document under `docs/architecture` or `docs/operations`, in the same change. Do not start a parallel decision log.
- Text the user reads and text in the repository: no em dash (U+2014) anywhere; interface text in pt-BR, English and Spanish; no "Voltar"/back buttons or links on any page; reuse `src/components/ui` and `src/components/shared` before building a control. Commit messages are in English.

## Production and secrets

- `.env.local` holds the PRODUCTION database, Redis and provider credentials, and most scripts load it. `npm run db:apply`, `db:migrate`, `db:backup`, the `catalog:*`, `media:*`, `embeds:*` and `igdb:webhooks:*` scripts act on production: run them only when the user asks for that operation. The exceptions are `media:native:build` and `media:native:test`, which only build and test the native media module locally.
- Tests and local runs go through `scripts/testing/load-test-environment.ts`, which loads `.env.test.local` (local PostgreSQL on 127.0.0.1:5549) and refuses any non-test connection. Never weaken it, never export production URLs or provider credentials into a test run (it withholds `.env.local`'s and refuses copies; test credentials go in `.env.test.local`), and never load `.env.local` before Playwright.
- Never print, copy or commit a secret. Name the variable, not the value. `NEXT_PUBLIC_*` is public by definition.
- GitHub currently refuses pushes, so production ships with `npm run deploy:local` (`docs/operations/local-ci-and-deploy.md`) from the owner's workstation, run only when the user asks for a deploy of that commit. No force push.
- Production is two replicas, `uloggd-atlas` and `uloggd-orbit`. Cloudflare blocks scripted requests to uloggd.com; read a replica's state at `https://<app>.squareweb.app/api/health/replica`.
- `npm run agent:env` says what this checkout can reach (production credentials, local test database, port 3100, build, CLIs) without printing any value. Run it before relying on any of them.
