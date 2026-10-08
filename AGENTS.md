<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Delivery workflow

- At the end of completed implementation work, create a commit and push it to the current branch using the repository's existing Git configuration.
- Do not change Git remotes, credentials, identity, hooks, or other Git configuration.

## Architecture

- Read `docs/architecture/project-structure.md` before adding or moving application code.
- `src/app` owns Next routing and composition. Preserve public route paths and metadata conventions.
- Product UI, contracts, hooks, server readers and styles belong to `src/features/<domain>`.
- Put external SDKs and protocols in `src/integrations/<provider>`. Supabase Auth stays in its integration until an explicitly requested migration.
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
