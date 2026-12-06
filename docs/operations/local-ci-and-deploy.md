# Local CI and deploy

The checks and the deploy that GitHub Actions runs, run from a Windows
machine instead: for when Actions is not available. Nothing here replaces or
changes the workflows in `.github/workflows/`; they stay the reference.

## Local CI

```powershell
npm run ci:local                      # checks.yml + qirvox.yml + media-native.yml (Windows legs)
npm run ci:local -- -Install          # with npm ci first, as on a clean checkout
npm run ci:local -- -Linux            # also cross compile the Linux Qirvox and uloggd-media modules
npm run ci:local -- -Skip qirvox      # without the Qirvox checks
npm run ci:local -- -Skip media       # without the uloggd-media checks
```

`-Skip` takes `app`, `build`, `qirvox` and `media`, alone or together.

`scripts/local/ci.ps1` runs, in order, stopping at the first failure:

| Workflow         | Step                                                                                                                                                                                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| checks.yml       | `npm ci` (with `-Install`), `next typegen`, `tsc --noEmit`, `lint`, `check:architecture`, `check:independence`, `format:check`, `test:unit`, `build`, the editors' first load (`check-editor-first-load.mjs`)                                          |
| qirvox.yml       | `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test`, `npm ci` in `qirvox/node` (with `-Install`), the napi build, loading it from Node, `npm test`                                                                                           |
| media-native.yml | `cargo fmt --check`, `cargo clippy -D warnings` and `cargo test` in `media-native/`, `npm run media:native:build`, the module's self test from Node, `npm test` in `media-native/node`; with `-Linux`, the zig build of the Linux module and its check |

The uloggd-media steps (`media-native/`, the clip validator, remuxer and
keyframe decoder) run first, before the application's: the unit suite then
loads this commit's module (`tests/unit/server/media/user-clip.test.mts` and
`clip-mediabunny.test.mts` run the real pipeline on the fixture clips, and
skip, saying why, where no module was built), as `deploy.yml` builds it
before its unit suite. `-Skip media` leaves whatever module was built last.

## Deploy

```powershell
npm run deploy:local -- -DryRun       # build, verify and archive; upload nothing
npm run deploy:local                  # the same, then asks, then deploys
npm run deploy:local -- -ConfirmCommit <first 8 of HEAD>   # without a terminal
```

`scripts/local/deploy.ps1` follows `deploy.yml`:

1. The configuration below, checked as the workflow's first step checks its
   secrets.
2. A clean working tree: the artifact reports HEAD's commit, so it must be
   exactly HEAD.
3. `npm run check:production-env`.
4. The CI checks (`ci.ps1 -Skip build -Linux`): the uloggd-media checks,
   the application checks without the build and the editors' first load,
   which the packager does, the
   Qirvox checks, and both Linux modules, cross compiled.
5. `scripts/deploy/package-square.sh` (a Turbopack build, see "The bundler"
   below, then the editors' first load on that build:
   `check-editor-first-load.mjs` fails the deploy when a route's First Load
   JS holds TipTap, ProseMirror, lowlight, highlight.js or emoji-mart), then
   `scripts/deploy/verify-deploy-tree.sh` (the workflow's
   "Verify the deploy tree" step, the same list; keep the two in step).
6. One zip archive (Windows' own `tar`, which writes `/` separators), checked
   for the entries the workflow checks and the 100 MiB API limit.
7. Read-only: `replicas.mjs plan`, `replicas.mjs env-check` across every
   replica, and `squarecloud status` (the official CLI) when installed.
8. A confirmation: the commit's first eight characters, typed back. Nothing is
   uploaded before it.
9. `replicas.mjs deploy`, the workflow's rolling deploy, in two calls: the
   first replica alone, and, once its `/api/health/replica` reports search as
   `qirvox/ready` and `clips` as `true`, the others. `clips: false` (the
   uloggd-media module did not load or did not decode its self test) stops
   the deploy there, the others untouched. Then `replicas.mjs status`, which
   prints each replica's clips check too.

The upload goes through `replicas.mjs` (the Square Cloud API), not
`squarecloud commit`: it is what production is deployed with today, one
replica at a time, each checked healthy on the new commit before the next,
with the instance metadata written into each environment. The CLI is used for
the platform status only.

For those minutes the replicas run two builds side by side, and each reads
what the other writes as far as it can. A replica still on the build before
Profile Studio's schema 2 draws the default layout for every profile
published in schema 2. A layout image key such a replica drains from
`media_delete_queue` leaves its Blob object behind (its `removeImage` does
not know the `layout/` prefix), an unnamed orphan of at most 6 MiB accepted
for a window of minutes. The same holds one release later: a replica still
on 1afbb05a requires the colour fields and the old 0.02 box minimum that the
next build drops, so it draws the default layout for a document the new
build saved, and refuses an autosave the load balancer hands it, until it is
replaced too (about a minute). `docs/architecture/profile-studio.md` has all
of it. The release that brings the Galeria's clips (migration 0136) repeats
the layout case with `clips/` keys: a replica still on the build before it
shows a clip as a broken picture and, draining the queue, drops a deleted
clip's three keys without deleting their files (up to 7 MiB of video and
two pictures each). A rollback past that release does the same on every
replica for as long as it lasts, so say so before rolling back past it.
`docs/operations/square-blob-media.md` ("Builds before clips") has the
window and the sweep that removes the files left behind.

