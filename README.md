<div align="center">
  <a href="https://uloggd.com">
    <img src="public/logo-mark.webp" alt="uloggd logo" width="96" height="96" />
  </a>

  <h1>uloggd</h1>

  <p><strong>Your games. Your journeys. Your community.</strong></p>

  <p>A game journal and community for tracking what you play,<br />sharing your experiences, and building a library that tells your story.</p>

  <p>
    <a href="https://uloggd.com">Explore uloggd</a> ·
    <a href="https://uloggd.com/en/developers">API reference</a> ·
    <a href="docs/README.md">Documentation</a>
  </p>

  <p>
    <a href="https://github.com/getuloggd/uloggd/actions/workflows/checks.yml"><img src="https://img.shields.io/github/actions/workflow/status/getuloggd/uloggd/checks.yml?branch=main&amp;style=flat-square&amp;logo=githubactions&amp;logoColor=white&amp;label=checks" alt="Checks" /></a>
    <a href="https://github.com/getuloggd/uloggd/actions/workflows/qirvox.yml"><img src="https://img.shields.io/github/actions/workflow/status/getuloggd/uloggd/qirvox.yml?branch=main&amp;style=flat-square&amp;logo=rust&amp;logoColor=white&amp;label=qirvox" alt="Qirvox" /></a>
    <a href="https://github.com/getuloggd/uloggd/actions/workflows/deploy.yml"><img src="https://img.shields.io/github/actions/workflow/status/getuloggd/uloggd/deploy.yml?branch=main&amp;style=flat-square&amp;logo=githubactions&amp;logoColor=white&amp;label=deploy" alt="Deploy" /></a>
    <a href="LICENSE"><img src="https://img.shields.io/github/license/getuloggd/uloggd?style=flat-square&amp;color=5865F2" alt="License: GPL-3.0" /></a>
    <a href="https://github.com/getuloggd/uloggd/commits/main"><img src="https://img.shields.io/github/last-commit/getuloggd/uloggd/main?style=flat-square&amp;color=5865F2" alt="Last commit" /></a>
  </p>

  <p>
    <img src="https://img.shields.io/badge/Next.js-16-000000?style=flat-square&amp;logo=nextdotjs&amp;logoColor=white" alt="Next.js 16" />
    <img src="https://img.shields.io/badge/React-19-149ECA?style=flat-square&amp;logo=react&amp;logoColor=white" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5-3178C6?style=flat-square&amp;logo=typescript&amp;logoColor=white" alt="TypeScript 5" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4-0891B2?style=flat-square&amp;logo=tailwindcss&amp;logoColor=white" alt="Tailwind CSS 4" />
    <img src="https://img.shields.io/badge/Node.js-22-5FA04E?style=flat-square&amp;logo=nodedotjs&amp;logoColor=white" alt="Node.js 22" />
  </p>

  <p>
    <img src="https://img.shields.io/badge/PostgreSQL-17-4169E1?style=flat-square&amp;logo=postgresql&amp;logoColor=white" alt="PostgreSQL 17" />
    <img src="https://img.shields.io/badge/Redis-DC382D?style=flat-square&amp;logo=redis&amp;logoColor=white" alt="Redis" />
    <img src="https://img.shields.io/badge/Rust-Qirvox-B7410E?style=flat-square&amp;logo=rust&amp;logoColor=white" alt="Rust Qirvox" />
    <img src="https://img.shields.io/badge/Drizzle_ORM-C5F74F?style=flat-square&amp;logo=drizzle&amp;logoColor=black" alt="Drizzle ORM" />
    <img src="https://img.shields.io/badge/Better_Auth-000000?style=flat-square" alt="Better Auth" />
  </p>

  <p>
    <a href="https://squarecloud.app" rel="noopener">
      <img src="https://cdn.squarecloud.app/assets/powered-by.svg" alt="Powered by Square Cloud" height="36" />
    </a>
  </p>
</div>

## Overview

uloggd brings your library, play sessions, reviews, and community into one place. Track individual copies of a game, document a playthrough, organize collections, and create your own annual awards.

The interface is available in **Portuguese, English, and Spanish**, supports light and dark themes, and can be installed as a **Progressive Web App (PWA)**. The website and external integrations share the same versioned API.

## Contents

