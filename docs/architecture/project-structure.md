# Project structure

This structure separates routing, product domains, server infrastructure and external providers. Public routes and API contracts remain stable through the migration to native authentication and direct PostgreSQL.

## Map

```text
src/
  app/                 Next routes, layouts, metadata and composition
  features/            Product domains: UI, contracts, hooks, readers, styles
  server/
    api/               Request harness, validation, paging and responses
    auth/              Provider-independent identity and scope contracts
    db/                PostgreSQL pool and request transaction infrastructure
    cache/             Bounded cache policy, store, background work, Next handler
    media/             Sharp processing, screening, download, cleanup, migration
    logging/           Server diagnostics
    net/               The SSRF-safe fetcher for developer URLs (Arcade checks)
    runtime/           Plain Node worker memory plan and guard
    seo/               Share-card rendering, metadata and render cache
    testing/           Explicitly gated browser fixture mode
  integrations/
    better-auth/       Native auth configuration, client and cookie contracts
    resend/            Authentication email delivery
    igdb/              Queries, normalization, client, IPC request gate
    redis/             Redis connection, compression, scripts and adapter
    square/            Current S3/Square media provider
    steam/ twitch/     Third-party auth and data protocols
    spawnd/            Registry reader, live catalogue discovery, seed data
    backloggd/         Parser, metadata, avatar and access protocol
  components/
    ui/                Generic design-system primitives
    layout/            Sidebar, header, navigation, footer
    shared/            Cross-domain widgets, Markdown and skeleton foundations
  shared/
    api/               Browser API transport
    constants/         Site config, fonts, motion and country constants
    hooks/             Generic browser hooks
    i18n/              UI text and server-loaded dictionaries
    security/          The CSP, Permissions-Policy and COOP builder
    navigation/        URL, scroll and chunk-recovery helpers
    text/              Emoji and Markdown text utilities
    utils/             Dates, IDs, class names and synchronized toggles
  styles/              Global entrypoint, tokens, resets and shared rules
scripts/
  arcade/ db/ media/ media-native/ catalog/ e2e/ deploy/ integrations/ maintenance/ qirvox/ testing/
tests/
  unit/features/ unit/server/ unit/integrations/ unit/shared/ unit/scripts/ unit/packages/
  db/ e2e/ helpers/
qirvox/                Qirvox search engine (Rust workspace): core/, node/, server/, bench/
media-native/          uloggd-media, the server side of Clips (Rust workspace): core/, node/, vpx-sys/, fixtures/
packages/
  arcade-sdk/          @uloggd/arcade-sdk (MIT, published by the owner): src/, template/, scripts/, examples/
docs/
  architecture/ operations/ product/ legal/ development/ qirvox/
supabase/migrations/   Existing migration history, unchanged
content/docs/          Fumadocs source, unchanged
public/                Public asset URLs, unchanged
```

Only folders with actual responsibilities and files are created. Feature names follow the product, including auth, age, activity, arcade, awards, bingo, catalog, comments, connections, cookies, drafts, games, home, imports, install, journal, legal, library, lists, moderation, notifications, play, privacy, profile, reviews, screenshots, search, series, settings, stats, tierlists and wallet. Developer documentation has its own `docs` feature.

## Dependency rules

| Layer         | Allowed dependencies                                                                                    | Avoid                                              |
| ------------- | ------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| app           | Features, shared components, shared helpers; server modules in server contexts                          | Implementing reusable domain logic in route files  |
| features      | Shared helpers, shared components, related domain contracts; server and integrations in server contexts | Importing another domain's UI to obtain a type     |
| server        | Shared helpers, integrations and pure domain contracts                                                  | Page or feature components                         |
| integrations  | Shared helpers, server contracts, pure domain policies                                                  | Feature UI and routes                              |
| components/ui | Generic shared helpers and UI libraries                                                                 | Domains, backend infrastructure and provider SDKs  |
| shared        | Other generic shared helpers                                                                            | Features, server code and provider implementations |

ESLint rejects explicit alias imports that violate the final three rules. These are deliberately small rules, not an invented dependency framework. Imports within a cohesive directory can stay relative; use `@/` for application modules across directories. `.source` is the one generated-root exception: `@/.source/*` continues pointing to Fumadocs output.

Domain readers use the existing API and PostgreSQL queries. Better Auth verifies native sessions; own transaction roles and settings establish RLS identity. Redis holds all IGDB answers and refresh leases. Provider SDKs and browser database clients have been removed.

