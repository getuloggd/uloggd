-- Play sessions: a shot or clip that a session claimed can be deleted again,
-- and the moments that claimed it go with it.
--
-- A SHOT event names its capture: `diary_entry_events_payload_check` holds a
-- SHOT row to a non-null `screenshot_id`, and `add_play_event` relies on it
-- to refuse a SHOT without one. The foreign key from the baseline, though,
-- answered a deleted capture with ON DELETE SET NULL, which that check
-- refuses. So every hard delete of a claimed capture failed with 23514
-- (answered `invalid_request`): the owner's DELETE /api/v1/screenshots/{id},
-- the 'screenshots' category of `erase_account_data` ('everything' deletes
-- the sessions first, so it was spared), and an account deletion whenever
-- its cascade reaches the captures before the sessions, which depends on
-- the order of the cascade triggers' names and so on the database (on one
-- built from the baseline the sessions come first).
--
-- The moment goes with its capture (ON DELETE CASCADE) rather than staying
-- as a SHOT that names nothing, because that is how every reader already
-- treats a capture that is gone: the journey's moments and a session's
-- moments join the capture and leave the claim out, and the owner deleted
-- the picture on purpose. The rest of the session (its notes, stops,
-- progress and minutes) is untouched. A capture staff removed is not
-- deleted (`moderate_screenshot` sets `deleted_at`), so its moment stays and
-- the timeline reads it as a shot or clip that is not visible, as before.
-- The cascade runs as PostgreSQL's referential action, outside the caller's
-- policies, so the owner needs no privilege on the events of a session to
-- delete their own capture, and nobody else can delete it at all
-- (`screenshots_owner_delete`).
--
-- The cascade looks the claims up by capture on every delete (a clear runs
-- it once per capture), so the claims get an index on `screenshot_id`, only
-- over the rows that have one.
--
-- What keeps working: no column, function, policy or grant changes, so the
-- build before this file runs unchanged against it; its deletes that used
-- to fail now succeed and drop the claims, and its readers never depended
-- on a SHOT without a capture, which could not exist.
--
-- Locks. Replacing the foreign key takes ACCESS EXCLUSIVE on
-- public.diary_entry_events and a lock on public.screenshots, whose
-- triggers it replaces, until the COMMIT, which follows within
-- milliseconds (building the index and validating the key read the events
-- once). Requests reach these tables in both orders (deleting a capture
-- writes the capture, then its claims; adding a SHOT writes the event, then
-- checks the capture), so both are taken together, each waiting at most
-- 100 ms and released to be tried again a moment later when one cannot be
-- had, as 0135 and 0136 do. After 50 attempts the file fails
-- (`lock_not_available`) without having changed anything, and can be run
-- again.
--
-- Safe to run twice: the index is IF NOT EXISTS and the key is dropped and
-- added again with the same definition.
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
      LOCK TABLE public.screenshots, public.diary_entry_events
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

CREATE INDEX IF NOT EXISTS diary_entry_events_screenshot_idx
  ON public.diary_entry_events (screenshot_id)
  WHERE screenshot_id IS NOT NULL;

ALTER TABLE public.diary_entry_events
  DROP CONSTRAINT IF EXISTS diary_entry_events_screenshot_id_fkey,
  ADD CONSTRAINT diary_entry_events_screenshot_id_fkey
    FOREIGN KEY (screenshot_id) REFERENCES public.screenshots(id)
    ON DELETE CASCADE;
