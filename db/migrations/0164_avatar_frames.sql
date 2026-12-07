-- The shop (Loja), phase 2: avatar frames. The owner approved the art and
-- the plan on 2026-12-06 ("pode ser, manda bala"); the design and the
-- reasons behind each number are in docs/architecture/shop.md, which this
-- file extends.
--
--  1. public.shop_items gains kind ('consumable' or 'frame') and
--     sold_until (when a seasonal item leaves the shop; null for always),
--     and eight frames, each owned once (hold_max 1):
--       frame-copper        4 copper   common
--       frame-arcade-pad    2 gold     rare
--       frame-pixel-hero    2 gold     rare
--       frame-neon          2 emerald  epic
--       frame-eternal-flame 2 emerald  epic
--       frame-goty-2026     3 gold     seasonal, sold until the end of
--                                      15 December 2026 in São Paulo
--       frame-diamond       2 diamond  legendary
--       frame-ruby-crown    1 ruby     legendary
--     The tier (common to legendary) is the build's word for the mineral's
--     rarity; the database only knows the price.
--  2. public.shop_cosmetics: what a person owns for good, one row per item,
--     bought or received as a gift. Written only by buy_shop_item.
--  3. profiles.avatar_frame: the frame a person wears, readable by everyone
--     (it is drawn around their avatar wherever it appears), written only
--     through public.set_avatar_frame, and held to what the person owns by
--     a trigger, so no path can equip a frame nobody bought. Losing the
--     item (it is never taken back today, but a deleted row would) takes
--     the frame off.
--  4. public.buy_shop_item buys frames: once each, for oneself or as a gift
--     to a mutual follow under the gift rules of 0163 (sending rules, 3 a
--     day), never after sold_until, and a gift is told as shop_gift. Its
--     signature, columns and every rule of 0163 are kept.
--  5. public.shop_catalogue answers frames with held 1 when owned and
--     already_owned as the reason, and leaves out what is no longer sold.
--     Same signature and columns.
--  6. The inventory lists frames under cosmetics (owned, bought or a gift
--     received; a gift sent under the category of what was given), and the
--     summary counts them. Same signatures and columns.
--  7. public.get_content_comments gains avatar_frame, last, so a thread
--     draws each author's frame. Dropped and created again in the same
--     transaction, as 0140 did, because its result changes; callers name
--     the columns they read, so the build before reads what it always did.
--
-- The build running before this one keeps working: it reads shop_catalogue
-- and the inventory through the item slugs it knows and leaves the others
-- out (isShopItem), so a frame is invisible there until the rollout ends;
-- it never reads avatar_frame or the new table. The new build's health
-- probe asks for public.set_avatar_frame(text).
--
-- Locks: shop_items gains two columns (a constant default, no rewrite);
-- profiles gains a nullable column and a foreign key added NOT VALID and
-- validated afterwards (every value is null), so writes to profiles wait
-- only for the brief ALTER; everything else is new or CREATE OR REPLACE.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS
-- before each constraint, policy and trigger, the catalogue upserted.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The catalogue: kinds, a sale's end, the frames.
-- ---------------------------------------------------------------------------

ALTER TABLE public.shop_items
  ADD COLUMN IF NOT EXISTS kind text DEFAULT 'consumable' NOT NULL;
ALTER TABLE public.shop_items
  ADD COLUMN IF NOT EXISTS sold_until timestamp with time zone;

ALTER TABLE public.shop_items DROP CONSTRAINT IF EXISTS shop_items_kind_check;
ALTER TABLE public.shop_items ADD CONSTRAINT shop_items_kind_check
  CHECK (kind IN ('consumable', 'frame'));
-- A frame is owned once: nothing about it is ever spent.
ALTER TABLE public.shop_items DROP CONSTRAINT IF EXISTS shop_items_frame_owned_once;
ALTER TABLE public.shop_items ADD CONSTRAINT shop_items_frame_owned_once
  CHECK (kind <> 'frame' OR hold_max = 1);

