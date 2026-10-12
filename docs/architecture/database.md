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
on Square Cloud Blob, together with avatars, banners, screenshots and the
layout media of Profile Studio (`profile_layout_media`, below). New
`image_url`/profile media values contain owned UUID storage keys under one of
the prefixes `avatars`, `banners`, `screenshots`, `journal` and `layout`, each
checked by `valid_media_reference` against the owning profile; `remote_id`
is null. Presentation resolves keys to the public CDN origin. Legacy ImgChest
URLs remain readable during migration. RLS decides who receives the reference,
but public media links are reachable by anyone holding them. Database triggers
(`enqueue_old_media`, on every table that holds a key) queue deletion of
replaced and deleted objects, including cascaded account deletes, and the
cleanup worker asks `media_is_referenced`, which must know every such table,
before removing an object. See
[media operations](../operations/square-blob-media.md).

A custom cover (`user_games.custom_cover_url`) is set through
`set_game_custom_cover`, which accepts only an IGDB image address in the shape
the app builds (`imageUrl` in `src/integrations/igdb`):
`https://images.igdb.com/igdb/image/upload/t_<size>/<image id>.jpg` or `.png`,
with the sizes `cover_big`, `1080p`, `logo_med`, `thumb` and `original`, and
refuses anything else with 22023. A cover and a media address can end up
inside a CSS `url("...")` on somebody else's screen, where a control
character ends the string, so a check (`user_games_custom_cover_printable`)
keeps every custom cover free of control characters (U+0001 to U+001F and
U+007F to U+009F): 0120 adds it NOT VALID, so every write is checked from its
commit on, and 0122 clears the covers a client had stored with one (those
games show their catalogue cover) and validates it. Since 0121 a trigger
(`private.refuse_control_characters`) refuses one with 22023 in a new or
changed address on profile images, journal images, screenshots and app
icons. Legacy ImgChest addresses already stored stay as they are and keep
working: `valid_media_reference` is not tightened, because it is immutable and
sits in CHECK constraints, and a stricter version would make every later
update of such a row fail, a moderator's removal included.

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

`profile_layout_media` holds the images a person uploads to place in their
layout: one row per image with the owner, the storage key (prefix `layout`,
checked by `valid_media_reference`), the dimensions, the byte size and
whether it is animated. The row's `id` is a public id (as a screenshot's) and
is what a layout document names; a document never holds a key or a URL. The
owner reads their own rows through RLS (the gallery, and the draft's images);
nobody writes the table directly. `claim_layout_media_slot` runs before the
server processes an upload: a full gallery (40 images) is refused with 22023
and HINT `quota_exceeded`, then the attempt counts against 30 per ten minutes
(53400 with the retry in HINT); a suspended account is refused with 42501
before any work. `record_layout_media(key, width, height, bytes, animated)`
inserts for the caller and returns the row. Under the profile row lock it
checks the count again and the bytes: an image that would take the account's
images past 100 MB (104857600 bytes) together is refused with 22023 and HINT
`quota_exceeded`. The server checks the size before storing the object too,
but two uploads finishing at once both pass that check; here the second waits
for the first and counts it. `remove_layout_media(id, force)` deletes one of the
caller's rows, refusing with 55006 and HINT `in_use` while the draft or the
published document names the id unless `force`; false means no such row of
the caller's, somebody else's included. `layout_media_in_use(ids)` answers
the flag for the caller's rows. "In use" is a text search of the two JSON
documents for the quoted id (`private.layout_media_referenced`): ids are
random, so a chance match is a false positive only, and one that merely
delays cleanup or refuses an unforced delete. Visitors resolve ids to keys
through `profile_layout_media_for(target)`, given the profile id the page or
the API already resolved from the name (aliases included), which
returns only the rows the PUBLISHED document names and reads that document
through `profile_layout`, so blocks, visibility and suspension apply exactly
as for the layout; an image only the draft names is never resolvable by
anyone but the owner, who reads it from the table. Deleting a row, by the
owner, by the sweep or by the account cascade, queues its key through
`enqueue_old_media`; `release_stale_layout_media()` (backend only, daily)
removes rows older than seven days that neither document names, taking each
profile's row shared before its images so that it waits for a concurrent
account deletion at the profile row instead of deadlocking with its cascade.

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
can moderate themselves. Deciding a report follows the same rule with one
difference: an admin may decide a report about another admin, since somebody
has to and nobody outranks an admin. So nobody decides a report about
themselves (22023), a moderator decides reports about ordinary accounts only
(42501), and an admin any other report; the console's bulk decision calls
`moderate_report` once per report, so the rule holds there too. Each one
writes the audit line and the notice to the person in the same transaction as
the change, so a removal that happened and a person who was never told cannot
come apart.

A report decision is taken against the state the moderator saw.
`moderate_report(target_report, next_status, note, expected_status)` locks the
report, and when `expected_status` is given and no longer matches it refuses
with 55006 and the current status in HINT. The allowed moves are: OPEN to
REVIEWING, RESOLVED or DISMISSED; REVIEWING to RESOLVED, DISMISSED or back to
OPEN (released); a closed report reopens to REVIEWING (an undo) only when the
caller names the closed status it is undoing, and taking over somebody else's
REVIEWING report also needs `expected_status`. Anything else is 55006 too, even
without `expected_status`, so a stale console can no longer turn a resolved
report into a dismissed one. An undo is also refused with 55006 when the
reporter has filed a newer report about the same item since this one closed
(a person keeps one open report per item, below); HINT then carries that newer
report's status. `reviewed_by` is who took the report (kept when
somebody else decides it), `decided_by` is who resolved or dismissed it, set
by a trigger on every path that closes a report, removals included. Each move
writes one audit line (`REPORT_REVIEWING`, `REPORT_RELEASED`,
`REPORT_RESOLVED`, `REPORT_DISMISSED`, `REPORT_REOPENED`) with `from` and `to`
in its metadata. A note given with a move replaces the report's note; a move
without one keeps it.

