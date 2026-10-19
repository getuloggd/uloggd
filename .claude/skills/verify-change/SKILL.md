---
name: verify-change
description: Choose and run the checks a uloggd change needs, in proportion to what it touched, and report the results honestly. Use before saying a change is done, before committing, and when asked whether something "passes".
---

# Verify a change

`npm run agent:env` first: in a sandbox without `.env.test.local` the
database and signed-in browser rows below cannot run there; run the rest and
list those as "to verify on the workstation".

Pick the rows that match the files changed (`git status --short`,
`git diff --stat`), run them in this order, and stop at the first failure to
fix its cause. Never skip, delete or weaken a test to get a pass.

| Touched                                        | Run                                                                                                                                                                                             |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any TypeScript or TSX                          | `npm run typecheck`, `npm run lint`                                                                                                                                                             |
| Anything under `src/`, `scripts/`, `tests/`    | `npm run test:unit` (recursive; about a minute)                                                                                                                                                 |
| Imports across layers, runtime, instance info  | `npm run check:architecture`                                                                                                                                                                    |
| Database access, auth, providers               | `npm run check:independence`                                                                                                                                                                    |
| `db/`, SQL, policies, `tests/db`               | `npm run test:db` with the local test database (see `db-migration` skill)                                                                                                                       |
| API routes, `api-reference.ts`, `content/docs` | `npm run test:unit` covers the contract test; plus the relevant `tests/e2e/api-*.spec.ts`                                                                                                       |
| Pages, components, styles                      | screenshots and specs through the `local-test-stack` skill                                                                                                                                      |
| `qirvox/`                                      | `npm run qirvox:test`, `cargo clippy -D warnings`, `npm run qirvox:build`, `qirvox/node` tests                                                                                                  |
| `media-native/`                                | `cargo fmt --check`, `cargo clippy --release --workspace --all-targets -D warnings` and `npm run media:native:test` in `media-native/`, `npm run media:native:build`, `media-native/node` tests |
| Launcher, packaging, workflows, `next.config`  | `npm run build`, and `npm run deploy:local -- -DryRun` when packaging changed                                                                                                                   |
| `packages/arcade-sdk/`                         | `node --import tsx --test tests/unit/packages/arcade-sdk/*.test.mts` (dist.test builds into a temp dir); `npm pack --dry-run` in that package only when nobody else builds there                |
| `packages/arcade-sdk/src/server`, `examples/`  | `npm run arcade-sdk:examples`, with `--require=` for the toolchains installed (a missing one skips)                                                                                             |
| Arcade migrations or play paths in `db/`       | the whole `npm run test:db`, not one Arcade file                                                                                                                                                |
| `content/docs/`                                | `arcade-docs` and `docs-links` unit tests (in `test:unit`)                                                                                                                                      |
| Before a commit that will be deployed          | `npm run ci:local -- -Skip qirvox,media` (or full `npm run ci:local` when `qirvox/` or `media-native/` changed)                                                                                 |

Formatting: `npx prettier --check <files> --end-of-line auto` on the files you
touched (git checks files out with CRLF; the repository is LF). Format only
your own files with `npx prettier --write <files>`, never the whole tree
inside a structural change.

## Notes from this repository

- The unit suite's Redis spawn test can time out (10 s) under heavy machine
  load. Rerun once; if it fails again, it is real.
- `next typegen` regenerates route types; run it (or a build) when a route
  file was added or removed before trusting `typecheck`. Stale types under
  `.next/dev` can be deleted.
- A build fails with `EBUSY` when a standalone server from a previous check
  still holds `.next/standalone`: stop it first (see `local-test-stack`).
- Text check (no em dash, matched by its UTF-8 bytes so this file never
  contains one): `git diff | grep -n $'\xe2\x80\x94'` must print nothing.

## Reporting

Say which commands ran and their result, in a few lines. Name anything you
did not run and why (needs production, needs a device, too slow for the
change). "Should work" is not a result.
