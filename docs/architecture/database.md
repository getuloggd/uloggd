# Database architecture

uloggd uses PostgreSQL directly through `pg` and Drizzle, with Better Auth in the private `uloggd_auth` schema. The application does not use a hosted data API, provider JWTs or database HTTP extensions. `db/baseline` bootstraps PostgreSQL 17; `db/drizzle` owns native auth migrations and `db/migrations` owns subsequent domain SQL. `supabase/migrations` is historical evidence.

## Connections

- `DATABASE_URL`: a standard PostgreSQL connection or compatible transaction pooler. Auth and domain queries share one bounded pool per web worker.
- `DIRECT_URL`: a session-capable migration connection, used by offline tools and tests.
- Connections start as `uloggd_backend`. Owner transactions use `uloggd_authenticated` or `uloggd_anon` and transaction-local `uloggd.profile_id` / `uloggd.mfa_verified` / `uloggd.passkey_verified` (read by `private.current_mfa_verified()` and `private.current_passkey_verified()`). Commit and rollback clear that identity before pool reuse.
- The cluster launcher owns a separate pool of one connection for durable push jobs. It does not create a second pool inside a web worker.

## Data ownership

IGDB remains the game catalog source, mirrored in the separate catalog database (see [Catalog and community](catalog-and-community.md)). The main database stores only `igdb_id`, `game_slug`, and user-generated data such as library status, reviews, lists, follows, profile comments, blocks, and reports, plus `game_community_stats`, uloggd's own per-game numbers rebuilt from that data.

Comments, on a profile's wall (`profile_comments`) and under a post
(`content_comments`), are self-referential through `parent_id`. Both kinds of
thread go six levels deep: `create_profile_comment` and
`create_content_comment` refuse a reply whose parent already has five levels
above and including it (22023, `thread depth limit` and `reply depth limit`;
posts stopped at three before 0140). The limit stays far below the 64 levels
`forget_post_comments` walks up to keep a reported comment's ancestors (below),
so a kept reply never loses its thread. Edits update `updated_at`, and deletion
is a soft delete so descendant replies remain readable in context.

A comment may carry one GIF from KLIPY (0140): `gif jsonb` on both tables,
null or exactly `provider` (`klipy`), `slug`, `title`, `width`, `height`, `mp4`,
`webp` and `poster`. `private.comment_gif_valid` holds the rules `isCommentGif`
(`src/features/comments/comment-gif.ts`) applies in the routes, rule for rule,
and a check on each table calls it for every writer: the three addresses on
`https://static`, `static1` or `static2.klipy.com`, then 1 to 500 characters
(UTF-16 units, as JavaScript counts) that are none of JavaScript's whitespace,
a quote, an angle bracket or a backslash; a slug of 1 to 100 letters, digits,
`_` and `-`; whole sides from 1 to 4096; a title of at most 200 characters. The
addresses are KLIPY's as KLIPY returned them, loaded by the reader's browser
from KLIPY, not owned storage keys, so the media cleanup and
`media_is_referenced` do not concern them. The write functions take it last:
`gif` on `create_content_comment` and `create_profile_comment`, `gif` and
`keep_gif` (default true) on `update_content_comment` and
`update_profile_comment`, where a GIF replaces the one there, null with
`keep_gif` keeps it (what an older client that never names it gets) and null
without it removes it. They refuse a GIF that breaks a rule with 22023
`invalid gif` (other writers meet the check's 23514), and treat a JSON null as
none. A comment may be a GIF alone: its `body` is then `''`, which the body
check allows on a live comment only with a GIF, and an empty body without one
is refused as before (22023 `invalid comment`), also when an edit would take
the GIF off a comment with no words. A removed comment keeps no GIF: the
`forget_removed_gif` trigger (BEFORE UPDATE) clears `gif` on any row whose
`deleted_at` is set, so every delete and staff removal clears it without naming
it, and `*_gif_removed_check` holds that no tombstone has one. An account's
deletion deletes its comments outright, GIFs with them; a comment an open
report keeps after its post is gone keeps its GIF for the console, as it keeps
its words. Readers: `get_content_comments` returns `gif` last; the wall's
`get_profile_comment_threads`, the table reads and the export carry it with
the row; the moderation targets of a reported comment carry it, and a case its
parent's; `moderation_account_content` (the console's view of an account's
content) returns `gif` last since 0141, the comment's on both comment kinds and
null on every other kind and on a removed comment, so a GIF alone is evidence
there rather than "Sem texto". A notification about a GIF alone, a reply's
(`comment_notification_title`) or a like's (`notify_content_like_activity`),
has no title rather than `''`, so its sentence stands alone.

Journal entries (`diary_entries`) are keyed by day, not unique per day: one game
day can hold several entries, each with an optional wall-clock `started_at`.
Their images live in `diary_entry_images`, ordered by `position`, and are hosted
on Square Cloud Blob, together with avatars, banners, screenshots, clips and
the layout media of Profile Studio (`profile_layout_media`, below). New
`image_url`/profile media values contain owned UUID storage keys under one of
the prefixes `avatars`, `banners`, `screenshots`, `journal`, `layout` and
`clips`, each checked by `valid_media_reference` against the owning profile
(AVIF or WebP only); a clip's video key has a check of its own, below;
`remote_id` is null. Presentation resolves keys to the public CDN origin. Legacy ImgChest
URLs remain readable during migration. RLS decides who receives the reference,
but public media links are reachable by anyone holding them. Database triggers
(`enqueue_old_media`, on every table that holds a key) queue deletion of
replaced and deleted objects, including cascaded account deletes, and the
cleanup worker asks `media_is_referenced`, which must know every such table,
before removing an object. See
[media operations](../operations/square-blob-media.md).

A screenshot also holds a thumbnail (0133): `thumbnail_url`, a second owned
key under the owner's `screenshots` prefix (never a remote address), with
`thumbnail_width` and `thumbnail_height`, all three or none. The grids (the
gallery, the profile block, the feed) read it; the capture page and the
lightbox read the full `image_url`. Only the media pipeline writes it:
`uloggd_backend` under its owner-bound policy at upload, and the backfill
through definer functions; the author's column grants do not name it, and
anon holds no write privilege on `screenshots` at all. Deleting a capture or
replacing its picture queues both files (`screenshot_media_cleanup`), a
thumbnail replaced on its own queues the old one, and a picture replaced
without a new thumbnail loses the old thumbnail in the same statement
(`screenshot_thumbnail_follows_image`), so a grid never shows a picture the
capture no longer has. The backfill for captures made before thumbnails is
leased like the push outbox: `private.claim_screenshot_thumbnails(batch_size,
lease_seconds)` leases live captures without one, newest first, skipping rows
another claim holds and never taking over a running lease;
`private.complete_screenshot_thumbnail(target, token, source_image, thumb_url,
thumb_width, thumb_height)` stores the result only under that lease, while the
capture still has no thumbnail and the same picture (false otherwise, and the
caller removes its upload); `private.fail_screenshot_thumbnail(target, token,
code, permanent)` gives the lease back for five minutes with a short code; and
`private.screenshot_thumbnail_backlog()` counts what is missing, held and
given up. A claim counts as an attempt, and a capture claimed five times (or
failed as permanent) is left alone until its row in
`private.screenshot_thumbnail_jobs` is deleted. All four are
`uloggd_backend`'s only. Since 0136 the claim, the completion and the
backlog take images only.

