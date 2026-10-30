# Horizontal scaling

uloggd runs as **N identical replicas**: N Square Cloud applications built
from one artifact, behind one domain, with Square Cloud's load balancer in
front. Any request may reach any replica, and the application does not know
how many there are or what they are called.

As of this document there is **one** replica (`uloggd-atlas`, cluster
`nasa-cluster`) and **no load balancer is configured**. Everything below makes
a second replica safe to add; adding it is a manual step (the last section).

## Invariants

1. Any request can be served by any replica, and any replica can die.
2. No replica is special: no primary, no leader chosen by name.
3. Durable state lives only in PostgreSQL (product and catalogue), Redis and
   Square Cloud Blob. Process memory and the local disk are caches.
4. Work that must happen once (catalogue sync, push delivery, webhook
   processing) is claimed in a shared store, with a lease, and is safe to
   repeat.
5. Instance identity (`ULOGGD_INSTANCE_ID`, `ULOGGD_SQUARE_CLUSTER`) is
   metadata: logs, health and the footer. `npm run check:architecture` fails
   if anything else imports it, reads those variables, or names a replica.
6. Every replica runs the same commit. The deploy checks it; `/api/health/replica`
   reports it.

## State, by where it lives

| State                                       | Where                                                      | Class | Notes                                                                                                         |
| ------------------------------------------- | ---------------------------------------------------------- | ----- | ------------------------------------------------------------------------------------------------------------- |
| Sessions (Better Auth)                      | PostgreSQL `uloggd_auth`                                   | A     | Cookie cache disabled: every request reads the session row, so a sign-out is seen by every replica            |
| Passkey and 2FA challenges, verification    | PostgreSQL                                                 | A     | No in-memory challenge store                                                                                  |
| Auth rate limit                             | PostgreSQL (`rateLimit.storage`)                           | A     | Global across replicas                                                                                        |
| Public API rate limit                       | PostgreSQL `claim_api_rate_limit`                          | A     | Serialised on the key's row                                                                                   |
| Import, profile image and screenshot quotas | PostgreSQL                                                 | A     |                                                                                                               |
| IGDB request budget                         | Redis gate (4 per 1.1 s, 8 open)                           | A     | Shared by every replica and job; see "Redis down"                                                             |
| Catalogue sync jobs                         | Redis lease + `catalog.sync_checkpoints`                   | A     | One runner at a time across all replicas                                                                      |
| IGDB webhook inbox                          | PostgreSQL, `FOR UPDATE SKIP LOCKED`                       | A     |                                                                                                               |
| Push outbox                                 | PostgreSQL, claim with lease and token                     | A     | At least once; see "Push"                                                                                     |
| Capture thumbnail backfill                  | PostgreSQL, claim with lease and token                     | A     | Run by hand, never by a replica; two runs never share a capture; see `square-blob-media.md`                   |
| Arcade re-checks and data events            | PostgreSQL, claim with lease and token                     | A     | Claimed by every replica's Arcade worker; see "Background work"                                               |
| Arcade weekly re-review sample              | PostgreSQL, try-lock and ISO-week row                      | A     | Every replica's Arcade worker asks hourly; claimed by its ISO-week row in PostgreSQL; see "Background work"   |
| Arcade report holds                         | PostgreSQL, try-lock and `SKIP LOCKED`                     | A     | Every replica's Arcade worker settles due holds each minute; once-only in the function; see "Background work" |
| Arcade network facts cache                  | PostgreSQL (`arcade_domain_facts`, `arcade_address_facts`) | A     | Shared by every replica's checks; a newer answer replaces an older one, a failure never replaces an answer    |
| Arcade caches (`arcade:*`)                  | Redis, 30 s (10 min for plays)                             | A     | Cache only: every reader falls back to PostgreSQL; playability changes delete the keys                        |
| RDAP bootstrap map (IANA)                   | Process memory, 24 h                                       | B     | Which RDAP server answers for a top-level domain; each process reads it once a day, 5 min after a failure     |
| Public Suffix List                          | The build (`public-suffix-data.ts`)                        | B     | Committed with the code, identical on every replica; never downloaded at run time                             |
| Catalogue cache L2                          | Redis, with claims                                         | A     |                                                                                                               |
| Catalogue cache L1                          | Process memory (24 MB LRU)                                 | B     | Public answers only, time-bounded; never authorisation                                                        |
| Share images (finished JPEG cards)          | Redis `{uloggd:og:v6}`, 32 MiB budget, 1 to 24 h by kind   | A     | Cache only; drawn once across replicas under a lease; fallbacks 60 s; see "Share images" below                |
| Share image fonts                           | Process memory, read on a process's first card             | B     | Inter, about 1.7 MB, committed with the code (`share-images.md`); code the renderer needs, not a cache        |
| Next data cache, `unstable_cache`           | Process memory                                             | B     | Time-based only; nothing calls `revalidateTag`/`revalidatePath`, so there is no cross-replica purge to miss   |
| Qirvox index and snapshot                   | Process memory, `QIRVOX_DIR` on disk                       | B     | Derived from PostgreSQL; each process builds or opens its own and syncs every minute                          |
| Connection pools, log throttles             | Process                                                    | B     |                                                                                                               |
| Media                                       | Square Cloud Blob                                          | A     | Nothing user-uploaded is written to local disk                                                                |
| Clip uploads                                | Square Cloud Blob (`clips/`), PostgreSQL rows and quotas   | A     | Checked, remuxed and decoded in the request's memory, never on disk; see `square-blob-media.md`, "Clips"      |
| Clip processing slot                        | Process (one clip per worker)                              | B     | A concurrency gate, not state: a clip that finds it taken is answered 503 `busy` and sent again               |
| uloggd-media module and its self test       | Process memory                                             | B     | Loaded once per process from `media-native/node`; the self test's answer is `checks.clips`                    |

