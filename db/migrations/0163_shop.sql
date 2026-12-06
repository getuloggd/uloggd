-- The shop (Loja), phase 1: consumable items paid in minerals. The owner
-- approved the plan on 2026-12-06; the design and every reason behind a
-- number below are in docs/architecture/shop.md, which extends minerals.md
-- and missions.md.
--
--  1. public.shop_items: the catalogue, three consumables, each priced in
--     one mineral: streak-protection (2 copper), mission-reroll (1 copper),
--     streak-repair (1 gold). Public.
--  2. public.shop_purchases: what was bought, one row per purchase, with
--     the mineral and the price paid then. The second outgoing ledger beside
--     public.mineral_transfers: public.profile_minerals now subtracts it.
--     Nobody writes it directly; only public.buy_shop_item inserts, as owner.
--  3. What a purchase leaves behind, each a row the mission streak reads:
--     - public.shop_protections: a bought protection, the day it was
--       acquired and, once recorded, the day it covered (used_on);
--     - public.mission_repairs: a broken streak restored, by its missed day;
--     - public.mission_rerolls: one of today's three swapped, once a day.
--  4. private.mission_streak_detail(target, today): the mission streak as
--     before, plus bought protections (earned ones first, only days from
--     the purchase on), repaired days, and a shared ceiling of one bought
--     cover (a bought protection or a repair) per São Paulo week; it also
--     says what a held bought protection could still cover and the latest
--     break. private.mission_streak keeps its signature and columns and now
--     answers from it, so the profile streak, the ranking, the streak marks
--     (and the mission-streak badges they award), the rewards and the
--     notices all count bought covers with no change of their own.
--  5. private.refresh_mission_days reads each person's plan: the day's three
--     with a rerolled position swapped, the new mission counted only from
--     occurrences recorded after the swap.
--  6. public.buy_shop_item(item, gift_to, request_key, mission_position):
--     the one way to buy. It validates before it locks, locks the profiles
--     as transfer_minerals does (lowest id first, FOR NO KEY UPDATE),
--     refuses REPEATABLE READ, replays a request_key it has seen, trusts
--     only accounts the mineral rules trust, checks the balance of the
--     item's own mineral, and applies the item's ceilings. A gift (a
--     streak-protection only) goes to somebody who follows the buyer back,
--     under the sending rules (blocks either way, suspension, a private
--     profile), at most 3 a day, and is told as shop_gift.
--  7. Reads for the build: public.shop_catalogue(), public.my_shop_protections(),
--     public.my_shop_purchases(), public.my_mission_plan(),
--     public.my_mission_streak_extras() (the repair offer, the bought
--     protections held and whether today's swap was used), and the
--     inventory: public.my_shop_inventory(...) (one page, filtered by
--     category, state and a search, newest first or by name, keyed for
--     the next page) and public.my_shop_inventory_summary() (the
--     protections held against their ceilings and the count per filter),
--     both over private.shop_inventory_entries.
--  8. notify_mission_streak_risk and mission_following_ranking look back
--     a week instead of three days (a streak alive can now have more
--     covered days), and the risk notice counts a held bought protection.
--  9. shop_gift: notifications_kind_check keeps every kind before it (as
--     0160 left it, mission_streak_risk and mission_reward included) and the
--     preference function answers it, always on, as mineral_transfer is.
--
-- The build running before this one keeps working: it reads balances only
-- through public.profile_minerals (now net of purchases, so its wallet, its
-- send dialog and transfer_minerals see the right amounts), it never reads
-- the new tables or calls the new functions, and every function restated
-- here keeps its signature and columns. Its own /missions computes the
-- streak in TypeScript from mission_days and reads the shared plan, so a
-- person who bought a cover or a reroll on the new build sees, on a
-- replica still on the old one, the streak and the missions as they were
-- before buying until the rollout ends; the profile, the ranking, the
-- marks and the notices are counted in SQL and are right at once. A
-- shop_gift reaching its inbox reads as a generic update.
--
-- Locks: new tables; the notification CHECK is replaced NOT VALID, as 0160
-- left it; everything else is CREATE OR REPLACE.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS
-- before each constraint and policy, the catalogue upserted.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. The catalogue.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shop_items (
  slug text NOT NULL,
  mineral public."MineralKind" NOT NULL,
  price integer NOT NULL,
  -- How many bought and not spent one account may hold; null when the item
  -- is used the moment it is bought.
  hold_max integer,
  "position" integer NOT NULL,
  active boolean DEFAULT true NOT NULL,
  CONSTRAINT shop_items_pkey PRIMARY KEY (slug),
  CONSTRAINT shop_items_slug_format CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 40),
  CONSTRAINT shop_items_price_positive CHECK (price BETWEEN 1 AND 100),
  CONSTRAINT shop_items_hold_max_range CHECK (hold_max IS NULL OR hold_max BETWEEN 1 AND 10)
);

COMMENT ON TABLE public.shop_items IS 'The shop catalogue: each item, the mineral it is priced in and the price. Names, rules in words and art live in the build (src/features/shop).';

INSERT INTO public.shop_items (slug, mineral, price, hold_max, "position") VALUES
  ('streak-protection', 'COPPER', 2, 1, 1),
  ('mission-reroll', 'COPPER', 1, NULL, 2),
  ('streak-repair', 'GOLD', 1, NULL, 3)
ON CONFLICT (slug) DO UPDATE
  SET mineral = excluded.mineral,
      price = excluded.price,
      hold_max = excluded.hold_max,
      "position" = excluded."position";

ALTER TABLE public.shop_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_items_public_read ON public.shop_items;
CREATE POLICY shop_items_public_read ON public.shop_items
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (true);