COMMENT ON COLUMN public.shop_items.kind IS 'consumable (spent: protections, repairs, rerolls) or frame (owned for good and worn around the avatar).';
COMMENT ON COLUMN public.shop_items.sold_until IS 'When a seasonal item leaves the shop; null while it is always sold. Owning one is never taken away.';

INSERT INTO public.shop_items (slug, mineral, price, hold_max, "position", kind, sold_until) VALUES
  ('frame-copper', 'COPPER', 4, 1, 10, 'frame', NULL),
  ('frame-arcade-pad', 'GOLD', 2, 1, 11, 'frame', NULL),
  ('frame-pixel-hero', 'GOLD', 2, 1, 12, 'frame', NULL),
  ('frame-neon', 'EMERALD', 2, 1, 13, 'frame', NULL),
  ('frame-eternal-flame', 'EMERALD', 2, 1, 14, 'frame', NULL),
  ('frame-goty-2026', 'GOLD', 3, 1, 15, 'frame',
    (timestamp '2026-12-16 00:00:00') AT TIME ZONE 'America/Sao_Paulo'),
  ('frame-diamond', 'DIAMOND', 2, 1, 16, 'frame', NULL),
  ('frame-ruby-crown', 'RUBY', 1, 1, 17, 'frame', NULL)
ON CONFLICT (slug) DO UPDATE
  SET mineral = excluded.mineral,
      price = excluded.price,
      hold_max = excluded.hold_max,
      "position" = excluded."position",
      kind = excluded.kind,
      sold_until = excluded.sold_until;

-- ---------------------------------------------------------------------------
-- 2. What a person owns for good.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shop_cosmetics (
  profile_id uuid NOT NULL,
  item text NOT NULL,
  purchase_id uuid,
  -- Who gave it, for a gift.
  gifted_by uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT shop_cosmetics_pkey PRIMARY KEY (profile_id, item),
  CONSTRAINT shop_cosmetics_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT shop_cosmetics_item_fkey FOREIGN KEY (item)
    REFERENCES public.shop_items(slug) ON UPDATE CASCADE,
  CONSTRAINT shop_cosmetics_purchase_id_fkey FOREIGN KEY (purchase_id)
    REFERENCES public.shop_purchases(id) ON DELETE SET NULL,
  CONSTRAINT shop_cosmetics_gifted_by_fkey FOREIGN KEY (gifted_by)
    REFERENCES public.profiles(id) ON DELETE SET NULL
);

COMMENT ON TABLE public.shop_cosmetics IS 'Cosmetics a person owns for good (avatar frames), bought or received as a gift, one row per item. Written only by buy_shop_item.';

-- The inbox finds a frame gift by its purchase.
CREATE INDEX IF NOT EXISTS shop_cosmetics_purchase_idx
  ON public.shop_cosmetics (purchase_id)
  WHERE purchase_id IS NOT NULL;

ALTER TABLE public.shop_cosmetics ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_cosmetics_owner_read ON public.shop_cosmetics;
CREATE POLICY shop_cosmetics_owner_read ON public.shop_cosmetics
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS shop_cosmetics_moderator_read ON public.shop_cosmetics;
CREATE POLICY shop_cosmetics_moderator_read ON public.shop_cosmetics
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));

REVOKE ALL ON TABLE public.shop_cosmetics FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.shop_cosmetics TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 3. The frame a person wears.
-- ---------------------------------------------------------------------------

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS avatar_frame text;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS profiles_avatar_frame_fkey;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_avatar_frame_fkey
  FOREIGN KEY (avatar_frame) REFERENCES public.shop_items(slug)
  ON UPDATE CASCADE ON DELETE SET NULL NOT VALID;
ALTER TABLE public.profiles VALIDATE CONSTRAINT profiles_avatar_frame_fkey;

COMMENT ON COLUMN public.profiles.avatar_frame IS 'The avatar frame worn (a shop item of kind frame the person owns), drawn around the avatar everywhere; null for none. Written only by public.set_avatar_frame.';

