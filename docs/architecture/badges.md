# Badges

A badge is a mark a profile earns from what its owner does on uloggd: likes
their reviews receive, followers, games played, sessions logged, lists,
shots and clips, comments, minerals sent, a profile published in Profile
Studio, time as a member. Nobody asks for one and nobody grants one; the
database awards it when the rows it counts cross a threshold, and keeps it.
They show on the profile (the `badges` block, `profile-studio.md`) and on
`/u/<username>/badges`.

## Where things live

| Part                                   | Where                                                                                                               |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| What each badge counts and how many    | `public.badges` (`0147_badges.sql`, Missões' families in 0158, ladders 0162, the rest of the site and secrets 0166) |
| Who earned what, and when              | `public.profile_badges`                                                                                             |
| Names, rules in words, frames, colours | `src/features/badges/badge-catalogue.ts`                                                                            |
| The art                                | `src/features/badges/components/badge-art.tsx`, SVG drawn in code                                                   |
| The read                               | `GET /api/v1/profiles/{username}/badges` (`server/badge-read.ts`)                                                   |
| The page, the grid, the dialog         | `src/features/badges/components`, `app/[lang]/(platform)/u/[username]/badges`                                       |

The database knows a slug, a family of rule and a threshold, nothing a
person reads; the build knows the words and the picture. A unit test
(`badge-catalogue.test.mts`) reads the migrations' catalogue rows and holds
the two lists to the same slugs, families and thresholds. A slug the build
does not know (written by a newer release) is left out wherever badges are
drawn.

## The catalogue

| Slug                                                                | Family                        | Counts                                                                | earned_at                                         |
| ------------------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------- | ------------------------------------------------- |
| `likes-received-1`, `-10`, `-100`, `-500`                           | `likes_received`              | likes other people gave the profile's reviews                         | the nth like's time                               |
| `review-liked-10`, `-25`, `-50`                                     | `review_likes`                | likes on one review                                                   | the nth like on the first review to get there     |
| `likes-given-10`, `-50`, `-250`                                     | `likes_given`                 | likes the profile gave other people's reviews and lists               | the nth like's time                               |
| `followers-3`, `-10`, `-25`, `-100`, `-250`, `-500`, `-1000`        | `followers`                   | followers now                                                         | the nth follow still standing                     |
| `mutuals-3`, `-10`, `-50`                                           | `mutuals`                     | follows that are followed back                                        | the later half of the nth mutual pair             |
| `collabs-1`, `-3`, `-10`                                            | `collabs`                     | different people whose lists the profile collaborates on              | the first collaboration with the nth person       |
| `played-1`, `-10`, `-25`, `-50`, `-100`, `-250`, `-500`, `-1000`    | `played`                      | games with the COMPLETED status, the profile's "Jogados"              | when seen (see below)                             |
| `rated-10`, `-100`, `-500`                                          | `ratings`                     | games rated in the library (`user_games.quick_rating`)                | when seen                                         |
| `journeys-1`, `-5`, `-25`, `-100`                                   | `journeys`                    | journeys (playthroughs) with the COMPLETED status                     | when seen                                         |
| `streak-3`, `-7`, `-30`, `-100`                                     | `streak`                      | consecutive days (`played_on`) with a finished session                | when the nth day of the run got its first session |
| `hours-10`, `-100`, `-500`, `-1000`, `-2500`                        | `hours`                       | minutes in finished sessions (threshold 600 to 150000)                | the session that crossed it                       |
| `active-months-6`, `-12`, `-24`                                     | `active_months`               | São Paulo months with a finished session or a review, by `created_at` | the first row of the nth month                    |
| `reviews-1`, `-5`, `-25`, `-100`, `-250`                            | `reviews`                     | reviews                                                               | the nth review's time                             |
| `lists-1`, `-5`, `-25`; `tierlists-1`, `-3`, `-10`; `bingo-1`, `-5` | `lists`, `tierlists`, `bingo` | lists of each kind that are not drafts                                | the nth one's `created_at`                        |
| `awards-1`, `-3`, `-5`                                              | `awards`                      | different years of the published awards editions                      | when seen                                         |
| `shots-1`, `-25`, `-100`, `-500`; `clips-1`, `-5`, `-25`, `-100`    | `shots`, `clips`              | gallery items of each kind not removed                                | the nth one's time                                |
| `comments-1`, `-10`, `-50`, `-250`, `-1000`                         | `comments`                    | comments under posts and on walls, not deleted or removed             | the nth one's time                                |
| `minerals-5`, `-25`, `-100`                                         | `minerals`                    | mineral transfers sent to somebody else                               | the nth transfer's time                           |
| `studio-1`                                                          | `studio`                      | a published Profile Studio layout                                     | when seen                                         |
| `member-1`, `-2`, `-3`                                              | `tenure`                      | years since `profiles.created_at`                                     | the anniversary itself                            |
| `early-member`                                                      | `early`                       | joined before 2027-01-01 00:00 in Brazil (-03:00)                     | `profiles.created_at`                             |
| `mission-streak-7`, `-30`, `-100`, `-365`                           | `mission_streak`              | mission streak marks reached (`missions.md`)                          | when the mark was first seen                      |
| `perfect-days-1`, `-25`, `-100`                                     | `perfect_days`                | days with all three daily missions done (`mission_days.complete`)     | when seen                                         |
| `weekly-challenges-1`, `-10`, `-25`, `-52`                          | `weekly_challenges`           | weekly challenges completed                                           | the nth completion's time                         |
| `monthly-challenges-1`, `-6`, `-12`, `-24`                          | `monthly_challenges`          | monthly challenges completed                                          | the nth completion's time                         |

"When seen" is the moment the database first sees the threshold met: the
statement that crossed it, or the migration's backfill for what was crossed
before badges existed. Those rows keep no time of the change that matters
(a library row keeps only its last change, a journey and an awards edition
no time of their finish or publication, a layout only its latest
publication, a mission day's `updated_at` moves on every write of the day),
so a derived time would be a guess.

### Ladders and the families of 0162

Migration 0162 gave every family a ladder, from an easy first step (one
like, one played game, one review) to a long-term goal, and added four
families. What decided the rungs and the families:

- **Counted on what others must do, or on real time.** Followers, likes
  and collaborations need other people; active months, perfect days and
  the streaks need the calendar. The rungs that a person reaches alone
  (played, ratings, lists, reviews) count rows that are visible on the
  profile and moderated like the rest, and nothing about them reaches
  anybody's notifications.
- **Collaborations count people, not lists**: five lists of one friend are
  one. The owner has to invite; leaving keeps the badge.
- **Ratings** are read under the library's visibility, as the played games
  are (the policy matches `played-%` and `rated-%`).
- **Active months** count by `created_at`, never by a date typed:
  logging a session for last year makes this month active, not last year.
  They count in the order they came, so the sixth month is the row that
  brought it, whatever month it fell in.
- **Awards** count different years, so publishing five editions of one
  year in an afternoon is still one.
- **The mission streak's 365-day mark** is a mark like the others: it is
  written by `record_mission_reached` and pays one draw (`missions.md`).

Left out on purpose:

- **Wishlist size.** Wishing for games is not doing anything, it toggles
  freely, and it says how big a library is.
- **Games added to lists as a collaborator.** One friendly list takes any
  number of them, one click each, and counting them needs an index on
  `game_list_items.added_by`, the most written list table.
- **Distinct platforms finished on.** A review's platform is free text, and
  a finish (library or journey) keeps no platform.
- **One review's popularity** was already a family (`review_likes`); it got
  rungs instead.
- **"A year and active"** became `active_months`: twelve months with
  something written in them take a year by construction.

### The rest of the site, 0166

Migration 0166 gave a badge to every part of the site that had none:

- **The shop**: buying for oneself (1, 10, 50), giving (1, 10, 25) and the
  frames owned however they came (1, 3, 6). A gift counts for the giver as
  a gift, never as a buy.
- **Linked platforms**: Steam, Twitch and Xbox, one and all three.
- **A Backloggd import** that brought at least one game in (a preview, a
  failure or an import of nothing does not count).
- **Development**: a developer app or a personal API key (a key an app
  holds on somebody's behalf is not their own development).
- **A protected account**: two-step verification or a passkey. Better
  Auth's tables get no trigger; the owner's own read (`claim_my_badges`)
  and the backfill write it.
- **A complete profile**: a picture, a banner, a bio and a display name,
  none of them blank. Only an update of the profile that links a platform
  or completes it evaluates anything.
- **Folders** of lists and of the gallery together (1, 10).

Links, protection and the complete profile keep no time of the change that
matters, so their crossing is when it is first seen.

### Secret badges

Ten badges, in the spirit of Backloggd's, are drawn as a mystery until they
are earned: "Conquista secreta", the picture of a question mark, and a hint
(`secret` in the catalogue) where the rule would be (`veiled` in
`badge-view.ts`). Earned, they are badges like any other, read by
everybody who may read the profile's badges. The database knows nothing
secret about them: each is a family of one badge.

Seven are counted from rows, the hour being São Paulo's and the time the
row was written, never a date typed: a session logged at 3h or 4h, a
session of eight hours or more, a session 180 days or more after the one
before, a ruby drawn, a review of 5,000 characters or more (an edit counts),
a review written between midnight and 1h, and a gift received in the shop.

Three happen only in the browser: a page that does not exist (the 404 drawn
in the platform layout, which the proxy's rewrite and `notFound()` reach;
`global-not-found.tsx` has no layout and no listener), the Konami code, and
the branding page. `DiscoveryListener` (mounted in the platform
layout for a signed-in person) reads `[data-discovery]` marks after each
navigation and listens for the code, and calls
`POST /api/v1/profile/discoveries` once per kind (a `localStorage` mark
saves the call afterwards). `public.claim_discovery(kind)` takes a closed
list of kinds, refuses anything else (22023) and a caller without a
profile (42501), writes `public.profile_discoveries` once each (its owner
reads it; nobody writes it directly) and awards the badge. It answers
whether this call found it, and only then is the toast shown. The route's
`write` bucket limits the requests; a repeated call writes nothing.

### The art of a ladder

A family keeps one frame and one colour; each rung has its own picture, its
number on a ribbon under the sticker (`banner`: "25", "100h") and its
place on the ladder (`tier`, 1 to 5), which decides the gold around it:
none, a star, three stars, a laurel as well, and rays behind the top rung.
A unit test holds every badge to a frame, colour, picture and label that no
other badge draws, and every ladder to rising thresholds and tiers.

Dropped from the first brief: "being mentioned by someone". A mention is
only found in text when it is drawn (`shared/text/markdown/mentions.ts`);
nothing stores one, so there is nothing to award it from.

## Awarding

Everything happens in PostgreSQL, so N replicas agree without talking to
each other (`docs/operations/horizontal-scaling.md`):

- **Triggers.** Each counted table has `AFTER INSERT` (and, where a later
  change can make a row count, `AFTER UPDATE`) triggers, `FOR EACH
STATEMENT` with a transition table. They collect the profiles the
  statement touched (a review's owner for a like, both sides of a follow for
  the mutuals) and call `private.award_badges_quietly(family, profiles)`.
  Statement level, so a Backloggd import of 500 games evaluates once.
- **Never in the user's way.** `private.award_badges_quietly` runs the
  evaluator in a subtransaction: an error there becomes a warning in the
  PostgreSQL log and the like, follow or new account goes through. A
  statement timeout is not caught, it is the request's own limit. A badge
  missed that way is written on the family's next write or the owner's
  next read.
- **One evaluator.** `private.award_badges` first keeps only the profiles
  still missing a badge of the family, an index lookup, so a family once
  complete costs nothing again. It then runs the family's rows
  (`private.badge_events_sql`: profile, group, order, time, amount) through
  one window: a badge is crossed at the row where the running sum reaches
  its threshold, and that row's time is `earned_at`. It inserts
  `ON CONFLICT (profile_id, slug) DO NOTHING`, so two transactions crossing
  the same threshold at once write one row.
- **Time.** The anniversaries and the early-member badge need no event and
  their `earned_at` is exact whenever the row is written, so they are
  written when first needed: `public.claim_time_badges(target)`, which the
  badge read calls before reading (any visitor of the profile, the owner's
  own page), and a new profile's trigger for the early-member badge. No
  worker and no lease: the write is idempotent and its result does not
  depend on who writes it or when.
- **Concurrent crossings.** A trigger counts what its transaction can see:
  two transactions adding the 9th and the 10th like at once each see nine.
  Locking per profile would close that at the price of deadlocks between
  writes touching two profiles in different orders. Instead the owner's own
  read calls `public.claim_my_badges()`, which runs every family again for
  them with the same evaluator.
- **Silent follow restoration.** `scripts/maintenance/restore-follow-notifications.ts`
  refuses to run when `public.follows` has a trigger it does not know.
  `badges_after_insert` is on its list: it writes no notification, and a
  restored follow is a real follow that may earn a badge.
- **Backfill.** The migration ends by running every family over everybody
  with the same function. Running it again writes nothing. 0162 runs the
  families that already existed first, holding nothing but the rows it
  writes, and only then takes its locks (the family check, the read policy,
  the triggers) for the new families' backfill. On a synthetic database of
  10,000 profiles (470,000 library rows, 300,000 likes and sessions,
  200,000 follows) the first part took 20 s and the locked part 2 s; a
  second run, with the badges already written, 9.5 s. Production is far
  smaller.
- **Cheap triggers.** The library's trigger (`badges_after_library`, 0162)
  evaluates the played games only for COMPLETED rows and the ratings only
  for rated rows; the mission days' trigger only for a day that has just
  become complete. A wishlist toggle or a cover change counts nothing.
- **Never revoked.** Nothing deletes a badge row. A like taken back, a review
  deleted, a follower gone: the badge stays. Moderation can hide one
  (`public.set_profile_badge_hidden(target, badge, hide)`, moderators only,
  42501 otherwise, 22023 when the profile does not hold it); the row stays,
  so it is not earned again, and `hidden_at`/`hidden_by` say who and when.
  The moderation console has no button for it yet.

## Reading

`profile_badges` is read under RLS as the caller:

- the owner reads all of theirs, hidden ones too (the badges page says
  moderation hid it; the profile block leaves it out);
- a moderator reads every one;
- anybody else reads what is not hidden on a profile they may see
  (`public.profile_visible`: the profile's visibility and blocks either
  way; `author_hidden_from_viewer`: suspension), and the played games
  badges only when they may also see the library
  (`private.library_visible_to_viewer`, the rule of `user_games`), since
  those say how big a library is.

Nobody writes the table through a request: no role has INSERT, UPDATE or
DELETE on it, and the awarding functions run as its owner.

`public.badge_holders()` counts the members holding each badge, hidden ones
and suspended accounts left out: a number, nothing about anybody.
`public.badge_progress()` is the caller's own progress toward every badge
(authenticated only), in the family's unit: a count, minutes for the hours
badge (the page shows hours), days as a member for an anniversary; the
families counted per group report the best group (one review's likes, the
longest run of days). It counts the same rows the awarding counts, through
the same SQL, so "7/10" and the badge cannot disagree.

## The API

`GET /api/v1/profiles/{username}/badges`, scope `profile.read`, bucket
`read`, public:

```json
{
  "data": {
    "earned": [
      {
        "slug": "followers-3",
        "earned_at": "2026-07-20T01:21:03.083Z",
        "hidden": false
      }
    ],
    "holders": { "followers-3": 17, "...": 0 },
    "progress": null
  }
}
```

`earned` is newest first and holds only what the caller may read.
`progress` is `[{ slug, current, target }]` when the caller is the profile
(a session or a key of its owner holding `profile.read`), null otherwise.
The call also writes the profile's due anniversaries first.

`POST /api/v1/profile/discoveries`, scope `profile.write`, bucket `write`,
signed in, body `{ "kind": "not_found" | "konami" | "branding" }`,
answers `{ "data": { "kind": "konami", "new": true } }`, `new` false
when it was found before.

## The interface

- `BadgeArt`: one component, the frame (heart, pentagon, flower, diamond,
  hexagon, shield, seal, star) and colour family as parameters, three rings with a
  darker lip under each, a flat picture in an indigo ink in the middle, white
  sparkles. Its colours are the art's own in every theme; the outer ring's
  darker edge keeps it apart from a white page. Locked: grey, faded, a lock
  in the corner. No ids inside the SVG, so a page can hold any number.
- The profile block: the latest badges as a grid of art alone (four to a row
  in a narrow column, six and eight as the block widens), "Ver todas" to the
  page, nothing at all for a profile without badges.
- The page: "Conquistadas" for everybody, and for the owner "Ainda não"
  with a progress bar per badge, in rows of art, name, rule and date, one,
  two or three columns by width.
- The dialog, from anywhere a badge is drawn: the art large, the name, how to
  earn it, the date or the progress, and how many members hold it. A sheet
  on a phone, a card from 621px.

## Notifications

Since 0167, earning a badge is told: a `badge_earned` notice from nobody,
with the badge's slug as `target_title` and `md5('badge_earned:' || slug)`
as `target_id`, so the event key keeps it to one per person and badge. The
inbox draws the badge's art in place of a face and says "Você ganhou
<name>." ("Você desbloqueou a conquista secreta <name>." for a secret); the
push is titled with the badge's name and opens `/u/<username>/badges`.

`private.notify_badges_earned`, an `AFTER INSERT` statement trigger on
`profile_badges`, writes it for each badge the statement wrote, and skips:

- **A backfill.** `private.award_badges` over everybody (null profiles)
  sets `uloggd.badge_backfill` for its transaction while it writes, so a
  migration that derives a family for the whole site tells nobody. A
  migration that awards badges some other way must set it too.
- **An old crossing**, `earned_at` more than two days before the write: an
  anniversary written late, or a badge the owner's read healed long after.
- **A banned account**, and anyone who turned off
  `notification_preferences.badges_enabled` ("Insígnias conquistadas" in
  the bell's preferences; on by default).

- **`early-member`**, which every account made before 2027 holds from its
  first moment: signing up is not news.

The notice never costs the badge: an error writing it
is a warning in the log, as `award_badges_quietly`'s are.

## Rolling compatibility

The build before 0147 never reads the new tables, and its writes still
fire the triggers. The build before 0162 draws only the slugs its own
catalogue knows (`badgeEntries` drops the rest), never reads
`badges.position`, and its API answers carry the new slugs as slugs. The new build's profile reads `/badges` as an optional
request, so a page served by a replica still on the old build draws the
profile without the block rather than failing; a stored layout with the
`badges` block read by an old replica loses only that block
(`readStoredLayout` drops unknown types).

The build before 0166 draws only the slugs it knows, so the new badges and
the secrets are left out of its pages, and never calls
`claim_discovery`. 0166 is applied before the build that calls it ships;
that build's health probe asks for `public.claim_discovery(text)`.