## Where new code belongs

- **Feature:** `src/features/awards/components/award-detail.tsx` for product UI; add a domain folder only when real code needs it.
- **Provider:** `src/integrations/steam/steam-openid.ts` for the actual protocol. UI displaying Steam data belongs to a product feature.
- **Query:** `src/features/profile/server/api/profile-read.ts` for domain reads. Keep SQL behavior, RPC contracts and authorization next to their owning domain. Shared pool setup belongs to `src/server/db`.
- **Component:** `components/ui/select.tsx` for a generic primitive; `features/library/components/library-screen.tsx` for library UI; `components/shared/shelf-carousel.tsx` for reused presentation.
- **Hook:** Domain hooks stay in that feature; generic clock/motion/API hooks belong to `shared/hooks`.
- **Type:** Domain contracts live outside component implementation files. For example, activity entries and connection people are in their domain's `types.ts`; settings profile shapes are in settings contracts. Provider declarations live beside the provider, including Backloggd's parser declaration and IGDB's plain Node clients.
- **Script:** Database checks in `scripts/db`, media maintenance in `scripts/media`, deployment in `scripts/deploy`, the search engine's export, indexer and benchmarks in `scripts/qirvox`. Keep the existing npm command as the stable entrypoint.
- **Published package:** `packages/arcade-sdk` is the Arcade SDK games install from npm, under MIT while the repository stays GPL-3.0. It imports nothing from `src`; uloggd imports its `src` through the `@arcade-sdk/*` alias, and only from `src/features/arcade`, the Arcade fixture server and tests (`check:architecture` enforces both). It is built with `npm run arcade-sdk:build` and published only by the owner (`docs/architecture/arcade.md` 6.1). `packages/arcade-sdk/examples` holds the Python, Go and C# token verifiers for game servers: MIT like the SDK, not part of the npm package (its `files` are `dist` and the changelog), and tested against the Node verifier by `scripts/testing/arcade-verifier-conformance.mts` (`npm run arcade-sdk:examples`), which skips a language whose toolchain is missing (`arcade.md` 6.4).
- **Search engine:** Qirvox's Rust code lives in `qirvox/` (see `docs/qirvox/README.md`). `qirvox/core` stays free of Node, HTTP and database code; adapters (`qirvox/node`, `qirvox/server`) wrap it. Product rules for a kind of document (games today) live in its adapter on the TypeScript side, not in the engine.
- **Clip handling:** `media-native/` is its own Cargo workspace, beside Qirvox and not inside it (Qirvox is search, with its own owner, release profile and canary). `media-native/core` validates a clip, remuxes it without metadata and decodes keyframes, and stays free of Node, HTTP and database code; `media-native/node` is the Node-API adapter, loaded server-only by `src/integrations/media-native/native.ts`; `media-native/vpx-sys` compiles the VP9 decoder from the libvpx sources vendored beside it (plain C, refreshed only by its `vendor-libvpx.sh`). The H.264 decoder is openh264, built from source by its crate. `media-native/fixtures` holds the tiny clips the Rust, Node and unit tests share, written by its `make-fixtures.sh` with ffmpeg. The pipeline that uses it is `src/server/media/user-clip.ts`; the build and deploy steps are in `docs/operations/local-ci-and-deploy.md`.
- **Style:** Tailwind utilities in the component (see `frontend-styling.md`). Tokens, reset, base and motion in `src/styles`; a stylesheet only for what CSS does better, beside its component.

Do not place new product code in `shared` merely because two components use it. Prefer a domain contract or a deliberately shared widget. Do not introduce barrels by default; direct imports make dependencies visible and avoid cycles.

## Server/client boundaries

Keep `"use client"` before imports in client modules. Preserve `server-only` on credential-bearing and request-only implementations. Pure serializable types do not need a runtime guard. The browser uses the site's API for data and Better Auth's native endpoints for authentication.

Media processing stays in `server/media`; the current S3 implementation stays in `integrations/square`. Browser-safe media URLs, animation checks, upload preparation and error labels stay in `features/media`, and so does the browser clip encoder (`features/media/clip-encoder`, described in `media.md`). Cache policy and bounded storage contracts stay in `server/cache`; Redis commands, compression and connection behavior stay in `integrations/redis`. No cache deadlines, limits, eviction policies, image formats or validation thresholds were changed.

