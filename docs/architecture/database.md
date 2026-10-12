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
server processes an upload: a full gallery (15 images) is refused with 22023
and HINT `quota_exceeded`, then the attempt counts against 30 per ten minutes
(53400 with the retry in HINT); a suspended account is refused with 42501
before any work. `record_layout_media(key, width, height, bytes, animated)`
inserts for the caller and returns the row. Under the profile row lock it
checks the count again and the bytes: an image that would take the account's
images past 10 MB (10485760 bytes) together is refused with 22023 and HINT
`quota_exceeded`. The limits were 40 images and 100 MB until 0123; an account
that uploaded more before then keeps every image, and is refused new ones
until removals bring it under. The server checks the size before storing the object too,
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
(42501), and an admin any other report; the bulk decision
(`moderate_reports`, below) runs `moderate_report` for each report, so the
rule holds there too. Each one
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
REVIEWING report also needs `expected_status`. Since 0124 a release gives back
only the caller's own claim: releasing a report another moderator holds (took,
or took over since the page loaded) is 55006 with HINT REVIEWING whatever
`expected_status` says, and a report whose holder's account is gone can be
released by anyone. Anything else is 55006 too, even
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

The console's page reads one view at a time (`readModerationConsole` in
`src/features/moderation/server/console-read.ts`): the queue reads
`moderation_overview`, one page of `moderation_cases` (below) and the open
report count from `moderation_report_counts`, the number the tab's title and
the account menu poll through `GET /api/moderation?counts=open`; the accounts
view reads `moderation_search_accounts` for the address's `?q=`; the audit
view reads `moderation_audit_log` and `moderation_staff`. The case named in
the address (`?case=<key>`, or `?report=<id>`, mapped to its case through
`moderation_reports(report_ids => ...)`) is read with `moderation_case` in a
transaction of its own, since an unknown key is a P0002 that would leave the
queue's transaction unusable. Opening a case puts it in the address through
the router, which reads the page again with that case in it; the console
never rewrites the address with `history.replaceState`, which in this Next is
a restore that renders the page cached for the address and discards a refresh
on its way. A case picked is drawn from its row at once and carried by every
address the console builds until the address says it, so a tab or filter
clicked meanwhile does not undo it; an address that moves without it (the
back button, a link) lets it go. Keyboard steps through the queue write the
address once they stop (250 ms), so holding j reads the page once.
`GET /api/moderation?case=<key>` answers one case alone: 404 for a
key with no case and for anybody who is not staff (whom `moderation_case`
answers with null), 400 for a malformed key. Each read carries when it started
(`readAt`, the server's clock) and each write's answer when it committed
(`at`): a decision the console draws by hand stays drawn until a read started
after it is on screen (an answer without `at`, from the build before, until the
next read; never by the browser's clock). A search the database refuses (22023) is an empty list,
not a failed page. The overview's "today" is the moderator's: the console
writes the browser's zone into a `moderation-tz` cookie, and the page passes
it to `moderation_overview(time_zone)` when it is shaped like a zone name,
falling back to UTC, in a savepoint, if PostgreSQL does not know it.

The route (`/api/moderation`) is session-only and same-origin, with no
permission check of its own: the definer functions decide. A decision over a
case (taking, releasing, resolving, dismissing, undoing) or over a selection
of cases is its `decide` action: every open report, each with the status it
was seen in (the row's `report_statuses`, or the case's reports as read), at
most 100 (`MODERATION_BULK_LIMIT`, refused with 400 before the database), in
one call to `moderate_reports`; the console sends a case or a selection with
more open reports in parts of 100, one after another, and a part that fails
stops the ones after it (what was decided stands, and the console says how
much). Its rows come back to the console per report
as `{report, ok, current, gone, refused}`; a call refused on every report is
refused as a whole, and a deadlock or lock timeout rolls the one call
back and is answered 503 busy, to send again. The older `reports` action (one
transaction per report, at most 50) stays for a console page from the build
before, open during a deploy. A warning or a suspension (`profile`) and a
removal or a spoiler mark (`comment`, `screenshot`, `post`, `spoiler`) started
from a case send the case's open reports as `reports` (up to 1000,
`MODERATION_CASE_ACTION_LIMIT`, refused with 400 above it), which the route
passes to the `target_reports` overloads; without them it calls the existing
forms. A removal or a mark is answered with `{changed, report}`: the
function's boolean and where the named reports stand, read in the same
transaction (RESOLVED when none is left open or under review, whatever order
the rows come in; OPEN or REVIEWING otherwise), and a sanction naming reports
with `{report}`, so the console calls the content removed and the case
resolved only when they are. A case with more than 1000 open reports names the first
1000 with the action and, once they are resolved, resolves the rest with
`moderate_reports` in parts of 100, the action's reason as their note. Those
are not linked to the sanction in the audit log: each gets an ordinary
REPORT_RESOLVED line, not one naming the action (`by`, `action_id`), and the
action's line lists only the reports it named in `metadata.report_ids`. A
55006 is a 409 conflict carrying the current status, and a 23505 is a 409
conflict too. In a decision, a report somebody else moved first (a release
of one another moderator took over meanwhile among them) comes back not moved,
with its status, and the console says "Outra pessoa já decidiu este caso"
(`caseRefusal`). The console offers no
decision, removal or bulk selection on a case outside the reader's reach, by
the same rule as `moderate_report` (`mayDecideReport` in
`src/features/moderation/queue-filters.ts`, with the role from the case's
author).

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

### Cases

Since 0124 the console reads cases rather than reports: every report about
the same thing is one case, keyed `<KIND>:<uuid>` by
`private.moderation_case_key`. Content reports group by the content
(`REVIEW:<review id>`, `CONTENT_COMMENT:<comment id>` and so on), account
reports by the account (`PROFILE:<profile id>`), and an account report whose
account was deleted, which names neither, stands alone as `REPORT:<report
id>`. A case is open while any of its reports is OPEN or REVIEWING; its status
is OPEN while a report is untaken, REVIEWING once every open report is taken,
and once closed the status of the decision taken last. While a case is open,
what a row says about what is waiting (reasons, first and last report, the ids)
reads its open reports; once closed, all of them. An old dismissed report about
something reported again is history, not part of what is waiting. The counts
say what they count: `open_count` the open reports, `report_count` every report
of the case, and `reporter_count` the people behind `report_count`, so "N
reports from M people" is one set.

`moderation_cases(case_status, report_reason, target_kind, sort, search,
page_limit, page_offset, case_keys)` is the queue: OPEN, REVIEWING (somebody
took a report), MINE (the caller took one), RESOLVED, DISMISSED or ALL; sorted
by priority, oldest first report or newest activity; searched by a prefix of
the author's or a reporter's handle or display name (two characters at least);
`case_keys` (at most 100) re-reads the cases the console just acted on. Each
row carries `report_ids` with `report_statuses` in the same order, which is
what a decision over the case names as expected. `private.moderation_case_index`
does the counting and sorting for all of them and the public function builds
the previews only for the page. The index is planned on every call with the
filters' values (`RETURN QUERY EXECUTE ... USING`): planned once with
placeholders, as a SQL function is, each "filter is null or ..." test was
estimated to keep almost nothing, and on 20,000 synthetic reports the planner
rescanned an aggregate once per case for half a minute; planned with the
values it takes about 0.2 seconds there.

The priority, highest first:

- severity, the worst reason's weight (`private.moderation_reason_weight`):
  CHILD_SAFETY, SELF_HARM and VIOLENCE 100; HATE_SPEECH and SEXUAL_CONTENT 50;
  HARASSMENT and PRIVACY 45; IMPERSONATION 35; SPAM 25; OTHER 20; SPOILER 5;
- volume, `least(30, round(12 * ln(distinct reporters)))` over the open
  reports (all of them once closed): 0 for one person, 8 for two, 13 for
  three, 19 for five, 28 for ten;
- history, `least(30, 10 * upheld actions against the author in 90 days)`,
  counting warnings, suspensions and removals of their content;
- waiting, `least(30, hours since the oldest open report / 4)`, 0 once closed;

and `priority = (1000 if a reason is critical) + severity + volume + history +
waiting`, so every critical case sorts above every other. The level is
`critical` for a critical reason, `low` when every reason is SPOILER, `high`
when severity, volume and history reach 50, and `normal` otherwise; waiting
moves a case up the queue without changing its level.

`moderation_case(case_key)` is one case as a document: the queue's row with the
full content (`body`, the whole text where previews cut at 500 characters; a
reply's `parent`; a list's first eight `items`), every report with its
reporter's record (`reporter_stats`: filed, resolved, dismissed, open), the 100
newest audit lines about its reports or its content in the audit log's shape,
the author's record (the account record's counts, each of one kind of action
only, so suspensions and reinstatements are counted apart) and up to ten
other open cases about the same author. `moderation_overview(time_zone)` is the
strip above the queue: open cases and reports, critical open cases, open cases
by level, the oldest waiting report, the caller's cases under review, cases
resolved and dismissed since the start of today, the median time from report to
decision over seven days and the last 14 days of reports received and decided,
with days counted in `time_zone` (UTC unless the console passes another).

