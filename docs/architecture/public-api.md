# Public API v1: design

This was written before any of it existed, to agree on the shape first, because
the decisions that are expensive to undo are all in the first two sections. It
is kept because the reasoning is still the reasoning; what is built now is
listed at the end, and the reference a person reads lives at `/developers`.

## The constraint everything else follows from

This project keeps authorisation in the database. Row-level security policies,
column privileges and `security definer` functions decide what a request may
read and write, and every one of them answers `private.current_profile_id()`
(it was Supabase's `auth.uid()` until October 2026). The README says it
plainly: a page that forgets a check is a rendering bug, not a data leak.

An API key has to preserve that. There are two ways to give a key request an
identity, and only one of them keeps the property.

**A key resolves to its owner, and the request runs as that user.** The
request opens a transaction as `uloggd_authenticated` with the owner's id as
the transaction's identity, exactly as the website's requests do. Every
definer function, every policy and every column grant keeps working
untouched. A key can never do something its owner could not.

**A key talks to the service role and the API checks permissions itself.** This
is the one to refuse. It moves authorisation out of the database and into
request handlers, which is the arrangement this codebase deliberately moved
away from after two leaks that had exactly that shape.

So: scopes narrow what a key may do; the database still decides what its owner
may do. A `library.write` scope on an account that cannot write to a private
list still cannot write to it. A scope is a ceiling, never a grant.

## What exists today

23 route handlers under `app/api`, and they are not an API. They are the
website's own endpoints: session-cookie authenticated, shaped around one screen
each, free to change whenever that screen changes.

| Route                               | Methods             | Session       |
| ----------------------------------- | ------------------- | ------------- |
| `/account`                          | DELETE              | yes           |
| `/activity`                         | GET                 | yes           |
| `/age/confirm`                      | POST                | no            |
| `/e2e/session`                      | POST                | harness only  |
| `/history/record`                   | POST                | no            |
| `/igdb/engines`, `/igdb/publishers` | GET                 | no            |
| `/igdb/games`, `/igdb/search`       | GET                 | yes           |
| `/imports/backloggd/*`              | GET, POST           | mixed         |
| `/journal/images`                   | GET, POST, DELETE   | yes           |
| `/lists`, `/lists/options`          | GET                 | yes           |
| `/profile/image`                    | POST, DELETE, PATCH | yes           |
| `/push/dispatch`                    | POST                | shared secret |
| `/screenshots`                      | POST, DELETE        | yes           |
| `/steam/*`, `/twitch/*`             | GET                 | yes           |
| `/telemetry`                        | POST                | no            |

None of them should become v1. Publishing them freezes the website's internals
as a contract. v1 lives at `/api/v1/*` as a separate surface, and these keep
changing freely.

## Resources and scopes

Scopes are named `<resource>.<read|write>`. A token carries a set, and the
middleware refuses anything outside it before the request reaches the database.

The scopes a key may hold, as the database's `api_keys_scopes_known` and
`developer_apps_scopes_known` constraints list them and
`src/features/developers/app-scopes.ts` shows them:

| Scope               | Covers                                                                                          |
| ------------------- | ----------------------------------------------------------------------------------------------- |
| `profile.read`      | profiles, counts, minerals, missions, the owner's notifications                                 |
| `profile.write`     | display name, bio, links, pronouns, settings, notifications read, missions (join, leave, claim) |
| `library.read`      | `user_games`, play status, ratings                                                              |
| `library.write`     | add, update and remove entries                                                                  |
| `reviews.read`      | the owner's reviews, public reviews of others                                                   |
| `reviews.write`     | create, edit and delete own reviews                                                             |
| `journal.read`      | diary entries and journeys                                                                      |
| `journal.write`     | log, edit and delete sessions                                                                   |
| `lists.read`        | lists, tier lists and bingo cards, and their items                                              |
| `lists.write`       | create lists, add and place items, one's own bingo marks                                        |
| `screenshots.read`  | own and public shots and clips (the Galeria)                                                    |
| `screenshots.write` | upload and delete                                                                               |
| `social.read`       | followers, following, blocks                                                                    |
| `social.write`      | follow and unfollow, block, report                                                              |
| `comments.read`     | the threads on posts and walls, and one comment with its thread                                 |
| `comments.write`    | reply, rewrite and remove replies                                                               |
| `likes.write`       | like and unlike posts and comments                                                              |
| `catalog.read`      | IGDB-backed game lookups                                                                        |

The comment scopes were left out at first: comments are the surface abuse
arrives through, and a posting API is an abuse API. They were added in
September 2026 (`20260906000100_comment_and_like_scopes.sql`), when the
website's own comment boxes moved onto v1, and a key replies under the same
rules as the site: the author's comment settings, blocks, and the
database's own per-account allowances (`create_profile_comment` counts
replies per minute and per day). Liking is a scope of its own because it
leaves no words under the owner's name.

