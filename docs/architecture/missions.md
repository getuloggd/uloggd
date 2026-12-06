# Missions

Missões are three daily missions, the same for everybody, on a day counted
in America/Sao_Paulo, and a streak of days on which at least one of them was
done. The owner approved the plan on 2026-12-06; this is phase 1. Weekly and
monthly challenges, rewards in minerals, notifications and new badge
families are later phases with tables of their own (below, "Later phases").

## Where things live

| Part                                   | Where                                                            |
| -------------------------------------- | ---------------------------------------------------------------- |
| What each mission counts, and its goal | `public.missions` (migration `0156_missions.sql`)                |
| The day's three                        | `public.mission_days_plan`                                       |
| Each occurrence                        | `public.mission_progress`                                        |
| Each person's days                     | `public.mission_days`                                            |
| Names, rules in words, where to do it  | `src/features/missions/mission-catalogue.ts`                     |
| The streak                             | `src/features/missions/mission-streak.ts`, pure and unit-tested  |
| The reads                              | `GET /api/v1/missions` and `/history` (`server/mission-read.ts`) |
| The page                               | `app/[lang]/(platform)/missions`, `features/missions/components` |
| The header icon                        | `features/missions/components/missions-header-link.tsx`          |

## The catalogue

| Slug          | Family        | Counted when                                                           | Target            |
| ------------- | ------------- | ---------------------------------------------------------------------- | ----------------- |
| `log-session` | `log_session` | a row is inserted in `diary_entries`                                   | the game          |
| `add-game`    | `add_game`    | a row is inserted in `user_games`                                      | the game          |
| `rate-game`   | `rate_game`   | `user_games.quick_rating` is set to a value it did not have            | the game          |
| `add-to-list` | `add_to_list` | a row is inserted in `game_list_items` of a collection or a bingo card | the list and game |

The database holds the slug, the family, the goal (how many distinct targets
in a day; 1 for all four) and whether a mission is drawn (`active`); the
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

## The day

Every day is a calendar day in America/Sao_Paulo, as the activity map and
the early-member badge already count it: `private.mission_day(timestamptz)`.
Brazil has had no daylight saving since 2019, so the day turns at 03:00 UTC;
the zone is named rather than the offset fixed. An occurrence's day is the
row's `created_at` (an insert), or `now()` for a rating, which is an update.
Dates the person types (`played_on`, `started_on`, `finished_on`) never
decide it: a session logged today for yesterday counts today.

A person's own time zone is a later phase: it needs a column on profiles and
a limit on changing it, since moving across midnight would give an extra day.

## The day's three

The first time a day is needed (a write that counts, or a read),
`private.ensure_mission_plan(day)` writes `mission_days_plan`: three of the
active missions, ordered by `md5(day || ':' || slug)` and stored in the
catalogue's order. Whoever writes first writes what anybody else would have,
so two replicas racing on midnight agree, and the row is never changed after:
switching a mission off changes the days still to come, not today. No job
writes it.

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
there is content. The catalogue and the plans are public. Nobody writes any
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

## The API

| Route                                    | Scope, bucket        | Answers                                                 |
| ---------------------------------------- | -------------------- | ------------------------------------------------------- |
| `GET /api/v1/missions`                   | `profile.read`, read | today, `resets_at`, the three with progress, the streak |
| `GET /api/v1/missions/history?month=...` | `profile.read`, read | a month's days: done, complete, covered by a protection |

Both answer only the caller's own. No new scope, so no change to
`api_keys_scopes_known`. The reference is `api-reference.ts` and
`content/docs/resources/missions*.mdx`.

## The interface

`/missions` (signed in only, read per request through the API, never
cached) shows today's three with what each still needs and a link to where
it is done, the time to the renewal in the reader's clock after hydration,
the streak with its best and protections, and the month's calendar. The
header has an icon link beside Criar, Lançamentos, the wallet and the bell,
on the desktop and the phone, in the wallet's shared `.header-wallet-link`
rule, with a dot while one of today's three is still to do. The dot is read
in the browser after mount (it is personal), again when the window takes
focus, after a navigation while something is still to do, and when the day
turns.

## Later phases

- Weekly and monthly challenges (`mission_challenges`, entries, curated
  games), counted from `mission_progress`, `mission_days` and
  `user_games.completed_at`.
- Rewards in minerals (`mission_rewards`, summed by `profile_minerals`),
  claimed lazily and idempotently; daily missions stay without minerals.
- Notifications (streak at risk, a reward to claim) through the catalogue
  worker with its lease, and badge families for the streak and challenges.
- More daily missions (`write-review`, `comment`, `share-shot`): a new
  family widens `missions_family_known` and adds its trigger.

## Rolling compatibility

The build before 0156 never reads the new tables or calls the new functions,
and `commit_backloggd_import` keeps its signature and answer. The triggers
fire on the old build's writes too, which only adds rows to the new tables.
The health probe asks for `public.settle_my_missions()`, so a replica on
this build without the migration reports itself down.
