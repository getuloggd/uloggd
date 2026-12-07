-- The shop, phase 3: every item can be bought ahead and given. The owner,
-- 2026-12-07: "qualquer item da loja tem que ser possível comprar ou
-- presentear, não apenas 1 em especifico". Until now a mission swap and a
-- streak repair were bought on /missions and spent at once, so the shop
-- could neither keep one for later nor give one. The design is
-- docs/architecture/shop.md, which this file extends.
--
--  1. public.shop_held_items: a swap or a repair bought ahead or received
--     as a gift, held until it is used. Written only by the shop's
--     functions. mission-reroll may be held 5 at a time, streak-repair 2
--     (shop_items.hold_max, which until now was null for both: used at
--     once). The protection keeps its own table and its ceiling of 1.
--  2. private.shop_purchase(item, gift_to, request_key, mission_position,
--     keep): 0164's buy_shop_item, with every item giftable. A swap bought
--     with a mission's place, or a repair bought for oneself, without keep,
--     is spent at once exactly as before; a swap or a repair given, bought
--     with keep, or a swap bought without a place, is held. Every rule of
--     0163 and 0164 is kept: trust, the gift rules (mutual follows, the
--     sending refusals, 3 gifts a day), the balance under the lock,
--     idempotency by request_key, the frame's ownership and its sale's end.
--  3. public.buy_shop_item keeps its signature and answers through it with
--     keep false; public.buy_shop_item_kept(item, gift_to, request_key) is
--     the shop page's purchase, with keep true.
--  4. public.use_held_shop_item(item, request_key, mission_position) spends
--     the oldest held swap or repair under the same rules as a purchase
--     spent at once (a swap once a day, only a mission not done; a repair
--     only for a break that qualifies), with no mineral and no trust check:
--     what is held was paid for already, by the holder or by a friend.
--     none_held when there is nothing to spend. Idempotent by request_key.
--  5. public.my_held_shop_items(): what the caller holds of each item that
--     can be held, its ceiling, and why it cannot be used now (null when
--     it can), for /missions and the shop.
--  6. public.shop_catalogue answers held and hold_limit for the swap and
--     the repair as it does for the protection: buying from the shop now
--     keeps them. Same signature and columns.
--  7. The inventory lists what is held under its category (available), a
--     held item used under its category as before (used), with who gave
--     it; a gift sent goes under the category of what was given. Same
--     signatures and columns.
--
-- The build running before this one keeps working: it calls buy_shop_item
-- with the same four arguments and the same results (a swap with a place
-- and a repair for oneself are still spent at once), it never reads the
-- new table, and it draws the catalogue's swap and repair from /missions
-- as before. Only hold_max changes meaning for those two, read by nothing
-- of the old build's purchases. The new build's health probe asks for
-- public.use_held_shop_item(text, text, integer).
--
-- Locks: shop_items gets two rows updated; everything else is new or
-- CREATE OR REPLACE.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS
-- before each constraint and policy.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. What is held.
-- ---------------------------------------------------------------------------

UPDATE public.shop_items SET hold_max = 5 WHERE slug = 'mission-reroll' AND hold_max IS DISTINCT FROM 5;
UPDATE public.shop_items SET hold_max = 2 WHERE slug = 'streak-repair' AND hold_max IS DISTINCT FROM 2;

COMMENT ON COLUMN public.shop_items.hold_max IS 'How many bought or given and not spent one account may hold: 1 for the protection and each frame, 5 swaps, 2 repairs.';

CREATE TABLE IF NOT EXISTS public.shop_held_items (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  profile_id uuid NOT NULL,
  item text NOT NULL,
  purchase_id uuid,
  -- Who gave it, for a gift.
  gifted_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  -- When it was spent, and the request that spent it (for a retry).
  used_at timestamp with time zone,
  used_key text,
  CONSTRAINT shop_held_items_pkey PRIMARY KEY (id),
  CONSTRAINT shop_held_items_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT shop_held_items_item_fkey FOREIGN KEY (item)
    REFERENCES public.shop_items(slug) ON UPDATE CASCADE,
  CONSTRAINT shop_held_items_purchase_id_fkey FOREIGN KEY (purchase_id)
    REFERENCES public.shop_purchases(id) ON DELETE SET NULL,
  CONSTRAINT shop_held_items_gifted_by_fkey FOREIGN KEY (gifted_by)
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT shop_held_items_item_check CHECK (item IN ('mission-reroll', 'streak-repair')),
  CONSTRAINT shop_held_items_used_key_format CHECK (used_key IS NULL OR used_key ~ '^[A-Za-z0-9_-]{8,100}$'),
  CONSTRAINT shop_held_items_used_together CHECK (used_key IS NULL OR used_at IS NOT NULL)
);