Since 0136 the Galeria's two kinds are rows of the same table: a screenshot
is a shot or a clip, `media_kind` `image` or `video` (default `image`). One
table on purpose: comments, likes, notifications, reports and moderation
(`moderate_screenshot`), the points behind the mineral draws, the feed, the
export (every column, through
`to_jsonb`) and erasure apply to a clip unchanged, and `content_type
'screenshot'`, the notification kinds, the `SCREENSHOT` report kind and the
`screenshots.*` scopes name both kinds; nothing was renamed. A shot is
exactly what it was, with every video column null. A clip has `video_url`,
`video_container` (`webm` or `mp4`), `video_codec` (`vp9` or `h264`),
`audio_codec` (`opus` or `aac`, null for a silent clip), `duration_ms` (1 to
60000), `video_bytes` (1 to 7340032, 7 MiB) and `frame_rate`
(`numeric(5,2)`, above 0 and at most 60); VP9 and Opus go only in WebM,
H.264 and AAC only in MP4, and the key's extension is its container. Its
`image_url` is the poster and its thumbnail (required) the poster's 640 px
WebP, both owned keys under its `clips/` prefix and never a remote address,
the checks pinning the poster to `.avif` and the thumbnail to `.webp` (a
shot keeps either extension for both);
`width` and `height` are the video's display size. The video key is
`clips/<owner>/<uuid>.webm|mp4`, checked by `valid_clip_video_key`, the one
check that accepts a video extension: `valid_media_reference` was not
widened, so no other prefix can hold a video. A clip's kind and video are
fixed once it exists (`screenshot_media_fixed`, 22023 `clip_video_fixed`): a
different video is a new clip, which keeps the quotas below exact and stops
a shot from turning into a clip around them. Its poster may be replaced,
with its thumbnail in the same statement. Only the media pipeline writes
these columns, as for the thumbnail: the author's column grants do not name
them and the author has no INSERT. Deleting a clip queues its video
(`screenshot_video_cleanup`) with its poster and thumbnail, and
`media_is_referenced` knows `video_url`. The moderation target of a reported
screenshot (the queue, the case and the report reads) carries `media_kind`,
`video_url` (the key) and `duration_ms`.

The database holds the clip quotas, for every writer. Before a clip is
inserted, `private.hold_clip_quota` takes the account's profile row (`FOR NO
KEY UPDATE`, which the foreign key checks of likes and follows pass, so two
uploads finishing together count each other) and refuses a clip past 300
live clips or past 1 GiB (1073741824 bytes) of their `video_bytes` (22023,
MESSAGE and HINT `clip_quota_total`, DETAIL `clips` or `bytes`), then a clip
past 10 published in the last 24 hours (53400, MESSAGE `clip_quota_daily`,
HINT the seconds until the oldest of them leaves the window). The daily
count is a ledger of publications in `private.rate_events` (action
`clip_publish`), written with the row and rolled back with a refused one, so
deleting a clip does not give its day back. The totals count live clips
(`deleted_at` null): a clip staff removed, which its author can no longer
see or delete, stops counting. `public.clip_quota()` (`uloggd_authenticated`
and `uloggd_backend`) answers the caller's `today`, `today_limit`,
`retry_after` (null while a clip fits today), `clips`, `clips_limit`, `bytes`
and `bytes_limit`, for the upload route's check before it decodes a clip;
the insert checks again under the lock. The routes' 20 captures an hour
still count shots and clips together.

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

The catalogue search can be filtered by the reader's own shelves (played, in
the library, wished for, ignored). The catalogue is a separate database and
never joins user tables, so the ids are read here first and handed to the
catalogue query as a list: `readViewerGameSets`
(`src/features/library/server/api/viewer-game-sets.ts`) reads them in the
request's own transaction, as `uloggd_authenticated` or `uloggd_anon`, never
through a definer or the backend role. It takes no profile id: `user_games` is
readable by anyone when a library is public, so the statement answers for
`private.current_profile_id()` alone, and an anonymous request gets four
empty sets. Each set is the library page's shelf of the same name (played is
the COMPLETED status, wished for is the flag or the WISHLIST status, the
library is every row). Whether a request may use them at all (a session, or a
key holding `library.read`) is the route's decision, and an answer built from
them never enters a shared cache. `tests/db/viewer-game-sets.test.mts` runs the
reader as the owner, a stranger and a follower who may read the library, a
moderator, a blocked and a suspended account, and an anonymous reader.

## Lists, tier lists, pyramids, bingo cards and copies

`game_lists.kind` is COLLECTION, TIERLIST or BINGO (`game_lists_kind_check`),
and a ranked list is a collection with `ranked`. `tier_shape` is ROWS, or
PYRAMID on a tier list only (`game_lists_tier_shape_check`). A trigger
(`game_lists_kind_fixed`, 22023) keeps both as the list was created, for every
writer: a collection turned into a card would hold games without cells.
`create_game_list` keeps its five parameters (an overload would make the
running build's named calls ambiguous) and reads `list_kind` as COLLECTION,
TIERLIST, PYRAMID (kind TIERLIST, shape PYRAMID) or BINGO; anything else is a
collection, and only a collection keeps `ranked`. Tier lists and pyramids are
seeded with the rows S, A, B, C, D; a card with nothing.

**Tier lists.** The board is `tierlist_tiers` and `tierlist_items`, written
only by `save_tierlist` (a definer; since 0142 the request roles hold no
INSERT, UPDATE or DELETE on either table, so the limits below hold for every
path). It replaces the whole board: at most 26 rows and 1000 games, labels
cut to 30 characters, a bad colour becomes `#8b949e`, and a game whose row is
not in the set is skipped. The owner and every collaborator save it. The
board shows a game while it is in the owner's or a collaborator's library
(`tierlist_live_ids`, which every reader of a board goes through), so a game
leaving the library leaves the board and comes back with it. A game placed
from outside all of those libraries (the editor's catalogue search) is a
catalogue pick, `tierlist_items.from_catalog`, set by `save_tierlist` and kept
for as long as the game stays on the board, even if it later enters and
leaves a library; it shows whatever the libraries hold. Before 0142 the save
kept only the saver's own library games, so catalogue picks and, on a shared
board, the other editors' picks vanished on save. The rows and games are as
visible as their list: their read policies read the list through its own
policy (before 0142 they allowed only PUBLIC or the owner, and a follower of a
followers-only board saw none of it).

**Pyramids.** A tier list with `tier_shape` PYRAMID has exactly five rows, and
the k-th from the top (by `position`, then `id`) holds at most k games, fifteen
in all. The capacity is derived from the rank, never stored, and
`save_tierlist` checks it on what it wrote (22023 `a pyramid has five rows`,
`a pyramid row is full`), so a refusal leaves the board as it was. Labels and
colours are free. Being kind TIERLIST, a pyramid is a tier list to the
moderation targets, the export, the community numbers, the searches and
filters by kind, and a build that does not know the shape.

**Bingo cards.** A card's games are `game_list_items` rows with a `cell`, 0 to
24 row by row on the 5x5 card; the centre, 12, is FREE and never stored
(`game_list_items_cell_check`). `UNIQUE (list_id, cell)` is `DEFERRABLE
INITIALLY IMMEDIATE`, so a swap moves both games in one statement, and with
`UNIQUE (list_id, igdb_id)` it holds a card to 24 distinct games at the table.
Any game may go on a card, as on a collection. `game_list_items_kind_guard`
(`private.guard_list_item_kind`, on insert and on a change of `list_id` or
`cell`) refuses, for every writer: a row in a tier list (whose board is
`tierlist_items`), a card's game without a cell, a cell on anything but a
card (22023), and a change of cell by anybody but the list's owner (42501).
Adding is open to the owner and collaborators: `add_game_to_list` puts a
card's game in the first free cell, and `add_game_to_bingo(target_list,
game_id, game_slug, target_cell)` in the free cell chosen, or the first free
one when `target_cell` is null (`cell taken` 23505, `invalid cell` and `bingo
card is full` 22023, a game already on the card returned where it is); both
lock the card's row first, so two editors never race for a cell.
`place_bingo_cell(target_list, item_id, target_cell)` is the owner's: it moves
a game to a free cell or swaps it with the occupant, and answers false when
nothing moved. The collection reorder functions move `position` only, never a
cell, and removing a game frees its cell.

**Bingo marks.** Every reader marks their own card. A signed-in reader's marks
are `list_bingo_marks (profile_id, item_id, created_at)`, one row per marked
game, private to them: the read and delete policies are own rows only, nobody
else (the card's owner included) reads them, and visitors have no grant. The
insert policy also asks that the item belong to a BINGO list the reader can
read, through that list's own policies, so a private or followers-only card, a
block either way and a suspended author all refuse a mark. A mark is on a
game, not a cell: it follows the game when the owner moves it and goes with
it (cascades from the item, the card and the account). Suspended accounts and
sessions owing a second factor change nothing (`require_mfa_for_mutation`; a
cascade is checked as whoever deleted the game, card or account, who passed
the same check first), and marking is limited to 120 new marks in five
minutes (`bingo_mark`, 53400). `set_bingo_marks(target_list, item_ids)`
replaces the caller's marks on one card and returns the ids marked, in cell
order; it writes only what changed, so a toggle costs one mark of the limit.
It is `SECURITY INVOKER` on purpose, as `mark_all_notifications_read` is:
every statement runs under the caller's own policies, so the rules are the
table's rather than a copy (a definer would bypass them). A visitor is refused
(42501), a card the caller cannot read is not found (P0002), and a list that
is not a card or an id that is not one of its games is 22023 with nothing
written. A visitor's marks live in the browser. The centre is always marked.

0142 goes before the build that uses it: every list read of that build asks
for `tier_shape`, `cell` and `from_catalog`, and fails without them. Replica
health names `public.set_bingo_marks(uuid,uuid[])` in `PRODUCT_SCHEMA`
(`src/server/health/health-probes.ts`), so a replica on that build against a
database without 0142 answers down and the rolling deploy stops there.

**Duplicating.** `duplicate_game_list(source_list, copy_name)` (0143) copies
any list the caller can read into a new list of theirs, born a private draft
(`draft`, PRIVATE), and returns it; they publish it with
`set_game_list_draft`. The name is `copy_name` trimmed and cut to 100
characters (the interface sends "<name> (cópia)" in the reader's language),
or the original's when that is empty. Copied: the description, kind, shape,
`ranked` on a collection, a collection's or card's games (position, note,
mark, cell; `added_by` is the caller), a board's rows (label, colour, order,
renumbered 0, 1, 2... in the original's order so that new row ids never
reorder a pyramid) and the games the board shows (`tierlist_live_ids`, so a
game the board stores but no longer shows stays behind). The board is
written through `save_tierlist`, which makes every game outside the new
owner's library a catalogue pick, so the copy keeps it through later saves.
Not copied: likes, comments, views, collaborators, folders, readers' bingo
marks, `comments_scope`. It is `SECURITY INVOKER`, like `set_bingo_marks`:
the original, its games and its board are read under the caller's own
policies, and the copy is written under the owner's write policies and
through `save_tierlist`, so "can read" is the list read policy itself and the
copy meets every rule a hand-made list meets. Somebody else's draft is
refused even to a collaborator who can read it, and it, a list the caller
cannot read and a missing one are the same P0002 `list not found`. A visitor
has no grant (42501); a suspended account or a session owing its second
factor is refused by `require_mfa_for_mutation` (42501); every copy claims
the `list` limit that `rate_limit_game_lists` applies to every new list (10
an hour, 53400 with the retry in HINT), so duplicating is no way around it.
Nothing limits per game, so a 1000-game board copies in one call; a board
beyond `save_tierlist`'s limits (only one saved before 0142) is refused 22023.

`game_lists.duplicated_from` names the original, null for every other list,
and goes null when the original is deleted (`ON DELETE SET NULL`, indexed for
that lookup). The owner's write policies would let anyone write it, so
`game_lists_origin_guard` (`private.guard_list_origin`, `SECURITY INVOKER`)
accepts it only when a list is made, naming a list its maker can read and
not somebody else's draft (P0002 otherwise), and afterwards only its removal
(22023). Credit the original ("Baseada na lista de @fulano") by reading it as
the reader, never through a definer or the raw id: a join on
`duplicated_from` under the request role finds nothing when the original is
private, followers-only, blocked or by a suspended author for that reader,
and the credit is left out; a copy of one's own list (same `profile_id`)
shows none. The export carries the column with the rest of the list.

0143 goes before the build that duplicates (`public.duplicate_game_list(uuid,text)`
is in `PRODUCT_SCHEMA`); the build before it ignores the column, and a copy
is an ordinary private draft there.

`tests/db/tierlist-shapes.test.mts`, `bingo-marks.test.mts`,
`list-integrity.test.mts`, `list-collaborators.test.mts` and
`duplicate-list.test.mts` cover every rule and refusal above as the owner, a
collaborator, a follower, a stranger, a visitor, a blocked and a suspended
account.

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

On a comment the two marks are kept apart (0134). `author_spoilers` is the
author's: set by `create_content_comment` and `create_profile_comment`
(`spoilers`, default false) and changed by `update_content_comment` and
`update_profile_comment` (`spoilers`, where null keeps it). `staff_spoilers`
is staff's, written by `moderate_spoiler` alone, which reads it to decide
whether anything changed, so marking a comment its author already marked
still logs `SPOILER_MARKED`, and unmarking leaves the author's mark. Readers
read one flag, `contains_spoilers`, kept as either mark by a trigger
(`derive_contains_spoilers`); a write that names only that flag, as anything
older than 0134 does, moves staff's mark, which is what it meant then.
`get_content_comments` returns both marks after the flag, for the author's
edit form. Neither comment table grants anon or authenticated a write
privilege, so an author can never reach staff's mark. The moderation
console's target for a reported comment carries `staff_spoilers` too, and
the console offers staff's mark while that one is unset, even on a comment
its author already covered.

A reply's notification quotes the start of the reply as `target_title`,
which the inbox shows in bold and a push shows on the lock screen. So a
comment carrying either mark is quoted with no title (the push then reads
"uloggd"), and an unmarked one with each inline `||...||` span as an
ellipsis, removed before the cut to 80 characters
(`private.comment_notification_title`). Since 0139 a body holding both a
backtick and two pipes gets no title either: the thread reads pipes inside
code as code, which that pattern cannot tell, so it could quote words the
thread covers; 0139 also cleared the title of the reply notifications
already written about such a body. Marking a comment later, by its author
or by staff, clears the title of the reply notifications already written
about it (`forget_spoiler_title`). A like on a comment notifies its author,
who wrote the words, so that notification keeps them (a GIF alone, with no
words, gets no title since 0140). Anyone may like their own content, comments
included (the owner, 2026-10-26): `toggle_content_like` checks only that the
caller can see the item, such a like notifies nobody
(`notify_content_like_activity` returns before writing when the actor owns
the item), no like mints anything (`content_likes` has no `settle_minerals`
trigger and `profile_level` does not count likes), and a self-like is still
one per account per item and spends the shared like allowance like any other
(`tests/db/self-likes.test.mts`).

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
id>`. An Arcade game is a kind of content since 0128 (`ARCADE_APP:<app id>`,
see Arcade below). A case is open while any of its reports is OPEN or REVIEWING; its status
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
  CHILD_SAFETY, SELF_HARM and VIOLENCE 100; SCAM 90 (since 0128, so a scam
  is always `high` and waits right after what cannot wait, without being
  critical); HATE_SPEECH and SEXUAL_CONTENT 50;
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
List items, tiers (since 0142) and folder entries read their list through its
policy, so they follow. A suspension therefore hides an account's content on every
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