-- Everybody sees it: it is drawn wherever the avatar is.
GRANT SELECT (avatar_frame) ON public.profiles TO uloggd_anon, uloggd_authenticated;

-- Whatever writes the column, only a frame the person owns may be worn.
CREATE OR REPLACE FUNCTION private.check_avatar_frame()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  IF NEW.avatar_frame IS NOT NULL AND NOT EXISTS (
    SELECT 1
      FROM public.shop_cosmetics c
      JOIN public.shop_items i ON i.slug = c.item
     WHERE c.profile_id = NEW.id
       AND c.item = NEW.avatar_frame
       AND i.kind = 'frame'
  ) THEN
    RAISE EXCEPTION 'frame_not_owned' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION private.check_avatar_frame() FROM PUBLIC;

DROP TRIGGER IF EXISTS profiles_avatar_frame_owned ON public.profiles;
CREATE TRIGGER profiles_avatar_frame_owned
  BEFORE INSERT OR UPDATE OF avatar_frame ON public.profiles
  FOR EACH ROW
  WHEN (NEW.avatar_frame IS NOT NULL)
  EXECUTE FUNCTION private.check_avatar_frame();

-- A frame that is no longer owned is no longer worn.
CREATE OR REPLACE FUNCTION private.release_avatar_frame()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  UPDATE public.profiles
     SET avatar_frame = NULL
   WHERE id = OLD.profile_id
     AND avatar_frame = OLD.item;
  RETURN OLD;
END
$$;
REVOKE ALL ON FUNCTION private.release_avatar_frame() FROM PUBLIC;

DROP TRIGGER IF EXISTS shop_cosmetics_release_frame ON public.shop_cosmetics;
CREATE TRIGGER shop_cosmetics_release_frame
  AFTER DELETE ON public.shop_cosmetics
  FOR EACH ROW
  EXECUTE FUNCTION private.release_avatar_frame();

-- Wear a frame the caller owns, or none (null). Changing it is free and
-- may be done at any time.
CREATE OR REPLACE FUNCTION public.set_avatar_frame(frame text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  wanted text := frame;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  IF wanted IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM public.shop_items i WHERE i.slug = wanted AND i.kind = 'frame'
    ) THEN
      RAISE EXCEPTION 'unknown_item' USING ERRCODE = '22023',
        DETAIL = left(wanted, 40);
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.shop_cosmetics c WHERE c.profile_id = me AND c.item = wanted
    ) THEN
      RAISE EXCEPTION 'frame_not_owned' USING ERRCODE = '42501';
    END IF;
  END IF;
  UPDATE public.profiles SET avatar_frame = wanted WHERE id = me;
  RETURN wanted;