COMMENT ON TABLE public.shop_held_items IS 'A mission swap or a streak repair bought ahead or received as a gift, held until it is used on /missions. Written only by the shop''s functions.';

-- What one person holds, oldest first: the ceiling, the next one to spend.
CREATE INDEX IF NOT EXISTS shop_held_items_unused_idx
  ON public.shop_held_items (profile_id, item, created_at)
  WHERE used_at IS NULL;
-- The inbox finds a gift by its purchase.
CREATE INDEX IF NOT EXISTS shop_held_items_purchase_idx
  ON public.shop_held_items (purchase_id)
  WHERE purchase_id IS NOT NULL;
-- A retry finds what it spent.
CREATE UNIQUE INDEX IF NOT EXISTS shop_held_items_used_key_idx
  ON public.shop_held_items (profile_id, used_key)
  WHERE used_key IS NOT NULL;

ALTER TABLE public.shop_held_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_held_items_owner_read ON public.shop_held_items;
CREATE POLICY shop_held_items_owner_read ON public.shop_held_items
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS shop_held_items_moderator_read ON public.shop_held_items;
CREATE POLICY shop_held_items_moderator_read ON public.shop_held_items
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));

REVOKE ALL ON TABLE public.shop_held_items FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.shop_held_items TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 2. A purchase.
-- ---------------------------------------------------------------------------