A library's read policies (`user_games_visible_read`,
`library_entries_visible_read`) ask whether the row is the reader's own
before they ask about blocks (0135). The order inside a policy is a cost, not
a style: PostgreSQL evaluates an AND's clauses in the order written, and ORs
a table's permissive policies in reverse name order, so `*_visible_read`
runs before `*_owner_all` and its first clause runs on every row. When the
block test came first, every read of one's own library made one
`viewer_blocked_with` call a row; counting a 3,000-game library as its owner
took 154 ms on the local test database, and 0.9 ms with the own-row test
first. No answer changed: a row of one's own cannot be behind a block
(`blocks_no_self_check`), and for anybody else's row the own-row test is
false, or null without an identity, and adds nothing to the OR.
`tests/db/own-library-read.test.mts` reads both tables as each kind of
reader and counts the block test's calls; the owner's read makes none. A
reader of somebody else's library still makes one call a row.

## Things that go with what they point at

Since 0128 `notifications.actor_id` is nullable: a system notice (the Arcade
kinds `arcade_release_decided`, `arcade_listing_decided`,
`arcade_app_suspended`, `arcade_app_restored`, `arcade_app_hidden`) is from
nobody, so a developer never learns which staff member reviewed or suspended
their game. `notifications_system_actor_check` allows a null actor only for
`arcade_*` and `moderation_*` kinds (a like or a follow always names who did
it), and the not-self check is `recipient_id IS DISTINCT FROM actor_id`. The
inbox and the push payload left-join the actor and read a missing one as
null. The `moderation_*` notices still store the moderator; the API and push
delivery drop the actor for every system kind. An Arcade notice replaces the
older one of the same kind about the same game (deleted and inserted again,
so it is pushed again), because the event key `(recipient, actor, kind,
target)` is unique with nulls not distinct.