### The bundler: Turbopack, and its server externals

Production is built with Turbopack, the default of `next build`, as are the
CI build, `npm run build` and the end-to-end suite (`playwright.config.ts`).
Until 2026-10-17 the packager (from 2026-09-06) and the end-to-end suite
(from 2026-07-16) built with `--webpack` instead, because the first Turbopack deploy failed every
request that opened the database pool with ERR_MODULE_NOT_FOUND for a
package named `pg-587764f78a6c7a9c`. The reason given then, a resolution
hook Next installs in-process, was wrong. What happens, checked on a
Turbopack build of this tree on 2026-10-17:

- Turbopack does not import a package it keeps external (the
  `serverExternalPackages` of `next.config.ts`, and sharp, which Next always
  keeps external) by its name. It imports `<name>-<16 hex digits>`, and writes
  `.next/node_modules/<name>-<hash>` as a link to the package it resolved:
  on Windows a junction, whose target is an absolute path into the builder's
  node_modules. Its runtime does a plain `import()` or `require()` of that
  name, which Node resolves by walking up from the chunk to
  `.next/node_modules`.
- `next build` copies those links into `.next/standalone` as links, with the
  same targets. The standalone tree loads its externals only where the links
  survive and point at something: the machine that built it. A copy of it
  without the links fails every request with "Failed to load external module
  bcrypt-a3fecf8c027c10c9: Cannot find module" (bcrypt is the first one the
  boot hook loads; in 2026-09 it was pg).
- Git Bash's `cp -R`, which the packager uses, turns each link into a copy of
  the builder's whole package (142 MiB for `@tensorflow/tfjs`). Linux's most
  likely keeps it as a link, which an upload drops or cannot follow (not
  checked: no Linux build was made).

What the packager does about it, in `scripts/deploy/turbopack-externals.mjs`:

- `rename`, on `.next/standalone` right after the build: each hashed name in
  the compiled server becomes the package's own name again, which is what
  Webpack emits, and the links are removed. Only for a link to the top-level
  package of that name (`node_modules/<name>` of the tracing root), which the
  standalone tree carries: the bare name then reaches the same package,
  through the same `exports`, as the same module. A link to anything else (a
  nested copy, another version) stops the packaging. Copying each package to
  its hashed path would also work, but ships every external twice; with the
  nsfwjs model in both places the archive came to 133 MiB.
- `*.nft.json` is deleted from the deploy tree, as `*.map` already was: the
  trace lists are read by `next build` to assemble the standalone tree and by
  nothing after. Turbopack's come to 17 MiB of the archive. The first
  Turbopack archive came to 88 MiB, under the last Webpack one (92 MiB).
- `check`, at the end of `package-square.sh` and in `verify-deploy-tree.sh`
  and the workflow's verify step: the tree holds no link anywhere, every
  hashed name still in the server resolves inside the tree to a package
  directory, and every package of `serverExternalPackages` the server names
  resolves inside the tree, with Node's own resolvers finding its entry from
  the chunk that imports it. A tree that would fail on Square Cloud fails
  here first. A Webpack build passes through both steps unchanged.

`npm run build` alone (the CI build, `npm run e2e:serve`) keeps the links: on
the machine that built it they resolve, which is what they are for.

The pages themselves: the locale layout's two stylesheets (`globals.css`,
`profile.css`) are linked in the opposite order from Webpack's, which moved
a few equal-specificity ties between them; they were fixed to the Webpack
look (`docs/architecture/frontend-styling.md`, "Layers"). The build's
warning about fallback metrics for Atkinson Hyperlegible Next is answered in
`src/shared/constants/fonts.ts`: Next has no metrics for that family, so
neither bundler draws a metric-matched fallback for it.

