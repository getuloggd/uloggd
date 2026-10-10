# Database architecture

uloggd uses PostgreSQL directly through `pg` and Drizzle, with Better Auth in the private `uloggd_auth` schema. The application does not use a hosted data API, provider JWTs or database HTTP extensions. `db/baseline` bootstraps PostgreSQL 17; `db/drizzle` owns native auth migrations and `db/migrations` owns subsequent domain SQL. `supabase/migrations` is historical evidence.

## Connections

- `DATABASE_URL`: a standard PostgreSQL connection or compatible transaction pooler. Auth and domain queries share one bounded pool per web worker.
- `DIRECT_URL`: a session-capable migration connection, used by offline tools and tests.
- Connections start as `uloggd_backend`. Owner transactions use `uloggd_authenticated` or `uloggd_anon` and transaction-local `uloggd.profile_id` / `uloggd.mfa_verified`. Commit and rollback clear that identity before pool reuse.
- The cluster launcher owns a separate pool of one connection for durable push jobs. It does not create a second pool inside a web worker.

## Data ownership

IGDB remains the game catalog source, mirrored in the separate catalog database (see [Catalog and community](catalog-and-community.md)). The main database stores only `igdb_id`, `game_slug`, and user-generated data such as library status, reviews, lists, follows, profile comments, blocks, and reports, plus `game_community_stats`, uloggd's own per-game numbers rebuilt from that data.

Profile comments are self-referential through `parent_id`. Replies are bounded
to six levels in the write RPC, edits update `updated_at`, and deletion is a
soft delete so descendant replies remain readable in context.

Journal entries (`diary_entries`) are keyed by day, not unique per day: one game
day can hold several entries, each with an optional wall-clock `started_at`.
Their images live in `diary_entry_images`, ordered by `position`, and are hosted
on Square Cloud Blob, together with avatars, banners and screenshots. New
`image_url`/profile media values contain owned UUID storage keys; `remote_id`
is null. Presentation resolves keys to the public CDN origin. Legacy ImgChest
URLs remain readable during migration. RLS decides who receives the reference,
but public media links are reachable by anyone holding them. Database triggers
queue deletion of unreferenced objects, including cascaded account deletes.
See [media operations](../operations/square-blob-media.md).

Better Auth owns users, sessions, accounts, verification tokens, passkeys, TOTP secrets and rate limits in `uloggd_auth`. `public.profiles.id` references `uloggd_auth.user.id` with cascade deletion. An atomic trigger creates an empty public profile at signup; the existing user UUID is preserved during migration. Legacy auth records remain offline rollback material.

## Shelves, folders and what stops counting

Three small tables carry organisation rather than content, and each says
something the rest of the schema deliberately does not:

- `library_entries` is a copy of a game: platform, medium, ownership,
  storefront, edition, region, a note and when it was acquired. One game can
  have several, which is why the library's count of games and the count of
  copies are two numbers. Browsing them pages by cursor, so there is an index
  on `(profile_id, created_at desc, id desc)` and a trigram index on
  `game_slug`, which is the title in a shape that can be searched without
  asking the catalogue about every row.
- `list_folders` is a heading over somebody's own lists, joined through
  `list_folder_items`: a list can be under several, because "Zelda" and "2026"
  are both true of one. It carries no visibility of its own, and a folder is
  visible when a list inside it is. That last rule lives in
  `folder_has_visible_list`, a `security definer` function, because as a
  policy it read the join table whose own policy read the folders back, and
  Postgres refuses a loop like that outright. Being a definer function, it
  carries the lists' visibility rule itself rather than leaning on the policy
  it outranks. The join table's write policy asks about both halves: your
  folder, your list.
- `ignored_games` is a game somebody has decided not to play: lost media, a
  release that never arrived, or simply no. It leaves the denominator of a
  series' progress and is read and written by its owner alone, in both
  directions.

## Profile layouts

`profile_layouts` holds the Profile Studio arrangement of a public profile, one
row per profile; no row means the default layout. The row carries two JSON
documents: `draft`, the owner's working copy, autosaved while they edit and
readable by them alone through RLS, and `published`, what visitors see, copied
from the draft only when the owner publishes. `version` counts changes to the
draft (a trigger sets it, so no path can choose one) and every save or publish
names the version the editor loaded: a mismatch is refused with 55006 and the
current version in HINT, so two open editors cannot overwrite each other.
Versions never repeat for a profile: a reset deletes the row, but the trigger
remembers the version it reached in `private.profile_layout_retired_versions`
and the next row starts above it, so an editor left open from before a reset
conflicts instead of matching a version saved after it. Counting is per
profile, so a first layout is version 1 and nobody can spend another
profile's range. Nobody writes the table directly; `save_profile_layout`,
`publish_profile_layout` and `reset_profile_layout` are the only writers and
each holds a rate limit (240 saves, 60 publishes and 30 resets per ten
minutes). Visitors read through `profile_layout(target)`, which
returns the published document and never the draft: to the owner always, to
anyone else only when neither has blocked the other, `profile_visible` allows
it and the owner is not suspended, and null otherwise, which reads the same as
"use the default". The database checks only shape and size (an object, a
`schema` number, at most twelve `sections`, 64 KB); the full validation of
blocks lives in TypeScript at the API boundary.

## Moderation

Reports, decisions and sanctions live in the database rather than in the
console that draws them. `reports` holds what was flagged, `moderation_actions`
is the audit log every decision writes to under the moderator's name,
`profile_moderation_state` carries an active suspension, and
`profile_infractions` is the person's own record of what has been held against
them.

Every action goes through a `security definer` function that checks the caller
with `private.is_moderator()` and refuses a target the caller may not act on: a
moderator cannot touch staff, an admin cannot touch another admin, and nobody
can moderate themselves. Each one writes the audit line and the notice to the
person in the same transaction as the change, so a removal that happened and a
person who was never told cannot come apart.

## Commands

```sh
npm run db:check
npm run db:apply
```

The runner uses `DIRECT_URL`, an advisory lock, checksummed SQL, transactions and `uloggd_migrations.schema_migrations`. A blank database receives the complete baseline. Existing migrated databases receive pending auth and domain migrations. A legacy database needs the coordinated user migration before its profile FK changes; see the [cutover guide](../operations/self-hosted-auth.md).

## Authorization boundary

RLS protects direct PostgreSQL queries using verified native sessions or resolved API key identities. Public roles cannot read private profile columns or the auth schema. Sensitive mutations check database-backed MFA assurance and suspension state. Backend media writes use owner-bound RLS policies; operational functions have explicit execution grants.

Use:

- `src/integrations/better-auth/client.ts` for browser authentication.
- `src/server/auth/session.ts` for database-backed native sessions.
- Feature server readers and services for domain queries on `src/server/db` infrastructure.

## Migration rules

1. Add a new numbered SQL file to `db/migrations`; use Drizzle migrations for native auth model changes.
2. Review grants, RLS policies, constraints, and triggers in the same migration.
3. Apply it with `npm run db:apply`; never make untracked production schema changes.
4. Run `npm run db:check`, lint, TypeScript, and the production build before deployment.
