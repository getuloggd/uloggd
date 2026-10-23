-- A reply's notification no longer quotes a comment whose spoilers depend on
-- its code.
--
-- 0134 titles a reply's notification with the start of its words, each
-- inline ||...|| span an ellipsis (`private.comment_notification_title`).
-- Its pattern is two pipes, anything, two pipes: how the thread read a
-- comment until comments became Markdown (docs/architecture/rich-text.md,
-- phase 2). The thread now sets code aside first, so pipes inside backticks
-- are code and open no spoiler (`shieldCode` in spoiler-syntax.ts). On a
-- comment with both, the two readings part, and the title showed what the
-- thread covers:
--
--   use `||` para spoiler: ||o chefe morre||
--
-- The thread draws the first `||` as code and covers "o chefe morre". The
-- pattern took the pipes in the code for a span's start and the spoiler's
-- opening for its end, so the title kept "o chefe morre||", and the inbox
-- and the lock screen showed it.
--
-- Reading code as Markdown reads it (a run of backticks closed by the next
-- run of the same length, not escaped, not across a blank line) is more than
-- a regular expression here should carry, so such a comment is not quoted:
-- a body with a backtick and two pipes gets no title, as a comment marked as
-- a spoiler gets none. The inbox and the push say their sentence alone when
-- the title is null (`notificationTitle`), and so does the build before
-- this one, which already met null for marked comments. A body with only
-- one of the two is quoted as before: without a backtick both readings
-- agree, and without two pipes there is no spoiler.
--
-- The reply notifications already written about such a comment lose their
-- title too, as 0134 did for the comments staff had marked. They were
-- quoted while the thread read comments with the same pattern, so the two
-- agreed, but the build this file comes before reads the same words as
-- Markdown. The audit before phase 2 found no comment that reads
-- differently (0 of 173); the comments written since are why this runs.
-- Only the three reply kinds lose it (post_comment, screenshot_comment,
-- profile_comment): a like notifies the comment's author, who wrote the
-- words, so the likes keep theirs, as forget_comment_title leaves them.
-- A title is written when its comment is, and a comment is read here as it
-- is now: one edited since to hold both loses a title it may not have
-- needed to lose, which costs only the quote.
--
-- Locks: the two comment tables are read, and in public.notifications only
-- the rows cleared are updated, under their row locks.
--
-- Safe to run twice: the function is replaced, and the titles cleared are
-- those still set.
--
-- Forward only.

CREATE OR REPLACE FUNCTION private.comment_notification_title(body text, spoilers boolean)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  select case
    when spoilers then null
    when strpos(body, '`') > 0 and strpos(body, '||') > 0 then null
    else left(regexp_replace(body, '\|\|.+?\|\|', '…', 'g'), 80) end
$$;
REVOKE ALL ON FUNCTION private.comment_notification_title(text, boolean) FROM PUBLIC;

-- The notifications already written, reached as 0134 reached them: each
-- reply kind names the comment itself in target_id (both triggers insert
-- new.id), read from the few comments with both, through the
-- notifications' target index.
UPDATE public.notifications
   SET target_title = NULL
 WHERE target_id IN (
         SELECT id FROM public.content_comments
          WHERE strpos(body, '`') > 0 AND strpos(body, '||') > 0
         UNION ALL
         SELECT id FROM public.profile_comments
          WHERE strpos(body, '`') > 0 AND strpos(body, '||') > 0)
   AND kind IN ('post_comment', 'screenshot_comment', 'profile_comment')
   AND target_title IS NOT NULL;