A: shared and safe with N replicas. B: local, disposable, rebuilt on start.

### Cache layers

| Layer | Store       | Invalidation    | Cross-replica consistency                                       |
| ----- | ----------- | --------------- | --------------------------------------------------------------- |
| L1    | Process LRU | TTL             | Each replica may serve a slightly older public answer until TTL |
| L2    | Redis       | TTL, claims     | Shared                                                          |
| L3    | PostgreSQL  | Source of truth | Shared                                                          |

Anything personal or permission-dependent is not cached in L1.

### Local disk

Written at run time: Qirvox snapshots (derived, safe to lose) and the catalogue
job's failure log under `.migration-artifacts/catalog/` (diagnostic). The
launcher deletes `.next/standalone/.next/cache` at boot. A new replica starts
with an empty disk and works.

## Background work with N replicas

Every replica's launcher starts the same workers. They coordinate through the
shared stores, not through knowing about each other.

- **Catalogue sync** (`scripts/catalog/sync-catalog.mts --worker`, every five
  minutes): takes the Redis lease `{uloggd:igdb:v1}:catalog-jobs:<target>`
  (15 minutes, renewed every minute, released by token). **If the catalogue
  Redis is unreachable, a worker skips its turn** rather than run without a
  lease beside N copies of itself. A hand-run job (no `--worker`) still runs
  without Redis.
- **Webhook inbox**: claimed with `SKIP LOCKED`; any replica drains it.
- **Push**: `claim_push_jobs` claims with `SKIP LOCKED` and a 120 s lease;
  completion and failure are fenced by the lease token; an expired lease is
  re-claimed.