The audit trail outlives the people in it. `moderation_actions.moderator_id`
and `profile_moderation_state.moderated_by` are `ON DELETE SET NULL`, so a
moderator's account can be deleted, their entries stay, and the suspensions
they imposed stay in force; the readers say `moderator_deleted` rather than
keep a name the person took with them.

Spoilers are fixed rather than deleted: `SPOILER` is a report reason for
reviews, sessions, lists, screenshots and both kinds of comment (a check
refuses it on a profile report), comments carry `contains_spoilers` like posts
do, and `moderate_spoiler(post_kind, target_post, spoilers, reason,
target_report)` sets the flag on a review, session, screenshot or comment
under the usual hierarchy, logs `SPOILER_MARKED` or `SPOILER_UNMARKED`, and
resolves a report named with it. Editing a review or a session saves the
author's own choice of flag, so an author can still turn it off again.

A removal or a mark that changes nothing (the comment or the screenshot was
already removed, the flag already set) still answers the open report it names:
`moderate_spoiler`, `moderate_content_comment`, `moderate_profile_comment` and
`moderate_screenshot` resolve it under the caller's name with a
`REPORT_RESOLVED` audit line (`content_unchanged` in its metadata) and still
return false, so the caller knows the content itself did not change.

The console's route (`/api/moderation`) answers a removal or a spoiler mark
with `{changed, report}`: the function's boolean and the named report's
status, read in the same transaction, so the console calls the content removed
and the report resolved only when they are. A bulk decision answers per report
for a report that no longer exists (P0002), that somebody else decided first
(55006) or that is outside the caller's reach (22023, 42501), because the
reports before it have already committed; a request refused on every report
is refused as a whole. A 23505 is answered as a 409 conflict. The console
offers no decision, removal or bulk selection on a report outside the reader's
reach, by the same rule as `moderate_report` (`mayDecideReport` in
`src/features/moderation/queue-filters.ts`).

The console reads through staff-only definer functions that answer nobody
else with an empty result: `moderation_reports` (the queue, filtered by status,
reason and target kind, oldest first with CHILD_SAFETY, SELF_HARM and VIOLENCE
on top for the active statuses, every row carrying a preview of its target,
the people involved and how many other open reports name the same item and the
same account), `moderation_report_counts`, `moderation_account_record` (age,
suspension, warnings, bans and removals with dates and reasons, reports
received, open and filed), `moderation_audit_log` (filterable by moderator,
action and target handle) and `moderation_staff`. Game titles are not in this
database; previews carry `igdb_id` and `game_slug` for the catalogue to name.

The queue has a "taken by me" view: `moderation_reports(taken_by_me => true)`
reads the REVIEWING reports whose `reviewed_by` is the caller, whatever
`report_status` says, and `moderation_report_counts` returns that number as
`mine` on its REVIEWING row (0 on the others). `report_ids` reads named reports
(at most 100) in any status, which is how an audit line opens its report.
Each audit line carries `content`, what it acted on in the shape the console's
links read (`kind`, `id`, `exists`, `public_id`, `deleted`, `username`, and
`posted_on` for a comment): taken from the line's metadata, or from the report
it names, and null for a decision about an account. A removed review, session
or list answers `exists: false`, since the row is gone.

A person has at most one open (OPEN or REVIEWING) report per item, for every
kind: unique partial indexes on `reports` hold it, so two requests racing past
the API's own check meet a 23505 that the API answers as 409. Migration 0117
dismissed the duplicates already filed, keeping the oldest and naming it in the
note of each one closed.