Deliberately absent, and worth saying out loud rather than discovering later:

- No moderation scope. Moderator powers are not delegable to a key.
- No account deletion. That goes through the second factor and a typed
  confirmation, and a key is neither.
- No scope reaches another user's private data. `social.read` returns who the
  owner follows, not those people's libraries.

`catalog.read` is the only scope that touches nobody's data, and it is the one
most people will actually want. It should be usable on a key that holds nothing
else.

The one place the catalogue reaches an account is `GET /api/v1/games`'s
filters on the caller's own games (`played`, `library`, `unplayed`, `wishlist`,
`hideIgnored`). They read the caller's shelves, so the route asks for
`library.read` on top of `catalog.read` when one of them is on, answers a
request with no identity `401 unauthorized` rather than an empty "played"
that would look like a result, and reads the shelves as the caller through
`readViewerGameSets`, in the request's own transaction. That answer is
`Cache-Control: private, no-store` (`apiRoute`'s `personal` option), and the
shared catalogue cache never sees it. Every other search stays public and
cacheable as before.

## The key itself

```sql
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  name varchar(60) not null,
  prefix char(8) not null,          -- shown in the interface, not a secret
  token_hash text not null unique,  -- sha256 of the full token
  scopes text[] not null default '{}',
  last_used_at timestamptz(6),
  expires_at timestamptz(6),
  revoked_at timestamptz(6),
  created_at timestamptz(6) not null default now()
);
```

- The token is shown once, at creation, and stored only as a hash. A listing
  shows the prefix and never more.
- `prefix` is what a person recognises their own key by, and what a leaked-key
  scanner can match on without holding the secret.
- `expires_at` is nullable, but the interface should default to an expiry
  rather than to forever.
- Row-level security: a row is readable and writable by
  `profile_id = private.current_profile_id()` and nobody else. `token_hash` is
  revoked from `uloggd_authenticated` entirely, and lookup happens inside a
  definer function, so no request role can enumerate hashes.

Format: `ulg_live_` followed by 32 url-safe characters. The prefix makes the
string recognisable in a log or a paste, which is what makes leak scanning
possible at all.

## The request path

```
Authorization: Bearer ulg_live_...
        |
        |- hash it, look up by hash in a definer function
        |- reject: unknown, revoked, expired
        |- reject: scope not on the key        -> 403 insufficient_scope
        |- rate limit, keyed on the key rather than the account
        |- open a transaction as uloggd_authenticated
        `- set the transaction's identity to profile_id and run the query
```

Rate limiting already exists. `private.claim_rate_limit(action, allowance,
window)` is what the comment and follow triggers use, and it keys on
`private.current_profile_id()`. It needs a variant keyed on a key id, or one noisy integration
spends its owner's website allowance and locks them out of their own account.

Suggested ceilings, per key: 600 reads an hour, 60 writes an hour, and
`catalog.read` separately at 1000 an hour since it costs IGDB rather than the
database. Every response carries `X-RateLimit-Limit`, `X-RateLimit-Remaining`
and `X-RateLimit-Reset`.

## Errors

One shape, always, including on 500:

```json
{
  "error": {
    "code": "insufficient_scope",
    "message": "This key cannot write to the library.",
    "scope": "library.write"
  }
}
```

`code` is stable and machine-readable. `message` is for a human reading a log
and is not a contract. The codes answered: `unauthorized` (401), `forbidden`
(403), `invalid_key` (401), `insufficient_scope` (403), `rate_limited` (429),
`not_found` (404), `invalid_request` (400), `conflict` (409) and
`internal` (500).

`key_revoked` and `key_expired` are in the type but never answered: a
refused key answers `invalid_key` whether it is unknown, revoked or expired,
so an answer never confirms that a key once existed.

Beside `code` and `message`, an error may carry optional members, each only
where it applies:

- `reason`: a finer word to act on, on some account ones, such as
  `reauthentication_required` and `mfa_required`, and a pyramid's or a bingo
  card's (`pyramid_rows`, `pyramid_row_full`, `card_full`, `cell_taken`,
  `invalid_cell`, `not_a_card`, `not_on_card`, read from the database's
  words by `src/features/lists/server/api/list-refusals.ts`). A client that
  does not know one acts on the `code`.
- `field`: the input refused, with `invalid_request`.
- `detail`: a finer cause, such as `too_large` on a `media_invalid`.
- `retry_after`: seconds to wait, with `rate_limited`, which the existing
  limiter already computes and puts in its exception hint.
- `scope`: the scope that was missing, with `insufficient_scope`.
- `second_factor`: with `reauthentication_required`, on the routes that take
  a code instead of a new sign-in, whether a two-factor code would do.

The developer docs list the same (`content/docs/(start)/errors*.mdx`, and
the codes from `ERROR_CODES` in `src/features/docs/api-reference.ts`).

## Versioning

The version is in the path: `/api/v1/...`. Additive changes ship into v1;
anything that removes a field or changes its meaning waits for v2, and the two
run side by side while v1 is deprecated. A `Deprecation` header and a sunset
date, announced before either means anything.

`/api/v1/me` returns the key's identity and its scopes, so an integration can
tell what it is holding without guessing.

A field whose feature leaves the site but whose value the database still
computes truthfully is deprecated rather than removed: it keeps answering,
with the same meaning, until v2, and the reference and the developers'
versioning page (`content/docs/(start)/versioning*.mdx`) say so. There is no
per-field `Deprecation` header; that header is for v1 as a whole.

### Rich text fields

A field people write with formatting is Markdown in its dialect
(`docs/architecture/rich-text.md`, section 3), and the reference says which
constructs it draws and that the rest is literal text. Its limit is the
database's, counted as the database counts it (code points, after trimming
where the database trims), and the route refuses past it with its own words
before anything is written. Where a client has to show such a field without
drawing Markdown (an `alt`, a label, a card that is a link as a whole), the
read answers its words beside it as `<field>_text` (`contentText` in the
camelCase activity feed), worked out on the server, or `null` when none are
left. On a `PATCH`, an empty text empties such a field where it may be
empty, and `null` or leaving it out keeps it.

### Levels, deprecated on 2026-10-21

The owner removed levels from uloggd to invest in the minerals instead: nothing
called a level, XP or "Nível" is shown on the site any more. Activity still
scores points behind the scenes and each threshold still grants one mineral
draw at the same rate, paid by the database when the activity is written
(the `settle_minerals` statement triggers calling
`private.grant_level_minerals`). So the machinery stays as it is, with no
migration: `public.profile_level`, `profile_levels`, the thresholds,
`mineral_grants.level` (the idempotency key, `UNIQUE (profile_id, level)`)
and `claim_level_minerals`.

v1 keeps every level field, deprecated, and drops them in v2 (paths under
`/api/v1`):

- `standing` on `GET /awards/{id}`, `GET /journal/journeys/{id}` and
  `GET /profiles/{username}/minerals`, and `context.standing` on
  `GET /reviews/{id}`, `GET /journal/entries/{id}`, `GET /lists/{id}` and
  `GET /screenshots/{id}`;
- `levels` on `GET /search/people` and `GET /discovery/people`;
- `level` on each grant of `GET /minerals` and
  `GET /profiles/{username}/minerals` and on the rows `POST /minerals`
  answers, where it is still the key of each draw;
- the route `GET /profiles/levels`.

The rule was set aside twice for the Profile Studio layout
(`versioning*.mdx`), for fields that had been live for less than a day or
that described documents no page could draw any more. Neither holds here:
these are reads an integration may already show, the database still computes
them correctly, and keeping them costs nothing new. Removing them would break
a reader silently for no gain. The website stops showing them; it may still
read `standing` where its arithmetic needs it (the wallet's progress towards
the next draw), but nothing reaches the screen as a level. `profile.read` no
longer lists the level among what it covers, though it still returns it.

### New values in an existing set

A new value of a documented set (a list's `kind`, a comment target's
`variant`, an error's `reason`) is additive, like a new field: the
developers' versioning page says so and tells clients to treat a value they
do not know as something they cannot draw. A value never changes meaning, and
one that exists is not removed in v1. The first was `kind` `BINGO`
(2026-10-30, below).

## Lists, pyramids and bingo cards

Migration 0142 (`docs/architecture/database.md`, "Lists, tier lists,
pyramids and bingo cards") added two shapes; the contract follows from it.

- **A pyramid is a tier list.** `kind` stays `TIERLIST` and every list answer
  gains `tier_shape`, `ROWS` or `PYRAMID` (`tierShape` in the camelCase
  previews and board). So the search's and profile's tier list filters, the
  share card, moderation and an older client all read a pyramid as the tier
  list it is. `POST /lists` takes `tier_shape`, only with `kind` `TIERLIST`,
  and passes `PYRAMID` to `create_game_list` as its kind, which is how the
  function knows it (its signature stayed, so the build before kept
  working). `GET /lists/{id}/tiers` answers `tierShape` and each row's
  `capacity` (k for the k-th row by position then id, as `save_tierlist`
  counts; null on rows). The capacity is derived, never sent: the database
  enforces it on every save, and the route only gives its refusal a `reason`.
- **A bingo card is a new kind.** `BINGO` items are ordinary list items with
  a `cell` (0 to 24, never the FREE 12), so the item routes carry it: `POST
/lists/{id}/items` takes an optional `cell` (`add_game_to_bingo`, otherwise
  `add_game_to_list`, which fills the first free cell) and `PATCH
/lists/{id}/items/{item_id}` a `cell` (`place_bingo_cell`, the owner's,
  swapping with the game there). No one-screen endpoint was added for
  placing games.
- **Marks are the reader's.** `GET /lists/{id}` answers `viewer_marks`, the
  reader's own marked item ids, read only when there is an identity and the
  list is a card: a visitor's role has no grant on `list_bingo_marks` at all,
  so the read would fail rather than come back empty. `PUT
/lists/{id}/marks` (`lists.write`, write bucket) replaces them whole
  through `set_bingo_marks`, which runs as the caller, so its read policies
  are the check. Visitors mark in the browser only; nothing is sent.
- **Every kind is itself.** The previews, the add-to-list picker and the
  comment target's `variant` used to call anything but a tier list a
  collection. Now a card is `BINGO` (`variant` `bingo`), its preview carries
  `bingoCells` (the 25 cells' covers, null where empty and always at 12),
  and a pyramid's preview keeps its five rows, empty ones included. The
  picker offers cards (the first free cell; `card_full` when full).
- **Search.** `kind` on `GET /search/lists` takes several kinds joined by
  commas, so the site's Lists tab is collections and cards in one read
  (`COLLECTION,BINGO`) while a single kind keeps its meaning; the `lists`
  count follows that tab, and `tierlists` counts pyramids. The profile's
  `mode` gained `BINGO`.
- **What stays camelCase.** `GET /lists/{id}/tiers` was camelCase before
  v1's convention settled; its new fields follow the answer they are in
  (`tierShape`, `capacity`, `fromCatalog`), since one answer in two cases is
  worse than one answer unlike its neighbours. `fromCatalog` is only in an
  editor's read (`pool=1`): it says a game is in no editor's library, which
  is the editors' business.

### Duplicating a list

Migration 0143 (`duplicate_game_list`, `game_lists.duplicated_from`) lets a
signed-in person copy any list they can read, somebody else's included, as a
template.

- **One write, as the caller.** `POST /lists/{id}/duplicate` (`lists.write`,
  write bucket, 201) finds the list by either id as the caller and calls
  `duplicate_game_list`, which is `SECURITY INVOKER`: the read policies decide
  what may be copied and the write rules (the hourly list limit, a suspended
  account, the second factor) what may be made, so the route checks nothing
  itself. Somebody else's draft, an unreadable list and a missing one are
  the same 404. It answers the new list in `POST /lists`'s shape, so a
  client that makes lists already reads the copy; it is a private draft,
  published with the usual `PATCH`. A key needs `lists.read` besides
  `lists.write`: the answer carries the original's description and kind,
  and a 201 against a 404 says whether a list exists, so a key that may not
  read a list may not copy it.
- **The name is cut, not refused.** A client names the copy after the
  original plus a word ("(copy)"), which can run past 100 characters through
  no fault of its own, so the route cuts it to 100 code points as the
  database does; an empty name is the original's.
- **The credit is read as the reader.** `GET /lists/{id}` answers
  `duplicated_from` (`public_id`, `name`, `owner`) by reading the original
  under the reader's own policies, in the same statement as the list: a
  deleted original (the foreign key nulls it), one the reader can no longer
  see, and one owned by the copy's owner all answer null. It is optional in
  `ListResponse`, since a replica on the build before answers without it.

### Invitations to a list

Since 0155 (`docs/architecture/database.md`, "Collaborators and
invitations") somebody collaborates on a list only after accepting an
invitation. `POST /lists/{id}/collaborators` used to add the person at once;
it now sends an invitation, with the same body and the same answer (the
people who collaborate, which the invitee joins on accepting). That redefines
what the route does, which this page reserves for v2, and the owner approved
it as a security fix (2026-12-06): an account could otherwise put anybody's
profile on a list they never agreed to. The versioning page says so. The
invitations have routes of their own, all on the existing scopes and buckets:

- `GET /lists/{id}/invitations` (`lists.read`): the owner's pending ones,
  empty to anybody else; `POST` with `username` invites (201) and `DELETE`
  with `profile_id` takes one back (`lists.write`), each answering the pending
  list. 409 for somebody already collaborating, 400 past the 20 people
  (invitations included), 429 with `retry_after` past 30 a day, 404 for an
  unknown or blocked account.
- `GET /lists/invitations` (`lists.read`): the ones waiting on the caller,
  with the list's name and kind and who invited them, even for a private list.
- `POST /lists/invitations/{list_id}` accepts and `DELETE` declines
  (`lists.write`), by the list's uuid or public id; 404 when there is nothing
  to answer.

`GET /lists/{id}` gains `invitation`, the reader's own pending one (null
without), and `GET /notifications` gains `invitation` on the new
`list_invitation` kind (`list_id`, `pending`); both are additive.

### Roles on a shared list

Since 0159 (`docs/architecture/database.md`, "Roles") a collaborator is a
CONTRIBUTOR or an EDITOR, on the existing scopes and buckets:

- `POST /lists/{id}/invitations` and `POST /lists/{id}/collaborators` take an
  optional `role` (CONTRIBUTOR, the default, or EDITOR); inviting somebody
  already invited with another role changes it. 400 for any other value.
- `PATCH /lists/{id}/collaborators?profile_id=` with `{ "role" }`
  (`lists.write`) changes a collaborator's role, the owner only, and answers
  the collaborators. 404 for somebody not collaborating, 403 for anybody but
  the owner.
- Additive fields: `role` on each person of `GET /lists/{id}/collaborators`,
  of `collaborators` in `GET /lists/{id}`, of `GET /lists/{id}/invitations`
  and of `GET /lists/invitations`, and on `invitation` in `GET /lists/{id}`;
  `can_arrange` in `GET /lists/{id}` (whether the reader sets the order:
  the owner or an EDITOR), and `mine` on an item is true for every game an
  EDITOR reads.
- `GET /notifications` gains the `list_collaborator_left` kind (to the
  owner, when a collaborator leaves through
  `DELETE /lists/{id}/collaborators` with their own `profile_id`), pointing at
  the list.

### Two editors on one board

Since 0157 `GET /lists/{id}/tiers` answers `revision`, how many times the
board has been saved, and `PUT /lists/{id}/tiers` takes it back as an
optional `revision` and answers the new one. When somebody else saved the
board after that revision, the save changes nothing and answers 409 conflict,
reason `board_changed`, with the current `revision`; the site's editor then
says "Outra pessoa mudou este quadro" and reads the board again. A save
without `revision` overwrites, as before, so existing clients keep working.
Both changes are additive. Bingo cards need none of this: every change is one
cell, and a collision is already 409 `cell_taken`.

## Comments

Replies under a post and replies on a profile's wall are two tables
(`content_comments`, `profile_comments`) with two sets of definer functions,
and one resource here: `on` says which, and a reply's uuid finds its table on
`PATCH` and `DELETE`. The shapes every surface shares (`CommentRow`,
`CommentTarget`, `CommentConversation`) are in
`src/features/comments/comment-types.ts`; the readers the routes use are in
`src/features/comments/server/api/comment-thread.ts`.

**One comment, `GET /api/v1/comments/{id}` (October 2026).** The comment's
own page reads it, and the notifications' `comment_path` points at that page.
It answers the comment (`data`, with `on`), the chain above it
(`ancestors`, root first), every reply below it (`replies`, oldest first,
flat with `parent_id`) and the item (`target`). `{id}` is the uuid or the
public id. Everything is read as the caller, so a comment or item the reader
may not see is `404`, never `403`: a post's thread comes whole from
`get_content_comments`, the list's own reader, and is cut by the plain
`sliceConversation` (`src/features/comments/comment-conversation.ts`); a
wall's is walked up from the comment and down again through the table's read
policy. The chain stops at the first comment the reader cannot see, and a
reply under a hidden one cannot be tied to the comment and is left out.
Reading a post's whole thread is fine at today's sizes, and the item's page
already reads it; if threads grow, read only the comment's subtree.

`target` carries what `POST /api/v1/comments` takes (`on` and `id`) and the
three inputs a page decides its reply box from (`comments_scope`,
`author.comment_scope`, `viewer_follows_author`). No `can_reply` is worked
out in the handler: the database decides on the `POST`, and a second copy
of the rule in a route is one that can disagree with it.

Public ids are unique within each table, not across the two. The lookup
prefers a post's comment; two random ten-character ids from a 57-letter
alphabet meeting is not a case worth a cross-table constraint.

`like_count` is answered as a number by the wall's rows and by the single
read, and as text by the list's rows for a post (`get_content_comments`
returns a `bigint`, which the driver reads as text). The list keeps it:
turning it into a number changes an existing field's type, which waits for
the owner's decision or v2.

**Notifications.** The six kinds about a comment gained `comment_path`
(`comment/<public id>`), null on the others and whenever `path` is. `path`
keeps its item page and `#comment-` anchor, which clients and tests already
read. They also gained `comment_gif` (October 2026), true when the comment
has a GIF, with words or without, read from the comment as it is now, so a
null `target_title` on a GIF alone can be shown as a GIF. It is false on
every other kind, and when the comment was removed or the reader can no
longer see it.

**GIFs (October 2026).** A comment may carry one GIF from KLIPY as `gif`, an
object in exactly the stored shape (`isCommentGif` in
`src/features/comments/comment-gif.ts`, repeated by the database's
`private.comment_gif_valid`, migration 0140), its addresses always on
KLIPY's media hosts. KLIPY's terms decide the rest: the reader's browser
searches KLIPY with the public `NEXT_PUBLIC_KLIPY_APP_KEY` and loads the
media straight from KLIPY, and the server never proxies, re-hosts or caches
either. So there is no GIF search in v1: it would turn our key into a public
proxy for KLIPY, and its order is KLIPY's to set. A key with
`comments.write` may attach a GIF; "only in comments" holds because no other
resource takes the field.

- `POST` takes an optional `gif`; `PATCH` keeps the GIF when `gif` is left
  out, removes it on `null` and replaces it on a value. That is the opposite
  of `contains_spoilers`, where `null` keeps the mark, and the reference says
  so on the field: a GIF can be taken away, a mark is only ever true or false.
- The routes also refuse control characters and half surrogate pairs in the
  title and the addresses (`commentGifInput`), which the shape lets through:
  jsonb refuses a NUL or a lone surrogate itself, with a code the routes do
  not translate, so the caller's mistake would come back as a 500. The
  database check stays the shape alone; the other control characters it
  would store are harmless where the host is fixed.
- A comment may be a GIF alone, stored with `body = ''`. Before, an empty
  body meant a removed comment. The owner accepted this meaning change on
  2026-10-25: `deleted_at` has always been set on a removed comment, and is
  now the only thing that says so; a client that read the empty body instead
  shows a GIF-only comment as removed until it reads `gif`. The reference
  and the comments page say it in those words.
- A removed comment never has a GIF: the database clears it on every
  deletion, and the readers blank it as they blank the body. The wall in
  `/profiles/{username}/social` carries `gif` through
  `get_profile_comment_threads`, which returns the table's rows.

## What this does not change

The 23 existing routes stay where they are. They are the website's own
plumbing (image pipelines, imports, telemetry, third-party bridges), and none
of them is a resource anybody outside would ask for. The only change they need
is negative: the middleware must not accept a bearer key on them, so nobody
starts depending on `/api/screenshots` as though it were public.

## What the website does through v1

The website is v1's first caller. Every button that used to reach the database
from the browser now calls the same routes an integration calls, which is the
only way the surface gets exercised often enough to be trusted, and the only
way a rule can stop living in two places at once.

Two identities reach the same handlers:

- A key, in `Authorization`, bounded by its scopes and its allowance.
- A session cookie, which is the account itself: no scopes to hold, no key
  allowance to spend, and refused unless the request came from this origin,
  because a cookie travels on its own and a header does not.

Both resolve to a profile id, and every handler past that point reads nothing
else. A key the site issued to itself was the alternative, and it would have
been a key nobody could revoke.

Where this does **not** apply is server rendering. A server component and a
route handler run in the same process, so a page that fetched its own HTTP
endpoint would pay a round trip to reach code it could call directly, and would
lose streaming while it waited. Discord's client is a browser; its server is
not calling itself over the network either. Pages read through the same
server-side API layer and PostgreSQL transactions; the browser goes through v1.

The browser keeps a copy of an answer only where nothing in it is the
reader's to change. A public read asked for by nobody is kept for half a
minute (`private`, `Vary: Cookie, Authorization`). A signed-in reader's answer
is not kept, because it carries that reader's like marks and
`POST /api/v1/likes` flips the like: a copy from before the last press would
draw the heart as it was, and the next press would undo the one just made.
`apiRoute`'s `browserCache` is the exception, for the few reads that hold
nothing of the reader's (the search tabs' counts, for a minute). The most
liked lists and the public gallery used it until their cards could be liked;
`tests/unit/server/api/browser-cache-routes.test.mts` names the routes allowed
it.