Notifications are found by `target_id` (indexed). Removing a comment, by its
author or by a moderator, deletes the notifications quoting it. A removed
comment keeps its likes on the tombstone until the row itself is deleted,
except where the removal deletes them itself (a moderator's removal, a profile
comment's delete); deleting a review, session, list, screenshot or award
deletes its likes, its comments and, through each comment's own trigger, their
likes and notifications. Moderation notices point at the removed item too and
are never touched by this cleanup.

A play session's SHOT event names the shot or clip it claims, and since 0138
goes with it: deleting a capture (its owner's delete, the `screenshots` data
clear, an account's cascade) deletes the events that claimed it and leaves
the rest of the session, as the journey's and the session's moments already
read a capture that is gone. Before 0138 the key set the event's capture to
null, which a SHOT may not have, so each of those deletes failed with 23514.
A capture staff removed keeps its row (`deleted_at`), so its moment stays and
the timeline reads it as not visible. `tests/db/claimed-moments.test.mts`
covers each path.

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
`tierlist_items`, keeps a bingo card's games in cells (see "Lists, tier lists,
pyramids and bingo cards" above), and a statement trigger moves a list's
`updated_at` whenever its items are added, removed, reordered, moved between
cells or annotated.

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

The account export carries each list's items (a card's with their `cell`), a
tier list's tiers and placed games (with `from_catalog`, and the list's
`tier_shape`), copies, awards, likes, the account's bingo marks (each with the
card's `list_id`, as a like names what it is on and not its contents),
folders, ignored games, drafts and the profile layout; clearing the library
clears its copies.

## Arcade

Games hosted by their developers and framed by uloggd. The design is
[`arcade.md`](arcade.md), the signatures, shapes and refusal reasons
[`arcade-contract.md`](arcade-contract.md). 0125 adds the `SCAM` report
reason, `db/drizzle/0002` and 0126 the passkey session flag, 0127 the schema
with the owner's, the player's, the public and the backend's functions, and
0128 the staff side, reports about games, actor-less notices and the ban
trigger, and 0129 (phase 1.5) the development URL, weekly re-review sampling
with the different-reviewer rule, the check diff, the owner summary, held
data events and one merged prune. Phase 2b adds 0130 (open publishing,
publisher blocks, terms re-acceptance, internationalized hosts), 0131
(registrable domains, network facts, the network denylist, whole domains on
a ban) and 0132 (report holds). Every refusal raises MESSAGE = one reason code and ERRCODE 42501,
P0002, 22023, 55006 or 53400; DETAIL names the field of a `fields_invalid`.

**The passkey flag.** `uloggd_auth.session.passkey_verified` is set to true
only by the Better Auth assurance plugin's after hook on
`/passkey/verify-authentication`, and only on the session that sign-in
created. Nothing else writes it: the field takes no input, the request roles
cannot write the auth schema, and every rotation (password plus code, a TOTP
enrolment, disabling two-factor) creates an unmarked session. A request
carries it as `uloggd.passkey_verified`; an API key never does.

**Tables, and who reads them.** Nobody writes them directly; the definer
functions below are the only writers.

| Table                                                                                                                                                                                                                                                         | Read by                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `arcade_apps`, `arcade_listings`, `arcade_app_media`                                                                                                                                                                                                          | the owner and staff (RLS), `arcade_apps` without `report_check_at`, `rereview_requested_at` and `next_check_at`, nor since 0132 `report_hold_due_at`, `report_hold_kind` and `report_hold_released_at` (column grants); everyone else only through the readers, which show approved snapshots of playable games |
| `arcade_releases`, `arcade_url_checks`                                                                                                                                                                                                                        | the owner and staff, without the claim columns and a check's token, requester and kind (column grants); since 0131 a check's `registrable_domain` is granted, its `network_facts` is not                                                                                                                        |
| `arcade_reviews`, `arcade_app_events`                                                                                                                                                                                                                         | staff; the owner through `arcade_owner_view`, without reviewers, staff notes or actors                                                                                                                                                                                                                          |
| `arcade_notices`, `arcade_grants`, `arcade_plays`                                                                                                                                                                                                             | the player's own rows                                                                                                                                                                                                                                                                                           |
| `arcade_dev_overrides` (0129)                                                                                                                                                                                                                                 | the owner's own row, only on a session that passed its second factor (RLS: `profile_id = current_profile_id()` and `current_mfa_verified()`); no write grant                                                                                                                                                    |
| `private.arcade_settings`, `arcade_publishers`, `arcade_reviewers`, `arcade_host_denylist`, `arcade_developer_terms`, `arcade_retired_slugs`, `arcade_origins`, `arcade_flags`, `arcade_data_events`, `arcade_report_context`, `arcade_rereview_weeks` (0129) | nobody; staff through definers                                                                                                                                                                                                                                                                                  |
| `private.arcade_publisher_blocks` (0130), `arcade_origin_domains`, `arcade_domain_facts`, `arcade_address_facts`, `arcade_network_denylist` (0131)                                                                                                            | nobody (RLS on, no grant to any role); staff through definers, the checker through `arcade_cached_network_facts` (backend)                                                                                                                                                                                      |

**Definer groups** (all `SET search_path = ''`, closed to PUBLIC):

- Owner (`uloggd_authenticated`): eligibility, enabling, the owner view,
  listings and their media, releases, URL checks, submitting, withdrawing,
  making live, removal. Writes need an MFA session and no site ban.
- Player (`uloggd_authenticated`): the frame policy, launch, play state and
  heartbeats, notice, consent, identity claims, grants. Each answers only for
  the caller's own rights. A launch keeps the store page revision it showed
  on the play (`arcade_plays.listing_id`), and `arcade_consent_context` names
  that one (`listing_not_found` for a play that kept none), so a page
  approved or saved while the game runs never changes the consent text.
- Readers (`uloggd_anon`, `uloggd_authenticated`): `arcade_directory`,
  `arcade_app_page`.
- Staff (`uloggd_authenticated`, 0128): the queue, an item, the published
  games, where one game stands (`arcade_app_moderation_state`, which answers
  `{status, flagged}`, or null for an unknown id), the access view (ADMIN),
  claims, staff checks, the three decisions, `moderate_arcade_app`, `set_arcade_flag`,
  `set_arcade_access` (ADMIN), `set_arcade_host_denylist`,
  `set_arcade_settings` (ADMIN), and `report_arcade_app` for players. Each
  checks `private.is_moderator()` (`not_reviewer` otherwise), and nobody acts
  on their own game (`own_app`). The staff route reads the moderation state
  before `moderate_arcade_app` or `set_arcade_flag` and emails the developer
  only when the action changed something; an action that changes nothing
  writes no event, audit line or notice.
- Backend only (`uloggd_backend`): `claim_arcade_rechecks`,
  `arcade_check_target`, `complete_arcade_url_check`,
  `claim_arcade_data_events`, `arcade_data_event_payload`,
  `complete_arcade_data_event`, `arcade_owner_contact`, `arcade_app_keys`,
  `prune_arcade`, and since 0129 `sample_arcade_rereviews`. User input
  reaches them only through a pending check or a lease token that a
  user-callable function or a claim created first, and the URL a check
  fetches always comes from its row, never from a request.
