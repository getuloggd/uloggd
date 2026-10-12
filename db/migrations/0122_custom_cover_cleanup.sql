-- Custom covers without control characters, second step: the covers stored
-- with one are cleared and the check 0120 added is validated.
--
-- 0120 added `user_games_custom_cover_printable` NOT VALID and committed, so
-- every write since then is checked and no new such value can appear while
-- this runs; the cleanup below therefore leaves nothing for the validation
-- to find. Covers that hold one were written by a client, never by the app;
-- they are cleared, so the game falls back to its catalogue cover. Covers
-- that are merely not in the strict shape stay as they are.
--
-- Locks: the UPDATE takes ROW EXCLUSIVE and the rows it changes, VALIDATE
-- takes SHARE UPDATE EXCLUSIVE. Neither conflicts with a reader or a writer
-- of the table (only with DDL, VACUUM, ANALYZE and index builds), so both
-- scans run while the library keeps working. No other table is locked.
--
-- Forward only.

-- `updated_at` is left alone: the person did not change anything, and the
-- library orders by it.
UPDATE public.user_games
   SET custom_cover_url = NULL
 WHERE custom_cover_url ~ '[\u0001-\u001f\u007f-\u009f]';

ALTER TABLE public.user_games VALIDATE CONSTRAINT user_games_custom_cover_printable;
