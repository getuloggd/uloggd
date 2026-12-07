# Missions

Missões are three daily missions, the same for everybody, on a day counted
in America/Sao_Paulo, and a streak of days on which at least one of them was
done. The owner approved the plan on 2026-12-06. Phase 1 (migration 0156)
is the daily missions and the streak. Phase 2 (migration 0158) adds two
daily missions, a challenge a week and one a month, rewards in minerals for
completed challenges and streak marks, and three badge families. Phase 3
(migration 0160) adds the two notices, the worker's hourly turn and
challenges by genre. Phase 4 (migration 0161) adds the ranking among the
people somebody follows and the streak on the public profile; a per-person
time zone was cut (see "The day").

## Where things live

| Part                                   | Where                                                                |
| -------------------------------------- | -------------------------------------------------------------------- |
| What each mission counts, and its goal | `public.missions` (migration `0156_missions.sql`)                    |
| The day's three                        | `public.mission_days_plan`                                           |
| Each occurrence                        | `public.mission_progress`                                            |
| Each person's days                     | `public.mission_days`                                                |
| Names, rules in words, where to do it  | `src/features/missions/mission-catalogue.ts`                         |
| The streak                             | `src/features/missions/mission-streak.ts`, pure and unit-tested      |
| The reads                              | `GET /api/v1/missions` and `/history` (`server/mission-read.ts`)     |
| The page                               | `app/[lang]/(platform)/missions`, `features/missions/components`     |
| The header icon                        | `features/missions/components/missions-header-link.tsx`              |
| The challenges and who joined them     | `public.mission_challenges`, `_entries`, `_completions` (0158)       |
| Streak marks reached                   | `public.mission_streak_marks`                                        |
| Rewards paid, one row per draw         | `public.mission_rewards`                                             |
| Challenge names and rules in words     | `src/features/missions/challenge-catalogue.ts`                       |
| Join, leave, claim                     | `/api/v1/missions/challenges/{slug}`, `/api/v1/missions/rewards`     |
| The ranking among people followed      | `public.mission_following_ranking()` (0161), `mission-following.tsx` |
| The streak on a profile, its switch    | `public.profile_mission_streak`, `profiles.mission_streak_visible`   |

## The catalogue

| Slug           | Family         | Counted when                                                           | Target            |
| -------------- | -------------- | ---------------------------------------------------------------------- | ----------------- |
| `log-session`  | `log_session`  | a row is inserted in `diary_entries`                                   | the game          |
| `add-game`     | `add_game`     | a row is inserted in `user_games`                                      | the game          |
| `rate-game`    | `rate_game`    | `user_games.quick_rating` is set to a value it did not have            | the game          |
| `add-to-list`  | `add_to_list`  | a row is inserted in `game_list_items` of a collection or a bingo card | the list and game |
| `write-review` | `write_review` | a review of at least 80 characters is inserted in `reviews` (0158)     | the game          |
| `share-shot`   | `share_shot`   | a shot or clip is inserted in `screenshots`, the Galeria (0158)        | the game          |

The database holds the slug, the family, the goal (how many distinct targets
in a day; 1 for all six) and whether a mission is drawn (`active`); the
build holds the words. `mission-catalogue.test.mts` holds the two lists to
the same slugs, families and goals. A slug the build does not know is left
out of the page, as a badge's is.

Rating has one source on purpose: every way of rating (the quick rating on a
card, a rated review, the API) ends in `user_games.quick_rating`, so one
trigger sees them all. Taking a rating away is not rating. Tierlists are not
in `add-to-list`: their boards live in `tierlist_items`, which
`save_tierlist` rewrites on every save, and a guard keeps their rows out of
`game_list_items`; the trigger checks the kind as well. Liking and following
are left out of the catalogue: undoing and redoing them is the cheapest farm
there is, and each pushes a notification to somebody else.