### The one write from nobody: contact

`POST /api/v1/contact` (October 2026) is the only write in v1 a visitor with
no account can make: the contact page's message to the team. Because nobody
may write there, it is the website's form and nothing else. A key is refused
(`403 forbidden`; an integration has no reason to write to the team in its
owner's name, and there is no scope for it),
and so is a request a browser says came from another site, which would
otherwise let any page make its visitors send messages from their own
addresses (`sameOrigin`, the check the cookie path already makes).

The limits stay in the database, like every other one:
`public.submit_contact_message` (0137) counts per account, or, signed out,
per the `client_key` the route hands it, an HMAC (keyed with
`BETTER_AUTH_SECRET`) of `cf-connecting-ip`, else the first
`x-forwarded-for`, with an IPv6 address taken by its /64. The database never
sees the address. Those headers are forgeable by whoever reaches a replica
around Cloudflare, so the database also keeps a ceiling shared by every
signed-out sender (`database.md`, Contact messages); when that ceiling is
what refuses, the 429 carries `reason: "busy"`, so the form says the team
is receiving many messages rather than blaming the sender, and always offers
the address to write to. A body declared over 64 KiB is refused before it
is read (`reason: "too_large"`); a chunked body without a length is still
read up to the proxy's limit, a known gap for the one write that needs no
account. The email to the team
(the contact address, with the visitor as the reply-to) goes after the
commit and never fails the request; an end-to-end server makes no mailer.

## Order it was built in

1. **Done.** The table, its policies, the definer lookup, and key management in
   settings.
2. **Done.** `catalog.read` and `/api/v1/games`, which also fixed the response
   shape the rest follows: `{ data, page }` for a collection, `{ data }` for
   one resource.
3. **Done.** The read scopes, one resource at a time.
4. **Done.** The write scopes. Each one calls the same definer function the
   website calls, so the API is not a second, laxer way in.
5. **Done.** The documentation, at `/developers`, rendered from one typed
   reference so it cannot drift from the routes without a test failing.

### What deviated from this plan

Requests do not mint a token. They open a transaction, become
`uloggd_authenticated` and set the transaction-local `uloggd.profile_id` (and
`uloggd.mfa_verified`) to the owner's state, which reaches the same place,
since `private.current_profile_id()` is the owner and every policy applies,
without a signing secret. Until October 2026 this used Supabase's
`authenticated` role and `request.jwt.claims`; the switch kept every policy.

The write scopes did not wait for the reads to be trusted. That was a
deliberate call to build the surface in one pass, and it is the one step here
taken on less evidence than the plan asked for.

### Still not built

Nothing the website does. Every button in the browser goes through a route
now, and no browser code talks to the database: the Supabase SDK is gone from
the dependency tree, which `npm run check:independence` enforces.

Two things stayed out of v1 on purpose, and both are internal routes under
`/api` instead:

- **Moderation.** Deciding a report, warning or banning an account, taking
  down somebody else's review, session, list, comment or screenshot. Nobody
  was ever handed a key to do that, and publishing it would turn the shape of
  the moderation queue into a contract we owe an integration.

It carries no permission check of its own: the definer functions behind it
already refuse anyone who is not staff, and a second check written in a route
is one that can disagree with the first.

(Organization members used to sit here for the same reason. The account type
was removed in September 2026, and the route with it.)

The people an `@` offers in a text field (`GET /api/people/suggest?q=`,
`docs/architecture/rich-text.md` section 5) are internal too: their order
(the exact username, then whom the viewer follows, then username before
display name) follows the editor that asks, and an integration looking for
people already has `GET /api/v1/search/people`. The route is `apiRoute` with
`sessionOnly`, so a key is refused, and its answer is `private, no-store`
because it is ranked by the viewer's follows. It restates no rule: suspended
accounts come out through `hidden_suspended_profiles()` and blocks, both ways,
through `viewer_blocked_with`, read as the viewer.

Signing in stays on Better Auth's own endpoints under `/api/auth`, and should.
Passwords, one-time codes, passkeys and the OAuth round trips belong to the
authentication service, not to an integration contract, so none of them is
part of v1.