END
$$;
REVOKE ALL ON FUNCTION public.set_avatar_frame(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_avatar_frame(text) TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. Buying a frame.
-- ---------------------------------------------------------------------------

-- buy_shop_item as 0163 left it, with frames: the gift rule admits a frame,
-- a frame is refused once owned (already_owned, or recipient_owns for a
-- gift) and after its sold_until (sale_ended), and a bought frame is a row
-- of shop_cosmetics. The gift notice is written for any gift.
CREATE OR REPLACE FUNCTION public.buy_shop_item(
  item text,
  gift_to uuid DEFAULT NULL::uuid,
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
  -- A protection or a frame can be given; a swap and a repair are the
  -- buyer's own streak.
  if target is not null and chosen.slug <> 'streak-protection' and chosen.kind <> 'frame' then
    raise exception 'gift_not_allowed' using errcode = '22023';
  end if;
  if target is not null and target = caller then
    raise exception 'cannot_gift_self' using errcode = '22023';
  end if;
  if chosen.slug = 'mission-reroll' then
    if slot is null or slot < 1 or slot > 10 then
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
    select s.id, s.item, s.recipient_id,
           (select r."position" from public.mission_rerolls r where r.purchase_id = s.id) as slot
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
    -- (the protection or the frame), by this purchase.
    insert into public.notifications (recipient_id, actor_id, kind, target_id)
    values (target, caller, 'shop_gift', created);
  end if;

  return query select created, false;
end;
$function$;
REVOKE ALL ON FUNCTION public.buy_shop_item(text, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_shop_item(text, uuid, text, integer)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. The catalogue with frames.
-- ---------------------------------------------------------------------------

-- As 0163, plus frames: held is 1 for a frame the reader owns and the
-- reason already_owned, said before the trust reasons (a gift can reach an
-- account that may not buy yet, and owning it is what matters then). What
-- is no longer sold is left out.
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
  repair record;
  rerolled boolean;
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
  SELECT * INTO repair FROM private.mission_repair_check(me);
  rerolled := EXISTS (
    SELECT 1 FROM public.mission_rerolls r WHERE r.profile_id = me AND r.day = today
  );
  RETURN QUERY
    SELECT i.slug, i.mineral, i.price, i.hold_max, i."position",
           CASE
             WHEN i.slug = 'streak-protection' THEN streak_now.bought_held
             WHEN owned.item IS NOT NULL THEN 1
             ELSE 0
           END,
           CASE
             WHEN owned.item IS NOT NULL THEN 'already_owned'
             ELSE coalesce(
               trust.reason,
               CASE
                 WHEN i.slug = 'streak-protection' AND streak_now.bought_held >= i.hold_max THEN 'hold_limit'
                 WHEN i.slug = 'mission-reroll' AND rerolled THEN 'reroll_used'
                 WHEN i.slug = 'streak-repair' AND repair.reason IS NOT NULL THEN repair.reason
               END,
               CASE WHEN coalesce(bal.amount, 0) < i.price THEN 'insufficient_balance' END
             )
           END,
           CASE
             WHEN owned.item IS NOT NULL THEN NULL
             WHEN trust.reason IS NOT NULL THEN trust.available_at
             WHEN i.slug = 'streak-repair' THEN repair.available_at
           END
      FROM public.shop_items i
      LEFT JOIN public.profile_minerals(me) bal ON bal.mineral = i.mineral
      LEFT JOIN public.shop_cosmetics owned
        ON owned.profile_id = me AND owned.item = i.slug
     WHERE i.active
       AND (i.sold_until IS NULL OR i.sold_until > now())
     ORDER BY i."position";
END
$$;
REVOKE ALL ON FUNCTION public.shop_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shop_catalogue() TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 6. The inventory with frames.
-- ---------------------------------------------------------------------------

-- As 0163, plus each frame owned (cosmetics, available: owning one is
-- never spent), and a gift sent under the category of what was given.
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
  SELECT s.id, s.item,
         CASE WHEN i.kind = 'frame' THEN 'cosmetics' ELSE 'protections' END,
         'gift_sent', false, s.created_at,
         r.username::text, r.display_name::text, NULL::date,
         s.mineral, s.price, NULL::integer, NULL::text, NULL::text
    FROM public.shop_purchases s
    JOIN public.shop_items i ON i.slug = s.item
    LEFT JOIN public.profiles r ON r.id = s.recipient_id
   WHERE s.buyer_id = target AND s.recipient_id IS NOT NULL
  UNION ALL
  SELECT coalesce(rep.purchase_id, md5('repair:' || rep.profile_id || ':' || rep.day)::uuid),
         'streak-repair', 'repairs', 'used', false, rep.created_at,
         NULL::text, NULL::text, rep.day, s.mineral, s.price,
         rep.restored, NULL::text, NULL::text
    FROM public.mission_repairs rep
    LEFT JOIN public.shop_purchases s ON s.id = rep.purchase_id
   WHERE rep.profile_id = target
  UNION ALL
  SELECT coalesce(rr.purchase_id, md5('reroll:' || rr.profile_id || ':' || rr.day)::uuid),
         'mission-reroll', 'rerolls', 'used', false, rr.created_at,
         NULL::text, NULL::text, rr.day, s.mineral, s.price,
         NULL::integer, rr.from_slug, rr.to_slug
    FROM public.mission_rerolls rr
    LEFT JOIN public.shop_purchases s ON s.id = rr.purchase_id
   WHERE rr.profile_id = target
$$;
REVOKE ALL ON FUNCTION private.shop_inventory_entries(uuid) FROM PUBLIC;

-- As 0163, with cosmetics counted.
CREATE OR REPLACE FUNCTION public.my_shop_inventory_summary()
RETURNS TABLE(
  earned_held integer,
  earned_max integer,
  bought_held integer,
  bought_max integer,
  rerolled_today boolean,
  counts jsonb
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  me uuid := private.current_profile_id();
  today date := private.mission_day(now());
  s record;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM private.mission_streak_detail(me, today);
  earned_held := s.protections;
  earned_max := 2;
  bought_held := s.bought_held;
  SELECT i.hold_max INTO bought_max FROM public.shop_items i WHERE i.slug = 'streak-protection';
  rerolled_today := EXISTS (
    SELECT 1 FROM public.mission_rerolls r WHERE r.profile_id = me AND r.day = today
  );
  SELECT jsonb_build_object(
           'all', count(*),
           'protections', count(*) FILTER (WHERE e.category = 'protections'),
           'repairs', count(*) FILTER (WHERE e.category = 'repairs'),
           'rerolls', count(*) FILTER (WHERE e.category = 'rerolls'),
           'cosmetics', count(*) FILTER (WHERE e.category = 'cosmetics'),
           'available', count(*) FILTER (WHERE e.state = 'available'),
           'used', count(*) FILTER (WHERE e.state = 'used'),
           'gift_received', count(*) FILTER (WHERE e.gift_received),
           'gift_sent', count(*) FILTER (WHERE e.state = 'gift_sent')
         )
    INTO counts
    FROM private.shop_inventory_entries(me) e;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION public.my_shop_inventory_summary() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_shop_inventory_summary() TO uloggd_authenticated;


-- ---------------------------------------------------------------------------
-- 7. A comment thread carries each author's frame.
-- ---------------------------------------------------------------------------

-- As 0140 left it, with avatar_frame at the end.
DROP FUNCTION IF EXISTS public.get_content_comments(text, uuid);
CREATE OR REPLACE FUNCTION public.get_content_comments(target_type text, target_id uuid)
RETURNS TABLE(id uuid, public_id text, parent_id uuid, author_id uuid, body text, deleted_at timestamp with time zone, created_at timestamp with time zone, updated_at timestamp with time zone, username text, display_name text, avatar_url text, verified boolean, like_count bigint, liked_by_viewer boolean, contains_spoilers boolean, removed_by_staff boolean, author_spoilers boolean, staff_spoilers boolean, gif jsonb, avatar_frame text)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select comment.id, comment.public_id, comment.parent_id, comment.author_id,
    comment.body::text, comment.deleted_at, comment.created_at, comment.updated_at,
    author.username::text, author.display_name::text, author.avatar_url::text,
    author.verified, count(likes.profile_id)::bigint,
    coalesce(bool_or(likes.profile_id = private.current_profile_id()), false),
    comment.contains_spoilers, comment.removed_by_staff,
    comment.author_spoilers, comment.staff_spoilers, comment.gif,
    author.avatar_frame
  from public.content_comments comment
  join public.profiles author on author.id = comment.author_id
  left join public.content_likes likes
    on likes.content_type = 'content_comment' and likes.content_id = comment.id
  where comment.content_type = target_type and comment.content_id = target_id
    and public.content_comments_visible(target_type, target_id)
    and not public.author_hidden_from_viewer(comment.author_id)
  group by comment.id, author.username, author.display_name, author.avatar_url,
    author.verified, author.avatar_frame
  order by comment.created_at
$$;
REVOKE ALL ON FUNCTION public.get_content_comments(text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_content_comments(text, uuid)
  TO uloggd_anon, uloggd_authenticated, uloggd_backend;