- **Arcade** (`src/server/runtime/arcade-worker.js`, every 60 s, only with
  `DATABASE_URL` and `ARCADE_DISPATCH_SECRET`): claims due URL re-checks
  (`private.claim_arcade_rechecks`) and, with `ARCADE_ID_KEYS`, data events
  (`private.claim_arcade_data_events`), each with a token and a lease, and
  posts each claim to its own replica's `/api/arcade/recheck` or
  `/api/arcade/deliver-event`, which do the work and complete the claim. An
  expired claim is taken again by any replica, so a check can run twice and a
  data event can be delivered twice, which is harmless: a check only records
  what it saw, and acting on a revocation, a deletion or a new nickname twice
  leaves the developer where once did.
  Hourly, `private.prune_arcade()`, which is safe to run on every replica,
  and the weekly re-review sample, claimed by its ISO-week row in PostgreSQL:
  every replica asks `private.sample_arcade_rereviews()` at most hourly, and
  the function takes a try-advisory-lock and inserts the week's row in
  `private.arcade_rereview_weeks` before it schedules anything, in one
  transaction, so exactly one replica draws each week and the others get
  null. No lease, Redis key or process state is involved beyond an in-memory
  hourly gate, which is only a cache.
  Every tick, right after the re-checks and before the data events, the
  report holds that are due (`select * from private.settle_arcade_report_holds(10)`,
  phase 2b): once-only work claimed in PostgreSQL, where the function's
  `pg_try_advisory_xact_lock` makes another replica's call at the same moment
  answer no rows at once, and `FOR KEY SHARE` and `FOR UPDATE ... SKIP LOCKED`
  pass over a game, or its developer's row, that another transaction holds
  until the next minute. It never waits and is safe to repeat: a settle
  weighs each game again under its lock. Its failures are isolated like the
  draw's. It deletes no Redis key, so a hidden game's `arcade:frame:live` and
  `arcade:state` keys run out on their 30 s TTL.
  The URL checks the replicas run (from a request or a claimed re-check) also
  look up network facts when an ADMIN turned that on: the answers are cached
  in PostgreSQL for every replica, and two replicas checking one domain at
  once may both look it up, which is harmless, since the cache keeps only the
  newer answer and a failure never replaces a good one. Nothing about it is
  once-only, and with the switch off no replica makes those requests.
  Its Redis keys (`arcade:frame:live:<slug>`, `arcade:state:<app id>`,
  `arcade:play:<instance id>`) are shared caches with a database fallback,
  never the record; a global flag change deletes every live game's keys.
  `docs/operations/arcade.md` has the runbook.

The push and Arcade workers post to their own replica at its internal origin
(`src/server/runtime/internal-origin.js`), never to another replica. They try,
in this order: `ULOGGD_INTERNAL_ORIGIN` when the deployment sets it;
`http://<HOSTNAME>:<port>` unless `HOSTNAME` is a wildcard (`0.0.0.0`, `::`),
because the launcher binds the web workers to it and on Square Cloud nothing
then listens on the loopback; then `http://127.0.0.1:<port>` and
`http://[::1]:<port>`. The next address is tried only when a request reached
no server (refused, unresolved, no connection), so the fallback never starts a
claim's work twice, and the address that answered is tried first next time.

### Push: at least once, and how duplicates are absorbed

A replica that hands a message to the push service and dies before recording
it leaves a lease that expires; another replica sends it again. Delivery is
therefore **at least once, not exactly once**. Two things absorb the repeat:
each send carries the Web Push `Topic` (the notification id without hyphens),
so the push service replaces a copy still waiting for the device; and the
service worker shows notifications with `tag = notification id`, so a copy
that does arrive replaces the first on screen.

Arcade notices (the five `arcade_*` kinds, which name a game) are keyed by
kind and game instead, because `private.arcade_notify` replaces the older
notice of the same kind about the same game in the inbox with a new row: the
tag is `arcade:{kind}:{target_id}`, and the topic is a hash of that same
string (its SHA-256 in base64url, cut to 32 characters, hyphens dropped as
for any topic). A retry and a newer notice both replace the copy the push
service still holds. On the device, the service worker closes a shown
notification with that tag before showing the new one, so the newer notice
alerts as new on every engine instead of silently replacing the older
(`renotify` would do it only in Chromium, and is not used).

### Share images: one render across the fleet

