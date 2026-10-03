# Architecture reorganization delivery report

## Scope

Structural reorganization and mechanical formatting of uloggd, on the existing `main` branch. Runtime behavior, public URLs, API shapes, database schema/RLS/RPCs, auth, image formats, cache policy and public asset URLs are preserved. No provider or database migration is performed.

The starting revision was `d3f66bc2`, which already contained the local draft implementation and its migration file. Those existing changes were preserved, not completed or introduced by this reorganization. Pushing the current branch includes that pre-existing commit.

Delivery commits:

- `d26370c9` — structural reorganization, committed before running Prettier.
- `2321b434` — exclusively mechanical Prettier formatting, with no file moves.
- A separate documentation commit records final validation results.

## 1. Final tree

```text
src/{app,features,server,integrations,components,shared,styles}
scripts/{db,media,catalog,e2e,deploy,integrations,maintenance,testing}
tests/{unit/{features,server,integrations,shared},db,e2e,helpers}
docs/{architecture,development,operations,product,legal}
content/docs
public
supabase/migrations
```

See [project structure](../architecture/project-structure.md) for the full layer map and placement examples.

## 2. Files moved

Approximately **838 existing files** were relocated. This includes the full route tree, feature UI, former `lib` modules, provider declarations/data, root runtime helpers, maintenance scripts and all 96 unit test files. Actual filesystem renames were used; Git recognizes **821 renames** in the structural diff. Formatting is committed later to preserve useful file history.

## 3. Files split

- The previous global stylesheet became a small entrypoint and **54 ordered, contiguous style sections**. Concatenation matched the original bytes before formatting.
- Activity entries, connection people and settings profile/account shapes were extracted from component implementations into domain contracts.
- API identity/scope contracts were separated from Supabase identity resolution.
- Journal image and tierlist files remain pure serializable contracts and no longer imply a server-only runtime dependency.

## 4. Removals

No application functionality or migration was deleted. Obsolete root `app`, `components`, `lib`, `types` and `data` folders were removed only after their files moved. Former inline type declarations moved into domain contract files; they are not duplicated compatibility barrels.

## 5. Files retained at root

Next, TypeScript, ESLint, PostCSS, Fumadocs, Playwright, shadcn and package configs remain at the root for tooling discovery. `server.js` remains Square Cloud's configured `MAIN` launcher. `squarecloud.app` remains the deployment entry configuration. README, LICENSE, AGENTS and CLAUDE remain repository entry documents. Environment files remain ignored at root. Generated `.source` and `next-env.d.ts` stay in their expected tooling locations. Root `public`, `content/docs` and `supabase/migrations` retain their current contracts.

## 6. Features

Product domains own their UI, contracts, hooks, server readers and styles. The former `components/social` grouping is distributed among activity, comments, connections, reviews, lists, tierlists, screenshots, journal and profile. Product context-menu logic has its own feature because it recognizes domain routes and game covers.

## 7. Server

Generic request handling, PostgreSQL pool, identity/scope contracts, media processing/cleanup, cache policy/stores, logging, worker runtime, gated E2E support and share-card rendering have explicit owners. Domain-specific query modules remain under the corresponding feature's `server` directory.

## 8. Integrations

Supabase clients and auth, IGDB queries/client/IPC gate, Square S3 commands, Redis connection/adapter, Steam, Twitch, Spawnd and Backloggd are isolated by provider. Protocol code and credentials are not mixed into generic UI. The Backloggd ESM scope and parser declaration moved with the integration.

## 9. Components

`ui` contains generic primitives. Sidebar, header, footer and navigation live in `layout`. Cross-domain presentation, Markdown, skeleton foundations and widgets live in `shared`. Domain controls—including visibility selection and provider data displays—do not masquerade as generic primitives.

## 10. Shared

Generic API transport, dates/IDs/class names/toggles, reusable hooks, localization, emoji/text, constants and navigation helpers are organized in small responsibility folders. Shared code does not import product domains, server infrastructure or external provider implementations.

## 11. CSS

Rule order, declarations and specificity were preserved. Later overrides were kept later, including shared tabs, controls, preferences, identities and responsive workspaces. Route-specific styles moved to their owning feature without changing their import sites. Source-based CSS tests expand local imports to inspect the full cascade.

## 12–13. Large files retained and why

The approximately 84 KB IGDB module, 164 KB API reference, 54 KB catalog search workspace, 50 KB game logging UI and existing large profile/settings/review/tierlist modules remain cohesive. Their domain/provider ownership is now explicit. Splitting their state machines, queries or rendering solely to reduce file size would expand behavioral risk beyond this task. Profile and settings route styles were moved intact; the global cascade was the substantial safe split.

## 14. TypeScript

`@/*` resolves to `./src/*`. The generated Fumadocs exception `@/.source/*` still resolves to root `.source`. Temporary validation artifacts and deployment output are excluded from source typechecking. Local cohesive imports remain relative; cross-directory application imports use the existing alias.

## 15. Package scripts

Existing npm command names remain. Their script paths now reflect the new folders. Unit discovery is recursive and portable. DB files run with one concurrent file to stay within the existing 15-client session pool. Added `check:architecture`, `format` and `format:check`. No dependency versions were changed.

## 16. Automation

Deploy scripts calculate the repository root from their new directory. Packaging copies the launcher's semantic runtime hierarchy, rewrites the Next cache handler path, retains Linux Sharp binaries and preserves SDK tracing, isolated S3 verification and explicit ZIP deployment. Spawnd sync writes to the moved integration data file. CSS control scanning is portable and scans the new source tree. CI checks architecture and formatting.