A removed comment stays in its thread as an empty tombstone, and
`removed_by_staff` says whether a moderator took it down
(`moderate_content_comment`, `moderate_profile_comment`) rather than its
author or the owner of the post or wall deleting it. Only those functions set
it, a check keeps it on removed rows only, and the removals made before it
existed were marked from their COMMENT_REMOVED audit lines.

## What a reader may not see

`author_hidden_from_viewer(author)` is the one question every read asks about
whoever wrote a row: is there a block between the reader and them, or is the
author suspended and the reader neither the author nor staff. The read
policies of reviews, sessions, lists, screenshots, runs and both comment tables
use it in place of `viewer_blocked_with`, at one call per row as before, and
so do the definer readers that bypass those policies (`content_comments_visible`,
`diary_entry_visible`, `folder_has_visible_list`, `journey_overview`,
`tierlist_live_ids`, `get_content_comments`, `get_content_comment_counts`).
List items, tiers and folder entries read their list through its policy, so
they follow. A suspension therefore hides an account's content on every
surface, the home feed and other people's threads included, until it ends; the
profile page's notice is a presentation of the same rule. A comment is hidden
when its own author is hidden from the reader, not only when the post's owner
is, and replying to a comment across a block is refused.

Profiles themselves stay readable. A list of people leaves suspended accounts
out with `hidden_suspended_profiles()`, the set of accounts that rule hides
for being suspended (every active suspension but the caller's own, and none
for staff), read once per query as an anti-join. Calling
`profile_suspension(id)` for every row instead costs one definer call per
matching profile, which with an empty search is every profile: on 20,000
synthetic profiles that made the people search about seven times slower,
where the anti-join added a few milliseconds.

The home feed walks `(created_at desc, id desc)` indexes on reviews, sessions
and screenshots and stops once a page is full; before them every home page
scanned each table and ran the visibility check on every row.

## Things that go with what they point at

Notifications are found by `target_id` (indexed). Removing a comment, by its
author or by a moderator, deletes the notifications quoting it. A removed
comment keeps its likes on the tombstone until the row itself is deleted,
except where the removal deletes them itself (a moderator's removal, a profile
comment's delete); deleting a review, session, list, screenshot or award
deletes its likes, its comments and, through each comment's own trigger, their
likes and notifications. Moderation notices point at the removed item too and
are never touched by this cleanup.

`require_mfa_for_mutation` refuses a mutation from a suspended account or from
a session missing its second factor, and it guards `content_likes`. A like
deleted by a trigger is exempt (`pg_trigger_depth() > 1`): it is the cleanup
after a deletion that was already allowed, and holding it to the caller's
second factor made deleting a comment or a screenshot fail only when somebody
had liked it (every API key of a two-factor account, every suspended author).
No caller can reach that exemption: `content_likes` has no delete policy, and
`toggle_content_like`, the only way to remove one's own like, deletes at depth
one, where both checks apply.

A comment that an open report (OPEN or REVIEWING) is about outlives the post it
was on: deleting the post keeps it and the comments it answers (a reply is read
against what it replied to, and `parent_id` cascades), and deletes the rest
(`private.forget_post_comments`). Readers cannot reach what stays, since a
comment is only as visible as its post; the console still shows it. When the
last open report about it closes, or goes with its reporter's account, a
trigger on `reports` runs the same rule again and the kept thread goes. An undo
after that reopens a report whose comment no longer exists. Comments left on
posts deleted before these triggers were removed once, by 0118, under the same
rule.

Deleting an account runs every cascade from its profile first, one
referencing table at a time in the order of the cascade triggers' names
(`RI_ConstraintTrigger_a_<oid>`, so whatever order the database created them
in), and only then the cleanups those cascades queued. Because these cleanups
delete other people's likes and comments, two accounts that touched each other
used to lock the same rows in opposite orders: deleting an author and somebody
who liked their review at the same moment deadlocked on the like's
notification. Four rules, all in 0118, keep that from happening:

- Account deletions take their turn. A `BEFORE DELETE ... FOR EACH STATEMENT`
  trigger on `profiles` (`private.serialize_account_deletion`) takes one
  transaction-level advisory lock before the first profile row is touched, so
  a second deletion waits for the first to commit. Before that point a
  deletion holds only its own user's auth rows, which no other deletion
  reaches, so the wait cannot close a cycle. It also covers the older cases
  with the same shape (two accounts that liked or notified each other, a
  report and its audit lines naming both). A deletion that waits longer than
  the request's `lock_timeout` fails with 55P03 and can be retried.
- The comments and likes a deletion removes go first. A `BEFORE DELETE` row
  trigger on `profiles` (`private.forget_account_social`) deletes, before any
  cascade, the account's own comments, every comment on its wall and the
  comments under its posts (by `forget_post_comments`, so a comment an open
  report is about stays exactly as the posts' own cleanups would leave it),
  then its own likes and the likes on its posts, each followed at once by what
  its rows' own triggers clear (the likes on a comment, the notifications of a
  comment or a like). The cascades and the posts' cleanups would delete the
  same rows later; taking them here makes the order comments, likes,
  notifications on every database, whatever the trigger names say. Before
  this, an account that had liked a comment under its own review or on its
  own wall took that like first and reached the comment only through a later
  cascade, and somebody taking back a like on one of its posts met its
  notification cascade before the post's cleanup reached the like.
- The cleanups of a deleted post or comment (`forget_post_social`,
  `forget_award_social`, `cleanup_screenshot_notifications`,
  `forget_comment_social`) take comments, then likes, then notifications, the
  same order, so deleting a liked post or comment while the liker deletes
  their account waits instead of deadlocking. The removals that delete a
  comment's likes themselves (`moderate_content_comment`,
  `moderate_profile_comment`, `delete_profile_comment`) delete them before the
  update that empties the comment, because that update's trigger clears the
  comment's notifications. None of these take the account lock: posts are
  deleted far more often than accounts.