A share card (`docs/operations/share-images.md`) is looked up in Redis
(`{uloggd:og:v6}:card:<kind>:<locale>:<subject>`) before anything is read,
so a card drawn by one worker serves every worker of every replica. Drawing
one is not once-only work (twice is harmless), but a link pasted in a busy
chat brings every member's client at once, so a miss takes a lease,
`{uloggd:og:v6}:lease:<card>` (`SET NX PX`, 10 s, released by its token):
its holder draws, the others look for the card every 100 ms for up to 4 s,
take the lease over if it lapses without a card, and draw it themselves if
the wait runs out. Inside a process, requests for a card being drawn share
the render. The namespace is bounded by a Lua script on every write: 32 MiB
and 4,096 cards charged, soonest to expire dropped first, and nothing added
once the instance reports 432 MiB in use, the catalogue's own line, since
the instance runs `noeviction`. With Redis unreachable every request draws
its card and nothing is kept in memory instead. Nothing deletes a card when
its subject turns private, is deleted or is taken down, so every card of
something a person owns expires within an hour.

### IGDB: Redis down

The Redis gate is the only place every replica's IGDB requests are counted.
When Redis is configured but unreachable, each process keeps its cluster and
process gates and additionally spaces its own IGDB requests
(`IGDB_DEGRADED_INTERVAL_MS`, default 1000 ms) until Redis answers again. With
N replicas of W workers that is at most N x W requests per second in the worst
case, which the 429 breaker then slows; lower the interval only with that in
mind.

## Health

| Endpoint              | Reader                | Says                                                                 |
| --------------------- | --------------------- | -------------------------------------------------------------------- |
| `/api/health`         | The external monitor  | `{status, timestamp}` only; unchanged                                |
| `/api/health/replica` | The deploy, operators | `up` / `degraded` / `down`, checks, build, Qirvox versions, instance |

`/api/health/replica` is cheap: one indexed read on each database and a Redis
lookup, each under a 2 s deadline; no IGDB. `down` (HTTP 503) means the
product database or the catalogue does not answer, or the build went out
before a migration it needs: the product database lacks an object of a
migration this build calls (`checks.databaseSchema: false`, `PRODUCT_SCHEMA`
in `src/server/health/health-probes.ts`), or the catalogue a table this
build writes (`checks.catalogSchema: false`). Each schema probe is a system
catalogue read until it first answers true, then an answer kept in that
process's memory, a cache only: a migration is never undone under a running
build. `degraded` (200) means it serves with less: Redis unreachable,
Qirvox not ready and search on PostgreSQL, or clip uploads refused because
the uloggd-media module did not load or decode its self test
(`checks.clips: false`). It never includes hosts, errors
or credentials.

Qirvox reports `indexVersion` (when the base index was built),
`sourceVersion` (the catalogue `updated_at` of the last change applied) and the
engine version, so two replicas' indexes can be compared.

## Identity

| Variable                | Set by                                     | Used for                      |
| ----------------------- | ------------------------------------------ | ----------------------------- |
| `ULOGGD_INSTANCE_ID`    | The deploy, from the application's name    | Logs, `/api/health/replica`   |
| `ULOGGD_SQUARE_CLUSTER` | The deploy, from the application's cluster | Footer, `/api/health/replica` |

Square Cloud injects only `PORT`, `HOST` and `NODE_ENV`; the cluster is known
only through its API (`GET /v2/apps/{id}`), which is why the deploy writes it.
It is a runtime variable, not `NEXT_PUBLIC_*`: one artifact serves every
replica, so a build-time value would be the same everywhere. The footer reads
it per request (every page renders dynamically).

`build-info.json` (commit, build time, package and Qirvox versions) is written
into the artifact by `package-square.sh`.

## Configuration

`scripts/deploy/production-env.mjs` is the specification: every variable, its
phase (`build`, `runtime`, `instance`), whether it is secret, whether it is
required, and a format check. Values are never stored in the repository.

- `npm run check:production-env`: the build half, run by the deploy workflow
  before building. Prints names and verdicts only.
- `npm run deploy:replicas -- env-check`: every replica's environment against
  the schema and against each other. Differences are found by comparing
  hashes; output says `configured`, `missing`, `differs` or `invalid`, never a
  value (behaviour switches such as `SEARCH_ENGINE` are shown).
- `npm run deploy:replicas -- env-export <app id> <file>`: writes one
  replica's environment to a local file (mode 0600) without printing it, to
  seed the canonical environment.