REVOKE ALL ON TABLE public.shop_items FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.shop_items TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 2. The ledger.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shop_purchases (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  buyer_id uuid NOT NULL,
  item text NOT NULL,
  -- What was paid, as it was then: a later price change never moves a
  -- balance that was already spent.
  mineral public."MineralKind" NOT NULL,
  price integer NOT NULL,
  -- A gift's recipient; null when the buyer bought for themselves.
  recipient_id uuid,
  request_key text,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT shop_purchases_pkey PRIMARY KEY (id),
  CONSTRAINT shop_purchases_buyer_id_fkey FOREIGN KEY (buyer_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT shop_purchases_recipient_id_fkey FOREIGN KEY (recipient_id)
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT shop_purchases_item_fkey FOREIGN KEY (item)
    REFERENCES public.shop_items(slug) ON UPDATE CASCADE,
  CONSTRAINT shop_purchases_price_positive CHECK (price >= 1),
  CONSTRAINT shop_purchases_not_self CHECK (recipient_id IS NULL OR recipient_id <> buyer_id),
  CONSTRAINT shop_purchases_request_key_check CHECK (request_key IS NULL OR request_key ~ '^[A-Za-z0-9_-]{8,100}$')
);

COMMENT ON TABLE public.shop_purchases IS 'Minerals spent in the shop, one row per purchase with the mineral and price paid. Written only by buy_shop_item; subtracted by profile_minerals.';

CREATE INDEX IF NOT EXISTS shop_purchases_buyer_idx
  ON public.shop_purchases (buyer_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS shop_purchases_request_key_idx
  ON public.shop_purchases (buyer_id, request_key)
  WHERE request_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS shop_purchases_recipient_idx
  ON public.shop_purchases (recipient_id)
  WHERE recipient_id IS NOT NULL;

ALTER TABLE public.shop_purchases ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_purchases_owner_read ON public.shop_purchases;
CREATE POLICY shop_purchases_owner_read ON public.shop_purchases
  FOR SELECT TO uloggd_authenticated
  USING (buyer_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS shop_purchases_moderator_read ON public.shop_purchases;
CREATE POLICY shop_purchases_moderator_read ON public.shop_purchases
  FOR SELECT TO uloggd_authenticated
  USING ((SELECT private.is_moderator()));

REVOKE ALL ON TABLE public.shop_purchases FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.shop_purchases TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 3. What a purchase leaves.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.shop_protections (
  id uuid DEFAULT gen_random_uuid() NOT NULL,
  profile_id uuid NOT NULL,
  purchase_id uuid,
  -- Who gave it, for a gift.
  gifted_by uuid,
  -- The São Paulo day it was bought: it covers missed days from then on.
  acquired_on date NOT NULL,
  -- The missed day it covered, recorded once that day is settled.
  used_on date,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT shop_protections_pkey PRIMARY KEY (id),
  CONSTRAINT shop_protections_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT shop_protections_purchase_id_fkey FOREIGN KEY (purchase_id)
    REFERENCES public.shop_purchases(id) ON DELETE SET NULL,
  CONSTRAINT shop_protections_gifted_by_fkey FOREIGN KEY (gifted_by)
    REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT shop_protections_used_after CHECK (used_on IS NULL OR used_on >= acquired_on)
);

COMMENT ON TABLE public.shop_protections IS 'A bought (or gifted) streak protection: the day it was acquired and the missed day it covered. Read by private.mission_streak_detail.';

CREATE INDEX IF NOT EXISTS shop_protections_profile_idx
  ON public.shop_protections (profile_id, acquired_on);

CREATE TABLE IF NOT EXISTS public.mission_repairs (
  profile_id uuid NOT NULL,
  -- The missed day that broke the streak, covered from now on.
  day date NOT NULL,
  purchase_id uuid,
  -- How long the streak was when it broke.
  restored integer NOT NULL,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_repairs_pkey PRIMARY KEY (profile_id, day),
  CONSTRAINT mission_repairs_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_repairs_purchase_id_fkey FOREIGN KEY (purchase_id)
    REFERENCES public.shop_purchases(id) ON DELETE SET NULL,
  CONSTRAINT mission_repairs_restored_positive CHECK (restored >= 1)
);

COMMENT ON TABLE public.mission_repairs IS 'A broken mission streak restored with a streak-repair: the missed day is covered. Read by private.mission_streak_detail.';

CREATE INDEX IF NOT EXISTS mission_repairs_created_idx
  ON public.mission_repairs (profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.mission_rerolls (
  profile_id uuid NOT NULL,
  day date NOT NULL,
  -- The place among the day's three, from 1.
  "position" smallint NOT NULL,
  from_slug text NOT NULL,
  to_slug text NOT NULL,
  purchase_id uuid,
  created_at timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT mission_rerolls_pkey PRIMARY KEY (profile_id, day),
  CONSTRAINT mission_rerolls_profile_id_fkey FOREIGN KEY (profile_id)
    REFERENCES public.profiles(id) ON DELETE CASCADE,
  CONSTRAINT mission_rerolls_purchase_id_fkey FOREIGN KEY (purchase_id)
    REFERENCES public.shop_purchases(id) ON DELETE SET NULL,
  CONSTRAINT mission_rerolls_from_fkey FOREIGN KEY (from_slug)
    REFERENCES public.missions(slug) ON UPDATE CASCADE,
  CONSTRAINT mission_rerolls_to_fkey FOREIGN KEY (to_slug)
    REFERENCES public.missions(slug) ON UPDATE CASCADE,
  CONSTRAINT mission_rerolls_position_range CHECK ("position" BETWEEN 1 AND 10),
  CONSTRAINT mission_rerolls_changed CHECK (from_slug <> to_slug)
);

COMMENT ON TABLE public.mission_rerolls IS 'One of a person''s daily missions swapped for another, once a day. The new mission counts only what is recorded after created_at.';

ALTER TABLE public.shop_protections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_repairs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mission_rerolls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS shop_protections_owner_read ON public.shop_protections;
CREATE POLICY shop_protections_owner_read ON public.shop_protections
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS mission_repairs_owner_read ON public.mission_repairs;
CREATE POLICY mission_repairs_owner_read ON public.mission_repairs
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS mission_rerolls_owner_read ON public.mission_rerolls;
CREATE POLICY mission_rerolls_owner_read ON public.mission_rerolls
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));

REVOKE ALL ON TABLE public.shop_protections FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_repairs FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
REVOKE ALL ON TABLE public.mission_rerolls FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT ON TABLE public.shop_protections TO uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_repairs TO uloggd_authenticated;
GRANT SELECT ON TABLE public.mission_rerolls TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 4. The balance.
-- ---------------------------------------------------------------------------

-- 0158's, minus what the shop took. Same signature and columns, so
-- transfer_minerals, the allowance, the wallet and the build before this one
-- read the right balance with no change.
CREATE OR REPLACE FUNCTION public.profile_minerals(target uuid)
RETURNS TABLE(mineral public."MineralKind", amount bigint, weight integer, rank integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  select rate.mineral,
         coalesce((
           select count(*) from public.mineral_grants g
            where g.profile_id = target and g.mineral = rate.mineral
         ), 0)
         + coalesce((
           select count(*) from public.mission_rewards r
            where r.profile_id = target and r.mineral = rate.mineral
         ), 0)
         + coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.recipient_id = target and i.mineral = rate.mineral
         ), 0)
         - coalesce((
           select sum(i.amount)
             from public.mineral_transfer_items i
             join public.mineral_transfers t on t.id = i.transfer_id
            where t.sender_id = target and i.mineral = rate.mineral
         ), 0)
         - coalesce((
           select sum(s.price)
             from public.shop_purchases s
            where s.buyer_id = target and s.mineral = rate.mineral
         ), 0) as amount,
         rate.weight,
         rate.rank
    from public.mineral_rates() as rate
   order by rate.rank
$$;
REVOKE ALL ON FUNCTION public.profile_minerals(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.profile_minerals(uuid) TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 5. The streak.
-- ---------------------------------------------------------------------------

-- The São Paulo week a day falls in, by its Monday.
CREATE OR REPLACE FUNCTION private.mission_week(day date)
RETURNS date
LANGUAGE sql
IMMUTABLE
SET search_path TO ''
AS $$
  SELECT date_trunc('week', day::timestamp)::date
$$;
REVOKE ALL ON FUNCTION private.mission_week(date) FROM PUBLIC;

-- The mission streak as src/features/missions/mission-streak.ts works it
-- out, with what the shop adds. Walking from the first counted day to today:
--   - a counted day grows the streak; every 7 in a row earn a protection,
--     2 held at most;
--   - today is open: it neither counts nor breaks anything yet;
--   - a missed day while the streak is alive is covered, in this order, by
--     an earned protection, by a repair bought for that very day, or by
--     the oldest bought protection acquired on or before it (one whose use
--     was recorded covers only that day); a bought cover, protection or
--     repair, at most once per São Paulo week. A cover keeps the streak
--     without growing it and restarts the run toward the next earned one;
--   - otherwise the streak breaks, and that day is the latest break.
-- bought_ready says whether a held bought protection would cover today if
-- it ends with nothing done. tests/db/shop.test.mts and
-- mission-challenges.test.mts hold it to the TypeScript.
CREATE OR REPLACE FUNCTION private.mission_streak_detail(target uuid, today date)
RETURNS TABLE(
  streak integer,
  best integer,
  protections integer,
  bought_held integer,
  bought_ready boolean,
  covered date[],
  covered_by text[],
  spent uuid[],
  spent_on date[],
  broke_on date,
  broke_length integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  counted date[];
  repaired date[];
  b_ids uuid[];
  b_from date[];
  b_pin date[];
  b_left boolean[];
  total integer;
  owned integer;
  i integer := 1;
  k integer;
  pick integer;
  run integer := 0;
  d date;
  bought_week date;
BEGIN
  streak := 0;
  best := 0;
  protections := 0;
  bought_held := 0;
  bought_ready := false;
  covered := '{}';
  covered_by := '{}';
  spent := '{}';
  spent_on := '{}';
  SELECT array_agg(md.day ORDER BY md.day) INTO counted
    FROM public.mission_days md
   WHERE md.profile_id = target AND md.done > 0 AND md.day <= today;
  SELECT coalesce(array_agg(r.day ORDER BY r.day), '{}') INTO repaired
    FROM public.mission_repairs r
   WHERE r.profile_id = target AND r.day < today;
  SELECT coalesce(array_agg(p.id ORDER BY p.acquired_on, p.id), '{}'),
         coalesce(array_agg(p.acquired_on ORDER BY p.acquired_on, p.id), '{}'),
         coalesce(array_agg(p.used_on ORDER BY p.acquired_on, p.id), '{}')
    INTO b_ids, b_from, b_pin
    FROM public.shop_protections p
   WHERE p.profile_id = target AND p.acquired_on <= today;
  owned := cardinality(b_ids);
  b_left := array_fill(true, ARRAY[owned]);

  IF counted IS NOT NULL THEN
    total := cardinality(counted);
    d := counted[1];
    WHILE d <= today LOOP
      IF i <= total AND counted[i] = d THEN
        streak := streak + 1;
        run := run + 1;
        best := greatest(best, streak);
        IF run % 7 = 0 THEN
          protections := least(2, protections + 1);
        END IF;
        i := i + 1;
      ELSIF d = today THEN
        NULL;
      ELSIF streak > 0 AND protections > 0 THEN
        protections := protections - 1;
        run := 0;
        covered := covered || d;
        covered_by := covered_by || 'earned'::text;
      ELSIF streak > 0 AND d = ANY (repaired) THEN
        run := 0;
        covered := covered || d;
        covered_by := covered_by || 'repair'::text;
        bought_week := private.mission_week(d);
      ELSE
        pick := NULL;
        IF streak > 0 AND bought_week IS DISTINCT FROM private.mission_week(d) THEN
          FOR k IN 1 .. owned LOOP
            IF b_left[k] AND b_from[k] <= d AND b_pin[k] = d THEN
              pick := k;
              EXIT;
            END IF;
          END LOOP;
          IF pick IS NULL THEN
            FOR k IN 1 .. owned LOOP
              IF b_left[k] AND b_from[k] <= d AND b_pin[k] IS NULL THEN
                pick := k;
                EXIT;
              END IF;
            END LOOP;
          END IF;
        END IF;
        IF pick IS NOT NULL THEN
          b_left[pick] := false;
          run := 0;
          covered := covered || d;
          covered_by := covered_by || 'bought'::text;
          spent := spent || b_ids[pick];
          spent_on := spent_on || d;
          bought_week := private.mission_week(d);
        ELSE
          IF streak > 0 THEN
            broke_on := d;
            broke_length := streak;
          END IF;
          streak := 0;
          run := 0;
        END IF;
      END IF;
      d := d + 1;
    END LOOP;
  END IF;

  FOR k IN 1 .. owned LOOP
    IF b_left[k] AND b_pin[k] IS NULL THEN
      bought_held := bought_held + 1;
    END IF;
  END LOOP;
  bought_ready := bought_held > 0
    AND bought_week IS DISTINCT FROM private.mission_week(today);
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION private.mission_streak_detail(uuid, date) FROM PUBLIC;

-- 0158's, now the first three answers of the above: everything that
-- counted the streak (the profile, the ranking, the marks, the notices)
-- counts bought covers with no change.
CREATE OR REPLACE FUNCTION private.mission_streak(target uuid, today date)
RETURNS TABLE(streak integer, best integer, protections integer)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT d.streak, d.best, d.protections
    FROM private.mission_streak_detail(target, today) d
$$;
REVOKE ALL ON FUNCTION private.mission_streak(uuid, date) FROM PUBLIC;

-- Writes down the day each bought protection covered, for days at least
-- two days back: the read settles today and yesterday again from the
-- source rows, so a day younger than that may still turn out done. The
-- derivation honours a recorded day (that protection covers only it), so
-- recording never changes an answer. Returns how many it wrote.
CREATE OR REPLACE FUNCTION private.record_shop_protection_uses(target uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  today date := private.mission_day(now());
  written integer;
BEGIN
  UPDATE public.shop_protections p
     SET used_on = s.day
    FROM (
      SELECT u.id, u.day
        FROM private.mission_streak_detail(target, today) d
        CROSS JOIN LATERAL unnest(d.spent, d.spent_on) AS u(id, day)
    ) s
   WHERE p.id = s.id
     AND p.profile_id = target
     AND p.used_on IS NULL
     AND s.day <= today - 2;
  GET DIAGNOSTICS written = ROW_COUNT;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.record_shop_protection_uses(uuid) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 6. A person's plan.
-- ---------------------------------------------------------------------------

-- The day's missions for one person: the shared three, with a rerolled
-- position swapped. counts_from is when the new mission starts counting
-- (the swap), null for the others.
CREATE OR REPLACE FUNCTION private.mission_plan_for(target uuid, plan_day date)
RETURNS TABLE("position" integer, slug text, counts_from timestamp with time zone, rerolled boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT ord.position::integer,
         CASE WHEN r."position" = ord.position THEN r.to_slug ELSE ord.slug END,
         CASE WHEN r."position" = ord.position THEN r.created_at END,
         coalesce(r."position" = ord.position, false)
    FROM public.mission_days_plan p
    CROSS JOIN LATERAL unnest(p.slugs) WITH ORDINALITY AS ord(slug, position)
    LEFT JOIN public.mission_rerolls r ON r.profile_id = target AND r.day = plan_day
   WHERE p.day = plan_day
   ORDER BY ord.position
$$;
REVOKE ALL ON FUNCTION private.mission_plan_for(uuid, date) FROM PUBLIC;

-- 0156's, counting each person's own plan: a rerolled mission counts only
-- what was recorded after the swap, and the mission it replaced no longer
-- counts that day. Still only ever raises a day.
CREATE OR REPLACE FUNCTION private.refresh_mission_days(profiles uuid[], days date[])
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
BEGIN
  INSERT INTO public.mission_days AS md (profile_id, day, done, complete)
  SELECT t.profile_id, t.day, counted.done, counted.done >= counted.size
    FROM (SELECT DISTINCT u.profile_id, u.day FROM unnest(profiles, days) AS u(profile_id, day)) t
    CROSS JOIN LATERAL (
      SELECT (count(*) FILTER (WHERE x.met))::smallint AS done, count(*)::integer AS size
        FROM (
          SELECT (
                   SELECT count(*) FROM public.mission_progress pr
                    WHERE pr.profile_id = t.profile_id
                      AND pr.day = t.day
                      AND pr.slug = pl.slug
                      AND (pl.counts_from IS NULL OR pr.created_at >= pl.counts_from)
                 ) >= m.goal AS met
            FROM private.mission_plan_for(t.profile_id, t.day) pl
            JOIN public.missions m ON m.slug = pl.slug
        ) x
    ) counted
   WHERE counted.done > 0
  ON CONFLICT (profile_id, day) DO UPDATE
    SET done = greatest(md.done, excluded.done),
        complete = md.complete OR excluded.complete,
        updated_at = now();
END
$$;
REVOKE ALL ON FUNCTION private.refresh_mission_days(uuid[], date[]) FROM PUBLIC;

-- ---------------------------------------------------------------------------
-- 7. What may be bought.
-- ---------------------------------------------------------------------------

-- The ceilings that are not an item's price, in one place.
CREATE OR REPLACE FUNCTION private.shop_rules()
RETURNS TABLE(
  repair_min_streak integer,
  repair_every interval,
  gifts_per_day integer
)
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $function$
  select 3, interval '30 days', 3
$function$;
REVOKE ALL ON FUNCTION private.shop_rules() FROM PUBLIC;

-- Whether a person's streak may be repaired now, and which day. A break
-- qualifies when the streak was at least repair_min_streak days, it broke
-- on yesterday's missed day, or on the day before with yesterday done (two
-- missed days in a row are not one break); the break happens at the
-- midnight that ends the missed day, so that is 48 hours. Then: no repair
-- in the last repair_every, and no bought cover already in the missed
-- day's week. reason is null when it may be bought now; day is null when
-- there is nothing to repair.
CREATE OR REPLACE FUNCTION private.mission_repair_check(target uuid)
RETURNS TABLE(
  day date,
  restored integer,
  until timestamp with time zone,
  reason text,
  available_at timestamp with time zone
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  today date := private.mission_day(now());
  rules record;
  s record;
  last_repair timestamp with time zone;
BEGIN
  SELECT * INTO rules FROM private.shop_rules();
  SELECT * INTO s FROM private.mission_streak_detail(target, today);
  IF s.broke_on IS NULL
     OR s.broke_length < rules.repair_min_streak
     OR s.broke_on < today - 2
     OR (
       s.broke_on = today - 2
       AND NOT EXISTS (
         SELECT 1 FROM public.mission_days md
          WHERE md.profile_id = target AND md.day = today - 1 AND md.done > 0
       )
     )
  THEN
    RETURN QUERY SELECT NULL::date, NULL::integer, NULL::timestamptz, 'no_break'::text, NULL::timestamptz;
    RETURN;
  END IF;
  day := s.broke_on;
  restored := s.broke_length;
  until := (s.broke_on + 3)::timestamp AT TIME ZONE 'America/Sao_Paulo';
  SELECT max(r.created_at) INTO last_repair
    FROM public.mission_repairs r WHERE r.profile_id = target;
  IF last_repair IS NOT NULL AND last_repair > now() - rules.repair_every THEN
    reason := 'repair_recent';
    available_at := last_repair + rules.repair_every;
  ELSIF EXISTS (
    SELECT 1 FROM unnest(s.covered, s.covered_by) AS c(day, source)
     WHERE c.source IN ('bought', 'repair')
       AND private.mission_week(c.day) = private.mission_week(s.broke_on)
  ) THEN
    reason := 'week_covered';
  END IF;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION private.mission_repair_check(uuid) FROM PUBLIC;

-- What may be bought now, item by item, for the caller (or anybody
-- signed out, who is told to sign in). Advice for the page: the purchase
-- reads everything again under its lock.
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
           CASE WHEN i.slug = 'streak-protection' THEN streak_now.bought_held ELSE 0 END,
           coalesce(
             trust.reason,
             CASE
               WHEN i.slug = 'streak-protection' AND streak_now.bought_held >= i.hold_max THEN 'hold_limit'
               WHEN i.slug = 'mission-reroll' AND rerolled THEN 'reroll_used'
               WHEN i.slug = 'streak-repair' AND repair.reason IS NOT NULL THEN repair.reason
             END,
             CASE WHEN bal.amount < i.price THEN 'insufficient_balance' END
           ),
           CASE
             WHEN trust.reason IS NOT NULL THEN trust.available_at
             WHEN i.slug = 'streak-repair' THEN repair.available_at
           END
      FROM public.shop_items i
      LEFT JOIN public.profile_minerals(me) bal ON bal.mineral = i.mineral
     WHERE i.active
     ORDER BY i."position";
END
$$;
REVOKE ALL ON FUNCTION public.shop_catalogue() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.shop_catalogue() TO uloggd_anon, uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 8. Buying.
-- ---------------------------------------------------------------------------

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
  if target is not null and chosen.slug <> 'streak-protection' then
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

  if chosen.slug = 'streak-protection' then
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

  if chosen.slug = 'streak-protection' then
    insert into public.shop_protections (profile_id, purchase_id, gifted_by, acquired_on)
    values (owner, created, case when target is null then null else caller end, today);
    if target is not null
      and public.notification_preference_enabled(target, 'shop_gift')
    then
      -- No title: the kind says what it was, and the inbox would quote one.
      insert into public.notifications (recipient_id, actor_id, kind, target_id)
      values (target, caller, 'shop_gift', created);
    end if;
  elsif chosen.slug = 'mission-reroll' then
    insert into public.mission_rerolls (profile_id, day, "position", from_slug, to_slug, purchase_id, created_at)
    values (caller, today, slot, from_mission, to_mission, created, clock_timestamp());
  elsif chosen.slug = 'streak-repair' then
    insert into public.mission_repairs (profile_id, day, purchase_id, restored)
    values (caller, repair.day, created, repair.restored);
    -- The streak goes on from here: a mark it now reaches is written now.
    perform private.record_mission_reached(caller);
  end if;

  return query select created, false;
end;
$function$;
REVOKE ALL ON FUNCTION public.buy_shop_item(text, uuid, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.buy_shop_item(text, uuid, text, integer)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 9. Reads for the build.
-- ---------------------------------------------------------------------------

-- The caller's bought protections, held and spent, newest first. Writes
-- down the covered days first (private.record_shop_protection_uses), so a
-- spent one says which day it covered; a day spent yesterday is answered
-- from the derivation.
CREATE OR REPLACE FUNCTION public.my_shop_protections()
RETURNS TABLE(
  id uuid,
  acquired_on date,
  used_on date,
  gifted_by_username text,
  gifted_by_display_name text,
  created_at timestamp with time zone
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_column
DECLARE
  me uuid := private.current_profile_id();
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  PERFORM private.record_shop_protection_uses(me);
  RETURN QUERY
    SELECT p.id, p.acquired_on, coalesce(p.used_on, spent.day),
           g.username::text, g.display_name::text, p.created_at
      FROM public.shop_protections p
      LEFT JOIN public.profiles g ON g.id = p.gifted_by
      LEFT JOIN LATERAL (
        SELECT u.day
          FROM private.mission_streak_detail(me, private.mission_day(now())) d
          CROSS JOIN LATERAL unnest(d.spent, d.spent_on) AS u(id, day)
         WHERE u.id = p.id
      ) spent ON true
     WHERE p.profile_id = me
     ORDER BY p.created_at DESC, p.id
     LIMIT 50;
END
$$;
REVOKE ALL ON FUNCTION public.my_shop_protections() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_shop_protections() TO uloggd_authenticated;

-- The caller's purchases, newest first: what, for how much, for whom, and
-- what it did (the repaired day, the swapped missions).
CREATE OR REPLACE FUNCTION public.my_shop_purchases()
RETURNS TABLE(
  id uuid,
  item text,
  mineral public."MineralKind",
  price integer,
  created_at timestamp with time zone,
  recipient_username text,
  recipient_display_name text,
  repaired_day date,
  reroll_from text,
  reroll_to text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT s.id, s.item, s.mineral, s.price, s.created_at,
         r.username::text, r.display_name::text,
         rep.day, rr.from_slug, rr.to_slug
    FROM public.shop_purchases s
    LEFT JOIN public.profiles r ON r.id = s.recipient_id
    LEFT JOIN public.mission_repairs rep ON rep.purchase_id = s.id
    LEFT JOIN public.mission_rerolls rr ON rr.purchase_id = s.id
   WHERE s.buyer_id = private.current_profile_id()
   ORDER BY s.created_at DESC, s.id
   LIMIT 50
$$;
REVOKE ALL ON FUNCTION public.my_shop_purchases() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_shop_purchases() TO uloggd_authenticated;

-- Everything a person holds or held from the shop, one row per thing:
-- a protection (bought or received as a gift, held or spent, with the day
-- it covered from the derivation until the day is recorded), a gift sent,
-- a repair and a swap, each with the day it acted on. The inventory page
-- and GET /api/v1/shop/inventory filter and page it.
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
  SELECT s.id, s.item, 'protections', 'gift_sent', false, s.created_at,
         r.username::text, r.display_name::text, NULL::date,
         s.mineral, s.price, NULL::integer, NULL::text, NULL::text
    FROM public.shop_purchases s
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

-- One page of the caller's inventory. of_category: all, protections,
-- repairs, rerolls or cosmetics (none yet); in_state: all, available,
-- used, gift_received or gift_sent. sort_by: recent, or name with name_order the
-- item slugs in the reader's alphabetical order. A search matches the item
-- slugs and mission slugs the build found by name in the reader's language,
-- or the other person's username. The page is keyed on (rank, at, id),
-- rank being the item's place in name_order under the name sort and 0
-- otherwise; the build asks for one row more to know there is a next page.
CREATE OR REPLACE FUNCTION public.my_shop_inventory(
  of_category text DEFAULT 'all',
  in_state text DEFAULT 'all',
  sort_by text DEFAULT 'recent',
  name_order text[] DEFAULT NULL,
  search_items text[] DEFAULT NULL,
  search_missions text[] DEFAULT NULL,
  search_user text DEFAULT NULL,
  after_rank integer DEFAULT NULL,
  after_at timestamp with time zone DEFAULT NULL,
  after_id uuid DEFAULT NULL,
  page_size integer DEFAULT 20
)
RETURNS TABLE(
  rank integer,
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
#variable_conflict use_variable
DECLARE
  me uuid := private.current_profile_id();
  searching boolean := search_items IS NOT NULL OR search_missions IS NOT NULL OR search_user IS NOT NULL;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  IF of_category NOT IN ('all', 'protections', 'repairs', 'rerolls', 'cosmetics')
     OR in_state NOT IN ('all', 'available', 'used', 'gift_received', 'gift_sent')
     OR sort_by NOT IN ('recent', 'name')
     OR page_size NOT BETWEEN 1 AND 51 THEN
    RAISE EXCEPTION 'invalid_inventory_filter' USING ERRCODE = '22023';
  END IF;
  PERFORM private.record_shop_protection_uses(me);
  RETURN QUERY
    SELECT ranked.*
      FROM (
        SELECT CASE WHEN sort_by = 'name'
                 THEN coalesce(array_position(name_order, e.item), 1000)
                 ELSE 0 END AS rank,
               e.*
          FROM private.shop_inventory_entries(me) e
         WHERE (of_category = 'all' OR e.category = of_category)
           AND (in_state = 'all'
                OR (in_state = 'gift_received' AND e.gift_received)
                OR e.state = in_state)
           AND (NOT searching
                OR e.item = ANY (coalesce(search_items, '{}'))
                OR e.reroll_from = ANY (coalesce(search_missions, '{}'))
                OR e.reroll_to = ANY (coalesce(search_missions, '{}'))
                OR (search_user IS NOT NULL
                    AND e.counterpart_username ILIKE '%' || replace(replace(replace(search_user, '\', '\\'), '%', '\%'), '_', '\_') || '%'))
      ) ranked
     WHERE after_at IS NULL
        OR ranked.rank > coalesce(after_rank, 0)
        OR (ranked.rank = coalesce(after_rank, 0)
            AND (ranked.at < after_at
                 OR (ranked.at = after_at AND ranked.entry_id > after_id)))
     ORDER BY ranked.rank, ranked.at DESC, ranked.entry_id
     LIMIT page_size;
END
$$;
REVOKE ALL ON FUNCTION public.my_shop_inventory(text, text, text, text[], text[], text[], text, integer, timestamp with time zone, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_shop_inventory(text, text, text, text[], text[], text[], text, integer, timestamp with time zone, uuid, integer) TO uloggd_authenticated;

-- What the inventory page heads with: the protections held against their
-- ceilings (earned and bought), whether today's swap was used, and how many
-- things fall under each category and each state, for the filters.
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
           'cosmetics', 0,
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

-- Today's missions for the caller, with a rerolled one in its place and
-- progress counted as refresh_mission_days counts it.
CREATE OR REPLACE FUNCTION public.my_mission_plan()
RETURNS TABLE("position" integer, slug text, goal integer, progress integer, rerolled boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT pl.position, pl.slug, m.goal,
         (SELECT count(*)::integer FROM public.mission_progress pr
           WHERE pr.profile_id = private.current_profile_id()
             AND pr.day = private.mission_day(now())
             AND pr.slug = pl.slug
             AND (pl.counts_from IS NULL OR pr.created_at >= pl.counts_from)),
         pl.rerolled
    FROM private.mission_plan_for(private.current_profile_id(), private.mission_day(now())) pl
    JOIN public.missions m ON m.slug = pl.slug
   WHERE private.current_profile_id() IS NOT NULL
   ORDER BY pl.position
$$;
REVOKE ALL ON FUNCTION public.my_mission_plan() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_mission_plan() TO uloggd_authenticated;

-- What the shop adds to the caller's streak now: the bought protections
-- held, whether one would cover today, whether today's reroll was used,
-- and the repair offer (day null when there is nothing to repair; reason
-- null when it may be bought now, trust and balance included).
CREATE OR REPLACE FUNCTION public.my_mission_streak_extras()
RETURNS TABLE(
  bought_held integer,
  bought_max integer,
  bought_ready boolean,
  rerolled boolean,
  repair_day date,
  repair_restored integer,
  repair_until timestamp with time zone,
  repair_reason text,
  repair_available_at timestamp with time zone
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
  repair record;
  trust record;
  gold bigint;
  price integer;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication_required' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO s FROM private.mission_streak_detail(me, today);
  SELECT * INTO repair FROM private.mission_repair_check(me);
  SELECT * INTO trust FROM private.mission_reward_wait_for(me);
  SELECT i.price INTO price FROM public.shop_items i WHERE i.slug = 'streak-repair';
  SELECT h.amount INTO gold FROM public.profile_minerals(me) h
    JOIN public.shop_items i ON i.slug = 'streak-repair' AND i.mineral = h.mineral;
  bought_held := s.bought_held;
  SELECT i.hold_max INTO bought_max FROM public.shop_items i WHERE i.slug = 'streak-protection';
  bought_ready := s.bought_ready;
  rerolled := EXISTS (
    SELECT 1 FROM public.mission_rerolls r WHERE r.profile_id = me AND r.day = today
  );
  repair_day := repair.day;
  repair_restored := repair.restored;
  repair_until := repair.until;
  repair_reason := CASE
    WHEN repair.day IS NULL THEN 'no_break'
    ELSE coalesce(
      trust.reason,
      repair.reason,
      CASE WHEN coalesce(gold, 0) < coalesce(price, 1) THEN 'insufficient_balance' END
    )
  END;
  repair_available_at := CASE
    WHEN trust.reason IS NOT NULL THEN trust.available_at
    ELSE repair.available_at
  END;
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION public.my_mission_streak_extras() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.my_mission_streak_extras() TO uloggd_authenticated;

-- ---------------------------------------------------------------------------
-- 10. The ranking and the notice look back a week.
-- ---------------------------------------------------------------------------

-- 0161's, counting people with a day done since the earlier of Monday and
-- a week ago: two earned protections, a bought one in each of two weeks
-- and today still open leave a live streak's last counted day at most six
-- days back.
CREATE OR REPLACE FUNCTION public.mission_following_ranking()
RETURNS TABLE(
  place integer,
  profile_id uuid,
  username text,
  display_name text,
  avatar_url text,
  streak integer,
  week_done integer,
  viewer boolean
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
  monday date;
BEGIN
  IF me IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE = '42501';
  END IF;
  monday := date_trunc('week', today::timestamp)::date;
  RETURN QUERY
  WITH people AS (
    SELECT me AS id
    UNION
    SELECT f.following_id FROM public.follows f WHERE f.follower_id = me
  ),
  shown AS (
    SELECT p.id, p.username::text AS username, p.display_name::text AS display_name,
           p.avatar_url
      FROM people
      JOIN public.profiles p ON p.id = people.id
     WHERE p.id = me
        OR (
          EXISTS (
            SELECT 1 FROM public.mission_days md
             WHERE md.profile_id = p.id
               AND md.day BETWEEN least(monday, today - 7) AND today
          )
          AND NOT EXISTS (
            SELECT 1 FROM public.profile_moderation_state state
             WHERE state.profile_id = p.id
               AND (state.banned_until IS NULL OR state.banned_until > now())
          )
          AND private.mission_streak_shown(p.id)
        )
  ),
  scored AS (
    SELECT s.id, s.username, s.display_name, s.avatar_url, ms.streak,
           coalesce((
             SELECT sum(md.done)::integer FROM public.mission_days md
              WHERE md.profile_id = s.id AND md.day BETWEEN monday AND today
           ), 0) AS week_done
      FROM shown s
      CROSS JOIN LATERAL private.mission_streak(s.id, today) ms
  ),
  ranked AS (
    SELECT (row_number() OVER (
             ORDER BY sc.streak DESC, sc.week_done DESC, sc.username NULLS LAST, sc.id
           ))::integer AS place,
           sc.*
      FROM scored sc
     WHERE sc.id = me OR sc.streak > 0 OR sc.week_done > 0
  )
  SELECT r.place, r.id, r.username, r.display_name, r.avatar_url, r.streak,
         r.week_done, r.id = me
    FROM ranked r
   WHERE r.place <= 20 OR r.id = me
   ORDER BY r.place;
END
$$;
REVOKE ALL ON FUNCTION public.mission_following_ranking() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mission_following_ranking() TO uloggd_authenticated;

-- 0160's, with the bought protection: a held one that would cover today
-- means nothing is at risk, as an earned one does. Candidates are people
-- with a day done in the last week, for the same reason as the ranking.
CREATE OR REPLACE FUNCTION private.notify_mission_streak_risk(moment timestamp with time zone DEFAULT now())
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  local_time time := (moment AT TIME ZONE 'America/Sao_Paulo')::time;
  today date := private.mission_day(moment);
  written integer;
BEGIN
  IF local_time < time '20:00' OR local_time >= time '22:00' THEN
    RETURN 0;
  END IF;
  WITH candidates AS (
    SELECT DISTINCT d.profile_id
      FROM public.mission_days d
     WHERE d.day BETWEEN today - 7 AND today - 1 AND d.done > 0
  ),
  at_risk AS (
    SELECT c.profile_id
      FROM candidates c
      CROSS JOIN LATERAL private.mission_streak_detail(c.profile_id, today) s
     WHERE s.streak >= 3
       AND s.protections = 0
       AND NOT s.bought_ready
       AND NOT EXISTS (
         SELECT 1 FROM public.mission_days t
          WHERE t.profile_id = c.profile_id AND t.day = today AND t.done > 0
       )
       AND NOT EXISTS (
         SELECT 1 FROM public.profile_moderation_state m
          WHERE m.profile_id = c.profile_id
            AND (m.banned_until IS NULL OR m.banned_until > now())
       )
       AND public.notification_preference_enabled(c.profile_id, 'mission_streak_risk')
  ),
  claimed AS (
    INSERT INTO private.mission_notices (profile_id, notice_key)
    SELECT r.profile_id, 'risk:' || today::text FROM at_risk r
    ON CONFLICT (profile_id, notice_key) DO NOTHING
    RETURNING profile_id
  ),
  written_rows AS (
    INSERT INTO public.notifications (recipient_id, actor_id, kind, target_id)
    SELECT c.profile_id, NULL, 'mission_streak_risk',
           md5('mission_streak_risk:' || today::text)::uuid
      FROM claimed c
    ON CONFLICT ON CONSTRAINT notifications_event_key DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO written FROM written_rows;
  RETURN written;
END
$$;
REVOKE ALL ON FUNCTION private.notify_mission_streak_risk(timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.notify_mission_streak_risk(timestamp with time zone) TO uloggd_backend;

-- ---------------------------------------------------------------------------
-- 11. The gift's notice.
-- ---------------------------------------------------------------------------

ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_kind_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_kind_check
  CHECK (kind = ANY (ARRAY['follow'::text, 'review_like'::text, 'list_like'::text, 'journal_like'::text, 'profile_comment'::text, 'profile_comment_like'::text, 'post_comment'::text, 'post_comment_like'::text, 'screenshot_like'::text, 'screenshot_comment'::text, 'screenshot_comment_like'::text, 'mineral_transfer'::text, 'moderation_comment_removed'::text, 'moderation_screenshot_removed'::text, 'moderation_review_removed'::text, 'moderation_entry_removed'::text, 'moderation_list_removed'::text, 'moderation_warning'::text, 'moderation_suspended'::text, 'moderation_reinstated'::text, 'award_like'::text, 'list_collaborator'::text, 'wishlist_release'::text, 'list_invitation'::text, 'list_invitation_accepted'::text, 'list_collaborator_left'::text, 'mission_streak_risk'::text, 'mission_reward'::text, 'shop_gift'::text])) NOT VALID;

-- 0160's, with the gift: always delivered, as a mineral transfer is. It is
-- something a person did for the recipient, and the recipient's one place
-- for a bought protection bounds how many can arrive.
CREATE OR REPLACE FUNCTION public.notification_preference_enabled(owner_id uuid, preference_kind text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select case preference_kind
    when 'follow' then coalesce(p.follows_enabled, true)
    when 'review_like' then coalesce(p.review_likes_enabled, true)
    when 'list_like' then coalesce(p.list_likes_enabled, true)
    when 'award_like' then coalesce(p.list_likes_enabled, true)
    when 'list_collaborator' then true
    when 'list_invitation' then true
    when 'list_invitation_accepted' then true
    when 'list_collaborator_left' then true
    when 'journal_like' then coalesce(p.journal_likes_enabled, true)
    when 'profile_comment' then coalesce(p.comments_enabled, true)
    when 'profile_comment_like' then coalesce(p.comments_enabled, true)
    when 'post_comment' then coalesce(p.comments_enabled, true)
    when 'post_comment_like' then coalesce(p.comments_enabled, true)
    when 'screenshot_like' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment' then coalesce(p.screenshots_enabled, true)
    when 'screenshot_comment_like' then coalesce(p.screenshots_enabled, true)
    when 'mineral_transfer' then true
    when 'moderation_comment_removed' then true
    when 'moderation_screenshot_removed' then true
    when 'moderation_review_removed' then true
    when 'moderation_entry_removed' then true
    when 'moderation_list_removed' then true
    when 'moderation_warning' then true
    when 'moderation_suspended' then true
    when 'moderation_reinstated' then true
    when 'wishlist_release' then coalesce(p.releases_enabled, true)
    when 'mission_streak_risk' then coalesce(p.missions_enabled, true)
    when 'mission_reward' then coalesce(p.missions_enabled, true)
    when 'shop_gift' then true
    else false end
  from (select 1) seed
  left join public.notification_preferences p on p.profile_id = owner_id
$function$;