- A moderator's removal of a comment or a screenshot
  (`moderate_content_comment`, `moderate_profile_comment`,
  `moderate_screenshot`) takes the author's profile row, shared
  (`FOR KEY SHARE`), before the content. It used to lock
  the content first and reach that row only when its audit line and notice
  checked their foreign keys, while the author's own account deletion holds
  the row from its first step and reaches the content after. Now one waits for
  the other; a removal that waited for the deletion finds the content gone and
  answers P0002, as it does for anything already deleted.

`tests/db/concurrent-deletions.test.mts` replays each case with a forced
interleaving. What remains is two rows of one kind reached through different
indexes in different orders (somebody deleting two posts at once that the same
person liked, in the same instant that person deletes their account), and the
moderator's other actions on a person's content or reports (removing a review,
session or list, marking a spoiler, deciding a report), which still lock the
content or the report before that person's profile row and so can meet the
person's own account deletion halfway. Both are much rarer, fail with 40P01,
and can be retried.

`game_list_items` refuses rows for a tier list, whose board reads
`tierlist_items`, and a statement trigger moves a list's `updated_at` whenever
its items are added, removed, reordered or annotated.

A review writes the game's own rating (`user_games.quick_rating`, in steps of
ten) only when it carries a rating and no newer review of the game carries
one, and an edit only when that rating changed; text-only and recommendation
reviews leave it alone, and do not count as newer either. `create_review`,
`update_review` and `delete_review` share that source rule. Deleting a review (`delete_review`) or removing it
(`moderate_post`) touches the rating only when that review was its source: it
carried a score, no newer review of the game carries one, and the card still
shows its score as `create_review` rounds it. The rating then falls back to the
newest remaining rated review, or to none. Stars set by hand afterwards, and
any review that never set the rating, are left alone.

## Follow requests

A private account's followers arrive as requests. `review_follow_request`
answers one, `review_all_follow_requests(approve)` answers every request
waiting on the caller in one statement and returns how many, and
`set_profile_privacy(false)` approves them all when the account opens. The
follow limit (30 in five minutes, a trigger on `follows` and
`follow_requests`) charges the person who files a request or follows. A follow
written by an approval, whose followed account is the caller, is not charged
to the approver: the requester paid when the request was filed, and opening an
account with more than 30 people waiting used to fail with 53400.

`update_journey_details` clears a run's details named in `clear_fields`
(`status`, `started_on`, `finished_on`, `difficulty`, `progress`, `replay`,
`mastered`, `library_entry_id`); setting and clearing one detail at once, or a
finish before the start, is refused with 22023.

The account export carries each list's items, a tier list's tiers and placed
games, copies, awards, likes, folders, ignored games, drafts and the profile
layout; clearing the library clears its copies.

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
   The runner commits each file on its own, and a file keeps every lock it
   takes until then, so split by lock rather than by topic when the tables
   are busy. A check on a table with rows is added `NOT VALID` in one file
   (ACCESS EXCLUSIVE, a catalogue change with no scan) and cleaned up and
   validated in the next (`VALIDATE CONSTRAINT` takes SHARE UPDATE EXCLUSIVE,
   which readers and writers pass), as 0120 and 0122 do. A file that locks
   several tables takes `profiles` before the tables that reference it, the
   order an account deletion takes them in, and does not hold a lock on one
   table while it waits for an unrelated one (0121). Use
   `CREATE OR REPLACE TRIGGER` rather than dropping a trigger first, which
   takes ACCESS EXCLUSIVE. `tests/db/custom-covers.test.mts` shows how to
   check what a file locks and that it waits for a deletion holding nothing.
3. Apply it with `npm run db:apply`; never make untracked production schema changes.
4. Run `npm run db:check`, lint, TypeScript, and the production build before deployment.
