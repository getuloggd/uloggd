-- Contact: messages to the team from the /contact page, from readers who are
-- signed in or not.
--
-- This is the first table a visitor with no account writes to, so it is
-- built to be reached in one way only and to say no early.
--
--  1. `public.contact_messages`: the subject (one of six codes: support,
--     bug, suggestion, account, press, other), the sender's name (optional,
--     at most 80 characters), the address to answer (required, at most 254
--     characters, the shape of an address), the message (10 to 4000
--     characters), the account that sent it when one did, and `handled_at`
--     for the team. The table's own checks hold the same rules, so no path
--     can store a message the form could not have sent.
--  2. No client role reads, writes or even sees the table: RLS is on with no
--     policy, and anon, authenticated and the backend hold no privilege on
--     it. The team reads it as the database owner; an inbox in the console,
--     when there is one, goes through a moderator-checked definer.
--  3. `public.submit_contact_message(subject, sender_name, sender_email,
--     body, client_key)` is the only writer, for `uloggd_anon` and
--     `uloggd_authenticated`. The sender's account is
--     `private.current_profile_id()`, never an argument. Input is trimmed
--     (whitespace and line breaks at both ends; an empty name is none) and
--     refused with 22023, MESSAGE `fields_invalid` and DETAIL naming the
--     API's field (`subject`, `name`, `email`, `message`), as the Arcade
--     definers refuse an input. A suspended account may still write: this
--     is how it reaches the team about its suspension.
--  4. Limits, counted here so that no route can forget them: at most 3
--     messages in 10 minutes and 10 in 24 hours per sender, and at most 30
--     an hour from all signed-out senders together, which bounds what
--     rotating addresses can put in the team's inbox. Over a limit: 53400,
--     MESSAGE `rate_limited`, the seconds until the next message may go in
--     HINT, the limit in words in DETAIL. A refused message does not count.
--     The sender is the account when signed in; signed out, it is the
--     `client_key` the route derives from the client address (a keyed hash:
--     the database never sees the address). A route that passes no key puts
--     the visitor in one bucket shared with every other keyless visitor, so
--     forgetting the key narrows the limit instead of lifting it; a key of
--     the wrong shape is the route's bug and fails as one (P0001, answered
--     `internal`). The counts live in `private.contact_rate_events`, which
--     every submission prunes of rows older than 24 hours.
--  5. Deleting an account keeps the messages it sent, with `profile_id`
--     null: a message is a letter to the team carrying the address its
--     sender typed, like one sent signed out, and may be about the account
--     itself.
--
-- The build running before this one keeps working: it knows neither the
-- tables nor the function, and nothing it reads or calls changes.
--
-- Locks. Creating a table that references `public.profiles` takes SHARE ROW
-- EXCLUSIVE on `profiles` until the COMMIT, which follows within
-- milliseconds: readers and `FOR UPDATE` pass it, but every write to a
-- profile queues behind it while it waits for the writes already running.
-- So the lock is taken first, waiting at most 100 ms, and tried again a
-- moment later when it cannot be had, as 0135 does: no profile write waits
-- behind this file for longer than one attempt. After 50 attempts the file
-- fails (`lock_not_available`) having changed nothing, and can be run again.
--
-- Apply it before the build that uses it (migration first, then the
-- replicas, one at a time).
--
-- Safe to run twice: tables and indexes are IF NOT EXISTS, functions are
-- replaced, privileges are restated.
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
      LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE;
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

-- ---------------------------------------------------------------------------
-- 1. The shape of an answerable address.
-- ---------------------------------------------------------------------------

-- The browser's own idea of an email address (the HTML "valid email
-- address"), with a dot in the domain required, at most 64 characters
-- before the @ and 254 in all. Nothing that can end a header or name a
-- second recipient (space, comma, angle brackets, quotes, control
-- characters) fits, which matters because the address becomes the
-- reply-to of the email sent to the team.
CREATE OR REPLACE FUNCTION private.valid_contact_email(value text)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  select value is not null
     and char_length(value) <= 254
     and char_length(split_part(value, '@', 1)) <= 64
     and value ~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$'