- Added in 0129: the owner's `arcade_dev_override`,
  `set_arcade_dev_override` and `clear_arcade_dev_override` (below) and
  `arcade_owner_summary`; staff's read-only `arcade_rereview_coverage` and
  `arcade_check_diff` (any MODERATOR or ADMIN, no claim, no passkey). Every
  new helper (the override grammar and blocking reason, the draw and its
  candidates, the diff's sides, the event counts) is closed to all four
  roles.
- Added in 0130 to 0132: the owner's `accept_arcade_terms` and
  `claim_arcade_override_lookup` (0130); staff's `set_arcade_publisher_block`
  (0130), `set_arcade_network_denylist` (0131) and the four-argument
  `arcade_published` (0132), all `uloggd_authenticated` and checking who
  calls; and, for `uloggd_backend` alone, `arcade_cached_network_facts`
  (0131) and `settle_arcade_report_holds` (0132). Every new helper (the
  Punycode decoder, the gates, the restrictive-change rule, the fact readers,
  the verdict, the report weights and hold kinds) is closed to all four
  roles; the replaced functions keep their grants.

**Review.** Claims and decisions are for named reviewers
(`private.arcade_reviewers`, who must be MODERATOR or ADMIN). A claim is an
`arcade_reviews` row for two hours with a fresh persona for anything
playable (a new pairwise subject and a generated pt-BR nickname); every
review launch under it plays as that persona. A reviewer's play keeps the
review right only while the claim is open and the reviewer is still staff
and still named (`private.arcade_review_open`): losing any of them closes it
at the next heartbeat and refuses its consent and identity at once.
Approving a release needs the claim, every checklist line, 180 seconds of
the claimer's persona play of that release under the claim
(`arcade_plays.review_id`, or started since the claim began; never more than
the wall clock those plays span, so tabs open at once count once), and a
passing `approval` check of the release begun by the claimer through
`begin_arcade_staff_check` and completed in the last ten minutes; it records
that check, the entry hash it saw and the network fingerprint. Passing a
re-review certifies the live release's newest completed check, which must
pass, be under a day old, and be a `staff` or `approval` check the reviewer
ran since the claim began (`check_required` otherwise, so a check the
developer or the schedule ran is never what a reviewer vouches for); the
review row names it. A pass that answers a provider change (the game hidden
for one, or a certified check that saw one, `private.arcade_provider_changed`,
the same test the re-check hides on) makes that check the release's approved
check, hash and fingerprint, and lists a game hidden for it again, with a
`relisted` line; any other pass leaves the release as it was. A check
named for a submission, an approval or a make-live
(`private.arcade_fresh_check`), and the one that lets the owner test, must
have fetched the release's URLs as they are now: a draft edited after its
check needs another. While
`require_staff_passkey` is on, a session without a passkey is refused
(`passkey_required`) a claim, every approval, a restore, clearing a flag, an
access or settings change and lifting a denylist entry; a rejection, a
re-review that suspends, a suspension, setting a flag, scheduling a re-review
and adding a host never wait for one. Since 0130 to 0132 the same rule:
releasing a report hold, lifting a publisher block, lifting a network
denylist entry or making a denial a flag, and any settings change that is
not restrictive need one; blocking a publisher, adding a network entry and
turning switches off do not. Every decision writes its
`moderation_actions` line (an `ARCADE_*` action with the game as
`metadata.kind`/`content_id`, so an `ARCADE_APP` case's history and the audit
log find it), the game's `arcade_app_events` line and the developer's notice,
in one transaction. Staff functions take the developer's profile row (FOR KEY
SHARE) before the app's row, the order the owner's writes take them in,
since the notice and the audit line reach that profile through their
foreign keys; `complete_arcade_url_check` does the same. Staff reasons and
notes (a flag's reason, an access note, a denylist reason, a suspension's
reason) take up to 1000 characters; decisions' notes 2000.