The minimum length of a review (`private.mission_review_min_chars()`, 80)
is counted on the text without its spaces at either end, so "ok" or a
rating with a blank review does not count; a review is one per game, so
the target is the game. A shot or clip counts once per game per day, so
uploading ten of one game counts once.

A `comment` mission was in the plan and is left out on purpose. Every
mission so far touches only the person's own things; this one would reward
writing under other people's posts, and each comment is a notification to
somebody else. A daily goal on it would invite "nice!" on strangers' posts
to keep a streak, which is spam with a reason. It is not added until there
is a measure of a comment that is worth something (a reply that is
answered, say) that the database can check.

## The day

Every day is a calendar day in America/Sao_Paulo, as the activity map and
the early-member badge already count it: `private.mission_day(timestamptz)`.
Brazil has had no daylight saving since 2019, so the day turns at 03:00 UTC;
the zone is named rather than the offset fixed. An occurrence's day is the
row's `created_at` (an insert), or `now()` for a rating, which is an update.
Dates the person types (`played_on`, `started_on`, `finished_on`) never
decide it: a session logged today for yesterday counts today.

A person's own time zone was planned for phase 4 and cut (2026-12-06).
Every day boundary is computed in SQL in America/Sao_Paulo: the day of an
occurrence (`private.mission_day`), the streak (`private.mission_streak`),
the day's three, the challenges' first and last days and the notices'
20:00 to 22:00 window. A zone per person would have to reach all of them,
and it needs a limit on changing it, since moving across midnight would
gain an extra day (a streak kept with a mission done "yesterday" twice).
Almost everybody is in Brazil, where São Paulo's day is the day. Revisit if
a real share of members live elsewhere.

## The day's three

The first time a day is needed (a write that counts, or a read),
`private.ensure_mission_plan(day)` writes `mission_days_plan`: three of the
active missions, ordered by `md5(day || ':' || slug)` and stored in the
catalogue's order. Whoever writes first writes what anybody else would have,
so two replicas racing on midnight agree, and the row is never changed after:
switching a mission off changes the days still to come, not today. No job
writes it.

Since 0163 a person can swap one of their three a day in the shop
(`shop.md`, "Reroll"): `public.my_mission_plan()` answers the shared three
with the swapped position replaced, and `private.refresh_mission_days`
counts each person against their own plan, the new mission only from what
was recorded after the swap.

## Recording

Only the database marks a mission done; no route accepts "I did it". As the
badges do, AFTER ... FOR EACH STATEMENT triggers with transition tables
(`missions_after_insert` on `diary_entries`, `user_games` and
`game_list_items`, `missions_after_update` on `user_games`) hand the rows of
their statement to `private.record_missions_quietly(family, profiles, days,
targets)`, one call per statement.

- **Every active mission of the family** gets a row in `mission_progress`,
  drawn that day or not, so a later challenge can count them.
- **Once per target and day:** the key is (profile, day, mission, target).
  Removing a game and adding it back the same day, or rating it twice, hits
  the key and counts once.
- **Days are counted again** after each write: `mission_days` holds how many
  of the day's missions reached their goal and whether all did. It only ever
  rises: deleting what did a mission does not take the day back, as a badge
  is never revoked. A daily mission pays nothing but the streak, so creating
  and deleting things gains nothing.
- **Quietly:** the recorder runs in a subtransaction whose error is a
  warning in the log; the session, the game or the list item is written
  either way. A statement timeout is not caught. `tests/db/missions.test.mts`
  breaks the recorder on purpose and checks the write stands.
- **Imports do not count:** `commit_backloggd_import` sets
  `uloggd.missions_import` for its insert (a transaction setting, as
  `uloggd.arcade_forget` was) and the recorder does nothing while it is on.
  The Xbox link never writes the library, so it needs nothing.
- **Suspended accounts** cannot write in the first place
  (`require_mfa_for_mutation`).
- **Keys count:** a write made with an API key is a real write, limited by
  the write bucket, and counts like the site's.

## Reading

