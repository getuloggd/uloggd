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
-- Titles already written stay: they were quoted while the thread read
-- comments with the same pattern, and the audit before phase 2 found no
-- comment that reads differently as Markdown (0 of 173).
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