[Features](#features) · [Technology](#technology) · [Getting started](#getting-started) · [Environment variables](#environment-variables) · [Architecture](#architecture) · [Development and testing](#development-and-testing) · [Deploy](#deploy) · [Documentation](#documentation) · [Contributing](#contributing) · [License](#license)

## Features

| Area                         | Capabilities                                                                                                                                                                                               |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Library & copies**         | Track status, ratings, playtime, platforms, editions, storefronts, and ownership. Browse games and individual copies with search, filters, and pagination.                                                 |
| **Journeys & playlog**       | Organize playthroughs, record sessions, and capture notes, progress, and screenshots while you play.                                                                                                       |
| **Reviews & screenshots**    | Publish long-form reviews, rate individual aspects, and share galleries with spoiler controls.                                                                                                             |
| **Collections & tier lists** | Build ordered collections, tier lists, and bingo cards, personalize items, and organize lists into folders.                                                                                                |
| **Series & statistics**      | Follow series completion, explore your library's composition, and review your gaming year.                                                                                                                 |
| **Custom awards**            | Predict annual nominees or pick your own winners. Configure categories and rules, start from a preset, or limit eligibility to the current games in a chosen list. Editions can be liked and commented on. |
| **Drafts**                   | Save a review, session, screenshot, list, tier list, or award as a draft and pick it up later from one page, filtered by kind.                                                                             |
| **Community & profiles**     | Follow players, discover shared interests, comment, like posts, and personalize your profile. Earn minerals and badges as you log, and send minerals to other players.                                     |
| **Connections**              | Link Steam, Twitch, and Xbox accounts and show them on your profile, with what you are playing on Steam or streaming on Twitch when you allow it.                                                          |
| **Accounts & security**      | Sign in with email and password, Google, Discord, or Twitch. Protect the account with passkeys, authenticator codes, and recovery codes.                                                                   |
| **Privacy & moderation**     | Manage content visibility and blocks, with reporting, moderation queues, audited decisions, and account sanctions.                                                                                         |
| **Public API**               | Integrate through `/api/v1` using scoped API keys and a multilingual reference with request and response examples.                                                                                         |

## Technology

| Layer           | Implementation                                                                                       |
| --------------- | ---------------------------------------------------------------------------------------------------- |
| Application     | Next.js 16 App Router, React 19, TypeScript                                                          |
| Interface       | Tailwind CSS 4, Base UI, Lucide, Motion                                                              |
| Database        | PostgreSQL 17 through `pg` and Drizzle ORM, row-level security, checksummed SQL migrations           |
| Authentication  | Better Auth: email and password, Google, Discord and Twitch OAuth, passkeys, TOTP, recovery codes    |
| Email           | Resend for verification, password reset, and email change messages                                   |
| Game catalog    | IGDB as the source of identity and metadata, mirrored in its own PostgreSQL; never queried by a page |
| Game search     | Qirvox, a Rust search engine loaded in-process through napi-rs, with PostgreSQL as the fallback      |
| Catalog caching | Redis storage and refresh leases, bounded local LRU                                                  |
| User media      | Square Cloud Blob through its S3-compatible API, Sharp processing, image screening                   |
| Notifications   | Web push delivered from a PostgreSQL outbox by a worker in the launcher                              |
| Documentation   | Fumadocs and MDX                                                                                     |
| Quality         | ESLint, Prettier, TypeScript, unit tests, database tests, Playwright                                 |
| Production      | Identical Node.js replicas on Square Cloud, rolled out one at a time, behind Cloudflare              |

## Getting started

### Prerequisites

- **Node.js 22** and npm, matching the CI runtime.
- **Rust** (stable) to build the Qirvox native module; without it search falls back to PostgreSQL.
- PostgreSQL 17 and Redis, with credentials for your own development environment.
- Twitch application credentials for IGDB access.
- Storage and integration credentials for the features you intend to use; see [Environment variables](#environment-variables).

### 1. Install

```bash
git clone https://github.com/getuloggd/uloggd.git
cd uloggd
npm ci
```

### 2. Configure your environment

Copy [`.env.example`](.env.example) to `.env.local` and fill in the values for your development environment. Set `NEXT_PUBLIC_SITE_URL` and `BETTER_AUTH_URL` to `http://localhost:3000`.

<details>
<summary>Copy the environment template</summary>

**macOS / Linux**

```bash
cp .env.example .env.local
```

**Windows / PowerShell**

```powershell
Copy-Item .env.example .env.local
```

</details>

### 3. Prepare the development database

Check the configured connections, then apply the tracked migrations to your development database:

```bash
npm run db:check
npm run db:apply
```

The portable schema is in [`db/baseline`](db/baseline), native auth migrations in [`db/drizzle`](db/drizzle), and subsequent SQL migrations in [`db/migrations`](db/migrations). [`supabase/migrations`](supabase/migrations) remains read-only historical evidence. See [Database architecture](docs/architecture/database.md) for grants, policies, and migration conventions.

### 4. Start the application

```bash
npm run dev
```

Open [localhost:3000](http://localhost:3000).

## Environment variables

[`.env.example`](.env.example) contains the complete configuration template. Keep `.env.local` out of version control.

| Configuration            | Variables                                                                                                                                                           |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Site origin              | `NEXT_PUBLIC_SITE_URL`, optional `CONTACT_EMAIL` and `SUPPORT_EMAIL`                                                                                                |
| PostgreSQL               | `DATABASE_URL`, `DIRECT_URL`, optional `API_POOL_MAX`                                                                                                               |
| Authentication           | `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, optional `AGE_ASSERTION_SECRET`  |
| Authentication email     | `RESEND_API_KEY`, `AUTH_FROM_EMAIL` (a verified sender domain)                                                                                                      |
| IGDB and Twitch sign-in  | `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, optional `IGDB_REQUESTS_PER_SECOND`                                                                                     |
| Catalog database         | `CATALOG_DATABASE_URL`, `CATALOG_DATABASE_CA_CERT`, `CATALOG_DATABASE_CLIENT_CERT`, `CATALOG_DATABASE_CLIENT_KEY`, `IGDB_WEBHOOK_SECRET`                            |
| Redis catalog storage    | `REDIS_URL`, `REDIS_CA_CERT` or `REDIS_CA_CERT_PATH`                                                                                                                |
| Game search              | optional `SEARCH_ENGINE` (`qirvox` or `postgres`), `SEARCH_SHADOW_SAMPLE`, `QIRVOX_DIR`                                                                             |
| User media               | `SQUARE_BLOB_ENDPOINT`, `SQUARE_BLOB_REGION`, `SQUARE_BLOB_BUCKET`, `SQUARE_BLOB_ACCESS_KEY_ID`, `SQUARE_BLOB_SECRET_ACCESS_KEY`, `NEXT_PUBLIC_MEDIA_BASE_URL`      |
| Turnstile                | `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`                                                                                                            |
| Steam                    | `STEAM_API_KEY`                                                                                                                                                     |
| Xbox account linking     | `XBOX_CLIENT_ID`, `XBOX_CERTIFICATE`, `XBOX_PRIVATE_KEY`, `XBOX_TOKEN_KEYS`, optional `XBOX_PREVIOUS_CERTIFICATE`, `XBOX_PREVIOUS_PRIVATE_KEY`, `XBOX_REDIRECT_URI` |
| Web push                 | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `PUSH_DISPATCH_SECRET`                                                    |
| Backloggd partner import | `BACKLOGGD_PARTNER_USER_AGENT`, `BACKLOGGD_PARTNER_HEADER_NAME`, `BACKLOGGD_PARTNER_HEADER_VALUE`                                                                   |
| Runtime and memory       | optional `WEB_CONCURRENCY`, `MEMORY_LIMIT_MB`, `WORKER_HEAP_MB`, `WORKER_RSS_LIMIT_MB`, `ULOGGD_CACHE_MB`                                                           |
| Replica identity         | `ULOGGD_INSTANCE_ID`, `ULOGGD_SQUARE_CLUSTER`: written by the deploy, metadata only, empty locally                                                                  |

**One specification.** [`scripts/deploy/production-env.mjs`](scripts/deploy/production-env.mjs) lists every production variable with its phase, secrecy and format. `npm run check:production-env` validates the build half; the deploy compares the replicas' runtime environments by hash, never printing a value.

**Build-time configuration.** `NEXT_PUBLIC_*` values are embedded in browser code during `next build`. Configure them in the build environment as well as the deployment environment. `NEXT_PUBLIC_SITE_URL` is required for canonical URLs, sitemaps, and social cards.

**Database connections.** Use a standard PostgreSQL URL or compatible transaction pooler for `DATABASE_URL`. `DIRECT_URL` must support session-level operations for migrations and database tests. Runtime pool sizing is configurable through `API_POOL_MAX`.

**Server credentials.** Database credentials, authentication secrets, storage credentials, and provider secrets remain server-only. Never put them behind a `NEXT_PUBLIC_` prefix.

**Public origin.** `BETTER_AUTH_URL` must be the exact public origin, such as `https://uloggd.com`. Route handlers build every absolute redirect from it, because behind the edge a request's own URL is the internal listener.

**OAuth callbacks.** Register `/api/auth/callback/google`, `/api/auth/callback/discord`, and `/api/auth/callback/twitch` under your `BETTER_AUTH_URL` origin. Public profiles start empty; provider names and photos are never copied into them automatically. See [authentication operations](docs/operations/self-hosted-auth.md).

Integration setup: [media storage](docs/operations/square-blob-media.md) · [catalog cache](docs/operations/igdb-series-performance.md) · [web push](docs/operations/web-push.md) · [Xbox linking](docs/operations/xbox-live.md) · [Backloggd imports](docs/operations/backloggd-import.md).

## Architecture

Routing, product domains, infrastructure, and providers have explicit owners:

```text
src/
├── app/             Routes, layouts, metadata, and composition
├── features/        Product UI, contracts, hooks, readers, and styles
├── server/          API infrastructure, database pool, cache, media, and runtime
├── integrations/    Better Auth, Resend, IGDB, Qirvox, Redis, Square, Steam, Twitch, and imports
├── components/      Generic UI primitives, layout, and shared widgets
├── shared/          Generic utilities, hooks, localization, and navigation
└── styles/          Global entrypoint, tokens, and shared style rules
scripts/             Database, media, catalog, deploy, and maintenance tooling
qirvox/              Rust search engine core, napi-rs module, server and benchmarks
tests/               Unit, database, and browser suites
docs/                Architecture, operations, product, and development guides
content/docs/        Public API documentation sources
public/              Static assets and PWA resources
db/                  Portable baseline, native auth and domain migrations
supabase/migrations/ Historical SQL migrations (not executed by runtime)
```

- **Pages use the application API.** `/api/v1` provides the shared contract for the website and integrations.
- **Authorization includes database enforcement.** Row-level security, grants, and scoped database functions protect data alongside API identity and scope checks.
- **Providers are isolated.** External protocols and SDKs live in `src/integrations`; domain behavior belongs to `src/features`.
- **IGDB says what a game is; uloggd says what people think of it.** The whole IGDB catalog is mirrored in a separate PostgreSQL database, kept current by webhooks and reconciliation outside any request. Ratings, popularity, trending and discovery come only from uloggd's own community. See [Catalog and community](docs/architecture/catalog-and-community.md).
- **Catalog caches contain public catalog data.** Redis holds cached answers, invalidated by key; a bounded local LRU serves repeated reads. User progress and private content are kept out of this cache.
- **Search runs in-process.** Each worker holds a Qirvox index derived from the catalogue, synced every minute; PostgreSQL answers whenever the index is not ready.
- **Any replica serves any request.** Durable state lives in PostgreSQL, Redis and Blob; process memory and disk are caches; once-only work is claimed with a lease. See [Horizontal scaling](docs/operations/horizontal-scaling.md).
- **Runtime resources are bounded.** A shared IGDB budget, cache limits, and worker memory controls support the persistent deployment.

Read [Project structure](docs/architecture/project-structure.md) for dependency rules and code placement, and [AGENTS.md](AGENTS.md) for repository conventions. `npm run check:architecture` checks layer boundaries and runtime cycles.

## Development and testing

### Commands

| Command                        | Purpose                                             |
| ------------------------------ | --------------------------------------------------- |
| `npm run dev`                  | Start the development server                        |
| `npm run build`                | Create a production build                           |
| `npm run start`                | Serve a local production build                      |
| `npm run lint`                 | Check ESLint rules                                  |
| `npm run check:architecture`   | Check dependency boundaries and runtime cycles      |
| `npm run check:independence`   | Check that nothing depends on Supabase again        |
| `npm run format:check`         | Check repository formatting                         |
| `npm run format`               | Apply Prettier formatting                           |
| `npm run db:check`             | Verify both database connections                    |
| `npm run db:apply`             | Apply pending SQL migrations from `db/`             |
| `npm run test:unit`            | Run all recursively discovered unit tests           |
| `npm run test:db`              | Run database tests sequentially                     |
| `npm run test:e2e`             | Run Playwright against the development server       |
| `npm run test:e2e:built`       | Run Playwright against a production build           |
| `npm run e2e:clean`            | Clean up accounts left by interrupted browser tests |
| `npm run package:square`       | Assemble the Square Cloud deployment artifact       |
| `npm run check:production-env` | Validate the build-time production configuration    |
| `npm run deploy:replicas`      | Plan, check drift, deploy, or report on replicas    |

Media maintenance and catalog tooling are documented in the [operations guides](docs/README.md#operations) and exposed through [`package.json`](package.json).

### Validation layers

| Suite    | Coverage                                                                | Environment                                                                             |
| -------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| Unit     | Domain logic, cache and media policies, UI contracts, source boundaries | Local fixtures; individual integration checks may require configured services           |
| Database | Grants, RLS, RPCs, request identity, and data behavior                  | Session-capable `DIRECT_URL`                                                            |
| Browser  | Navigation, editors, authentication, and responsive flows               | Desktop and mobile Chromium; a direct PostgreSQL fixture connection for signed-in flows |

Signed-in browser tests use temporary accounts. Those cases skip when a direct PostgreSQL fixture connection is unavailable. Install Chromium before the first browser run:

```bash
npx playwright install chromium
npm run test:e2e:built
```

The [Checks workflow](.github/workflows/checks.yml) runs type generation, TypeScript, lint, architecture and provider independence checks, formatting checks, unit tests, and a production build. Database and browser suites run separately with the configured test environment.

## Deploy

Production runs as identical Node.js replicas on **Square Cloud**, behind **Cloudflare**; each replica is a persistent cluster of workers. The root [`server.js`](server.js) is the launcher configured by [`squarecloud.app`](squarecloud.app).

```bash
npm run package:square
```

Run packaging in a Bash environment. [`scripts/deploy/package-square.sh`](scripts/deploy/package-square.sh) builds with Turbopack and assembles `square-deploy/` with the standalone server, static assets, public files, runtime helpers, cache handler, and Linux Sharp binaries, then refuses a tree whose server externals would not load once deployed ([Local CI and deploy](docs/operations/local-ci-and-deploy.md), "The bundler").

The [Deploy workflow](.github/workflows/deploy.yml) validates the application, builds the artifact once, and rolls it out to every replica in turn, waiting for each to report healthy on the new commit before the next. It runs on pushes to `main` and can also be triggered manually. Replicas, configuration drift and rollback are in [Horizontal scaling](docs/operations/horizontal-scaling.md).

Configure the repository secrets the workflow checks before it builds: `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_TURNSTILE_SITE_KEY`, `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`, `SQUARE_TOKEN` and `SQUARE_APPLICATION_IDS` (one application id per line; the older single `SQUARE_APPLICATION_ID` still works). `NEXT_PUBLIC_MEDIA_BASE_URL` and `ULOGGD_RUNTIME_ENV` are optional. The repository variable `ULOGGD_DEPLOY_HOLD=true` builds without deploying. Configure runtime database, cache, authentication, and storage secrets in the Square Cloud application environment.

The same checks and deploy also run from a Windows workstation with `npm run ci:local` and `npm run deploy:local`; see [Local CI and deploy](docs/operations/local-ci-and-deploy.md).

Database migrations are managed separately from code deployment. Apply compatible schema changes with `npm run db:apply` before deploying code that requires them. Backup, restore, and moving to another PostgreSQL host are covered in [authentication and PostgreSQL operations](docs/operations/self-hosted-auth.md).

## Documentation

| Resource                             | Start here                                                                |
| ------------------------------------ | ------------------------------------------------------------------------- |
| Documentation index                  | [`docs/README.md`](docs/README.md)                                        |
| Project structure & dependency rules | [Architecture guide](docs/architecture/project-structure.md)              |
| Database & migrations                | [Database architecture](docs/architecture/database.md)                    |
| Authentication, backup & portability | [Authentication operations](docs/operations/self-hosted-auth.md)          |
| API design                           | [Public API architecture](docs/architecture/public-api.md)                |
| Live API reference                   | [uloggd.com/en/developers](https://uloggd.com/en/developers)              |
| Media storage & processing           | [Square Cloud Blob operations](docs/operations/square-blob-media.md)      |
| Catalog caching & rate limits        | [IGDB performance guide](docs/operations/igdb-series-performance.md)      |
| Catalog bootstrap, webhooks & sync   | [Catalog operations](docs/operations/catalog-operations.md)               |
| Game search engine                   | [Qirvox](docs/qirvox/README.md)                                           |
| Replicas, deploy & rollback          | [Horizontal scaling](docs/operations/horizontal-scaling.md)               |
| Product plans                        | [Roadmap](docs/product/roadmap.md) and [backlog](docs/product/backlog.md) |

The public API reference is generated from [`src/features/docs/api-reference.ts`](src/features/docs/api-reference.ts) and [`content/docs`](content/docs).

## Contributing

1. Read the [architecture guide](docs/architecture/project-structure.md) and [repository conventions](AGENTS.md).
2. Keep changes focused, placing domain code and provider integrations in their owning layers.
3. Run formatting, lint, architecture checks, and the test suites relevant to the change.
4. Describe the change, verification, and any operational requirements in the pull request.

For Next.js changes, consult the installed guides in `node_modules/next/dist/docs/`. Keep schema migrations explicit and provider credentials out of client code.

## License

Licensed under the [GNU General Public License v3.0](LICENSE).
