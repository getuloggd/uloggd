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

Four small tables carry organisation rather than content, and each says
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
- `gallery_folders` (0144) is the Galeria's file manager: a folder the owner
  files their shots and clips under, by name (1 to 60 characters, one of each
  per owner), in their own order, at most 100 (22023 `gallery_folder_limit`,
  counted under a lock per owner). An item is in one place, so it is a column,
  `screenshots.folder_id`, not a join table: a picture is a file, where a list
  can sit on several shelves. Its foreign key is `(folder_id, profile_id)`
  against the folder's `(id, profile_id)`, so an item can only be filed in its
  own author's folder whoever writes the row, and deleting a folder sets the
  column back to null: the items return to the root and nothing is lost. A
  folder is read by its owner, and by anybody else only while it holds a live
  item they can see, a check that reads `screenshots` as the reader under that
  table's own policy rather than a copy of it; an empty folder, or one of
  private items only, is nobody else's business. The request role may update
  `folder_id` and nothing new besides. 0144 goes before the build that reads
  it: that build's gallery read selects `folder_id`, and the build before it
  ignores the table and the column. Tests: `tests/db/gallery-folders.test.mts`.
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

A game's page lists the people the viewer follows who have the game in a
library or a review the viewer may read ("Quem você segue", `readGameFriends`
in `src/features/games/server/game-friends.ts`). It runs in the viewer's own
transaction and pins whose follows to `private.current_profile_id()`, so the
library and review policies decide what shows: a library for followers or a
public one, a review the viewer may read, nothing across a block either way.
The library policy does not ask about suspensions while the profile page of a
suspended account shows only its notice, so the reader leaves out the accounts
`hidden_suspended_profiles()` names, as the people search does.
`tests/db/game-friends.test.mts` holds each rule.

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