$$;
REVOKE ALL ON FUNCTION private.valid_contact_email(text)
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 2. The messages.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  subject text NOT NULL,
  sender_name text,
  sender_email text NOT NULL,
  body text NOT NULL,
  profile_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  handled_at timestamptz,
  CONSTRAINT contact_messages_subject_known
    CHECK (subject IN ('support', 'bug', 'suggestion', 'account', 'press', 'other')),
  CONSTRAINT contact_messages_name_shape
    CHECK (sender_name IS NULL OR (
      char_length(sender_name) BETWEEN 1 AND 80
      AND sender_name = btrim(sender_name, E' \t\n\r')
      AND sender_name !~ '[[:cntrl:]]'
    )),
  CONSTRAINT contact_messages_email_shape
    CHECK (private.valid_contact_email(sender_email)),
  -- Line breaks and tabs are part of a message; any other control character
  -- is not.
  CONSTRAINT contact_messages_body_shape
    CHECK (
      char_length(body) BETWEEN 10 AND 4000
      AND body = btrim(body, E' \t\n\r')
      AND translate(body, E'\t\n\r', '') !~ '[[:cntrl:]]'
    ),
  CONSTRAINT contact_messages_handled_after
    CHECK (handled_at IS NULL OR handled_at >= created_at)
);
-- The inbox: what is still open, newest first.
CREATE INDEX IF NOT EXISTS contact_messages_open_idx
  ON public.contact_messages (created_at DESC) WHERE handled_at IS NULL;
-- An account deletion sets its messages' profile_id to null by this index.
CREATE INDEX IF NOT EXISTS contact_messages_profile_idx
  ON public.contact_messages (profile_id) WHERE profile_id IS NOT NULL;
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

-- No policy: nobody reads or writes through RLS. The definer below writes
-- as the owner.
REVOKE ALL ON public.contact_messages
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. The ledger of the limits.
-- ---------------------------------------------------------------------------

-- One row per stored message, kept for 24 hours: the sender's bucket
-- (`profile:<id>` or `client:<key>`) and whether the sender was signed out,
-- for the ceiling all signed-out senders share. `private.rate_events` is
-- keyed by account and cannot hold a visitor who has none.
CREATE TABLE IF NOT EXISTS private.contact_rate_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sender_key text NOT NULL,
  anonymous boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS contact_rate_events_sender_idx
  ON private.contact_rate_events (sender_key, created_at);
CREATE INDEX IF NOT EXISTS contact_rate_events_created_idx
  ON private.contact_rate_events (created_at);
ALTER TABLE private.contact_rate_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON private.contact_rate_events
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. The one way in.
-- ---------------------------------------------------------------------------

/**
 * Stores a message for the team and returns its id.
 *
 * Refuses, before anything is counted or written:
 *  - 22023 `fields_invalid`, DETAIL `subject`, `name`, `email` or `message`;
 *  - 53400 `rate_limited`, HINT the seconds to wait, DETAIL the limit.
 * The sender's bucket is locked (an advisory lock for the transaction)
 * before counting, so two messages racing each other count each other
 * instead of both taking the last place. The ceiling shared by signed-out
 * senders is not under that lock and can be passed by the few messages
 * that arrive in the same instant; it is a backstop, not an allowance.
 */
