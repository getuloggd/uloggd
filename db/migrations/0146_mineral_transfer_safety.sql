-- Minerals changing hands, made safe enough to be worth having: the owner's
-- request of 2026-12-05 ("sistema de transferir minérios temos que melhorar
-- também, deixar mais seguro e tudo mais, e interessante também"). The threat
-- model this answers, and the reasons behind every number below, are in
-- docs/architecture/minerals.md.
--
--  1. private.mineral_transfer_rules(): the thresholds, in one place, read by
--     the send itself and by the allowance the dialog shows before it.
--  2. public.mineral_transfers grows what a send needs to be retried and
--     audited: request_key (the sender's idempotency key, unique per sender),
--     confirmed (the owner proved they were at the keyboard) and opened_at
--     (the recipient unwrapped it in the wallet; every transfer made before
--     this migration counts as opened). The two account columns become
--     ON DELETE SET NULL: a transfer is now permanent, so deleting an account
--     no longer takes back what it gave, refunds what it received, or leaves
--     a third account in debt for minerals that were passed on. The departed
--     sender's note goes with them, and a row left with neither account is
--     removed.
--  3. public.transfer_minerals(recipient, items, note, request_key): the one
--     way minerals move. It validates before it locks, locks both profiles in
--     a stable order (two people sending to each other at once cannot
--     deadlock), replays a request_key it has already seen instead of paying
--     twice, and refuses with stable codes (the exception's message is the
--     code; the API carries it as error.reason): the sender suspended, with
--     an unverified email, or younger than the minimum age; the recipient
--     themselves, missing, blocked either way, suspended, or private to the
--     sender; items that are not minerals or whole amounts above zero; more
--     than one send's ceiling; more than the balance; past the daily
--     ceilings (per sender, and per sender and recipient); and a large send
--     without a fresh proof of presence (uloggd.presence_verified, set by the
--     route only after src/server/api/presence.ts accepted it).
--  4. public.send_minerals(recipient, items, note) stays, as a thin wrapper
--     with no key, for the build that is still serving while this one rolls
--     out. It returns the same uuid; its refusals now carry the new codes
--     (the old client shows its generic "Could not send" for them).
--  5. public.mineral_transfer_allowance(recipient): what the caller may send
--     to that account right now, for the dialog.
--  6. public.open_mineral_gifts(gifts): the recipient marks received
--     transfers as unwrapped. Durable, so the reveal plays once across
--     devices and replicas.
--  7. Moderators read every transfer and its items (a SELECT policy each),
--     so a funnel or a note used for abuse is visible to moderation; the
--     pair still reads only their own, and nobody writes the tables directly.
--
-- The build running before this one keeps working: it calls send_minerals
-- with three named arguments (now the wrapper), reads the transfers with
-- inner joins (a row whose account was deleted drops out of its history,
-- which is what it showed before, when the cascade deleted it) and names no
-- new column.
--
-- Locks. The new columns are metadata only (nullable, or a constant
-- default). Replacing the two foreign keys validates them against
-- public.mineral_transfers, a table of a handful of rows, holding SHARE ROW
-- EXCLUSIVE on public.profiles for that moment.
--
-- Safe to run twice. Forward only.

-- 1. The thresholds.
--
-- Minerals come one per points threshold, on a curve that climbs (2 * (L - 1)
-- * L points for the L-th), so an active account holds a handful and the
-- busiest a few dozen. These keep a gift of a few minerals effortless and make
-- emptying somebody's wallet, or pouring many throwaway accounts into one, slow
-- and visible.
CREATE OR REPLACE FUNCTION private.mineral_transfer_rules()
RETURNS TABLE(
  min_account_age interval,
  per_transfer integer,
  confirm_from integer,
  day_minerals integer,
  day_transfers integer,
  pair_day_minerals integer,
  note_max integer
)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  select interval '7 days', 10, 5, 30, 10, 15, 140
$function$;

REVOKE ALL ON FUNCTION private.mineral_transfer_rules() FROM PUBLIC;

-- The presence proof, as the identity's other proofs are read
-- (private.current_mfa_verified, private.current_passkey_verified). Only the
-- transfer route sets it, inside its own transaction, after the password, a
-- code or a recent sign-in was accepted; a key never can.
CREATE OR REPLACE FUNCTION private.current_presence_verified()
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $function$
  SELECT coalesce(current_setting('uloggd.presence_verified', true) = 'true', false);
$function$;

REVOKE ALL ON FUNCTION private.current_presence_verified() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.current_presence_verified()
  TO uloggd_authenticated, uloggd_backend;

-- 2. The ledger.
ALTER TABLE public.mineral_transfers
  ADD COLUMN IF NOT EXISTS request_key text,
  ADD COLUMN IF NOT EXISTS confirmed boolean NOT NULL DEFAULT false;

-- Only when the column is new: run again, the backfill would unwrap the gifts
-- nobody has opened yet.
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'mineral_transfers'
       AND column_name = 'opened_at'
  ) THEN
    ALTER TABLE public.mineral_transfers ADD COLUMN opened_at timestamptz;
    UPDATE public.mineral_transfers SET opened_at = created_at;
  END IF;
END
$do$;

ALTER TABLE public.mineral_transfers
  DROP CONSTRAINT IF EXISTS mineral_transfers_request_key_check;
ALTER TABLE public.mineral_transfers
  ADD CONSTRAINT mineral_transfers_request_key_check
  CHECK (request_key IS NULL OR request_key ~ '^[A-Za-z0-9_-]{8,100}$');

CREATE UNIQUE INDEX IF NOT EXISTS mineral_transfers_request_key_idx
  ON public.mineral_transfers (sender_id, request_key)
  WHERE request_key IS NOT NULL;

-- The wallet asks for its unopened gifts on every visit of its owner.
CREATE INDEX IF NOT EXISTS mineral_transfers_unopened_idx
  ON public.mineral_transfers (recipient_id)
  WHERE opened_at IS NULL;

ALTER TABLE public.mineral_transfers
  ALTER COLUMN sender_id DROP NOT NULL,
  ALTER COLUMN recipient_id DROP NOT NULL;

ALTER TABLE public.mineral_transfers
  DROP CONSTRAINT IF EXISTS mineral_transfers_sender_id_fkey,
  ADD CONSTRAINT mineral_transfers_sender_id_fkey
    FOREIGN KEY (sender_id) REFERENCES public.profiles(id) ON DELETE SET NULL,
  DROP CONSTRAINT IF EXISTS mineral_transfers_recipient_id_fkey,
  ADD CONSTRAINT mineral_transfers_recipient_id_fkey
    FOREIGN KEY (recipient_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

-- A note is its author's words: when the sender's account goes, so does what
-- they wrote, and the recipient keeps the minerals.
CREATE OR REPLACE FUNCTION private.forget_departed_mineral_sender()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
begin
  if new.sender_id is null and old.sender_id is not null then
    new.note := null;
  end if;
  return new;
end;
$function$;
REVOKE ALL ON FUNCTION private.forget_departed_mineral_sender() FROM PUBLIC;

DROP TRIGGER IF EXISTS mineral_transfers_forget_sender ON public.mineral_transfers;
CREATE TRIGGER mineral_transfers_forget_sender
  BEFORE UPDATE OF sender_id ON public.mineral_transfers
  FOR EACH ROW EXECUTE FUNCTION private.forget_departed_mineral_sender();

-- Neither account left: nobody's balance reads the row any more.
CREATE OR REPLACE FUNCTION private.drop_orphan_mineral_transfer()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
begin
  delete from public.mineral_transfers where id = new.id;
  return null;
end;
$function$;
REVOKE ALL ON FUNCTION private.drop_orphan_mineral_transfer() FROM PUBLIC;

DROP TRIGGER IF EXISTS mineral_transfers_drop_orphan ON public.mineral_transfers;
CREATE TRIGGER mineral_transfers_drop_orphan
  AFTER UPDATE OF sender_id, recipient_id ON public.mineral_transfers
  FOR EACH ROW
  WHEN (new.sender_id IS NULL AND new.recipient_id IS NULL)
  EXECUTE FUNCTION private.drop_orphan_mineral_transfer();

-- The reasons a pair of accounts cannot exchange anything at all, before any
-- amount is looked at, first one found. Shared by the send and the allowance
-- so the dialog never promises what the send then refuses. Null is none;
-- available_at is when the reason lifts on its own (an account's age).
CREATE OR REPLACE FUNCTION private.mineral_transfer_refusal(sender uuid, target uuid)
RETURNS TABLE(reason text, available_at timestamptz)
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $function$
declare
  rules record;
  since timestamptz;
  verified boolean;
begin
  select * into rules from private.mineral_transfer_rules();

  if sender is null then
    return query select 'authentication_required'::text, null::timestamptz;
    return;
  end if;
  if target is null or target = sender then
    return query select 'cannot_send_to_self'::text, null::timestamptz;
    return;
  end if;
  if not exists (select 1 from public.profiles p where p.id = target) then
    return query select 'recipient_not_found'::text, null::timestamptz;
    return;
  end if;
  if exists (
    select 1 from public.profile_moderation_state s
     where s.profile_id = sender
       and (s.banned_until is null or s.banned_until > now())
  ) then
    return query select 'account_suspended'::text, null::timestamptz;
    return;
  end if;

  select p.created_at, coalesce(u.email_verified, false)
    into since, verified
    from public.profiles p
    left join uloggd_auth."user" u on u.id = p.id
   where p.id = sender;
  -- An address nobody confirmed is the cheapest thing a throwaway account has.
  if not coalesce(verified, false) then
    return query select 'email_unverified'::text, null::timestamptz;
    return;
  end if;
  -- A week is longer than a farm of new accounts is worth waiting for, and
  -- nothing to somebody who joined to stay.
  if since > now() - rules.min_account_age then
    return query select 'account_too_new'::text, since + rules.min_account_age;
    return;
  end if;

  -- A block is a statement about not wanting contact, either way, and an
  -- unsolicited gift with a note attached is contact.
  if public.users_blocked(sender, target) then
    return query select 'blocked'::text, null::timestamptz;
    return;
  end if;
  if exists (
    select 1 from public.profile_moderation_state s
     where s.profile_id = target
       and (s.banned_until is null or s.banned_until > now())
  ) then
    return query select 'recipient_unavailable'::text, null::timestamptz;
    return;
  end if;
  -- A private account takes contact from the people it accepted, as its
  -- profile does. profile_visible reads the caller's identity, which is the
  -- sender in every call this function gets.
  if not exists (
    select 1 from public.profiles p
     where p.id = target
       and (
         p.profile_visibility = 'EVERYONE'
         or exists (
           select 1 from public.follows f
            where f.follower_id = sender and f.following_id = target
         )
       )
  ) then
    return query select 'recipient_unavailable'::text, null::timestamptz;
    return;
  end if;

  return query select null::text, null::timestamptz;
end;
$function$;

-- Never granted: it takes any two accounts and would tell a stranger whether
-- they blocked each other. Only the two functions below call it, as owner.
REVOKE ALL ON FUNCTION private.mineral_transfer_refusal(uuid, uuid) FROM PUBLIC;

-- 3. The send.
CREATE OR REPLACE FUNCTION public.transfer_minerals(
  recipient uuid,
  items jsonb,
  note text DEFAULT NULL::text,
  request_key text DEFAULT NULL::text
)
RETURNS TABLE(transfer_id uuid, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  target uuid := recipient;
  given_items jsonb := items;
  given_note text := note;
  given_key text := request_key;
  proven boolean := private.current_presence_verified();
  rules record;
  wanted jsonb := '{}'::jsonb;
  entry record;
  amount integer;
  total integer := 0;
  has_ruby boolean := false;
  clean_note text;
  locked integer;
  previous record;
  previous_items jsonb;
  refusal record;
  short text;
  used_transfers integer;
  used_minerals integer;
  used_pair integer;
  retry_at timestamptz;
  created uuid;
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  -- The balance is read after the lock below, and only a statement snapshot
  -- taken after the wait sees what the other send just committed. Under
  -- REPEATABLE READ the snapshot is the transaction's first, so two sends
  -- could both pass. Every request runs READ COMMITTED; this keeps it so.
  if current_setting('transaction_isolation') = 'repeatable read' then
    raise exception 'transfer_isolation' using errcode = '25001';
  end if;

  select * into rules from private.mineral_transfer_rules();

  -- Everything that needs no lock first, so a malformed request never waits.
  if given_items is null or jsonb_typeof(given_items) <> 'object' then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  for entry in select e.key, e.value from jsonb_each(given_items) as e loop
    if not exists (
      select 1 from public.mineral_rates() as rate where rate.mineral::text = entry.key
    ) then
      raise exception 'invalid_items' using errcode = '22023', detail = left(entry.key, 40);
    end if;
    if jsonb_typeof(entry.value) <> 'number' or entry.value::text !~ '^[0-9]{1,6}$' then
      raise exception 'invalid_items' using errcode = '22023', detail = entry.key;
    end if;
    amount := entry.value::text::integer;
    if amount <= 0 then
      raise exception 'invalid_items' using errcode = '22023', detail = entry.key;
    end if;
    wanted := wanted || jsonb_build_object(entry.key, amount);
    total := total + amount;
    has_ruby := has_ruby or entry.key = 'RUBY';
  end loop;
  if total = 0 then
    raise exception 'invalid_items' using errcode = '22023';
  end if;
  if total > rules.per_transfer then
    raise exception 'too_many_minerals' using errcode = '22023',
      detail = rules.per_transfer::text;
  end if;

  -- One line, trimmed, at most note_max characters, with no control or
  -- direction-override characters and no links: the note reaches somebody who
  -- did not ask for it, inside a notification, which is what a spammer wants.
  clean_note := nullif(btrim(regexp_replace(coalesce(given_note, ''), '\s+', ' ', 'g')), '');
  if clean_note is not null then
    if char_length(clean_note) > rules.note_max
      or clean_note ~ '[[:cntrl:]]'
      or clean_note ~ '[\u200E\u200F\u202A-\u202E\u2066-\u2069]'
    then
      raise exception 'invalid_note' using errcode = '22023',
        detail = rules.note_max::text;
    end if;
    if clean_note ~* '(https?://|www\.|[[:alnum:]-]+\.(com|net|org|io|gg|me|ly|br|xyz|app|dev|link|site|shop|online|store|ru|tk|co|info|biz|top|click|gift)(\M|/))' then
      raise exception 'note_links' using errcode = '22023';
    end if;
  end if;

  if given_key is not null and given_key !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'invalid_request_key' using errcode = '22023';
  end if;

  if target is null or target = caller then
    raise exception 'cannot_send_to_self' using errcode = '22023';
  end if;

  -- Both accounts, lowest id first, whichever of the two is sending: a send
  -- from A to B and one from B to A at the same moment take the same row
  -- first, so one waits for the other instead of each holding what the other
  -- needs. Every later read of the sender's balance and of their recent sends
  -- happens under this lock, so two sends from one account are one after the
  -- other. NO KEY UPDATE, so the rows other tables point at stay referable
  -- (a like, a follow) while this runs.
  select count(*) into locked from (
    select 1 from public.profiles p
     where p.id in (caller, target)
     order by p.id
       for no key update
  ) as held;
  if locked < 2 then
    raise exception 'recipient_not_found' using errcode = 'P0002';
  end if;

  -- The same request again (a retry after a timeout, a second tap, a second
  -- tab) answers with the transfer it already made. Checked before any rule,
  -- because the rules describe the account now and the answer is about a
  -- send that already happened. The same key for a different send is a
  -- client bug worth hearing about, not something to guess at.
  if given_key is not null then
    select t.id, t.recipient_id, t.note into previous
      from public.mineral_transfers t
     where t.sender_id = caller and t.request_key = given_key;
    if previous.id is not null then
      select coalesce(jsonb_object_agg(i.mineral::text, i.amount), '{}'::jsonb)
        into previous_items
        from public.mineral_transfer_items i
       where i.transfer_id = previous.id;
      if previous.recipient_id is distinct from target
        or previous_items <> wanted
        or previous.note is distinct from clean_note
      then
        raise exception 'request_key_reused' using errcode = '55006';
      end if;
      return query select previous.id, true;
      return;
    end if;
  end if;

  select * into refusal from private.mineral_transfer_refusal(caller, target);
  if refusal.reason is not null then
    raise exception '%', refusal.reason using
      errcode = case
        when refusal.reason in ('cannot_send_to_self') then '22023'
        when refusal.reason = 'recipient_not_found' then 'P0002'
        else '42501'
      end,
      detail = coalesce(to_char(refusal.available_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '');
  end if;

  -- All or nothing: the first mineral that is short names the refusal, and
  -- nothing of the send happens. Sending the affordable half would leave the
  -- sender believing something else happened.
  select w.key into short
    from jsonb_each_text(wanted) as w
    left join public.profile_minerals(caller) as held
      on held.mineral::text = w.key
   where coalesce(held.amount, 0) < w.value::integer
   order by coalesce(held.rank, 0)
   limit 1;
  if short is not null then
    raise exception 'insufficient_balance' using errcode = '22023', detail = short;
  end if;

  -- Rolling day windows, so there is no midnight to line a burst up against
  -- and no time zone to argue about. The wait in the hint is exact: the
  -- moment enough of the window's own sends have aged out of it.
  select count(*)::integer, coalesce(sum(sent.amount), 0)::integer
    into used_transfers, used_minerals
    from public.mineral_transfers t
    cross join lateral (
      select sum(i.amount) as amount
        from public.mineral_transfer_items i
       where i.transfer_id = t.id
    ) as sent
   where t.sender_id = caller
     and t.created_at > now() - interval '1 day';

  if used_transfers >= rules.day_transfers then
    select t.created_at + interval '1 day' into retry_at
      from public.mineral_transfers t
     where t.sender_id = caller
       and t.created_at > now() - interval '1 day'
     order by t.created_at, t.id
     offset used_transfers - rules.day_transfers
     limit 1;
    raise exception 'transfer_limit' using errcode = '53400',
      hint = greatest(1, ceil(extract(epoch from retry_at - clock_timestamp())))::integer::text;
  end if;

  if used_minerals + total > rules.day_minerals then
    select aged.created_at + interval '1 day' into retry_at
      from (
        select t.created_at,
               sum(sent.amount) over (order by t.created_at, t.id) as gone
          from public.mineral_transfers t
          cross join lateral (
            select sum(i.amount) as amount
              from public.mineral_transfer_items i
             where i.transfer_id = t.id
          ) as sent
         where t.sender_id = caller
           and t.created_at > now() - interval '1 day'
      ) as aged
     where used_minerals - aged.gone + total <= rules.day_minerals
     order by aged.created_at
     limit 1;
    raise exception 'daily_limit' using errcode = '53400',
      hint = greatest(1, ceil(extract(epoch from coalesce(retry_at, now() + interval '1 day') - clock_timestamp())))::integer::text;
  end if;

  select coalesce(sum(i.amount), 0)::integer into used_pair
    from public.mineral_transfers t
    join public.mineral_transfer_items i on i.transfer_id = t.id
   where t.sender_id = caller
     and t.recipient_id = target
     and t.created_at > now() - interval '1 day';

  if used_pair + total > rules.pair_day_minerals then
    select aged.created_at + interval '1 day' into retry_at
      from (
        select t.created_at,
               sum(sent.amount) over (order by t.created_at, t.id) as gone
          from public.mineral_transfers t
          cross join lateral (
            select sum(i.amount) as amount
              from public.mineral_transfer_items i
             where i.transfer_id = t.id
          ) as sent
         where t.sender_id = caller
           and t.recipient_id = target
           and t.created_at > now() - interval '1 day'
      ) as aged
     where used_pair - aged.gone + total <= rules.pair_day_minerals
     order by aged.created_at
     limit 1;
    raise exception 'pair_limit' using errcode = '53400',
      hint = greatest(1, ceil(extract(epoch from coalesce(retry_at, now() + interval '1 day') - clock_timestamp())))::integer::text;
  end if;

  -- Last, so somebody asked for their password is never then told the send
  -- was over a limit anyway. A ruby is the rarest thing uloggd hands out (two
  -- draws in a thousand): one alone is worth asking about.
  if (total >= rules.confirm_from or has_ruby) and not proven then
    raise exception 'confirmation_required' using errcode = '42501',
      detail = rules.confirm_from::text;
  end if;

  insert into public.mineral_transfers (sender_id, recipient_id, note, request_key, confirmed)
  values (caller, target, clean_note, given_key, proven)
  returning id into created;

  insert into public.mineral_transfer_items (transfer_id, mineral, amount)
  select created, w.key::public."MineralKind", w.value::integer
    from jsonb_each_text(wanted) as w;

  -- Told, not discovered. Receiving something has to arrive as news rather
  -- than be found by chance on a page nobody reloads.
  insert into public.notifications (recipient_id, actor_id, kind, target_id, target_title)
  values (target, caller, 'mineral_transfer', created, total::text);

  return query select created, false;
end;
$function$;

REVOKE ALL ON FUNCTION public.transfer_minerals(uuid, jsonb, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.transfer_minerals(uuid, jsonb, text, text)
  TO uloggd_authenticated, uloggd_backend;

-- 4. The previous build's entry point, until the release after this one.
CREATE OR REPLACE FUNCTION public.send_minerals(recipient uuid, items jsonb, note text DEFAULT NULL::text)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  select sent.transfer_id
    from public.transfer_minerals(recipient, items, note, null) as sent
$function$;

REVOKE ALL ON FUNCTION public.send_minerals(uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_minerals(uuid, jsonb, text)
  TO uloggd_authenticated, uloggd_backend;

-- 5. What the caller may send to that account right now. Advice for the
-- dialog only: the send reads everything again under its lock.
CREATE OR REPLACE FUNCTION public.mineral_transfer_allowance(recipient uuid)
RETURNS TABLE(
  reason text,
  available_at timestamptz,
  per_transfer integer,
  confirm_from integer,
  day_minerals_left integer,
  day_transfers_left integer,
  pair_minerals_left integer,
  note_max integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  target uuid := recipient;
  rules record;
  refusal record;
  sent_count integer;
  sent_sum integer;
  pair_sum integer;
  oldest timestamptz;
  pair_oldest timestamptz;
  day_left integer;
  count_left integer;
  pair_left integer;
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  select * into rules from private.mineral_transfer_rules();
  select * into refusal from private.mineral_transfer_refusal(caller, target);

  select count(*)::integer, coalesce(sum(sent.amount), 0)::integer, min(t.created_at)
    into sent_count, sent_sum, oldest
    from public.mineral_transfers t
    cross join lateral (
      select sum(i.amount) as amount
        from public.mineral_transfer_items i
       where i.transfer_id = t.id
    ) as sent
   where t.sender_id = caller
     and t.created_at > now() - interval '1 day';

  select coalesce(sum(i.amount), 0)::integer, min(t.created_at)
    into pair_sum, pair_oldest
    from public.mineral_transfers t
    join public.mineral_transfer_items i on i.transfer_id = t.id
   where t.sender_id = caller
     and t.recipient_id = target
     and t.created_at > now() - interval '1 day';

  day_left := greatest(0, rules.day_minerals - sent_sum);
  count_left := greatest(0, rules.day_transfers - sent_count);
  pair_left := greatest(0, rules.pair_day_minerals - pair_sum);

  return query select
    coalesce(
      refusal.reason,
      case
        when count_left = 0 then 'transfer_limit'
        when day_left = 0 then 'daily_limit'
        when pair_left = 0 then 'pair_limit'
      end
    ),
    case
      when refusal.reason is not null then refusal.available_at
      when count_left = 0 or day_left = 0 then oldest + interval '1 day'
      when pair_left = 0 then pair_oldest + interval '1 day'
    end,
    rules.per_transfer,
    rules.confirm_from,
    day_left,
    count_left,
    pair_left,
    rules.note_max;
end;
$function$;

REVOKE ALL ON FUNCTION public.mineral_transfer_allowance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mineral_transfer_allowance(uuid)
  TO uloggd_authenticated, uloggd_backend;

-- 6. Unwrapping. Only the recipient's own, only once; null opens them all.
CREATE OR REPLACE FUNCTION public.open_mineral_gifts(gifts uuid[] DEFAULT NULL::uuid[])
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  chosen uuid[] := gifts;
  opened integer;
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  update public.mineral_transfers t
     set opened_at = clock_timestamp()
   where t.recipient_id = caller
     and t.opened_at is null
     and (chosen is null or t.id = any(chosen));
  get diagnostics opened = row_count;
  return opened;
end;
$function$;

REVOKE ALL ON FUNCTION public.open_mineral_gifts(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_mineral_gifts(uuid[])
  TO uloggd_authenticated, uloggd_backend;

-- 7. Moderation reads the ledger.
DROP POLICY IF EXISTS mineral_transfers_moderator_read ON public.mineral_transfers;
CREATE POLICY mineral_transfers_moderator_read ON public.mineral_transfers
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));

DROP POLICY IF EXISTS mineral_transfer_items_moderator_read ON public.mineral_transfer_items;
CREATE POLICY mineral_transfer_items_moderator_read ON public.mineral_transfer_items
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));