**A different reviewer for re-reviews** (0129). `claim_arcade_review`
refuses a re-review claim with `same_reviewer` (42501) when the caller is
the reviewer of the live release's latest approving review
(`private.arcade_release_approver`) and another eligible reviewer exists
(`private.arcade_other_reviewer`: a named reviewer who is still staff, not
banned and not the game's developer; staff who are not named do not count).
`own_app` and `passkey_required` come first. On a team of one the approver
may claim it; `decide_arcade_rereview` then writes `same_reviewer: true` in
the `rereview_passed` or `suspended` event and in the audit line, and the
item's `claim.same_reviewer` says so. A claim already held is kept and
extended when a colleague is named meanwhile. The item also says what the
rule means to the viewer (`claim_rule`: `same_reviewer`,
`same_reviewer_exception` or null) and whether they approved the release
(`approved_by_me`); a queue row carries `approved_by_me` and
`rereview_source`, and a published game `last_reviewed_at` and `rereview`.

**Weekly re-review sampling** (0129). `private.sample_arcade_rereviews`, run
by the Arcade worker at most hourly on every replica, draws once per ISO
week: `pg_try_advisory_xact_lock` first (a second session answers null at
once instead of waiting), then the week's row in
`private.arcade_rereview_weeks` (`week_start` the Monday, UTC), inserted
`ON CONFLICT DO NOTHING` before anything is scheduled, so a later call of the
same week answers null too. It schedules every eligible game
(`private.arcade_rereview_eligible`: listed, `arcade_live_ready`, developer
not banned) last reviewed 77 days ago or more, or never, as `quarterly`, and
up to `private.arcade_settings.rereview_sample_size` (default 3, CHECK 0 to 10) of those reviewed 7 to 76 days ago as `sample`, by weight
(`private.arcade_rereview_weight`, IMMUTABLE, constants not published;
Efraimidis-Spirakis in `private.arcade_rereview_draw`). A game already
waiting is never picked, and one is scheduled only while it is still listed
with the same live release. Scheduling is covert: `rereview_requested_at`
and a `rereview_scheduled` event with a null actor and the draw's factors,
which the owner view and the export already leave out; no notification,
audit line, `updated_at` or `next_check_at`. The week's row then records the
counts and each pick, and is never pruned. `rereview_source` is read from the
schedule event, so no column was added for it. `set_arcade_settings` takes
the new key, ADMIN on a passkey session.

**The check diff** (0129). `arcade_check_diff(release, base, head)` returns
two completed checks of a game side by side (`private.arcade_check_side`:
the check as UrlCheck with its raw kind, its URL and origin, the framing
headers, the data events judgement, the declared origins of its release,
whether it is its release's approved check, and its anchor) and the release's
30 newest checks plus the anchors to pick from. Defaults: the newest check;
against the approved check, else the live release's approved check for an
unapproved release on the same origin, else the passing `submit` check its
submission named, else the one before. A check of another game, or one not
completed, is `check_not_found`; the same check twice is `fields_invalid`
with DETAIL `base_check`; an unknown release answers null.
`arcade_releases_approved_check_idx` serves the prune exemption below and the
foreign key check when a check is deleted.

**The development URL** (0129). `public.arcade_dev_overrides` holds one row
per app (`app_id` PK, cascading from the Arcade app, the owner's profile and
the base release): `entry_url`, `origin`, `entry_path`, `set_at`,
`expires_at`, with CHECKs for the origin grammar
(`private.arcade_override_origin_valid`, IMMUTABLE: loopback on http or
https at any port, or https on a host a release could use at any port, in
the canonical spelling only: never the scheme's own port, never a last
label a browser reads as a number), the release path rules,
`entry_url = origin || entry_path` within 512 characters, and an expiry
within 24 hours. `set_arcade_dev_override` checks the owner on an MFA
session and not banned, a game playable for tests, a base release of the
app in `draft`, `submitted`, `in_review` or `approved`, the URL, the
denylist (`private.arcade_override_host_denied`: every entry except the six
ephemeral tunnels 0127 seeded, as it seeded them, with no `added_by` and
reason `ephemeral tunnel`; a condition rather than a column, so 0129 never
locks the denylist every heartbeat reads), and that no other account's game
holds the origin; then 20 saves an app a day (`claim_rate_limit`), then an
upsert renewing the 24 hours. It never claims the origin.
`arcade_dev_override` reads it (ownership first, then `mfa_required`), and
`clear_arcade_dev_override` deletes it, never limited. The frame policy and
the launch open kind `override` by app id for the owner on an MFA session
while `private.arcade_override_blocked` finds nothing (`override_expired`,
`not_playable`, `release_not_found`, `listing_not_found`, `origin_in_use`,
`url_denied`, in that order). A play opened on it is `owner`, `test` and
`arcade_plays.via_override`; the CHECK `arcade_plays_override_owner` holds the
three together, added `NOT VALID` because every older row is false, and it
holds every row written since. The play state and `arcade_live_play` close
such a play, and refuse its consent and identity, once the URL is cleared,
moved, expired or blocked. Nothing about a development URL reaches
`arcade_app_events` or a notification. Since 0129 `export_account_data`
refuses a session that has not passed the second factor of an account that
has one (`mfa_required`, 42501, the 0101 and 0108 test), whatever the route
checks, since a play's origin and a notice carry the URL too; otherwise it
carries the account's rows.

**The owner summary** (0129). `arcade_owner_summary(app)` is one row of the
portal's apps list, read by `GET /api/v1/account/apps` for every app: the
slug, status, hidden reason, the owner notice's kind, the live release's
number, the listing's states, release counts and data event counts. It
answers null, never a refusal, for anyone but the owner (staff included),
for no account and for an app without Arcade, and catches every error into
null, so one odd row never fails the list. It needs no second factor and
says less than the owner view.

**The settings** (0130, 0132). `private.arcade_settings` gains the switches
`open_publishing`, `allow_idn` and `network_lookups` (false) and
`report_hold_mode` (`off`, `child_safety` or `all`; `off`), and the values
`open_publisher_app_limit` (3, CHECK 1 to 10), `min_domain_age_days` (0, 0 to
90), `report_hold_threshold` (numeric(4,1), 3.0, 2 to 20),
`report_hold_window_hours` (24, 1 to 168), `report_hold_daily_cap` (5, 0 to 50) and, in 0132, `report_hold_child_safety_daily_cap` (5, 0 to 50). Each
column has a constant default, so adding them rewrote nothing.
`open_publishing_min_terms` (a date, CHECK on the format only) is no
setting: it names the terms version counsel approved for open publishing,
and only the migration that publishes those terms sets it.
`set_arcade_settings` takes every other key above (`fields_invalid` with
DETAIL the first key refused, `open_publishing_min_terms`, `terms_version`
and `consent_version` included). A non-empty change that only moves the
three switches to false or the mode to `off`
(`private.arcade_settings_restrictive`) needs an ADMIN but no passkey
session, so a lost passkey never keeps a switch on; anything else, a lowered
cap or an empty change included, needs the passkey. Turning
`open_publishing` on is `terms_not_ready` (55006) until
`open_publishing_min_terms` is set and at or before `terms_version`. The
CHECK is format-only, so a superuser or a migration can still set the
columns directly, which the tests rely on; only `set_arcade_settings`
enforces the order.

**Who may publish** (0130). `private.arcade_publisher_blocks` (`profile_id`
PK cascading from `profiles`, `reason` 1 to 1000, `added_by`, `added_at`)
holds the accounts staff blocked from publishing, invited or not:
`set_arcade_publisher_block` adds one (any staff member, with a reason; a
block in place takes the new reason) or lifts it (ADMIN on a passkey
session), with an `ARCADE_ACCESS_CHANGED` line whose metadata says
`publisher_block`. The publisher gate (`private.arcade_publisher_gate`) is
the first statement of every owner write that builds towards publishing:
`publisher_blocked` on saving a listing, its media or a release, beginning a
check, setting a development URL and claiming its host lookup; and, on
submitting a listing or a release and making one live, also
`not_allowlisted` for an account that is not invited while
`open_publishing` is off, then `terms_required` when the newest version the
account accepted (`arcade_developer_terms` by `accepted_at`, then version)
is not `terms_version`. So turning open publishing off, which needs no
passkey, takes submitting and going live back to the invited accounts
rather than only stopping new games; an account it stops keeps its games,
live ones included, and may still save and check drafts, as does one whose
invitation staff withdrew. Withdrawing, removing, reading and launching
never ask, so a blocked account keeps its games.
`accept_arcade_terms` records a new acceptance (insert-only, as enabling
writes it, ten a day). `arcade_eligibility` adds `open_publishing`,
`blocked` and `arcade_apps {used, limit}`; `enable_arcade_app` refuses
`publisher_blocked` after a ban, `not_allowlisted` only while open publishing
is off, and, for an account that is not invited, `arcade_app_limit` once it
holds `open_publisher_app_limit` games that are not removed, counted under
the lock of the caller's profile row. `claim_arcade_override_lookup` spends
one of the account's 60 host lookups an hour (`claim_rate_limit`), refused
first as the save would be. The access overview lists the blocks, newest
first; the export says `arcade_publisher_block: {since}` and never the
reason.

**Internationalized hosts** (0130). `private.arcade_host_valid`, which the
release CHECKs call, accepts an `xn--` label when it decodes under RFC 3492
(`private.arcade_punycode_decode`, IMMUTABLE) to plain text that does not
read as uloggd (`private.arcade_idn_unicode`). It only widens, so no stored
row is rechecked; the stricter label rules are the route's.
`private.arcade_override_origin_valid` keeps refusing every `xn--` https
host. While `allow_idn` is off, saving, submitting and making live a release
that names one is `url_denied` with DETAIL `idn` and HINT the input
(`private.arcade_idn_gate`, `private.arcade_release_idn_field`);
`set_arcade_dev_override` refuses one with HINT `url` whatever the switch.
`lower()` in `private.arcade_fold` follows the database's ctype outside
ASCII, so the fold of a non-ASCII capital outside its table can differ
between a `C` database (the local tests) and another.

**Registrable domains and network facts** (0131). A check records its host's
registrable domain (`arcade_url_checks.registrable_domain`, granted to the
owner, CHECK `private.arcade_domain_valid` added `NOT VALID`), kept only when
it is the check's host or a domain over it; a claimed origin's goes to
`private.arcade_origin_domains`, which is never pruned. While
`network_lookups` is on it also records the facts the checker sent
(`network_facts`, staff's only, at most 16 KiB): a registration (registrar,
IANA id, registration, expiry and change dates, up to 20 statuses and 20
name servers) and the networks of at most 8 of the addresses it resolved
(ASN, holder, a prefix that holds the address), each with its source, an
error code and `fetched_at` (capped at now). Every other key is dropped, so
no registrant or contact is stored. The same facts go into the checker's
cache, `private.arcade_domain_facts` (per registrable domain) and
`private.arcade_address_facts` (per address), where a newer `fetched_at`
replaces an entry and a failed lookup never replaces one that answered;
`private.arcade_cached_network_facts` (backend) answers what is cached and
what is stale (an answer after 7 days, a failure after an hour). The network
denylist, `private.arcade_network_denylist` (`kind` `asn` or `registrar`,
`value`, `action` `deny` or `flag`, `reason`, `added_by`, `added_at`; one
entry per kind and value whatever the case), is changed by
`set_arcade_network_denylist`: any staff member adds an entry or makes a
flag a denial; an ADMIN on a passkey session lifts one or makes a denial a
flag. The verdict (`private.arcade_network_verdict`, through
`private.arcade_network_gate`) reads the check named for the step:
submitting and making live a release and approving one refuse a host whose
ASN or registrar a `deny` entry matches (`url_denied`, DETAIL `network`, HINT
`entry_url`), and, for a developer who is not invited, a registration known
to be younger than `min_domain_age_days` (`domain_too_new`, 55006). A fact
the check lacks says nothing, so with lookups off neither rule acts. The
review item's network card and the queue row's flag read the same facts;
`same_domain_accounts` counts other accounts holding a claimed https origin,
or a submitted, approved or live release, under the domain
(`private.arcade_domain_holders`; a draft that only names a host proves
nothing), and `same_domain_banned` those of them banned now. The queue
row's `network.flagged` is true for a denylist match or when
`same_domain_banned` would be above zero, so a release under a domain a ban
withheld is marked where reviewers triage, for as long as the ban lasts.
The ban rule reads a narrower set, `private.arcade_domain_keepers`: an https
origin claimed by a game that is not removed, or a release of such a game
approved or live there. What a removed game left behind, or a release only
submitted, no longer withholds a domain (each costs one proof file, so a
second account prepared before a ban would otherwise keep the domain open
for good). 0131 keeps an origin's domain in a table of its own rather than a
column of `private.arcade_origins` because requests read the origins and the
checks in both orders, and the file already locks the checks.

**Report holds** (0132). Three columns of `arcade_apps`, granted to nobody,
hold a game's hold: `report_hold_due_at` (when the worker applies it, null
when none is due), `report_hold_kind` (`volume` or `child_safety`) and
`report_hold_released_at` (when staff last put the game back); CHECK
`arcade_apps_report_hold`, added `NOT VALID`. The states a game moves
through: no hold; **due** (`report_hold_due_at` set, the game as it was,
nothing the developer reads moved); **applied** (`status` `hidden`,
`hidden_reason` `reports`, `report_hold_due_at` null, the kind kept); and
**released** (back to `listed`, or `draft` without a live release and an
approved page, with `report_hold_released_at` stamped), or a due hold
**dropped** (by staff, a suspension, a restore, or a settle that no longer
finds it reached). `report_arcade_app` schedules a hold under the app's lock
when the reports reach one (`private.arcade_report_hold_kind`: the
qualifying reports, their weights, the two kinds and the caps), due 1 to 10
minutes ahead at random, without touching `updated_at`. A report qualifies
while open or under review, within the window and after staff last released a hold of the game, from an account
at least 7 days old with a verified email, not banned and not the
developer's; its weight is the play base times the reporter's record times
the reason. `settle_arcade_report_holds` (backend, every minute from the
worker) takes a try-advisory-lock, then each due game with its developer's
profile `FOR KEY SHARE SKIP LOCKED` before the app `FOR UPDATE SKIP LOCKED`
(the order staff changes take), weighs it again and hides it or drops the
hold. Each kind has a cap over a rolling 24 hours counted from `auto_hidden`
lines (`arcade_app_events_report_holds_idx`); a capped hold writes a
staff-only `report_hold_capped` line, once a day per game and kind, and the
published page and the access overview carry `report_holds`
(`private.arcade_report_hold_caps`: the mode and, per kind, `used`, `cap`,
`full`, `room_at`, `stopped` and `stopped_at`), so staff see that auto-hide
stopped without opening the game. A `CHILD_SAFETY` report counts towards a
child safety hold only when its reporter started no other one in the last 24
hours (`private.arcade_report_hold_child_safety_reports`, read at the report
and again at the settle, which hides one reporter's two due games once): a
child safety hold's `auto_hidden` line keeps the ids of the reports that
started it (`child_safety_reports`, report ids, so the line names no account
and a deleted account's reports leave with it), so one account cannot fill
that cap alone, and the report still weighs towards a volume hold.
`moderate_arcade_app`'s `release_hold` (any staff member, passkey) puts an
applied hold's game back or drops a due one (a staff-only
`report_hold_released` line), dismisses the open reports it names (at most
100, each with a `REPORT_DISMISSED` line), and starts 7 days in which the
volume hold cannot apply again. A re-check, a re-review and making a release
live never relist `reports`. `arcade_published` takes a state filter (`all`,
`report_hidden`, `reported`, `suspended`) as a fourth argument, the
three-argument form kept, and each item carries the hold. The export strips
the three columns, and `arcade_staff_only_event` keeps the two new kinds
from the owner view and the export. 0132 takes the settings, the apps and
the timeline together with a short per-attempt `lock_timeout` and retries,
because requests take the settings and the apps in both orders; a later
file that alters both must do the same.

**What the developer is told.** `arcade_app_suspended` goes out on a
suspension, a re-review that suspends and an app flag set on a game not
already suspended; `arcade_app_restored` only when the game is playable
again as far as the game goes (`private.arcade_live_ready` and the developer
not banned): a restore, a flag cleared, a re-review that relists, or a
passing re-check that relists a game hidden for `invariant`. Clearing a flag
on a suspended game, or restoring one a flag still holds, says nothing. The
owner view's `notice` says what holds the game now: `suspended` with the
reason staff wrote for the developer (moderate_arcade_app's `reason`, a
re-review's note to the developer), `flagged` with the flag's reason, or
`hidden` with `invariant`, `provider_change` or, once a report hold applied
(0132), `reports`; null otherwise. A hold applied sends the actor-less
`arcade_app_hidden`, and releasing it sends `arcade_app_restored` when the
game is live-ready again.
`complete_arcade_url_check` answers the app's `hidden_reason` after the
check, which the auto-hide email names, and `restored_notified`, true only
when a relisting sent `arcade_app_restored`; the "back on Arcade" email
follows it, so neither says a game is back while a flag, a denied host or a
ban still keeps it off. The owner view's `listing.rejected`
is the newest rejected revision numbered above the approved one
(`private.arcade_rejected_listing`), with the reviewer's reasons and note to
the developer, and the next draft starts from it, images included, while it
is the newest revision, so a rejected store page stays in front of its
developer until a newer one is approved. A re-review scheduled by hand and
its quiet pass are staff's alone (`private.arcade_staff_only_event`): the
owner view and the export leave out `rereview_scheduled` and
`rereview_passed`; neither they nor any check moves the app's `updated_at`
unless the check changed the game's status or why it is hidden, one rule for
every kind, so a staff check leaves the same trace as a scheduled one; a
quiet pass leaves the release's approved check, hash, fingerprint and
`updated_at` (so "changed since approval" too) as they were, and the owner
reads no column that says when a report or staff asked for a check. A report's re-check runs at a random moment of the next 50 minutes.
It, a staff check and an approval check begun after its release was approved
(a re-review's) read as `scheduled` in the owner view and the export
(`private.arcade_owner_check_kind`; a check's `kind` is not granted for
direct reads), so their time points at neither the report nor the reviewer.
The fetch itself still reaches the developer's server; what it never says is
who asked for it.

**Reports.** `report_arcade_app` files an `ARCADE_APP` report naming the
game's developer as its account, keeps where it came from in
`private.arcade_report_context` (the reporter's own play, or the live
release from the store page, and the newest check then), and asks for a
re-check of the live release within the hour, at most once an hour per game
(`report_check_at`). `reports_one_open_arcade_app_idx` keeps one open report
per reporter and game. `moderation_report_target` describes a game by its
approved name, slug, icon, live entry URL, status and developer;
`moderation_case` adds each report's `play`. SCAM weighs 90 (above), and
SEXUAL_CONTENT keeps 0124's 50 for games as for everything else, since a
global change would reorder the cases of every other kind; of the reasons
`arcade.md` 10.4 puts first, CHILD_SAFETY is critical and SCAM is always
`high`. Since 0132, while `report_hold_mode` is on, a report may also
schedule a hold (Report holds, above).

**Data events.** A trigger on `arcade_grants` writes
`private.arcade_data_events` on every revoke, rename, forget and delete (an
account's deletion included), so no path forgets to tell the game's server.
The Arcade worker leases due events for two minutes
(`claim_arcade_data_events`), delivers them through its replica, and settles
them: delivered, or retried after 1 minute, 5 minutes, 30 minutes, 2 hours and
6 hours, then every 12 hours until 7 days have passed, then failed. Only the
oldest open event of a player's subject in a game is ever leased, so a later
one waits while an earlier one is out or waiting for its retry, and the
game's server hears one player's events one at a time, in order, whatever
the replicas or the retries do (the event token carries no time to sort by).
The owner is emailed at the first failed attempt, retried or final, and then
at most once a day while failures go on (`arcade_apps.data_events_mailed_at`,
stamped under the app's advisory lock). Since 0129 an event of a game with no
events URL (`private.arcade_events_url` is null: no live or approved release
names one) is held: never leased, so never failing and never mailed about.
The owner view and the summary still count it in `pending`, the meaning v1
published, and `held` says how many of the pending wait for a URL
(`private.arcade_data_event_counts`). The first lease stamps
`first_attempted_at`, and the 7 days of retries run from it (from
`created_at` for an event the previous build already attempted), so an
event held for weeks still gets its whole week once a URL exists. A consent that renames an existing
grant counts against the ten renames a day, as `set_arcade_nickname` does.
The player's export carries the events about their current grants, without
the lease.

**A developer's ban** (`profile_moderation_state_arcade`, AFTER INSERT or
UPDATE): for an active ban, each game of theirs that is not removed gets a
`banned` timeline line, and the https hosts they proved control of (claimed
origins, and the origins of releases that were submitted, approved or live)
go on the host denylist. Hosts a draft only named are left alone. Playability
already derives from the ban when read; the denylist entries outlive the ban
until an admin lifts them. Since 0131 the registrable domain of each of those
hosts, as their checks found it (`private.arcade_origin_domain`), goes on
the denylist too (`*.` and the domain), unless another account that is not
banned keeps a stake under it (`private.arcade_domain_keepers`: an origin
claimed by a game it has not removed, or a release of such a game approved
or live there): that domain is withheld, the `banned` event names it
(`domains_withheld` beside `domains_denied`), the other accounts' live
games under it get a covert `rereview_scheduled` event (no actor, source
`domain_withheld`), and every queue row under it is flagged while the ban
lasts. A domain the checks never found leaves the exact hosts, as before.

**Retention** (`prune_arcade`, hourly from the Arcade worker, one function
since 0129): plays 90 days; URL checks 180 days, except the approved check of
a live or previous live release of a game that is not removed, which the
check diff compares with; delivered or failed data events 30 days, and an
event held because its game has no events URL 30 days after its first
attempt, or after it was written when never attempted; development URLs 30
days after they expired, so the portal can
offer the last one again; and a removed game's evidence 180 days after its
removal (its row, and with it its listings, media, releases, checks, reviews
and timeline). Since 0131 the checker's cached facts go 180 days after their
lookup, unless a claimed origin is under a registration's domain or the
newest check of a live release resolved an address; each check keeps the
facts it saw for as long as the check is kept. Retired slugs,
origin claims and an origin's registrable domain are never pruned, and the retired slug's `app_id` keeps the
app's id from being given again: `enable_arcade_app` refuses
`already_enabled` for a developer app whose Arcade app was removed and
pruned. A report's play context lives as long as its report.

**Playable, and what offers it.** `private.arcade_live_ready` is what a live
launch needs of the game itself: listed, a live release and an approved
store page, no app flag, and the live release's origin still the app's and
its host not on the denylist. `arcade_playable(app, 'live')` adds the global
flag and the developer's ban, so the directory, the store page, the frame
policy, the heartbeat and identity agree with the launch; a running play
whose own origin's host is denied is closed too, whatever its kind. A
launch's age is the largest of the rating it shows, the approved store
page's rating (a reviewer or the owner is shown the newest revision, which
may be a draft rated lower), a pending increase and the Arcade floor. The
directory pages 24 games unless asked, at most 60.

**Inputs.** A refusal of an input names it in DETAIL, which the route
passes on as `field`: the listing and release fields (a third party as
`third_parties.<n>.origin`, `.purpose` or `third_parties.<n>`, as the form
names its rows), `slug` for `slug_invalid` and `slug_reserved`, `nickname`
for `nickname_invalid`, `data_events_url` for `data_events_url_required`, and
`entry_url` or `data_events_url` for `url_denied`. Since 0130 and 0131 a
`url_denied` that says why puts the why in DETAIL (`idn`, `network`) and the
input in HINT (`entry_url`, `data_events_url`, `third_parties.<n>.origin`,
`url`); the route sends them as `detail` and `field`. A nickname also refuses
the characters that draw nothing or a blank (the soft hyphen, the combining
grapheme joiner, the Hangul fillers, the Khmer and Mongolian invisible
marks, the interlinear annotation marks, the tag characters). Plain http is
an origin only on a loopback host with a port (the end-to-end tests).
Developer terms acceptances are insert-only, keyed by profile, version and
the text's sha256. `set_arcade_settings` changes `require_staff_passkey`,
`min_player_age`, since 0129 `rereview_sample_size`, and since 0130 and 0132
the switches and values above, never `open_publishing_min_terms`: the terms and consent versions each name a text a
build ships, and the routes accept only the build's own, so a version
changes with its text, its constant and a migration in one release.

The "newest check" of a release is the one with the latest `completed_at`.
Every check completed in one database test transaction shares one `now()`,
so tests that need one check to be the newest move the others back
(`ageChecks` in `tests/db/arcade-staff-fixtures.mts`).

## Contact messages

`public.contact_messages` (0137) is the first table a visitor with no
account writes to. Its only writer is
`public.submit_contact_message(subject, sender_name, sender_email, body,
client_key)`, granted to `uloggd_anon` and `uloggd_authenticated`; no client
role and not the backend holds a privilege on the table or on its ledger
`private.contact_rate_events`, and RLS is on with no policy, so the team
reads it as the database owner until an inbox gets a moderator-checked
definer. The sender's account is `current_profile_id()`, never an argument;
a suspended account may still write, since this is how it reaches the team.
Deleting an account keeps its messages with `profile_id` null.

Input is trimmed and refused with 22023 `fields_invalid`, DETAIL the API's
field (`subject`, `name`, `email`, `message`): a subject of `support`, `bug`,
`suggestion`, `account`, `press` or `other`; a name of at most 80 characters
with no control character; an address in the browser's own email shape with
a dot in the domain, at most 254 characters (64 before the @), which keeps
anything that could add a recipient out of the reply-to; a message of 10 to
4000 characters (code points), tabs and line breaks allowed. The limits are
per sender, 3 in 10 minutes and 10 in 24 hours, and 30 an hour for all
signed-out senders together, refused with 53400 `rate_limited`, the wait in
HINT and the limit in DETAIL; a refused message does not count. Signed out,
the sender is the `client_key` the route derives from the client address (a
keyed hash; the database never sees the address). A route that passes none
puts the visitor in one bucket shared by every keyless visitor, so a
forgotten key narrows the limit rather than lifting it; a key of the wrong
shape (not 16 to 128 of `A-Za-z0-9_=+/.:-`) raises P0001, answered
`internal`. `tests/db/contact-messages.test.mts` covers each of these.

## Commands

```sh
npm run db:check
npm run db:apply
```

The runner uses `DIRECT_URL`, an advisory lock, checksummed SQL, transactions and `uloggd_migrations.schema_migrations`. A blank database receives the complete baseline. Existing migrated databases receive pending auth and domain migrations. A legacy database needs the coordinated user migration before its profile FK changes; see the [cutover guide](../operations/self-hosted-auth.md).

## Authorization boundary

RLS protects direct PostgreSQL queries using verified native sessions or resolved API key identities. Public roles cannot read private profile columns or the auth schema. Sensitive mutations check database-backed MFA assurance and suspension state. Backend media writes use owner-bound RLS policies; operational functions have explicit execution grants.

Each transaction carries exactly one identity, also when a browser holds several accounts ("Mudar de conta", [self-hosted auth](../operations/self-hosted-auth.md)). A request runs as its active session alone. The switcher reads every account in the browser in a short transaction of that account's own (`asOwner` in `src/server/auth/device-accounts.ts`), with a query that names no account (`DEVICE_ACCOUNT_PROFILE_SQL`, `where p.id = private.current_profile_id()`), so RLS answers each one as itself: its own suspension row shows, nobody else's does. No table records which accounts share a browser; that list lives in the browser's signed cookies. A switch clears the target session's `mfa_verified` and `passkey_verified` and creates no session, so staff work that needs `current_passkey_verified()` needs a new passkey sign-in, and a switch is never a recent sign-in. Until the code is given again, a session of an account with two-factor gets no identity at all (`secondFactorOwed` in `src/features/auth/mfa-challenge.ts`): `getAuthUser` answers nobody, `apiRoute` answers a public read as it would anybody and refuses everything else with 403 `mfa_required`, Better Auth refuses it the account's own endpoints over HTTP (`owedCodePaths`), and the proxy sends every page but `/auth/*` and `/login?add=1` to `/auth/mfa`. Nothing else runs as that account then but the switcher's read above (the profile row and its own suspension) and leaving it (which deletes this browser's push row for it); the routes that read the session themselves (`sessionFromHeaders`: the password, presence and deletion routes, Steam and Twitch) refuse it with `mfa_required` before they change anything. The database's own checks are narrower and stay behind that: `require_mfa_for_mutation` refuses such a session's writes only on the tables it is attached to (blocks, likes, diary entries, drafts, follows, awards, lists and their items, comments, profiles and their layouts, reports, reviews, the library), and the definers that read `current_mfa_verified()` refuse their own work. An account only marked for re-enrolment (`legacy_mfa_reenrollment`) has no code `/auth/mfa` can take, so it keeps those database checks and the protected pages' gate (`mfaChallengeRequired`), not this one.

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
   `ALTER POLICY` takes ACCESS EXCLUSIVE on its table too, for a catalogue
   change with no scan, and every reader that arrives while it waits for the
   statements already running queues behind it. When requests reach the
   tables a file locks in more than one order, the file takes them together
   in a loop with a 100 ms `lock_timeout`, releasing all of them and trying
   again a moment later when one cannot be had, and fails after 50 attempts
   having changed nothing (0132; 0135 for `user_games` and
   `library_entries`). No reader then queues behind it for longer than one
   attempt, and it never holds one table while waiting long for another, so
   it can be applied at any time; it only fails, to be run again, while a
   long statement holds one of the tables, such as `npm run db:backup`'s
   `pg_dump` or the community stats rebuild.
3. Apply it with `npm run db:apply`; never make untracked production schema changes.
4. Run `npm run db:check`, lint, TypeScript, and the production build before deployment.