## 17. Tests

All **96 unit files** remain discoverable; no tests were removed or silenced. Source-inspection paths/import assertions follow the new structure, CSS inspection includes imported sheets and browser/database boundaries still cover all feature UI. Award tests now use the active browser origin for secondary contexts instead of a hardcoded development port. The existing undocumented draft endpoints were added to the existing Profile reference, without adding routes or changing API behavior.

## 18. Cycles

Initial dependency analysis found no runtime cycles. The resulting source graph has **712 modules, 2,146 runtime dependency edges and zero runtime cycles or layer violations**. Extracted domain contracts remove former server-to-component type coupling. `check:architecture` includes relative imports, type dependencies for boundaries and dynamic imports/CommonJS calls for the runtime graph.

## 19. Agent rules

AGENTS retains local Next documentation and commit/push instructions. New rules explain code ownership, provider isolation, generic shared/UI boundaries, type extraction, directives/secrets, CSS order, recursive test discovery, root contracts and separate formatting commits.

## 20–25. Validation

| Gate                         | Structural result                                                                                                                              |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| ESLint                       | Passed, no warnings                                                                                                                            |
| TypeScript                   | Passed                                                                                                                                         |
| Architecture                 | Passed: zero runtime cycles/layer violations                                                                                                   |
| Unit                         | 426 passed, 1 existing operator-fixture skip, 0 failed; 96 files discovered                                                                    |
| Database                     | 204 passed, 0 skipped, 0 failed                                                                                                                |
| Database connections         | Both configured connections verified                                                                                                           |
| Webpack production build     | Passed, 165 generated pages                                                                                                                    |
| Standalone S3 runtime        | Resolved entirely inside the deploy tree                                                                                                       |
| Executable equivalence       | 694 unchanged application modules after normalizing imports/types; deliberate contract/doc splits reviewed separately                          |
| Route tree                   | 251 non-style/non-dictionary route-tree files retain their relative paths                                                                      |
| Historical SQL/public assets | Unchanged during structural work                                                                                                               |
| Desktop/mobile E2E           | 150 distinct cases passed across the 162-case selection; 12 existing platform skips. All 8 award cases passed after repairing the test origin. |
| Prettier                     | Passed after structural commit; exclusive formatting commit `2321b434`                                                                         |

The initial browser run had six award test failures because secondary contexts targeted another local instance on hardcoded port 3100. The corrected award file passed all eight cases; every other selected case had already passed or used its existing platform skip. Six desktop/mobile search, game and login views were captured and inspected; no horizontal overflow was found. This was a layout review, not a historical pixel-golden comparison.

After formatting, ESLint, TypeScript, architecture checks, all 96 unit files (426 passed, one existing fixture skip), all 204 DB tests (zero skips), both database connections, Webpack production build (165 pages) and isolated standalone S3 resolution passed again. A canonical AST comparison of 221 changed code/CSS/JSON files found no executable, CSS-rule or configuration differences; JSX parentheses, comments and formatter whitespace were normalized. Markdown/MDX/YAML changes were reviewed separately.

The repeated 162-case desktop/mobile browser selection returned 149 passed, 12 existing platform skips and one mobile drag automation failure before the tier sorting assertions. That exact test then passed **three consecutive isolated repetitions with tracing**, without changes to application code or test assertions. Thus all 150 applicable distinct cases passed after formatting; the intermittent drag failure is retained as a test reliability limitation, not hidden as an entirely green first run. Coverage includes home/routes, games, profile, library/copies/series, reviews, lists, journal, awards, settings, moderation, login, navigation/mobile controls and search.

The default `npm run build` also passed after formatting: Turbopack compilation, TypeScript and all 165 generated pages. Production packaging intentionally continues using Webpack, as before. The final `format:check` passed with this report included. Remote Checks and Deploy run against the pushed revision; their completed status and production smoke results are reported with the delivery.

## 26. Risks

This is a large path change. Principal risks are tooling/standalone references, client directives, generated Fumadocs imports and CSS cascade order. Dedicated source equivalence checks, route preservation, import-boundary checks, unit/DB/browser suites and isolated standalone verification address these. Tests using the real database must respect its connection limit. A browser suite can produce closed-stream messages when intentionally aborting route loading; those are evaluated against the test outcome rather than counted automatically as application failures.

## 27. Remaining work

No remaining structural or formatting implementation. The existing draft implementation remains as it was at the starting revision; completing it is outside this structural request. No database/Auth/storage/cache migration was executed. CI/deployment status follows the pushed revision in GitHub Actions.

## 28. Possible next refactors

After an explicit new request: split cohesive IGDB query/mapping responsibilities, extract editor state machines with behavioral coverage, isolate remaining Supabase RPC/query assumptions and design database/Auth replacement contracts. Avoid adding abstraction layers before the next migration's actual requirements are defined.

## READY FOR DATABASE INDEPENDENCE

Supabase SDK/session implementations now have identifiable owners; provider-independent identity/scope contracts and PostgreSQL pool infrastructure are separate from UI. Domain query readers are colocated with their product contracts. This reduces the surface a later Drizzle, custom Auth or PostgreSQL-host migration must touch. Existing RLS, RPCs, claims/cookies and schema assumptions still require deliberate migration; none has been replaced here.

Square S3 commands are separate from media processing/validation/cleanup. Redis protocol behavior is separate from cache policy and store contracts. Future compatible-provider changes can target those adapters while retaining product call sites, subject to explicit checks of key/URL semantics, storage rollback, Redis scripting/TLS/memory limits and migrations. These are preparation boundaries, not a claim that provider migration is already implemented.