**Board revisions.** Two editors can have one board open, and a save replaces
it whole, so the last one used to win without a word. Since 0157
`game_lists.board_revision` counts a board's saves, and
`save_tierlist_at(list, tiers, items, expected_revision)` saves only while the
board is still at the revision its editor read: it locks the list's row, so
two saves of a board run one after the other, refuses a stale revision with
40001 `board changed` (the current revision in the HINT) without changing
anything, and answers the new revision. A null revision saves whatever is
there. `save_tierlist(list, tiers, items)`, the name the build before 0157
called, is that save with no revision, and its saves move the revision on
too. The board read (`getTierlist`) reads the revision before the board, so a
save landing between the two reads makes the editor's next save refused
rather than lost. Pyramids save the same way; a bingo card has no whole-board
save (each change is one cell, refused with `cell taken` when it collides).
`tests/db/tierlist-revision.test.mts` holds it.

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
card (22023), and a change of cell by anybody but the list's owner or an
EDITOR (42501).
Adding is open to the owner and collaborators: `add_game_to_list` puts a
card's game in the first free cell, and `add_game_to_bingo(target_list,
game_id, game_slug, target_cell)` in the free cell chosen, or the first free
one when `target_cell` is null (`cell taken` 23505, `invalid cell` and `bingo
card is full` 22023, a game already on the card returned where it is); both
lock the card's row first, so two editors never race for a cell.
`place_bingo_cell(target_list, item_id, target_cell)` is the owner's and an
EDITOR's: it moves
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

**Collaborators and invitations.** A collaborator is a row of
`list_collaborators` (0111): the owner's people, who add games and look after
the ones they added. Since 0155 nobody becomes one without consent: the owner
invites (`invite_list_collaborator(list, username)`, a row of
`list_invitations`) and the person accepts (`accept_list_invitation`), declines
(`decline_list_invitation`, which tells nobody) or lets it lapse after 30 days;
the owner takes one back with `cancel_list_invitation`. A pending invitation is
read by the invitee and the owner only (an expired row reads as gone and is
cleared on the list's next invitation), grants no access and puts nothing on
the invitee's profile, since the shared tab reads `list_collaborators`.
Invitations count towards the 20 people a list holds, an account sends 30 a
day (`claim_rate_limit('list_invitation')`, 53400), somebody already
collaborating is 55006, and the invitee sees what the notification says of a
list they cannot read yet through `received_list_invitations()`.
`list_collaborators.accepted_at` records the acceptance; it is null on the
collaborations made before 0155, which stay valid (the owner's decision). The
notices are `list_invitation` (to the invitee, gone with the invitation) and
`list_invitation_accepted` (to the owner, gone when the collaborator leaves).
A trigger on `blocks` (`forget_list_sharing`) removes, for any block in
either direction, the blocked account from the blocker's lists and the blocker
from theirs, with the invitations between them; 0155 removed the
collaborations that blocks had already left standing. Rolling compatibility
came in two steps, as 0146's did: 0155 kept `add_list_collaborator` adding
directly for the build that ran before it, and 0157 made it an invitation
(`invite_list_collaborator`, answering null, or the collaboration of somebody
already collaborating), so nobody joins a list without accepting.

**Roles.** Since 0159 a collaborator is a CONTRIBUTOR or an EDITOR
(`list_collaborators.role`, and `list_invitations.role` for what accepting
gives; both default to CONTRIBUTOR, which every collaboration made before
reads as). A CONTRIBUTOR has exactly the rights of 0113: add games, and
remove, mark and annotate the ones they added. An EDITOR also sets the order
(`move_list_item`, `place_list_item`), moves a card's cells
(`place_bingo_cell` and the cell guard) and removes, marks and annotates any
game. `private.can_arrange_list(list)` (the owner or an EDITOR) decides
that, in place of `private.owns_list` in those functions, and
`private.can_edit_list_item` grants every game to whoever can arrange the
list. Every collaborator still arranges a tier list's board, whatever their
role. The name, description, visibility, draft, folders, cover, comment scope,
invitations, collaborators, roles and deletion stay the owner's: only the
owner calls `set_list_collaborator_role(list, profile, role)` (42501
otherwise, P0002 for somebody not collaborating, 22023 for an unknown role).
`invite_list_collaborator_as(list, username, role)` invites with a role;
inviting somebody already invited with another role changes the invitation's
role without a second notice or a second claim on the day's allowance, and a
null role (the two-argument `invite_list_collaborator`, which the build
before 0159 calls) keeps the role that stands or makes a CONTRIBUTOR. The role
CHECKs went in NOT VALID; the next migration that touches these tables
validates them.

**Leaving.** A collaborator leaves with
`remove_list_collaborator(list, themselves)`; their picks stay on the list.
Leaving, unlike a removal by the owner, tells the owner
(`list_collaborator_left`, always delivered, as the other access notices
are). Joining again takes that notice back, and so do deleting the list
(`forget_post_social`) and a block between the two.

`tests/db/tierlist-shapes.test.mts`, `bingo-marks.test.mts`,
`list-integrity.test.mts`, `list-collaborators.test.mts`,
`list-invitations.test.mts`, `list-roles.test.mts`,
`tierlist-revision.test.mts` and `duplicate-list.test.mts` cover every rule and refusal above as the owner, a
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

Since 0128 `notifications.actor_id` is nullable, so a system notice can be
from nobody. `notifications_system_actor_check` allows a null actor only for
system kinds (a like or a follow always names who did it), and the not-self
check is `recipient_id IS DISTINCT FROM actor_id`. The inbox and the push
payload left-join the actor and read a missing one as null. The
`moderation_*` notices still store the moderator; the API and push delivery
drop the actor for every system kind.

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

## The passkey flag

`db/drizzle/0002` and 0126 add `uloggd_auth.session.passkey_verified`. It is
set to true only by the Better Auth assurance plugin's after hook on
`/passkey/verify-authentication`, and only on the session that sign-in
created. Nothing else writes it: the field takes no input, the request roles
cannot write the auth schema, and every rotation (password plus code, a TOTP
enrolment, disabling two-factor) creates an unmarked session. A request
carries it as `uloggd.passkey_verified`; an API key never does.

## Xbox links

`public.xbox_accounts` (0148) holds one Xbox account per uloggd account and one uloggd account per Xbox account: the XUID is unique and is the key, never the Gamertag, which its owner can change and somebody else can take afterwards. The owner reads their own row (`xbox_accounts_owner_read`); no other role reads it and no browser role writes it. The link is written only by `connect_xbox`, `record_xbox_sync` and `mark_xbox_reconnect`, `uloggd_backend`'s only, each refusing a target other than `private.current_profile_id()` (42501), with the shapes checked by `private.check_xbox_player` (22023) and an XUID already linked elsewhere raised as 23505. `record_xbox_sync` refuses a different XUID (55006): a sync never moves a link. `private.xbox_credentials` holds the Microsoft refresh token as the application sealed it (AES-256-GCM, bound to the account; the check refuses anything not in that form); no role has a grant on it. `claim_xbox_sync(target)` hands the backend its own account's sealed token at most once a minute, atomically (`claimed_at`): of two replicas syncing at once one gets `claimed`, the other `busy`, because Microsoft rotates refresh tokens and two redemptions of one would leave a spent token stored. `mark_xbox_reconnect(target, failed_token)` drops only the grant that was refused, so a stale refusal cannot delete a newer grant, and marks the link `reconnect` once none is left. `disconnect_xbox()` (the owner, or the backend for them) deletes the link and, by cascade, the token. Deleting the profile deletes both. The flow and the keys are in [Xbox Live](../operations/xbox-live.md).

## Retired: Arcade

The Arcade, browser games hosted by their developers and framed by uloggd,
was retired by the owner on 2026-12-01 and its code removed. 0145 dropped
what its migrations had created, for good: the 27 `arcade_*` tables in
`public` and `private` with their rows, indexes, sequence, policies and
grants, its 227 functions (0127 to 0132), its triggers, the two on shared
tables included (`developer_apps_arcade_guard`, which refused
`remove_from_arcade_first`, and `profile_moderation_state_arcade`), and
the reports index that kept one open `ARCADE_APP` report per reporter. The
passkey flag above came with it and is not Arcade's: it stays in use.

The rows it had left in shared tables went with it: its notices (the
`arcade_*` kinds, and their push outbox rows), its reports (`ARCADE_APP`),
its rate-limit marks (`arcade_*` actions in `private.rate_events`) and its
audit lines, meaning every `ARCADE_*` action, every line written about a
game and every decision on one of its reports. The audit log is staff
history, but these lines describe games and reports that no longer exist,
and `action` is text under a CHECK, not an enum, so nothing had to stay for
them. The store's images were deleted row by row before their table went,
so each key was queued for cleanup like any deleted image, and the worker
removes the files nothing else points at. The CHECKs on `notifications`
and `moderation_actions` no longer accept Arcade's kinds and actions (NOT
VALID, as before), and the shared functions that knew Arcade were replaced
without it: `media_is_referenced`, `export_account_data`,
`notification_preference_enabled`, `moderation_reason_weight`, the case
readers and `moderation_account_content`.

`SCAM`, 0125's report reason, is out of `public."ReportReason"` too. Only
Arcade's reports used it, and PostgreSQL cannot drop an enum value, so 0145
made the type again with the other eleven values in their order and moved
`reports.reason`, its only column, to it. `moderation_reports`, which names
the type in its body, was altered without a change so that every session
compiles it again. A later migration that changes the reasons reads them
from 0145's `CREATE TYPE`, as `report-reasons.test.mts` does.

0145 runs only once every replica serves a build without Arcade's code: a
build from before 17b5e2e7 calls the dropped functions, and its replica
health lists 0129 to 0132's, so it reports itself down after a restart, and
no rollback goes back past 0145. The order of that release is in
[local CI and deploy](../operations/local-ci-and-deploy.md), "Dropping the
Arcade". Tests: `tests/db/arcade-dropped.test.mts`.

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