`public.settle_my_missions()` runs first on every `GET /api/v1/missions`: it
writes today's plan if nobody has, then records again, from the source rows,
what today and yesterday hold for the caller, which heals an occurrence the
quiet recorder lost to an error (as `claim_my_badges` heals an award). It
reads sessions by `created_at`, games by `created_at` minus those whose
`created_at` equals an import's `committed_at` (both are the import
transaction's `now()`), lists through the caller's own and collaborated
lists, and ratings only from rated reviews, the one place a rating's time is
kept. It returns today.

`mission_progress` and `mission_days` are read by their owner alone, under
their policies; nobody else reads them, moderators included, since nothing
there is content. Since 0161 two definer functions answer numbers counted
from `mission_days` about other people (the streak, the best one and the
week's count), never the rows. The catalogue and the plans are public. Nobody writes any
of them through a request: the recorder runs as the tables' owner.

## The streak

Nothing stores the streak. `missionStreak(days, today)` works it out from
the person's `mission_days` on every read, so the same history gives the
same number on every replica and no job keeps it.

- A day counts when at least one of its missions was done.
- The streak is the run of counted days up to today, or up to yesterday
  while today can still be saved.
- Every 7 counted days in a row earn a protection, 2 held at most. A missed
  day while the streak is alive spends one and is covered: the streak goes on
  without growing, and the run toward the next protection starts over. With
  none left, the streak breaks.

It is called the mission streak so it is not mistaken for the `streak-7`
badge, which counts sessions by `played_on`.

Since 0163 the shop adds bought protections and repairs (`shop.md`, "The
streak with purchases"): earned protections are spent first, then a repair
of the day, then a bought one; at most one bought cover a São Paulo week;
a covered day never grows the streak. `missionStreakDetail` and
`private.mission_streak_detail` hold that rule, and
`private.mission_streak` answers from the latter with its old signature.

## Challenges (0158)

`public.mission_challenges` is the calendar: a slug (`week-2026-11-30`,
`month-2026-12`), a period (WEEK, Monday to Sunday, or MONTH), its first and
last São Paulo day, what it counts (`kind`), the goal and the draws it pays
(`reward_draws`, a week 1 and a month 2). The migration seeds a week for
every Monday from 2026-11-30 and a month for each month to the end of March
2027, rotating through the kinds; a later migration adds the months after.
It is public. `public.mission_challenge_games` holds a curated challenge's
games; none are seeded yet.

| Kind             | Counts, over the whole period                                                      |
| ---------------- | ---------------------------------------------------------------------------------- |
| `COMPLETE_GAMES` | games whose `user_games.completed_at` falls in it (stamped once, never by imports) |
| `GENRE`          | the same, counting only games of the genre in `params.genre_id` (0160)             |
| `COMPLETE_DAYS`  | days with all three missions done (`mission_days.complete`)                        |
| `SESSIONS`       | days with a `log-session` occurrence (`mission_progress`)                          |
| `REVIEWS`        | games reviewed in it, at least 80 characters, still standing                       |
| `CURATED`        | the curated games with a session logged in it                                      |

`private.mission_challenge_progress(person, slug)` counts it on read, from
rows that already exist; nothing stores progress. It counts the whole
period whether the person joined on its first day or its last, so the page
can say how close somebody already is before they join.

Joining is explicit (`public.join_mission_challenge`, only while it runs) and
is what makes reaching the goal pay. Leaving
(`public.leave_mission_challenge`) is allowed until it is completed. A
completion (`mission_challenge_completions`) is written the first time
`settle_my_missions` sees a joined challenge's goal reached (counted from
the period's rows, so a week finished on Sunday still pays when it is read
on Monday), and never deleted: deleting the reviews afterwards does not take it
back, as a badge is never revoked. Streak marks (`mission_streak_marks`, 7,
30, 100 and, since 0162, 365 days) are written the same way, the first
time the database's
streak (`private.mission_streak`, the TS rule restated in SQL and held to it
by `tests/db/mission-challenges.test.mts`) reaches them. Both are written by
`private.record_mission_reached`, called from `settle_my_missions`, leave
and claim.

`public.mission_challenge_counts()` says how many joined and completed each
recent challenge, suspended accounts left out: numbers, never who.

## Challenges by genre (0160)

A genre is in the catalogue database, which the main one cannot read
(`catalog-and-community.md`). So the worker copies it: each turn it asks
`private.mission_genre_games_due()` for the games finished during a GENRE
challenge running now or ended in the last two days that have no copied
genres, looks their `genre_ids` up in `catalog.games`, and stores them with
`private.record_mission_game_genres` in `private.mission_game_genres`, once
per game. Progress counts the finished games whose copied genres hold the
challenge's `params.genre_id`, so it lags the finish by up to an hour; the
rule on the page says so. A game the catalogue does not have is asked about
again on the next turn. `params.genre` is the catalogue's English name,
which the page translates with `genreName` (`features/profile/genre-names.ts`),
and the API answers as `genre`. The first is April 2027's month, finishing a
role-playing game (IGDB genre 12).

## Rewards (0158)

A completed challenge pays its `reward_draws` and each streak mark one draw,
one mineral per draw at the level minerals' odds (`private.draw_mineral`).
The daily missions pay nothing but the streak. Nothing is paid on write:
`public.claim_mission_rewards()` pays what is owed when the person asks
(the button on the page, or `POST /api/v1/missions/rewards`).

- **Once:** `mission_rewards` has one row per (profile, reward_key, draw),
  `reward_key` being `challenge:<slug>` or `streak:<mark>`. A second claim,
  or two racing on two replicas, pays nothing more; a draw that lost the race
  is not rolled again, so retrying cannot fish for a better mineral.
- **Trusted accounts only,** as for sending (`mineral_transfer_rules`): a
  confirmed email, an account at least 7 days old, not suspended.
  `public.mission_reward_wait()` says which rule holds it back; what was
  reached waits and is paid on the first claim after.
- **Never a balance by hand:** `profile_minerals` counts `mission_rewards`
  beside the level draws (`minerals.md`), so the wallet, sending and the
  allowance see them with no change.

The shell's mineral notice keys draws by level, and these are not level
draws, so the page says what a claim paid beside its button instead.

## Notices (0160)

| Kind                  | When                                                                                          | Once               |
| --------------------- | --------------------------------------------------------------------------------------------- | ------------------ |
| `mission_streak_risk` | 20:00 to 22:00 in São Paulo: streak of 3 days or more, nothing done today, no protection left | per person, day    |
| `mission_reward`      | a completed challenge or a streak mark with a draw not paid, to an account that may claim it  | per person, reward |

Both are from nobody (`notifications_system_actor_check` widened as 0152
did), lead to `/missions`, and are turned off together by
`notification_preferences.missions_enabled`. The ledger
`private.mission_notices` keeps each to once even after the notice is
deleted. A streak with a protection left is not at risk: the protection
covers the day on its own, so telling somebody to hurry would be wrong. The
plan said "streak of 3 or more and the day not done"; the protection rule is
the one change. A reward that has to wait (a new account, an unconfirmed
email) is not told and not marked, and is told on the first turn after it
may be claimed, within a month of being reached. One claimed before the
worker came round is never told.

What was reached is written on read, so the reward turn first runs
`private.record_mission_reached` for anybody in a challenge running now or
ended in the last week and anybody with a mission done in the last two
days.

## The ranking and the profile (0161)

`public.mission_following_ranking()` answers the caller and the people they
follow, ordered by current mission streak, then by daily missions done this
week (`sum(mission_days.done)` from Monday to today, the São Paulo week),
then by username: at most 20 rows, and the caller's own row besides when it
falls below them, with its real place. There is no ranking of everybody (P12).

Somebody followed is in it under the rules their badges are read with:
`public.profile_visible` (a followers-only profile is open to whoever
follows it), `public.author_hidden_from_viewer` (blocks either way), never
while suspended (staff included, unlike a badge), and only with
`profiles.mission_streak_visible` on. Somebody with no streak and nothing
this week is left out; the caller never is. A deleted account has no profile
and no follow left. Only people with a day done since the earlier of Monday
and a week ago are counted (0163; a streak alive has one: two earned
protections and a bought one in each of two weeks cover four missed days
and today is still open), so the cost follows the
people active lately rather than everybody followed. The streak is
`private.mission_streak`, the same count the rewards use.

`public.profile_mission_streak(target)` is the current and best streak of
one profile, a row or nothing under the same rules (here a suspended
account is hidden through `author_hidden_from_viewer`, as its badges are).
`GET /api/v1/profiles/{username}` answers it as `mission_streak`
(`{ current, best }` or null). The switch is
`profiles.mission_streak_visible`, on by default like the Steam, Xbox and
Twitch presence switches, set with `public.set_mission_streak_visible`
through `PATCH /api/v1/profile` from Privacidade. Off, the streak is on no
profile (the owner's included, so they see what visitors see) and in
nobody's ranking; the owner still has it on `/missions`.

On the profile the streak sits in the header's achievements strip, beside
the latest badges (`MissionStreakSummary`, the identity block's strip in
`profile-studio.md`), drawn once the best is at least a day. The header is
the one block every layout has, so every profile shows it in the same place
and the switch is the only way to leave it out; the badge block, which used
to carry it, no longer repeats it (2026-12-06). On `/missions` the ranking
is a card under the calendar.

## The worker (0160)

`runMissions` in `scripts/catalog/sync-catalog.mts` runs once an hour
(`due("job:missions", 3600_000)`), inside the catalogue jobs' Redis lease,
on the main database as `uloggd_backend`, the only role the three
functions are granted to; the logic is `features/missions/server/mission-job.ts`.
It copies genres first, on its own, so a catalogue that does not answer
still lets the notices go out. Every step writes into a ledger with a
unique key, so a turn repeated by another replica after a lease expired
writes nothing more, and a push is at least once as every push is
(`horizontal-scaling.md`). No replica is named. Without Redis the worker
skips its turn and that evening's risk notice may not go out (`web-push.md`).

## The API

| Route                                       | Scope, bucket          | Answers                                                                         |
| ------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------- |
| `GET /api/v1/missions`                      | `profile.read`, read   | today, `resets_at`, the three with progress, the streak, challenges and rewards |
| `GET /api/v1/missions/history?month=...`    | `profile.read`, read   | a month's days: done, complete, covered by a protection                         |
| `POST /api/v1/missions/challenges/{slug}`   | `profile.write`, write | joins a challenge running today; twice changes nothing                          |
| `DELETE /api/v1/missions/challenges/{slug}` | `profile.write`, write | leaves one not completed                                                        |
| `POST /api/v1/missions/rewards`             | `profile.write`, write | pays what is owed; again pays nothing; 403 with `reason` while it must wait     |
| `GET /api/v1/missions/following`            | `profile.read`, read   | the caller among the people they follow, by streak and the week's missions      |
| `POST /api/v1/missions/reroll`              | `profile.write`, write | swaps today's mission at `position` for 1 copper (0163, `shop.md`)              |
| `POST /api/v1/missions/repair`              | `profile.write`, write | repairs the offered break for 1 gold (0163, `shop.md`)                          |

All but the ranking answer only the caller's own; the ranking answers
numbers about people the caller follows and may see. No new scope, so no
change to `api_keys_scopes_known`. The reference is `api-reference.ts` and
`content/docs/resources/missions*.mdx`.

## The interface

`/missions` (signed in only, read per request through the API, never
cached) shows today's three with what each still needs and a link to where
it is done, the time to the renewal in the reader's clock after hydration,
the streak with its best and protections, and the month's calendar. The
header has an icon link beside Criar, Lançamentos, the wallet and the bell,
on the desktop and the phone, in the wallet's shared `.header-wallet-link`
rule. Its icon is the streak's flame (since 2026-12-07; it was a target,
which said aim or focus rather than missions). Once today counts the flame
wears the streak's length in an amber count, so the run is in sight from
every page; until then, while one of today's three is still to do, and
whenever a reward is ready to be claimed (not while it waits on the mineral
rules), a dot stands in its place. Both are read in the browser after mount
(they are personal), again when the window takes focus, after a navigation
while something is still to do, and when the day turns.

Under today's three the page shows the challenges running today, each with
its rule, how far the reader is, the end date, its reward and how many
joined and completed it, with Participar or Sair; above them, when
something is owed, a card with the draws ready and Receber, or why they
wait. The page reads the API again after each of the three.

Since 0163 (`shop.md`) a mission not yet done has Trocar (once a day, a
confirmation with the price), a swapped one reads "Trocada hoje", a bought
protection shows beside the earned ones with a link to the shop, and a
break that can still be repaired shows a card above today's three, the
first thing on the page on a phone too.

## Badges (0158)

`mission_streak` (7, 30, 100, 365), `weekly_challenges` (1, 10, 25, 52)
and `monthly_challenges` (1, 6, 12, 24; the new rungs since 0162) count
the rows of `mission_streak_marks` and
`mission_challenge_completions`, through `private.badge_events_sql` as every
family does, awarded by triggers on those two tables (`badges.md`).

## Later phases

- A staff screen to create challenges. The moderation console is a queue of
  report cases and decisions on them; nothing in it authors site content, so
  a challenge editor would be a new kind of surface with its own routes,
  role check (moderators, or a staff role the plan left open as P6) and
  audit. Until then challenges come from migrations, as badges do.
- Curated challenges with games, and the months after April 2027, in later
  migrations.

## Rolling compatibility

The build before 0156 never reads the new tables or calls the new functions,
and `commit_backloggd_import` keeps its signature and answer. The triggers
fire on the old build's writes too, which only adds rows to the new tables.
The health probe asks for `public.settle_my_missions()`, so a replica on
this build without the migration reports itself down.

0158 is additive too. It restates `settle_my_missions`, `profile_minerals`
and `badge_events_sql` with the same signatures and answers, and widens two
check constraints. The build before it reads `GET /api/v1/missions` as
before (the new fields are extra), leaves out the two new missions and the
eight new badges as slugs it does not know, and never calls the new
functions. The new build reads `challenges` and `rewards` as optional, and
the health probe asks for `public.claim_mission_rewards()`.

0160 is additive: a defaulted column on `notification_preferences`, the
notification checks replaced NOT VALID keeping every kind (0159's
`list_collaborator_left` included), `mission_challenge_progress` and
`mission_reward_wait` restated with the same signatures, and new private
tables and functions. The build before it never writes the new kinds (one
reaching its inbox reads as a generic update), never sends
`missions_enabled`, and leaves the GENRE challenge out as a kind it does not
know. The new build reads `missions_enabled`, so the health probe asks for
`private.notify_mission_rewards()`.

0161 is additive: a defaulted column on `profiles` and new functions; no
signature or check changes. The build before it never reads the column or
calls the functions, and its profile answer simply has no
`mission_streak`. The new build reads `mission_streak` as optional and
`/missions/following` as optional (a replica on the build before answers
404 and the page leaves the card out), and the health probe asks for
`public.mission_following_ranking()`.

0163 is additive (`shop.md`, "Rolling compatibility"): `mission_streak`,
`refresh_mission_days`, `notify_mission_streak_risk` and
`mission_following_ranking` keep their signatures and columns. The build
before it reads `GET /api/v1/missions` without the new fields and computes
the streak on `/missions` without purchases, so a buyer sees there the
streak and the three as they were before buying until the rollout ends;
the profile, the ranking, the marks and the notices are counted in SQL and
are right at once. The new build reads `rerolled`, `streak.bought`, `shop`
and `covered_by` as optional, and the health probe asks for
`public.buy_shop_item(text,uuid,text,integer)`.