The canonical runtime environment can be kept in the repository secret
`ULOGGD_RUNTIME_ENV` (dotenv text). When set, the deploy merges it into each
replica before deploying it (Square's `POST /envs` merges; nothing is
deleted). When unset, the deploy requires the replicas to already agree and
stops on drift. Square applies environment changes on restart, which the
deploy does next.

## Deploy

`.github/workflows/deploy.yml`, on every push to `main`:

1. Checks, unit tests, `check:production-env`, build, packaging. One archive,
   its sha256 printed.
2. `scripts/deploy/replicas.mjs deploy`, for each replica in the order of
   `SQUARE_APPLICATION_IDS`:
   merge environment and instance metadata, commit the archive, restart, then
   poll that replica's **own** address (`<app>.squareweb.app/api/health/replica`,
   not the shared domain, which could answer from another replica) until it is
   `up` or `degraded` **and** reports this commit. Fifteen minutes at most.
3. Any failure stops the deploy before the next replica is touched, and the
   message says which replicas are on the new build, which one is restarted but
   unverified, and which were not touched.
4. A final status across every replica; different commits fail the job.

`SQUARE_TOKEN` needs the envs scopes (`envs:read`, `envs:write`) besides
reading, committing and restarting applications. Without them the deploy
still ships, with a warning, but cannot check drift or write the instance
metadata, so the footer shows no cluster.

Concurrency: the workflow's `square-deploy` group runs one deploy at a time and
never cancels one in progress.

While a deploy rolls, replicas briefly run two builds. Database migrations are
applied before deploying (`npm run db:apply`) and must stay compatible with
the previous build, which is already the rule.

### Rollback

Redeploy an earlier artifact, the same way:

- re-run the Deploy workflow for the earlier commit (`workflow_dispatch` on
  that ref), or
- download its `uloggd-standalone` artifact from that run and
  `ULOGGD_EXPECTED_COMMIT=<sha> SQUARE_TOKEN=... SQUARE_APPLICATION_IDS=... npm run deploy:replicas -- deploy <zip>`.

Either way every replica is rolled back in turn with the same checks.

The schema stays where it is (migrations are forward only), so the earlier
build meets rows it does not know. Media is where that leaves files behind:
a build from before a media prefix existed drops that prefix's keys from
`media_delete_queue` without deleting the objects. A rollback past the
Galeria's clips does that with `clips/` keys; the sweep that recovers them
is in `square-blob-media.md` ("Builds before clips").

`npm run deploy:replicas -- status` shows every replica's health and build and
fails on version drift.

## Memory

`MEMORY=3072` in `squarecloud.app` is **per application**. N replicas reserve
N x 3072 MB of the account's plan. Inside one application the launcher splits
the limit across workers (heap 768 MB, recycle at 1152 MB with two workers);
that plan is unchanged by adding replicas.

## Adding a replica (manual, in Square Cloud)

These steps are not automated and have not been performed.

1. Create a new application in the Square Cloud dashboard, in the cluster
   wanted, with the same plan memory. Any name; it becomes
   `ULOGGD_INSTANCE_ID`. (`SUBDOMAIN=uloggd` in `squarecloud.app` only applies
   at creation and is already taken; Square assigns `<name>.squareweb.app`.)
2. Seed its environment: `env-export` from an existing replica, then import
   that file in the dashboard (or set `ULOGGD_RUNTIME_ENV`), and delete the
   local file. Run `env-check` until it reports no drift.
3. Add its id to the repository secret `SQUARE_APPLICATION_IDS` (one id per
   line, existing replica first), then remove `SQUARE_APPLICATION_ID`.
4. Run the Deploy workflow. The new replica receives the same artifact and is
   checked like the others.
5. Attach the custom domain `uloggd.com` to the new application as well.
   Square Cloud balances a domain shared by several applications and fails
   over between them; the plan limits how many (Standard 2, Pro 5,
   Enterprise 10). Cloudflare and DNS do not change.
6. Confirm: `GET /v2/apps/load-balancers`, then `status`, then the footer on
   `uloggd.com` showing different clusters across requests.

Until step 5 the new application serves only its own `squareweb.app` address.
