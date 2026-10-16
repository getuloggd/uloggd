-- Reading one's own library no longer asks about blocks once per row.
--
-- `user_games_visible_read` and `library_entries_visible_read` were written
-- as "no block between the reader and the owner, and then (the reader is the
-- owner, or the owner's library visibility lets them in)". PostgreSQL
-- evaluates the clauses of an AND in the order written, so every row passed
-- through `viewer_blocked_with(profile_id)` before the own-row test could
-- answer, and that function is a `security definer` SQL function, which is
-- never inlined. Every RLS read of one's own library paid one call a row:
-- on the local test database, counting a 3,000-game library as its owner
-- took 154 ms (0.9 ms with this file), the search's viewer filters
-- (`readViewerGameSets`) 158 ms (2 ms), and counting 3,000 copies 504 ms
-- (0.5 ms). `/library/cards`, the profile summary and the copies page's
-- totals and facets read the same way. The owner's own policy
-- (`user_games_owner_all`, `library_entries_owner_all`) grants the same rows
-- without the call, but PostgreSQL ORs a table's permissive policies in
-- reverse name order, so `*_visible_read` is tried first and the call was
-- made before `*_owner_all` was reached.
--
-- Both policies now ask the own-row question first:
--
--   profile_id = (select private.current_profile_id())
--   OR (NOT viewer_blocked_with(profile_id) AND <the library visibility rule>)
--
-- The visibility rule is the one in place, word for word. Nobody can read
-- a row they could not read before, nor lose one:
--
--  - A row of somebody else's, or any row for a reader with no identity:
--    the own-row test is false (or null, with no identity) and adds nothing
--    to an OR, so the answer is the block test and the visibility rule, as
--    before, at the same cost.
--  - A row of the reader's own: before, `viewer_blocked_with` answered
--    `users_blocked(me, me)`, which looks for a `blocks` row with
--    blocker_id = blocked_id = me, and `blocks_no_self_check` forbids that
--    row. So it was always false, the AND reduced to the own-row test, and
--    the row was readable. It is readable now, without the call. (For
--    `uloggd_authenticated` the owner policies grant these rows anyway;
--    `user_games_visible_read` is also the policy of every other role,
--    `uloggd_anon` and `uloggd_backend` included, which have no owner
--    policy, and the argument above holds for them without it.)
--
-- Roles are unchanged: `user_games_visible_read` stays TO PUBLIC and
-- `library_entries_visible_read` TO uloggd_anon, uloggd_authenticated.
-- `ignored_games` has no such call (its only read policy is the owner's);
-- the other tables whose read policies start with a block test are not a
-- library and are left as they are.
--
-- The build running before this one keeps working: no function, column,
-- grant or result changes, and every query answers the same rows.
--
-- Locks. ALTER POLICY takes ACCESS EXCLUSIVE on its table until the COMMIT,
-- which follows within milliseconds (it changes the catalogue and scans
-- nothing). While it waits for the statements already running on a table,
-- new readers queue behind it. Requests reach both tables in one statement
-- (the profile's stats count both) and an account deletion's cascade takes
-- both in an order of its own, so no fixed order is safe. The two locks are
-- therefore taken together, each waiting at most 100 ms, and when one cannot
-- be had both are released and tried again a moment later, as 0132 does: a
-- reader never queues behind this file for longer than that, and the file
-- never holds one table while waiting longer than that for the other, which
-- is far shorter than the second a request waits before PostgreSQL looks
-- for a deadlock. After 50 attempts the file fails (`lock_not_available`)
-- without having changed anything, and can be run again. It reads
-- `profiles` and `follows` with ACCESS SHARE only, which waits for nobody
-- but DDL. tests/db/own-library-read checks what it locks.
--
-- Safe to run twice: ALTER POLICY sets the same expression again.
--
-- Forward only.

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.user_games, public.library_entries
        IN ACCESS EXCLUSIVE MODE;
      EXIT;
    EXCEPTION WHEN lock_not_available THEN
      attempt := attempt + 1;
      IF attempt >= 50 THEN
        RAISE;
      END IF;
    END;
    PERFORM pg_sleep(0.05 + random() * 0.1);
  END LOOP;
  PERFORM set_config('lock_timeout', runner_timeout, true);
END
$locks$;

ALTER POLICY user_games_visible_read ON public.user_games
  USING (
    profile_id = (SELECT private.current_profile_id())
    OR (
      NOT public.viewer_blocked_with(profile_id)
      AND EXISTS (
        SELECT 1
          FROM public.profiles owner
         WHERE owner.id = user_games.profile_id
           AND (
             owner.library_visibility = 'PUBLIC'::public."Visibility"
             OR (
               owner.library_visibility = 'FOLLOWERS'::public."Visibility"
               AND EXISTS (
                 SELECT 1
                   FROM public.follows f
                  WHERE f.following_id = owner.id
                    AND f.follower_id = (SELECT private.current_profile_id())
               )
             )
           )
      )
    )
  );

ALTER POLICY library_entries_visible_read ON public.library_entries
  USING (
    profile_id = (SELECT private.current_profile_id())
    OR (
      NOT public.viewer_blocked_with(profile_id)
      AND EXISTS (
        SELECT 1
          FROM public.profiles owner
         WHERE owner.id = library_entries.profile_id
           AND (
             owner.library_visibility = 'PUBLIC'::public."Visibility"
             OR (
               owner.library_visibility = 'FOLLOWERS'::public."Visibility"
               AND EXISTS (
                 SELECT 1
                   FROM public.follows f
                  WHERE f.following_id = owner.id
                    AND f.follower_id = (SELECT private.current_profile_id())
               )
             )
           )
      )
    )
  );
