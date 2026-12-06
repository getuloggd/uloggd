# Documentation

Four kinds of document, kept apart because they are read for different
reasons. Architecture explains how a thing works and why it was built that
way; operations is what you follow to run it; product is what is decided and
what is still open; legal is what has to be reviewed by somebody qualified.

The public API reference that a person actually reads lives at `/developers`
on the site itself, generated from `src/features/docs/api-reference.ts`, not here.

## Architecture

Start with [Project structure](architecture/project-structure.md) for code placement and dependency rules. The [architecture delivery report](development/architecture-delivery-report.md) records the structural and formatting checks.

| Document                                                       | About                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [Database](architecture/database.md)                           | Connections, who owns which data, the authorisation boundary, and the migration rules        |
| [Public API](architecture/public-api.md)                       | Why a key resolves to its owner, how scopes and versioning were chosen, what is built        |
| [Playthroughs](architecture/playthroughs.md)                   | What you played and what you played it on, and why they are two tables                       |
| [Catalog and community](architecture/catalog-and-community.md) | What IGDB owns and what uloggd owns, relevance tiers, search order, community formulas, sync |
| [Badges](architecture/badges.md)                               | What each badge counts, how the database awards it once across replicas, who may read it     |
| [Minerals](architecture/minerals.md)                           | Earning, balances, the transfer threat model, thresholds, step-up and the gift               |
| [Missions](architecture/missions.md)                           | The daily missions, how the database records them once, the São Paulo day and the streak     |

## Operations

Authentication cutover, backup, recovery and database portability are documented
in [Self-hosted authentication](operations/self-hosted-auth.md).

| Document                                                               | About                                                                                         |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| [Horizontal scaling](operations/horizontal-scaling.md)                 | N replicas: shared and local state, jobs, health, configuration drift, rolling deploy         |
| [Share images](operations/share-images.md)                             | The link preview cards: Redis cache and budget, lease, fonts, emoji and other scripts         |
| [Web push](operations/web-push.md)                                     | Generating the VAPID pair, the dispatch secret, and what the database sends                   |
| [Backloggd import](operations/backloggd-import.md)                     | Partner allowlisting and reading an import that went wrong                                    |
| [spawnd catalogue](operations/spawnd-catalogue.md)                     | Refreshing the demo catalogue a game page plays from                                          |
| [Catalog operations](operations/catalog-operations.md)                 | Bootstrap, webhooks, reconciliation, benchmarks, production order and recovery                |
| [Release candidate audit](operations/release-candidate-audit.md)       | Corrections, production validation and remaining limits of the final core pass                |
| [RSC refresh diagnosis](operations/rsc-refresh-bug.md)                 | Measured transition stall, bounded recovery and independent streaming selector failures       |
| [Search index audit](operations/search-index-audit.md)                 | Query eligibility and synthetic growth measurements for existing indexes                      |
| [Image and social hardening](operations/image-and-social-hardening.md) | Bounded image screening, preserved follows, mineral notifications, and interface corrections  |
| [Xbox Live](operations/xbox-live.md)                                   | Linking an Xbox account: the certificate, Entra, the variables, rotation and the API's limits |

Deploying is in the [README](../README.md#deploy): it is the one operational
thing everybody needs, and a second copy of it would be the one that goes
stale.

## Product

| Document                      | About                                                                 |
| ----------------------------- | --------------------------------------------------------------------- |
| [Roadmap](product/roadmap.md) | What each pass of work changed, oldest first, and what is next        |
| [Backlog](product/backlog.md) | Product decisions still open, and the gate a feature passes through   |
| [Playlog](product/playlog.md) | A session you open rather than a form you fill in, and what was built |

## Legal

| Document                                                       | About                                                      |
| -------------------------------------------------------------- | ---------------------------------------------------------- |
| [Review](legal/review.md)                                      | What needs qualified Brazilian counsel before launch       |
| [Profile data exposure](legal/profile-data-exposure-notice.md) | The July 2026 exposure: what happened and the draft notice |