### Migrations come first

A build that needs a migration ships after it: the owner runs `db:migrate`
or `catalog:migrate` first, and the migration is written so the build still
running keeps working against it. Neither the deploy script nor the workflow
connects to a database. Two checks hold the order: the migration lock before
anything is uploaded, and the first replica's own health after.

#### The migration lock (from 0154)

`/api/health/replica` reports `migrations`: the versions in the product
database's ledger (`uloggd_migrations.schema_migrations`), read as
`uloggd_backend` through `private.applied_migrations()`, which hands out the
versions and nothing else; `null` when the database does not answer in
time. It is never a check: it does not change the replica's status.

`node scripts/deploy/replicas.mjs migrations` reads every replica's health,
takes the first ledger reported (one database behind them all), and compares
it with the versions of `db/migrations` in the checkout it runs from. A
version the ledger lacks, a gap included, stops it with `the product database
lacks migration 0155 of this commit: run db:apply first. No replica was
touched.` and exit 1. The workflow runs it right after `npm ci`, before the
build, `deploy.ps1` right after the clean tree check, and `replicas.mjs
deploy` runs it again before its first upload. After `db:apply`, run the
workflow (or `deploy:local`) again.

When no replica reports a ledger (every replica down, or all on a build
before 0154, as on the first deploy that carries it) it prints a warning and
lets the deploy go on: refusing would also refuse the deploy that repairs
them. The first replica's `databaseSchema` below still holds that deploy.
The lock reads the checkout, not the artifact: redeploying an older artifact
with `ULOGGD_EXPECTED_COMMIT` from a newer checkout is checked against the
newer migrations, so check out that commit first. Catalogue migrations
(`catalog:migrate`) are outside the lock; `catalogSchema` below covers them.

`/api/health/replica` reports `checks.catalogSchema`: whether the catalogue
has every table the build writes (`CATALOG_TABLES` in
`src/server/health/health-probes.ts`, today `catalog.game_websites` from
catalogue migration 0007), asked as `uloggd_catalog`. When it is `false` the
replica is `down` (503), so `replicas.mjs deploy` does not move past the
first replica: it prints `waiting: down: the catalogue lacks a migration
this build needs (catalog:migrate)` and, after 15 minutes, stops with the
other replicas untouched. That first replica already runs the new build,
and every catalogue games write it makes fails until the migration exists;
reads and search go on. Running `catalog:migrate` inside those 15 minutes lets the
deploy go on by itself (the probe asks again on every poll until it is
true, then keeps the answer); after a stop, run it and deploy again, or
roll that replica back. When the catalogue does not answer at all, both
probes fail and the deploy prints `waiting: down: the catalogue does not
answer` instead: that is a connection to look at, not a migration to run.

The product database has the same stop. `checks.databaseSchema` says
whether it has one object of every product migration the build needs
(`PRODUCT_SCHEMA` in the same file: a function by its signature, or a table,
that the migration creates and the build calls; today 0133 to 0143), asked
as `uloggd_backend` through the API pool. When it is `false` the replica is
`down` and the deploy prints `waiting: down: the database lacks a migration
this build needs (db:apply)`; running `db:apply` (the same script as
`db:migrate`) inside the 15 minutes lets it go on by itself. Until then that
first replica fails whatever calls the missing objects, and the rest of the
site works. A product database that does not answer prints `waiting: down:
the database does not answer`, and both databases behind print both
commands, the product database's first.

Every build that needs a new product migration adds that migration's object
to `PRODUCT_SCHEMA` in the same change: one the migration creates and no
earlier one does (a `create or replace` of an older function proves
nothing), and that the build calls. A migration that drops or renames a
listed object replaces its entry. Without an entry, a build shipped before
its migration passes the first replica and reaches every replica.
`tests/db/replica-health.test.mts` checks each entry against its migration
file, and that the probe answers true on the local test database.

### Dropping the Arcade (0144, then 0145)