-- buy_shop_item as 0164 left it, with every item giftable and a swap or a
-- repair held when it is given, bought with keep, or (a swap) bought
-- without a place among today's missions.
CREATE OR REPLACE FUNCTION private.shop_purchase(
  item text,
  gift_to uuid,
  request_key text,
  mission_position integer,
  keep boolean
)
RETURNS TABLE(purchase_id uuid, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  wanted text := item;
  target uuid := gift_to;
  given_key text := request_key;
  slot integer := mission_position;
  today date := private.mission_day(now());
  rules record;
  chosen public.shop_items;
  owner uuid;
  locked integer;
  previous record;
  trust record;
  refusal record;
  repair record;
  held integer;
  balance bigint;
  plan text[];
  from_mission text;
  to_mission text;
  goal integer;
  progress bigint;
  gifts integer;
  retry_at timestamptz;
  created uuid;
  holding boolean;
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  -- As transfer_minerals: the balance and the ceilings are read after the
  -- lock, which only a statement snapshot taken after the wait sees past.
  if current_setting('transaction_isolation') = 'repeatable read' then
    raise exception 'purchase_isolation' using errcode = '25001';
  end if;

  select * into rules from private.shop_rules();

  -- Everything that needs no lock first.
  select * into chosen from public.shop_items i where i.slug = wanted and i.active;
  if chosen.slug is null then
    raise exception 'unknown_item' using errcode = '22023', detail = left(coalesce(wanted, ''), 40);
  end if;
  if given_key is not null and given_key !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'invalid_request_key' using errcode = '22023';
  end if;
  if target is not null and target = caller then
    raise exception 'cannot_gift_self' using errcode = '22023';
  end if;
  -- A swap or a repair is held unless it is bought for oneself to be spent
  -- now: a swap with its place, a repair without keep.
  holding := chosen.slug in ('mission-reroll', 'streak-repair') and (
    target is not null
    or coalesce(keep, false)
    or (chosen.slug = 'mission-reroll' and slot is null)
  );
  if chosen.slug = 'mission-reroll' and not holding then
    if slot < 1 or slot > 10 then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
  elsif slot is not null then
    raise exception 'invalid_position' using errcode = '22023';
  end if;

  -- The buyer, and a gift's recipient, lowest id first, as a send locks
  -- them: two purchases from one account, or two gifts to one person, are
  -- one after the other, and the balance and the ceilings below are read
  -- under the lock.
  select count(*) into locked from (
    select 1 from public.profiles p
     where p.id in (caller, coalesce(target, caller))
     order by p.id
       for no key update
  ) as held_rows;
  if locked < (case when target is null then 1 else 2 end) then
    raise exception 'recipient_not_found' using errcode = 'P0002';
  end if;

  -- The same request again answers with the purchase it already made,
  -- before any rule: the rules describe the account now, the answer is
  -- about a purchase that happened.
  if given_key is not null then
    -- The place matters only for a swap spent at once: a held one bought
    -- with this key and spent later is still the same purchase.
    select s.id, s.item, s.recipient_id,
           (select r."position" from public.mission_rerolls r
             where r.purchase_id = s.id
               and not exists (select 1 from public.shop_held_items h where h.purchase_id = s.id)) as slot
      into previous
      from public.shop_purchases s
     where s.buyer_id = caller and s.request_key = given_key;
    if previous.id is not null then
      if previous.item is distinct from chosen.slug
        or previous.recipient_id is distinct from target
        or (chosen.slug = 'mission-reroll' and previous.slot is distinct from slot)
      then
        raise exception 'request_key_reused' using errcode = '55006';
      end if;
      return query select previous.id, true;
      return;
    end if;
  end if;

  -- A seasonal item leaves the shop at sold_until. After the replay above:
  -- a purchase made before the end is still answered as made.
  if chosen.sold_until is not null and chosen.sold_until <= now() then
    raise exception 'sale_ended' using errcode = '55006',
      detail = to_char(chosen.sold_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
  end if;

  -- Only accounts the mineral rules trust, as for sending and for rewards.
  select * into trust from private.mission_reward_wait_for(caller);
  if trust.reason is not null then
    raise exception '%', trust.reason using errcode = '42501',
      detail = coalesce(to_char(trust.available_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '');
  end if;

  owner := coalesce(target, caller);

  if target is not null then
    -- A gift is contact: the sending rules (blocks either way, a suspended
    -- recipient, a private profile the buyer is not accepted by), and only
    -- between two people who follow each other.
    select * into refusal from private.mineral_transfer_refusal(caller, target);
    if refusal.reason is not null then
      raise exception '%', refusal.reason using
        errcode = case when refusal.reason = 'recipient_not_found' then 'P0002' else '42501' end;
    end if;
    if not exists (
      select 1 from public.follows f where f.follower_id = caller and f.following_id = target
    ) or not exists (
      select 1 from public.follows f where f.follower_id = target and f.following_id = caller
    ) then
      raise exception 'not_mutual' using errcode = '42501';
    end if;
    select count(*)::integer into gifts
      from public.shop_purchases s
     where s.buyer_id = caller and s.recipient_id is not null
       and s.created_at > now() - interval '1 day';
    if gifts >= rules.gifts_per_day then
      select s.created_at + interval '1 day' into retry_at
        from public.shop_purchases s
       where s.buyer_id = caller and s.recipient_id is not null
         and s.created_at > now() - interval '1 day'
       order by s.created_at, s.id
       offset gifts - rules.gifts_per_day
       limit 1;
      raise exception 'gift_limit' using errcode = '53400',
        hint = greatest(1, ceil(extract(epoch from retry_at - clock_timestamp())))::integer::text;
    end if;
  end if;

  if chosen.kind = 'frame' then
    -- Owned once, by the buyer or by the person it is for; the lock on that
    -- profile above keeps two purchases of it from both getting here.
    if exists (
      select 1 from public.shop_cosmetics c where c.profile_id = owner and c.item = chosen.slug
    ) then
      raise exception '%', case when target is null then 'already_owned' else 'recipient_owns' end
        using errcode = '55006';
    end if;
  elsif chosen.slug = 'streak-protection' then
    select d.bought_held into held from private.mission_streak_detail(owner, today) d;
    if held >= coalesce(chosen.hold_max, 1) then
      raise exception '%', case when target is null then 'hold_limit' else 'recipient_hold_limit' end
        using errcode = '55006', detail = coalesce(chosen.hold_max, 1)::text;
    end if;
  elsif holding then
    select count(*)::integer into held
      from public.shop_held_items h
     where h.profile_id = owner and h.item = chosen.slug and h.used_at is null;
    if held >= coalesce(chosen.hold_max, 1) then
      raise exception '%', case when target is null then 'hold_limit' else 'recipient_hold_limit' end
        using errcode = '55006', detail = coalesce(chosen.hold_max, 1)::text;
    end if;
  elsif chosen.slug = 'mission-reroll' then
    -- Heal what today already holds first, so nothing done before the swap
    -- is recorded after it and counted for the new mission.
    perform public.settle_my_missions();
    if exists (
      select 1 from public.mission_rerolls r where r.profile_id = caller and r.day = today
    ) then
      raise exception 'reroll_used' using errcode = '55006';
    end if;
    plan := private.ensure_mission_plan(today);
    if plan is null or slot > cardinality(plan) then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
    from_mission := plan[slot];
    select m.goal into goal from public.missions m where m.slug = from_mission;
    select count(*) into progress from public.mission_progress pr
     where pr.profile_id = caller and pr.day = today and pr.slug = from_mission;
    if progress >= coalesce(goal, 1) then
      raise exception 'mission_done' using errcode = '55006';
    end if;
    -- Fixed for the person and the day, so asking again cannot fish for an
    -- easier one.
    select m.slug into to_mission
      from public.missions m
     where m.active and not (m.slug = any (plan))
     order by md5(today::text || ':' || caller::text || ':' || m.slug), m.slug
     limit 1;
    if to_mission is null then
      raise exception 'no_other_mission' using errcode = '55006';
    end if;
  elsif chosen.slug = 'streak-repair' then
    perform public.settle_my_missions();
    select * into repair from private.mission_repair_check(caller);
    if repair.reason is not null then
      raise exception '%', repair.reason using errcode = '55006',
        detail = coalesce(to_char(repair.available_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '');
    end if;
  end if;

  -- The item's own mineral, as it is now under the lock.
  select coalesce(sum(h.amount), 0) into balance
    from public.profile_minerals(caller) h
   where h.mineral = chosen.mineral;
  if balance < chosen.price then
    raise exception 'insufficient_balance' using errcode = '22023', detail = chosen.mineral::text;
  end if;

  insert into public.shop_purchases (buyer_id, item, mineral, price, recipient_id, request_key)
  values (caller, chosen.slug, chosen.mineral, chosen.price, target, given_key)
  returning id into created;

  if chosen.kind = 'frame' then
    insert into public.shop_cosmetics (profile_id, item, purchase_id, gifted_by)
    values (owner, chosen.slug, created, case when target is null then null else caller end);
  elsif chosen.slug = 'streak-protection' then
    insert into public.shop_protections (profile_id, purchase_id, gifted_by, acquired_on)
    values (owner, created, case when target is null then null else caller end, today);
  elsif holding then
    insert into public.shop_held_items (profile_id, item, purchase_id, gifted_by)
    values (owner, chosen.slug, created, case when target is null then null else caller end);
  elsif chosen.slug = 'mission-reroll' then
    insert into public.mission_rerolls (profile_id, day, "position", from_slug, to_slug, purchase_id, created_at)
    values (caller, today, slot, from_mission, to_mission, created, clock_timestamp());
  elsif chosen.slug = 'streak-repair' then
    insert into public.mission_repairs (profile_id, day, purchase_id, restored)
    values (caller, repair.day, created, repair.restored);
    -- The streak goes on from here: a mark it now reaches is written now.
    perform private.record_mission_reached(caller);
  end if;

  if target is not null
    and public.notification_preference_enabled(target, 'shop_gift')
  then
    -- No title: the kind says what it was, and the inbox would quote one.
    -- The inbox reads what was given from the recipient's own row of it
    -- (the protection, the frame, the held swap or repair), by this
    -- purchase.
    insert into public.notifications (recipient_id, actor_id, kind, target_id)
    values (target, caller, 'shop_gift', created);
  end if;

  return query select created, false;
end;
$function$;
REVOKE ALL ON FUNCTION private.shop_purchase(text, uuid, text, integer, boolean) FROM PUBLIC;

-- The four arguments of 0163, answered as before: a swap with its place
-- and a repair for oneself are spent at once.
CREATE OR REPLACE FUNCTION public.buy_shop_item(
  item text,
  gift_to uuid DEFAULT NULL::uuid,
  request_key text DEFAULT NULL::text,
  mission_position integer DEFAULT NULL::integer
)
RETURNS TABLE(purchase_id uuid, replayed boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  select p.purchase_id, p.replayed
    from private.shop_purchase(item, gift_to, request_key, mission_position, false) p
$function$;
REVOKE ALL ON FUNCTION public.buy_shop_item(text, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_shop_item(text, uuid, text, integer)
  TO uloggd_authenticated, uloggd_backend;

-- The shop page's purchase: a swap or a repair is kept, for oneself or as
-- a gift; anything else is bought as buy_shop_item buys it.
CREATE OR REPLACE FUNCTION public.buy_shop_item_kept(
  item text,
  gift_to uuid DEFAULT NULL::uuid,
  request_key text DEFAULT NULL::text
)
RETURNS TABLE(purchase_id uuid, replayed boolean)
LANGUAGE sql
SECURITY DEFINER
SET search_path = ''
AS $function$
  select p.purchase_id, p.replayed
    from private.shop_purchase(item, gift_to, request_key, NULL::integer, true) p
$function$;
REVOKE ALL ON FUNCTION public.buy_shop_item_kept(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_shop_item_kept(text, uuid, text)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 3. Spending what is held.
-- ---------------------------------------------------------------------------

-- The oldest held swap or repair of the caller, spent under the rules of a
-- purchase spent at once; no mineral and no trust check, it was paid for.
-- The answer is the purchase that paid for it (null for none recorded).
CREATE OR REPLACE FUNCTION public.use_held_shop_item(
  item text,
  request_key text DEFAULT NULL::text,
  mission_position integer DEFAULT NULL::integer
)
RETURNS TABLE(purchase_id uuid, replayed boolean)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  wanted text := item;
  given_key text := request_key;
  slot integer := mission_position;
  today date := private.mission_day(now());
  token public.shop_held_items;
  previous public.shop_held_items;
  repair record;
  plan text[];
  from_mission text;
  to_mission text;
  goal integer;
  progress bigint;
begin
  if caller is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if current_setting('transaction_isolation') = 'repeatable read' then
    raise exception 'purchase_isolation' using errcode = '25001';
  end if;
  if wanted is null or wanted not in ('mission-reroll', 'streak-repair') then
    raise exception 'unknown_item' using errcode = '22023', detail = left(coalesce(wanted, ''), 40);
  end if;
  if given_key is not null and given_key !~ '^[A-Za-z0-9_-]{8,100}$' then
    raise exception 'invalid_request_key' using errcode = '22023';
  end if;
  if wanted = 'mission-reroll' then
    if slot is null or slot < 1 or slot > 10 then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
  elsif slot is not null then
    raise exception 'invalid_position' using errcode = '22023';
  end if;

  -- One spend at a time per person, as a purchase locks its buyer.
  perform 1 from public.profiles p where p.id = caller for no key update;

  if given_key is not null then
    select * into previous from public.shop_held_items h
     where h.profile_id = caller and h.used_key = given_key;
    if previous.id is not null then
      if previous.item is distinct from wanted
        or (
          wanted = 'mission-reroll'
          and (select r."position" from public.mission_rerolls r
                where r.profile_id = caller and r.purchase_id = previous.purchase_id
                limit 1) is distinct from slot
        )
      then
        raise exception 'request_key_reused' using errcode = '55006';
      end if;
      return query select previous.purchase_id, true;
      return;
    end if;
  end if;

  select * into token from public.shop_held_items h
   where h.profile_id = caller and h.item = wanted and h.used_at is null
   order by h.created_at, h.id
   limit 1
     for update;
  if token.id is null then
    raise exception 'none_held' using errcode = '55006';
  end if;

  if wanted = 'mission-reroll' then
    perform public.settle_my_missions();
    if exists (
      select 1 from public.mission_rerolls r where r.profile_id = caller and r.day = today
    ) then
      raise exception 'reroll_used' using errcode = '55006';
    end if;
    plan := private.ensure_mission_plan(today);
    if plan is null or slot > cardinality(plan) then
      raise exception 'invalid_position' using errcode = '22023';
    end if;
    from_mission := plan[slot];
    select m.goal into goal from public.missions m where m.slug = from_mission;
    select count(*) into progress from public.mission_progress pr
     where pr.profile_id = caller and pr.day = today and pr.slug = from_mission;
    if progress >= coalesce(goal, 1) then
      raise exception 'mission_done' using errcode = '55006';
    end if;
    select m.slug into to_mission
      from public.missions m
     where m.active and not (m.slug = any (plan))
     order by md5(today::text || ':' || caller::text || ':' || m.slug), m.slug
     limit 1;
    if to_mission is null then
      raise exception 'no_other_mission' using errcode = '55006';
    end if;
    insert into public.mission_rerolls (profile_id, day, "position", from_slug, to_slug, purchase_id, created_at)
    values (caller, today, slot, from_mission, to_mission, token.purchase_id, clock_timestamp());
  else
    perform public.settle_my_missions();
    select * into repair from private.mission_repair_check(caller);
    if repair.reason is not null then
      raise exception '%', repair.reason using errcode = '55006',
        detail = coalesce(to_char(repair.available_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'), '');
    end if;
    insert into public.mission_repairs (profile_id, day, purchase_id, restored)
    values (caller, repair.day, token.purchase_id, repair.restored);
    perform private.record_mission_reached(caller);
  end if;

  update public.shop_held_items h
     set used_at = clock_timestamp(), used_key = given_key
   where h.id = token.id;

  return query select token.purchase_id, false;
end;
$function$;
REVOKE ALL ON FUNCTION public.use_held_shop_item(text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.use_held_shop_item(text, text, integer)
  TO uloggd_authenticated, uloggd_backend;

-- What the caller holds of each item that can be held and spent later, its
-- ceiling, and why it cannot be used now (null when it can): reroll_used,
-- or the repair's own reasons (no_break, repair_recent, week_covered).
-- Using needs no mineral and no trust: what is held was paid for.
CREATE OR REPLACE FUNCTION public.my_held_shop_items()
RETURNS TABLE(
  item text,
  held integer,
  hold_max integer,
  use_reason text,
  use_available_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_column
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
  repair record;
  rerolled boolean;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO repair FROM private.mission_repair_check(me);
  rerolled := EXISTS (
    SELECT 1 FROM public.mission_rerolls r WHERE r.profile_id = me AND r.day = today
  );
  RETURN QUERY
    SELECT i.slug,
           (SELECT count(*)::integer FROM public.shop_held_items h
             WHERE h.profile_id = me AND h.item = i.slug AND h.used_at IS NULL),
           i.hold_max,
           CASE
             WHEN i.slug = 'mission-reroll' AND rerolled THEN 'reroll_used'
             WHEN i.slug = 'streak-repair' THEN repair.reason
           END,
           CASE WHEN i.slug = 'streak-repair' THEN repair.available_at END
      FROM public.shop_items i
     WHERE i.slug IN ('mission-reroll', 'streak-repair')
     ORDER BY i."position";
END
$$;
REVOKE ALL ON FUNCTION public.my_held_shop_items() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_held_shop_items() TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 4. The catalogue: buying from the shop keeps.
-- ---------------------------------------------------------------------------

-- As 0164, with the swap and the repair held as the protection is: held is
-- what the reader holds and hold_limit the reason at the ceiling. Whether
-- one can be used now is /missions' question (my_held_shop_items).
CREATE OR REPLACE FUNCTION public.shop_catalogue()
RETURNS TABLE(
  slug text,
  mineral public."MineralKind",
  price integer,
  hold_max integer,
  "position" integer,
  held integer,
  reason text,
  available_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_column
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
  trust record;
  streak_now record;
BEGIN
  IF me IS NULL THEN
    RETURN QUERY
      SELECT i.slug, i.mineral, i.price, i.hold_max, i."position", 0,
             'authentication_required'::text, NULL::timestamptz
        FROM public.shop_items i
       WHERE i.active
         AND (i.sold_until IS NULL OR i.sold_until > now())
       ORDER BY i."position";
    RETURN;
  END IF;
  SELECT * INTO trust FROM private.mission_reward_wait_for(me);
  SELECT * INTO streak_now FROM private.mission_streak_detail(me, today);
  RETURN QUERY
    WITH holding AS (
      SELECT h.item, count(*)::integer AS n
        FROM public.shop_held_items h
       WHERE h.profile_id = me AND h.used_at IS NULL
       GROUP BY h.item
    )
    SELECT i.slug, i.mineral, i.price, i.hold_max, i."position",
           CASE
             WHEN i.slug = 'streak-protection' THEN streak_now.bought_held
             WHEN owned.item IS NOT NULL THEN 1
             ELSE coalesce(kept.n, 0)
           END,
           CASE
             WHEN owned.item IS NOT NULL THEN 'already_owned'
             ELSE coalesce(
               trust.reason,
               CASE
                 WHEN i.slug = 'streak-protection' AND streak_now.bought_held >= i.hold_max THEN 'hold_limit'
                 WHEN i.slug IN ('mission-reroll', 'streak-repair') AND coalesce(kept.n, 0) >= i.hold_max THEN 'hold_limit'
               END,
               CASE WHEN coalesce(bal.amount, 0) < i.price THEN 'insufficient_balance' END
             )
           END,
           CASE
             WHEN owned.item IS NOT NULL THEN NULL
             WHEN trust.reason IS NOT NULL THEN trust.available_at
           END
      FROM public.shop_items i
      LEFT JOIN public.profile_minerals(me) bal ON bal.mineral = i.mineral
      LEFT JOIN public.shop_cosmetics owned
        ON owned.profile_id = me AND owned.item = i.slug
      LEFT JOIN holding kept ON kept.item = i.slug
     WHERE i.active
       AND (i.sold_until IS NULL OR i.sold_until > now())
     ORDER BY i."position";
END
$$;
REVOKE ALL ON FUNCTION public.shop_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shop_catalogue() TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 5. The inventory.
-- ---------------------------------------------------------------------------

-- As 0164, plus each swap or repair held and not used (available, under
-- its category), a used one received as a gift said so with who gave it
-- and without a price, and a gift sent under the category of what was
-- given.
CREATE OR REPLACE FUNCTION private.shop_inventory_entries(target uuid)
RETURNS TABLE(
  entry_id uuid,
  item text,
  category text,
  state text,
  gift_received boolean,
  at timestamp with time zone,
  counterpart_username text,
  counterpart_display_name text,
  used_on date,
  mineral public."MineralKind",
  price integer,
  restored integer,
  reroll_from text,
  reroll_to text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  WITH spent AS (
    SELECT u.id, u.day
      FROM private.mission_streak_detail(target, private.mission_day(now())) d
      CROSS JOIN LATERAL unnest(d.spent, d.spent_on) AS u(id, day)
  )
  SELECT p.id, 'streak-protection', 'protections',
         CASE WHEN coalesce(p.used_on, sp.day) IS NULL THEN 'available' ELSE 'used' END,
         p.gifted_by IS NOT NULL OR (s.id IS NOT NULL AND s.buyer_id <> target),
         p.created_at, g.username::text, g.display_name::text,
         coalesce(p.used_on, sp.day),
         CASE WHEN s.buyer_id = target THEN s.mineral END,
         CASE WHEN s.buyer_id = target THEN s.price END,
         NULL::integer, NULL::text, NULL::text
    FROM public.shop_protections p
    LEFT JOIN public.shop_purchases s ON s.id = p.purchase_id
    LEFT JOIN public.profiles g ON g.id = p.gifted_by
    LEFT JOIN spent sp ON sp.id = p.id
   WHERE p.profile_id = target
  UNION ALL
  SELECT coalesce(c.purchase_id, md5('cosmetic:' || c.profile_id || ':' || c.item)::uuid),
         c.item, 'cosmetics', 'available',
         c.gifted_by IS NOT NULL,
         c.created_at, g.username::text, g.display_name::text, NULL::date,
         CASE WHEN s.buyer_id = target THEN s.mineral END,
         CASE WHEN s.buyer_id = target THEN s.price END,
         NULL::integer, NULL::text, NULL::text
    FROM public.shop_cosmetics c
    LEFT JOIN public.shop_purchases s ON s.id = c.purchase_id
    LEFT JOIN public.profiles g ON g.id = c.gifted_by
   WHERE c.profile_id = target
  UNION ALL
  SELECT h.id, h.item,
         CASE WHEN h.item = 'mission-reroll' THEN 'rerolls' ELSE 'repairs' END,
         'available', h.gifted_by IS NOT NULL,
         h.created_at, g.username::text, g.display_name::text, NULL::date,
         CASE WHEN s.buyer_id = target THEN s.mineral END,
         CASE WHEN s.buyer_id = target THEN s.price END,
         NULL::integer, NULL::text, NULL::text
    FROM public.shop_held_items h
    LEFT JOIN public.shop_purchases s ON s.id = h.purchase_id
    LEFT JOIN public.profiles g ON g.id = h.gifted_by
   WHERE h.profile_id = target AND h.used_at IS NULL
  UNION ALL
  SELECT s.id, s.item,
         CASE
           WHEN i.kind = 'frame' THEN 'cosmetics'
           WHEN s.item = 'mission-reroll' THEN 'rerolls'
           WHEN s.item = 'streak-repair' THEN 'repairs'
           ELSE 'protections'
         END,
         'gift_sent', false, s.created_at,
         r.username::text, r.display_name::text, NULL::date,
         s.mineral, s.price, NULL::integer, NULL::text, NULL::text
    FROM public.shop_purchases s
    JOIN public.shop_items i ON i.slug = s.item
    LEFT JOIN public.profiles r ON r.id = s.recipient_id
   WHERE s.buyer_id = target AND s.recipient_id IS NOT NULL
  UNION ALL
  SELECT coalesce(rep.purchase_id, md5('repair:' || rep.profile_id || ':' || rep.day)::uuid),
         'streak-repair', 'repairs', 'used',
         s.buyer_id IS NOT NULL AND s.buyer_id <> target,
         rep.created_at,
         CASE WHEN s.buyer_id <> target THEN b.username::text END,
         CASE WHEN s.buyer_id <> target THEN b.display_name::text END,
         rep.day,
         CASE WHEN s.buyer_id = target THEN s.mineral END,
         CASE WHEN s.buyer_id = target THEN s.price END,
         rep.restored, NULL::text, NULL::text
    FROM public.mission_repairs rep
    LEFT JOIN public.shop_purchases s ON s.id = rep.purchase_id
    LEFT JOIN public.profiles b ON b.id = s.buyer_id
   WHERE rep.profile_id = target
  UNION ALL
  SELECT coalesce(rr.purchase_id, md5('reroll:' || rr.profile_id || ':' || rr.day)::uuid),
         'mission-reroll', 'rerolls', 'used',
         s.buyer_id IS NOT NULL AND s.buyer_id <> target,
         rr.created_at,
         CASE WHEN s.buyer_id <> target THEN b.username::text END,
         CASE WHEN s.buyer_id <> target THEN b.display_name::text END,
         rr.day,
         CASE WHEN s.buyer_id = target THEN s.mineral END,
         CASE WHEN s.buyer_id = target THEN s.price END,
         NULL::integer, rr.from_slug, rr.to_slug
    FROM public.mission_rerolls rr
    LEFT JOIN public.shop_purchases s ON s.id = rr.purchase_id
    LEFT JOIN public.profiles b ON b.id = s.buyer_id
   WHERE rr.profile_id = target
$$;
REVOKE ALL ON FUNCTION private.shop_inventory_entries(uuid) FROM PUBLIC;