CREATE OR REPLACE FUNCTION public.submit_contact_message(
  subject text,
  sender_name text,
  sender_email text,
  body text,
  client_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_variable
declare
  caller uuid := private.current_profile_id();
  clean_name text := nullif(btrim(sender_name, E' \t\n\r'), '');
  clean_email text := btrim(sender_email, E' \t\n\r');
  clean_body text := btrim(body, E' \t\n\r');
  bucket text;
  now_at timestamptz := clock_timestamp();
  recent integer;
  recent_oldest timestamptz;
  daily integer;
  daily_oldest timestamptz;
  crowd integer;
  crowd_oldest timestamptz;
  wait_seconds integer := 0;
  wait_said text;
  candidate integer;
  message_id uuid;
begin
  if subject is null
     or subject not in ('support', 'bug', 'suggestion', 'account', 'press', 'other') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'subject';
  end if;
  if clean_name is not null
     and (char_length(clean_name) > 80 or clean_name ~ '[[:cntrl:]]') then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'name';
  end if;
  if not private.valid_contact_email(clean_email) then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'email';
  end if;
  if clean_body is null
     or char_length(clean_body) not between 10 and 4000
     or translate(clean_body, E'\t\n\r', '') ~ '[[:cntrl:]]' then
    raise exception 'fields_invalid' using errcode = '22023', detail = 'message';
  end if;

  if caller is not null then
    bucket := 'profile:' || caller::text;
  elsif client_key is null then
    bucket := 'client:unknown';
  elsif client_key ~ '^[A-Za-z0-9_=+/.:-]{16,128}$' then
    bucket := 'client:' || client_key;
  else
    -- Not the visitor's input: the route derived it wrongly. Raised without
    -- a code the API speaks, so it answers `internal`.
    raise exception 'contact: client key malformed';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('uloggd:contact:' || bucket, 0));

  -- Rows past the longest window are of no further use to anyone, and
  -- dropping them here is what keeps the ledger bounded without a job. Any
  -- bucket's old rows go, a hundred at most (each message adds one), and a
  -- row another submission is already dropping is skipped rather than
  -- waited for, so two submissions never wait on each other here.
  delete from private.contact_rate_events e
   where e.id in (
     select old.id from private.contact_rate_events old
      where old.created_at <= now_at - interval '24 hours'
      limit 100
      for update skip locked
   );

  select count(*) filter (where e.created_at > now_at - interval '10 minutes'),
         min(e.created_at) filter (where e.created_at > now_at - interval '10 minutes'),
         count(*),
         min(e.created_at)
    into recent, recent_oldest, daily, daily_oldest
    from private.contact_rate_events e
   where e.sender_key = bucket
     and e.created_at > now_at - interval '24 hours';

  if daily >= 10 then
    candidate := greatest(1, ceil(extract(epoch from
      (daily_oldest + interval '24 hours' - now_at)))::integer);
    if candidate > wait_seconds then
      wait_seconds := candidate;
      wait_said := 'At most 10 messages in 24 hours.';
    end if;
  end if;
  if recent >= 3 then
    candidate := greatest(1, ceil(extract(epoch from
      (recent_oldest + interval '10 minutes' - now_at)))::integer);
    if candidate > wait_seconds then
      wait_seconds := candidate;
      wait_said := 'At most 3 messages in 10 minutes.';
    end if;
  end if;
  if caller is null then
    select count(*), min(e.created_at) into crowd, crowd_oldest
      from private.contact_rate_events e
     where e.anonymous and e.created_at > now_at - interval '1 hour';
    if crowd >= 30 then
      candidate := greatest(1, ceil(extract(epoch from
        (crowd_oldest + interval '1 hour' - now_at)))::integer);
      if candidate > wait_seconds then
        wait_seconds := candidate;
        wait_said := 'At most 30 messages an hour from senders who are not signed in.';
      end if;
    end if;
  end if;
  if wait_seconds > 0 then
    raise exception 'rate_limited' using errcode = '53400',
      detail = wait_said, hint = wait_seconds::text;
  end if;

  insert into public.contact_messages
    (subject, sender_name, sender_email, body, profile_id)
  values (subject, clean_name, clean_email, clean_body, caller)
  returning id into message_id;

  insert into private.contact_rate_events (sender_key, anonymous, created_at)
  values (bucket, caller is null, now_at);

  return message_id;
end;
$$;

REVOKE ALL ON FUNCTION public.submit_contact_message(text, text, text, text, text)
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT EXECUTE ON FUNCTION public.submit_contact_message(text, text, text, text, text)
  TO uloggd_anon, uloggd_authenticated;