## Styles and cascade

`src/styles/globals.css` is the small ordered import entrypoint consumed by the existing route layouts. The previous global file was split into **54 contiguous sections**, including tokens, reset, base, layout, navigation, search, cookies, auth, library actions, review composers, shared controls, settings, game stage, motion, skeletons, journeys, list editing, community, identity, age gates, preferences, Markdown, tooltips, screenshots, tierlists, play sessions, series, copies, tabs, utilities and drafts.

Each section preserves its original position; later overrides remain later. Concatenation was checked against the original file before formatting. Route-specific profile, settings, awards, moderation, legal, publisher, catalog and developer styles were moved with their original import sites intact. The CSS test helper expands local imports so source-based tests inspect the whole cascade rather than only the entrypoint.

Avoid merging scattered rules by domain without reviewing the cascade. Global import order is intentionally not alphabetized. Prettier changes whitespace, not rule order or specificity.

## Root and deployment requirements

- Next/tooling configs, package manifests, environment files and the generated `next-env.d.ts` stay at the root because tooling resolves them there.
- `public` stays at the root to preserve asset URLs. `content/docs` stays at the root because `source.config.ts` defines Fumadocs there; `.source` remains generated and ignored.
- `supabase/migrations` remains unchanged historical evidence. New bootstrap and SQL migrations live under `db`.
- `server.js` stays at the root as the Square Cloud `MAIN` launcher. Its plain Node worker/gate dependencies now live in semantic `src` folders; packaging explicitly copies that same hierarchy outside the standalone tree.
- The Next cache handler now lives in `src/server/cache/next-handler.js`. Its absolute build path is configured in Next; packaging copies it and rewrites the standalone path with forward slashes.
- `src/proxy.ts` sits alongside `src/app`, as required by the installed Next guide.
- Standalone packaging builds with Turbopack and gives its hashed server externals their package names back (`scripts/deploy/turbopack-externals.mjs`, `docs/operations/local-ci-and-deploy.md`, "The bundler"), and retains external SDK tracing, Linux Sharp binaries, isolated S3 runtime verification and explicit ZIP deployment. Production must not resolve missing packages from the developer's root `node_modules`, and the deploy tree holds no links.
- README, LICENSE, AGENTS and CLAUDE stay as repository entry documents.

## Validation and formatting

Unit discovery recursively enumerates `.test.mts` files through a portable Node launcher; no shell glob can silently omit nested tests. DB and E2E remain separate suites. DB files run sequentially because the existing database session pool accepts 15 clients. Source inspection tests cover all relevant `src` directories, including feature UI, and preserve their original assertions. Product context-menu behavior lives in `features/context-menu`, because it understands game/profile/list routes and is not a generic utility.

Run `npm run lint`, `npm run test:unit`, `npm run test:db`, `npm run db:check`, `npm run build` and the relevant built desktop/mobile browser flows. After the structural commit, run `npm run format`, then `npm run format:check` and repeat the gates. The formatting commit must contain only mechanical formatting.

See [delivery report](../development/architecture-delivery-report.md) for counts, actual validation results, remaining large modules and limitations.

## READY FOR DATABASE INDEPENDENCE

- **Database host:** Export and restore the portable PostgreSQL schema and data, update connection URLs, then validate. Native auth UUIDs, RLS settings and domain queries are independent of the hosting provider.
- **Authentication:** Better Auth, Drizzle and Resend own identity, sessions and email. The private auth schema travels with the PostgreSQL database.
- **IGDB:** A separate catalog PostgreSQL database owns persistent public documents, entities and local search. Redis owns shared hot answers and leases, with a bounded local LRU per process. Catalog readers use this independent database on a cold cache; user holdings and permissions stay in the main database. See [infrastructure pass](../development/infrastructure-media-pass.md).
- **Square Blob → another S3-compatible store:** Sharp/media validation and cleanup orchestration are separate from the current S3 provider. Keys, public URLs, rollback and storage commands remain explicit. A provider change still needs compatibility checks and media migration planning.
- **Current Redis → another Redis-compatible provider:** Cache policy/contracts are separate from the connection/Redis adapter. A compatible provider can use the existing adapter after TLS, scripting, compression and memory-cap support are verified.

None of these migrations is performed by this structural pass. The improvement is clear ownership and smaller migration surfaces, not a promise of automatic compatibility.
