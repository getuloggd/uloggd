# Badges

A badge is a mark a profile earns from what its owner does on uloggd: likes
their reviews receive, followers, games played, sessions logged, lists,
shots and clips, comments, minerals sent, a profile published in Profile
Studio, time as a member. Nobody asks for one and nobody grants one; the
database awards it when the rows it counts cross a threshold, and keeps it.
They show on the profile (the `badges` block, `profile-studio.md`) and on
`/u/<username>/badges`.

## Where things live

| Part                                   | Where                                                                         |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| What each badge counts and how many    | `public.badges` (migration `0147_badges.sql`, Missões' families in 0158)      |
| Who earned what, and when              | `public.profile_badges`                                                       |
| Names, rules in words, frames, colours | `src/features/badges/badge-catalogue.ts`                                      |
| The art                                | `src/features/badges/components/badge-art.tsx`, SVG drawn in code             |
| The read                               | `GET /api/v1/profiles/{username}/badges` (`server/badge-read.ts`)             |
| The page, the grid, the dialog         | `src/features/badges/components`, `app/[lang]/(platform)/u/[username]/badges` |

The database knows a slug, a family of rule and a threshold, nothing a
person reads; the build knows the words and the picture. A unit test
(`badge-catalogue.test.mts`) reads the migrations' catalogue rows and holds
the two lists to the same slugs, families and thresholds. A slug the build
does not know (written by a newer release) is left out wherever badges are
drawn.

## The catalogue

| Slug                                | Family                        | Counts                                                    | earned_at                                         |
| ----------------------------------- | ----------------------------- | --------------------------------------------------------- | ------------------------------------------------- |
| `likes-received-10`, `-100`         | `likes_received`              | likes other people gave the profile's reviews             | the 10th (100th) like's time                      |
| `review-liked-10`                   | `review_likes`                | likes on one review                                       | the 10th like on the first review to get there    |
| `likes-given-50`                    | `likes_given`                 | likes the profile gave other people's reviews and lists   | the 50th like's time                              |
| `followers-3`, `-25`, `-100`        | `followers`                   | followers now                                             | the nth follow still standing                     |
| `mutuals-3`                         | `mutuals`                     | follows that are followed back                            | the later half of the 3rd mutual pair             |
| `played-10`, `-50`, `-250`          | `played`                      | games with the COMPLETED status, the profile's "Jogados"  | when seen (see below)                             |
| `journeys-25`                       | `journeys`                    | journeys (playthroughs) with the COMPLETED status         | when seen                                         |
| `streak-7`                          | `streak`                      | consecutive days (`played_on`) with a finished session    | when the 7th day of the run got its first session |
| `hours-100`                         | `hours`                       | minutes in finished sessions (threshold 6000)             | the session that crossed it                       |
| `reviews-25`                        | `reviews`                     | reviews                                                   | the 25th review's time                            |
| `lists-5`, `tierlists-3`, `bingo-1` | `lists`, `tierlists`, `bingo` | lists of each kind that are not drafts                    | the nth one's `created_at`                        |
| `awards-1`                          | `awards`                      | published awards editions                                 | when seen                                         |
| `shots-25`, `clips-5`               | `shots`, `clips`              | gallery items of each kind not removed                    | the nth one's time                                |
| `comments-50`                       | `comments`                    | comments under posts and on walls, not deleted or removed | the 50th one's time                               |
| `minerals-5`                        | `minerals`                    | mineral transfers sent to somebody else                   | the 5th transfer's time                           |
| `studio-1`                          | `studio`                      | a published Profile Studio layout                         | when seen                                         |
| `member-1`, `-2`, `-3`              | `tenure`                      | years since `profiles.created_at`                         | the anniversary itself                            |
| `early-member`                      | `early`                       | joined before 2027-01-01 00:00 in Brazil (-03:00)         | `profiles.created_at`                             |
| `mission-streak-7`, `-30`, `-100`   | `mission_streak`              | mission streak marks reached (`missions.md`)              | when the mark was first seen                      |
| `weekly-challenges-1`, `-10`        | `weekly_challenges`           | weekly challenges completed                               | the nth completion's time                         |
| `monthly-challenges-1`, `-6`, `-12` | `monthly_challenges`          | monthly challenges completed                              | the nth completion's time                         |

"When seen" is the moment the database first sees the threshold met: the
statement that crossed it, or the migration's backfill for what was crossed
before badges existed. Those rows keep no time of the change that matters
(a library row keeps only its last change, a journey and an awards edition
no time of their finish or publication, a layout only its latest
publication), so a derived time would be a guess.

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
  with the same function. Running it again writes nothing.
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

## The interface

- `BadgeArt`: one component, the frame (heart, pentagon, flower, diamond,
  hexagon, shield, seal) and colour family as parameters, three rings with a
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

Not sent yet. A "badge earned" notification needs its kind in the
notification centre and in push first; the trigger that writes it belongs
in a later migration, an `AFTER INSERT` on `profile_badges` that skips
rows written by the backfill (`created_at` earlier than the migration) and
rows whose `earned_at` is long past (an anniversary written late).

## Rolling compatibility

The build before 0147 never reads the new tables, and its writes still
fire the triggers. The new build's profile reads `/badges` as an optional
request, so a page served by a replica still on the old build draws the
profile without the block rather than failing; a stored layout with the
`badges` block read by an old replica loses only that block
(`readStoredLayout` drops unknown types).