A decision over many reports writes one REPORT_* line per report, all in one
instant, so a case of 130 reports warned at once had 130 resolution lines and
the newest 50 rarely included the warning itself. The history folds the
REPORT_* lines of one action, moderator, instant and note into one line with
`count` and `report_ids` (`report_id` is the first; `metadata.from` stays only
when every folded line had the same), and lists the lines of one instant with
the action first, then the report moves it caused, then by action and id, so
the order no longer falls to random ids. That case reads as two lines. The
console says a folded line by its `count` ("Resolveu 130 denúncias") and adds
up the folded lines of one decision sent in parts of 100, each its own instant
a moment apart (`historyRuns`); when the history reaches its 100 lines it says
that only the newest are shown.

`moderate_reports(target_reports, next_status, note, expected_statuses)` is one
decision over up to 100 reports (taking, releasing, resolving, dismissing or
undoing a whole case, or a selection of cases): each report goes through
`moderate_report` in its own savepoint and is answered on its own (`ok`, or
55006 with the status it moved to, P0002 gone, 22023 or 42501 outside the
caller's reach), so one stale report never undoes the rest. More than 100, a
list of expected statuses of another length, or a bad status or note is refused
as a whole with 22023. Reports are locked in id order, so two bulk decisions
over the same reports wait for each other instead of deadlocking.

A warning, a suspension, a removal or a spoiler mark taken from a case can
name the case's reports and resolves them in the same transaction:
`moderate_profile`, `moderate_post`, `moderate_content_comment`,
`moderate_profile_comment`, `moderate_screenshot` and `moderate_spoiler` each
have an overload with one more parameter, `target_reports uuid[]`, and no
defaults. Every existing call (named or positional) still reaches the
existing form, since a default would have made those calls ambiguous and
dropping the old forms would have broken the build still running during a
deploy. The overload runs the existing form with no report, then resolves the
named reports (`private.resolve_case_reports`): each must be about the person
the action fell on (for a removal or a mark, about that content, or an account
report about its author), or the whole action is refused with 22023; a report
somebody already decided is skipped, never turned into a resolved one. An
action answers a whole case, so it takes up to 1000 reports, where a bulk
decision over a selection takes 100. Each
report closed gets a REPORT_RESOLVED line naming the action (`by`,
`action_id`), and the action's own line links the lead report and lists every
one in `metadata.report_ids`. The action takes its own locks first (the
author's profile row and the content), then the reports in id order, the
order a removal naming one report always used. `moderation_actions_report_idx`
serves the history's read by report, which otherwise scanned the whole audit
log.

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