When the owner asked for the Arcade's tables to be dropped (2026-12-02),
production ran 54dbfd30, a build from before the Arcade's code was removed
(17b5e2e7): it calls Arcade's functions and lists 0129 to 0132's in
`PRODUCT_SCHEMA`. 0144 (the gallery's folders) has to be in place before
the build that reads it, and 0145 (which drops the Arcade) can only run once
no replica serves that older build. `db:migrate` applies every pending file
of `db/migrations` in one run and cannot stop at a number, so the release
goes in four steps, with 0145 kept out of `main` until the third:

1. On `main` without 0145 (558e1c97, or a later commit that does not have
   the file; the change that adds it waits on a local branch),
   `npm run db:migrate`. It prints `0144_gallery_folders.sql: applied`, and
   no other file applied.
2. `npm run deploy:local` of that commit, and wait until
   `replicas.mjs status` shows every replica on it. That build has no
   Arcade code, and its readers leave out the Arcade rows still in the
   tables.
3. Merge the branch with 0145 into `main` (its new migration file LF again,
   as the `db-migration` skill says), then `npm run db:migrate`: it prints
   `0145_drop_arcade.sql: applied`. The build from step 2 calls nothing 0145
   drops and keeps working. 0145 takes `profiles`, `developer_apps`,
   `reports`, `notifications` and two more tables together, 100 ms at a
   time; if it stops with `lock_not_available` (a long statement such as
   `db:backup`'s `pg_dump` holding one of them), it changed nothing: run it
   again.
4. `npm run deploy:local` of the merged commit, whose code no longer leaves
   Arcade rows out.

The health check enforces neither half: no `PRODUCT_SCHEMA` entry names
0144, so a build shipped before it passes the first replica, and an entry
can only prove that an object exists, not that one is gone. Deploying the
change with 0145 straight after step 1 leaves a window, until step 3, in
which the Arcade's leftover notices, cases and reports reach the inbox and
the moderation console unfiltered; running 0145 before step 2 breaks the
Arcade routes of the build in production and takes each of its replicas
down at its next restart. After step 3 a rollback can go back to step 2's
build, never past it.

`scripts/deploy/verify-runtime.mts` (packaged as
`src/server/runtime/verify-runtime.mjs`) checks the migrations a build cannot
run without, and the launcher keeps the workers stopped when one is missing:

- the product database's `public.commit_profile_media` (the media pipeline);
- catalogue migration 0007, as `uloggd_catalog`: `catalog.game_websites` must
  exist, or it stops with `Catalogue migration 0007 missing`. From field
  policy 4 the games upsert writes that table in every transaction, so
  without it every catalogue games write fails (webhooks, reconciliation,
  bootstrap) while reads and search go on. The order is in
  `catalog-operations.md`, "Field policy 4 and website history".

That check runs only on a replica whose environment sets
`ULOGGD_RUNTIME_VERIFY=1`, a one-shot benchmark the production replicas do
not set (it also writes a fixture user, so it is not a per-deploy check). On
an ordinary deploy the health probe above is what stops the rollout.

### Configuration

`.env.deploy.local` at the repository root (ignored by git, as every `.env*`
file is), the values the workflow takes from repository secrets. Variables
already set in the shell win.

```dotenv
SQUARE_TOKEN=
# One application id per line or separated by commas, in deploy order.
SQUARE_APPLICATION_IDS=
NEXT_PUBLIC_SITE_URL=
NEXT_PUBLIC_TURNSTILE_SITE_KEY=
NEXT_PUBLIC_VAPID_PUBLIC_KEY=
# Optional; https://media.uloggd.com when unset, as in the workflow.
NEXT_PUBLIC_MEDIA_BASE_URL=
# Optional, but without it the comment forms have no GIF button.
NEXT_PUBLIC_KLIPY_APP_KEY=
TWITCH_CLIENT_ID=
TWITCH_CLIENT_SECRET=
# Optional: a dotenv file with the canonical runtime environment, merged into
# every replica before its deploy (the workflow's ULOGGD_RUNTIME_ENV).
ULOGGD_RUNTIME_ENV_FILE=
```

The token needs the `envs:read` and `envs:write` scopes for the environment
check and the instance metadata.

## What differs from GitHub Actions

- **uloggd-media's Linux module is linked by zig everywhere.** `npm run
media:native:build -- --linux` (`scripts/media-native/build-native.mjs`)
  runs `cargo zigbuild` from Windows here and on the runner in
  `deploy.yml` and `media-native.yml`, with the same pinned zig and
  cargo-zigbuild (`ziglang==0.16.0`, `cargo-zigbuild==0.23.4`, which
  `Install-CrossToolchain` in `scripts/local/common.ps1` installs and the
  workflows install into the same virtualenv path). A native Linux build
  would link openh264's C++ runtime from the runner (`libstdc++.so.6`, of
  whatever version that image has); zig links its own into the module, so
  the server lends it glibc alone, no newer than 2.30, as for Qirvox. The
  module (1.7 MiB) is checked from its ELF tables by
  `scripts/deploy/check-linux-addon.mjs`: x86-64, the Node-API entry
  exported, only glibc's libraries needed, glibc at most 2.30. The libvpx
  VP9 decoder is plain C vendored in `media-native/vpx-sys/libvpx`
  (`vendor-libvpx.sh` refreshes it); openh264 is built from its crate's
  sources without nasm (`media-native/.cargo/config.toml`). Neither needs
  anything installed beyond Rust, a C and C++ compiler (MSVC here) and zig.
  Both decoders are distributed inside the module, so their notices go with
  it: `package-square.sh` copies libvpx's `LICENSE` and `PATENTS` and
  openh264's licence (`media-native/core/openh264-LICENSE`, the upstream
  text from the crate's sources, to be refreshed when the crate is) into
  `media-native/node/notices/`, and both deploy-tree checks and the archive
  check require the three. openh264 is compiled here from source, not
  downloaded from Cisco, so Cisco's binary licence (Cisco pays the H.264
  patent royalties for the binaries it builds and hosts) does not cover it.
  Decision (2026-10-20, delegated by the owner): keep it compiled from
  source. It only decodes, only keyframes, only on the server, of clips a
  member uploads, and nothing with it reaches anyone's device; H.264 is only
  the fallback for browsers that cannot encode VP9. Cisco's binary would be
  covered only if each replica downloaded it from Cisco itself at start
  (shipping it in the archive is redistribution, which the licence excludes),
  which adds a network dependency to every start for no change in what is
  decoded. If this ever needs revisiting, the two ways out are that download
  or refusing H.264 clips on the server (losing the fallback).
- **The Linux Qirvox module is cross compiled, not built on Linux.** napi-rs
  builds it with zig (`napi build --cross-compile`, through cargo-zigbuild).
  zig and cargo-zigbuild are installed on first use into a private virtualenv
  under `.migration-artifacts/tools/cross-venv` (Python required). The result
  is checked to be an x86-64 ELF exporting `napi_register_module_v1`, and the
  newest glibc it needs is printed (2.30 when this was written; the workflow's
  build on ubuntu-latest needs a newer one).
- **Those modules are never loaded before the deploy.** The workflows load
  them and run their tests on Linux; Windows cannot. The deploy covers this
  by deploying the first replica alone and waiting for its search to report
  `qirvox/ready` and its `clips` check to be `true`. If Qirvox did not load,
  that replica answers search through PostgreSQL; if uloggd-media did not,
  it refuses clip uploads; either way the site stays up and the others are
  not touched.
- **Windows, not Ubuntu; and the local Node version.** The workflows use
  Node 22; the script notes when the local one differs. Run the unit suite
  on Node 22 before relying on a Windows Node 24 pass: tsx 4.23.0 on Node 22
  loaded a CommonJS module twice when ESM and `require` both reached it, so
  `instanceof` and React's own state split, and 95 tests failed on the
  runner alone (2026-12-06). tsx 4.23.15 loads it once. The application
  build runs on Windows; `package-square.sh` already handles that (Linux
  sharp and argon2 binaries, the cache handler's path).
- **`.env.local`.** Next reads it during the local build and the tests, and
  CI has none. For the deploy, the configuration above is set in the process
  environment, which wins over `.env.local` for every variable it names.
- **`format:check` ignores line endings.** With `core.autocrlf`, git checks
  files out with CRLF while `.prettierrc` asks for LF, so `prettier --check .`
  would fail on line endings alone. The local run adds `--end-of-line auto`:
  formatting is checked as in CI, line endings (LF in the repository) are not.
- **No Linux leg of qirvox.yml or media-native.yml.** Their Rust checks run
  on Windows; the Linux modules are built but not exercised.
- **No artifact upload.** The deploy tree stays in `square-deploy/` and the
  archive in `%TEMP%`.

## Requirements

Node and npm, Git for Windows (its bash runs the packaging scripts), Rust
(stable, with clippy and rustfmt; the `x86_64-unknown-linux-gnu` target is
added when missing), the MSVC C and C++ build tools (which Rust on Windows
already needs; the uloggd-media decoders compile with them), Python (for
zig). Neither Docker nor WSL is needed.
