-- Pyramids, bingo cards and a reader's own bingo marks; three tier list
-- defects fixed on the way.
--
-- A pyramid is a tier list whose rows form a pyramid: exactly five rows, the
-- k-th from the top (by position, then id) holding at most k games, fifteen
-- in all. It stays kind TIERLIST with a new `tier_shape` column, so the
-- moderation targets, the export, the community numbers, every "TIERLIST"
-- search and profile filter, tierlist_live_ids and a build that has never
-- heard of a pyramid all treat it as a tier list. The capacity is derived
-- from the row's rank, not stored, so an editor that saves rows without it
-- cannot lose it; save_tierlist is the only writer of a board and checks it.
--
-- A bingo card is a new kind, BINGO: a 5x5 card of up to 24 games in the
-- ordinary game_list_items, each in a cell (0 to 24, row by row); the centre,
-- 12, is FREE and never stored. Any game may go on a card, as on a
-- collection. Editors add games (to a chosen free cell or the first free
-- one); moving games between cells is the owner's, as a collection's order
-- is (0113). Every reader marks their own card: list_bingo_marks keeps a
-- signed-in reader's marks, private to them, and set_bingo_marks replaces
-- them for one card in one call.
--
-- Fixed here, each proven by a test that failed first:
--   * Followers of a FOLLOWERS tier list read the list and none of its rows:
--     the tier read policies allowed only PUBLIC or the owner. They now read
--     the list through its own policy, as list items and folders do.
--   * save_tierlist kept only the games in the SAVER's library, while the
--     board shows the owner's and every collaborator's: whoever saved a
--     shared board last dropped the others' picks.
--   * The editor adds games from the catalogue (74d85701, "people rank games
--     they have not logged"), believing save_tierlist never checked the
--     library. It did, so every such game vanished on save, and the read
--     would have hidden it anyway. A board now keeps a game placed from
--     outside its editors' libraries as a catalogue pick (from_catalog),
--     shown until an editor takes it off; a library game still leaves the
--     board when it leaves every editor's library, as it always did.
--
-- The build running before this one keeps working. Every function it calls
-- keeps its signature (create_game_list in particular gains no overload: its
-- five named arguments would become ambiguous). It cannot create a BINGO or
-- a PYRAMID (its API accepts COLLECTION and TIERLIST). One made on a new
-- replica reads there as follows: a PYRAMID is an ordinary tier list, whose
-- editor saves through the new save_tierlist, so a sixth row or an overfull
-- row is refused (22023) and shown as its usual save error; a BINGO card is a
-- collection in position order (its cells unread), listed under "all" and
-- not under the collection filters, offered by the add-to-list picker, whose
-- add_game_to_list now takes the first free cell and refuses a full card
-- (22023), and whose reorder calls move `position` only. It reads `ranked`
-- and may set it on a card through update_game_list, which the new build
-- ignores for a card. Its followers start seeing FOLLOWERS boards, and its
-- editor's catalogue picks start persisting: both are the fixes.
--
-- Locks: three ADD COLUMNs with constants (catalogue only), the widened
-- checks and the new unique constraint on game_list_items scan their tables
-- once under ACCESS EXCLUSIVE (hundreds to thousands of rows). The rest is
-- functions, policies, grants and a new table.
--
-- Safe to run twice: IF NOT EXISTS, constraints and triggers dropped before
-- they are added, CREATE OR REPLACE, policies dropped first, grants restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Shapes, kinds and cells.
-- ---------------------------------------------------------------------------

ALTER TABLE public.game_lists
  ADD COLUMN IF NOT EXISTS tier_shape text NOT NULL DEFAULT 'ROWS';

ALTER TABLE public.game_lists DROP CONSTRAINT IF EXISTS game_lists_kind_check;
ALTER TABLE public.game_lists
  ADD CONSTRAINT game_lists_kind_check CHECK (kind IN ('COLLECTION', 'TIERLIST', 'BINGO'));

-- Only a tier list has a shape other than rows.
ALTER TABLE public.game_lists DROP CONSTRAINT IF EXISTS game_lists_tier_shape_check;
ALTER TABLE public.game_lists
  ADD CONSTRAINT game_lists_tier_shape_check
  CHECK (tier_shape IN ('ROWS', 'PYRAMID') AND (tier_shape = 'ROWS' OR kind = 'TIERLIST'));

ALTER TABLE public.game_list_items ADD COLUMN IF NOT EXISTS cell smallint;

ALTER TABLE public.game_list_items DROP CONSTRAINT IF EXISTS game_list_items_cell_check;
ALTER TABLE public.game_list_items
  ADD CONSTRAINT game_list_items_cell_check
  CHECK (cell IS NULL OR (cell BETWEEN 0 AND 24 AND cell <> 12));

-- One game a cell. Nulls never collide, so collections are untouched; with
-- UNIQUE (list_id, igdb_id) this holds a card to 24 distinct games at the
-- table. Deferrable so a swap can move two games in one statement: a
-- deferrable constraint is checked when the statement ends, not row by row.
ALTER TABLE public.game_list_items DROP CONSTRAINT IF EXISTS game_list_items_list_id_cell_key;
ALTER TABLE public.game_list_items
  ADD CONSTRAINT game_list_items_list_id_cell_key
  UNIQUE (list_id, cell) DEFERRABLE INITIALLY IMMEDIATE;

-- A game placed on a board from outside its editors' libraries: shown until
-- an editor takes it off, whatever the libraries hold (section 4).
ALTER TABLE public.tierlist_items
  ADD COLUMN IF NOT EXISTS from_catalog boolean NOT NULL DEFAULT false;

-- A list keeps the kind and shape it was created with. Nothing ever changed
-- them, yet the owner's update policy allowed it, and a collection turned
-- into a card would hold games without cells, a card turned into a
-- collection cells nothing reads.
CREATE OR REPLACE FUNCTION private.keep_list_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  if new.kind is distinct from old.kind or new.tier_shape is distinct from old.tier_shape then
    raise exception 'a list keeps its kind' using errcode = '22023';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.keep_list_kind() FROM PUBLIC;

DROP TRIGGER IF EXISTS game_lists_kind_fixed ON public.game_lists;
CREATE TRIGGER game_lists_kind_fixed
  BEFORE UPDATE OF kind, tier_shape ON public.game_lists
  FOR EACH ROW EXECUTE FUNCTION private.keep_list_kind();

-- 0116's guard, which already kept list items out of tier lists, now keeps
-- the cells right for every writer (the functions below and the owner and
-- collaborator write policies): a card's game is always in a cell, nothing
-- else has one, and moving a game to another cell is the owner's, as the
-- order of a collection is. A write with no identity is the backend's own,
-- which row level security does not restrict either.
CREATE OR REPLACE FUNCTION private.guard_list_item_kind()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
declare
  target_kind text;
begin
  select kind into target_kind from public.game_lists where id = new.list_id;
  if target_kind = 'TIERLIST' then
    raise exception 'a tier list takes games on its board' using errcode = '22023';
  end if;
  if target_kind = 'BINGO' and new.cell is null then
    raise exception 'a bingo card puts every game in a cell' using errcode = '22023';
  end if;
  if target_kind is distinct from 'BINGO' and new.cell is not null then
    raise exception 'only a bingo card has cells' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and new.cell is distinct from old.cell
     and private.current_profile_id() is not null
     and not private.owns_list(new.list_id) then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_list_item_kind() FROM PUBLIC;

DROP TRIGGER IF EXISTS game_list_items_kind_guard ON public.game_list_items;
CREATE TRIGGER game_list_items_kind_guard
  BEFORE INSERT OR UPDATE OF list_id, cell ON public.game_list_items
  FOR EACH ROW EXECUTE FUNCTION private.guard_list_item_kind();

-- ---------------------------------------------------------------------------
-- 2. Creating a list. 0102's definition with two more kinds: PYRAMID is a
--    tier list of pyramid shape seeded with the same five rows, BINGO a card
--    with nothing seeded. Neither is ranked; anything unknown is still a
--    collection.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.create_game_list(list_name text, list_description text DEFAULT NULL::text, list_visibility public."Visibility" DEFAULT 'PUBLIC'::public."Visibility", list_ranked boolean DEFAULT false, list_kind text DEFAULT 'COLLECTION'::text)
 RETURNS public.game_lists
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.game_lists;
  clean_kind text := case
    when list_kind in ('TIERLIST', 'PYRAMID') then 'TIERLIST'
    when list_kind = 'BINGO' then 'BINGO'
    else 'COLLECTION'
  end;
  clean_shape text := case when list_kind = 'PYRAMID' then 'PYRAMID' else 'ROWS' end;
  seed jsonb := '[
    {"label":"S","color":"#e35d6a"},
    {"label":"A","color":"#f0883e"},
    {"label":"B","color":"#e3b341"},
    {"label":"C","color":"#57ab5a"},
    {"label":"D","color":"#539bf5"}
  ]'::jsonb;
  tier jsonb;
  idx integer := 0;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(list_name)) not between 1 and 100 then raise exception 'invalid name' using errcode = '22023'; end if;
  if char_length(trim(coalesce(list_description, ''))) > 500 then raise exception 'description too long' using errcode = '22023'; end if;
  insert into public.game_lists(profile_id, name, description, visibility, ranked, kind, tier_shape)
  values(
    private.current_profile_id(), trim(list_name), nullif(trim(list_description), ''),
    list_visibility,
    case when clean_kind = 'COLLECTION' then coalesce(list_ranked, false) else false end,
    clean_kind,
    clean_shape
  )
  returning * into result;
  if clean_kind = 'TIERLIST' then
    for tier in select * from jsonb_array_elements(seed) loop
      insert into public.tierlist_tiers(list_id, label, color, position)
      values(result.id, tier->>'label', tier->>'color', idx);
      idx := idx + 1;
    end loop;
  end if;
  return result;
end;
$function$;

-- ---------------------------------------------------------------------------
-- 3. A card's games.
-- ---------------------------------------------------------------------------

/*
 * An editor (owner or collaborator) puts a game on a card: in `target_cell`
 * when given, which must be free, or in the first free cell (skipping the
 * centre). A game already on the card is returned where it is. The card's row
 * is locked first, so two editors racing for the same or the last free cell
 * wait for each other instead of colliding.
 */
CREATE OR REPLACE FUNCTION public.add_game_to_bingo(target_list uuid, game_id integer, game_slug text, target_cell integer DEFAULT NULL::integer)
 RETURNS public.game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.game_list_items;
  card_kind text;
  chosen integer := target_cell;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not private.can_edit_list(target_list) then raise exception 'list not found' using errcode = '42501'; end if;
  select kind into card_kind from public.game_lists where id = target_list for no key update;
  if card_kind is distinct from 'BINGO' then raise exception 'not a bingo card' using errcode = '22023'; end if;
  if chosen is not null and (chosen not between 0 and 24 or chosen = 12) then
    raise exception 'invalid cell' using errcode = '22023';
  end if;

  select * into result from public.game_list_items item
  where item.list_id = target_list and item.igdb_id = game_id;
  if found then return result; end if;

  if chosen is null then
    select min(free.cell) into chosen
    from generate_series(0, 24) as free(cell)
    where free.cell <> 12
      and not exists (
        select 1 from public.game_list_items item
        where item.list_id = target_list and item.cell = free.cell
      );
    if chosen is null then raise exception 'bingo card is full' using errcode = '22023'; end if;
  elsif exists (
    select 1 from public.game_list_items item
    where item.list_id = target_list and item.cell = chosen
  ) then
    raise exception 'cell taken' using errcode = '23505';
  end if;

  insert into public.game_list_items(list_id, igdb_id, game_slug, position, added_by, cell)
  values(
    target_list, game_id, trim(add_game_to_bingo.game_slug),
    coalesce((select max(position) + 1 from public.game_list_items where list_id = target_list), 0),
    private.current_profile_id(), chosen
  )
  returning * into result;
  return result;
end;
$function$;

-- 0111's definition; a card takes the game into its first free cell.
CREATE OR REPLACE FUNCTION public.add_game_to_list(target_list uuid, game_id integer, game_slug text)
 RETURNS public.game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_list_items;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not private.can_edit_list(target_list) then raise exception 'list not found' using errcode = '42501'; end if;
  if exists (select 1 from public.game_lists where id = target_list and kind = 'BINGO') then
    return public.add_game_to_bingo(target_list, game_id, add_game_to_list.game_slug, null);
  end if;
  insert into public.game_list_items(list_id, igdb_id, game_slug, position, added_by)
  values(target_list, game_id, trim(game_slug), coalesce((select max(position) + 1 from public.game_list_items where list_id = target_list), 0), private.current_profile_id())
  on conflict(list_id, igdb_id) do update set game_slug = excluded.game_slug
  returning * into result;
  return result;
end;
$function$;

/*
 * The owner moves a game to another cell: into a free one, or swapping with
 * the game already there. False when it is already in that cell. Both rows
 * move in one statement, which the deferrable (list, cell) constraint checks
 * once both have moved.
 */
CREATE OR REPLACE FUNCTION public.place_bingo_cell(target_list uuid, item_id uuid, target_cell integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  card_kind text;
  current_cell integer;
  occupant uuid;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not private.owns_list(target_list) then raise exception 'list not found' using errcode = '42501'; end if;
  select kind into card_kind from public.game_lists where id = target_list for no key update;
  if card_kind is distinct from 'BINGO' then raise exception 'not a bingo card' using errcode = '22023'; end if;
  if target_cell is null or target_cell not between 0 and 24 or target_cell = 12 then
    raise exception 'invalid cell' using errcode = '22023';
  end if;
  select item.cell into current_cell from public.game_list_items item
  where item.id = place_bingo_cell.item_id and item.list_id = target_list;
  if not found then raise exception 'item not found' using errcode = 'P0002'; end if;
  if current_cell = target_cell then return false; end if;

  select item.id into occupant from public.game_list_items item
  where item.list_id = target_list and item.cell = target_cell;
  update public.game_list_items item
     set cell = case when item.id = place_bingo_cell.item_id then target_cell else current_cell end
   where item.id = place_bingo_cell.item_id or item.id = occupant;
  return true;
end;
$function$;

REVOKE ALL ON FUNCTION public.add_game_to_bingo(uuid, integer, text, integer), public.place_bingo_cell(uuid, uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_game_to_bingo(uuid, integer, text, integer), public.place_bingo_cell(uuid, uuid, integer)
  TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 4. Saving and reading a board.
-- ---------------------------------------------------------------------------

/*
 * 0111's definition, with three changes:
 *   * a game is kept whatever library it is in; one in the owner's or a
 *     collaborator's library (the libraries tierlist_live_ids reads) follows
 *     those libraries, and one in none of them is a catalogue pick, which
 *     stays a pick for as long as it stays on the board;
 *   * a pyramid has exactly five rows and its k-th row (by position, then
 *     id) at most k games, checked on what was written, so a refusal
 *     (22023) leaves the board as it was;
 *   * nothing else: same signature, limits, label and colour rules.
 */
CREATE OR REPLACE FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner uuid;
  list_kind text;
  list_shape text;
  picks integer[];
  tier jsonb;
  item jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select profile_id, kind, tier_shape into owner, list_kind, list_shape
  from public.game_lists where id = target_list;
  if owner is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  if not private.can_edit_list(target_list) then raise exception 'not an editor' using errcode = '42501'; end if;
  if list_kind <> 'TIERLIST' then raise exception 'not a tierlist' using errcode = '22023'; end if;
  if jsonb_array_length(coalesce(tiers, '[]'::jsonb)) > 26 then
    raise exception 'too many tiers' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(items, '[]'::jsonb)) > 1000 then
    raise exception 'too many items' using errcode = '22023';
  end if;

  -- Read before the board is cleared: a pick placed earlier stays a pick
  -- even if its game has entered a library since.
  select coalesce(array_agg(placed.igdb_id), '{}'::integer[]) into picks
  from public.tierlist_items placed
  where placed.list_id = target_list and placed.from_catalog;

  delete from public.tierlist_items where list_id = target_list;
  delete from public.tierlist_tiers where list_id = target_list;

  for tier in select * from jsonb_array_elements(coalesce(tiers, '[]'::jsonb)) loop
    insert into public.tierlist_tiers(id, list_id, label, color, position)
    values(
      (tier->>'id')::uuid,
      target_list,
      left(coalesce(nullif(trim(tier->>'label'), ''), '?'), 30),
      case when tier->>'color' ~ '^#[0-9a-fA-F]{6}$' then tier->>'color' else '#8b949e' end,
      coalesce((tier->>'position')::integer, 0)
    );
  end loop;

  for item in select * from jsonb_array_elements(coalesce(items, '[]'::jsonb)) loop
    -- Skips a game whose tier was not in the set.
    insert into public.tierlist_items(list_id, tier_id, igdb_id, game_slug, position, from_catalog)
    select
      target_list,
      (item->>'tier_id')::uuid,
      (item->>'igdb_id')::integer,
      item->>'game_slug',
      coalesce((item->>'position')::integer, 0),
      (item->>'igdb_id')::integer = any(picks)
        or not exists (
          select 1 from public.user_games g
          where g.igdb_id = (item->>'igdb_id')::integer
            and (
              g.profile_id = owner
              or g.profile_id in (
                select c.profile_id from public.list_collaborators c where c.list_id = target_list
              )
            )
        )
    where exists (
      select 1 from public.tierlist_tiers t
      where t.id = (item->>'tier_id')::uuid and t.list_id = target_list
    )
    on conflict (list_id, igdb_id) do nothing;
  end loop;

  if list_shape = 'PYRAMID' then
    if (select count(*) from public.tierlist_tiers t where t.list_id = target_list) <> 5 then
      raise exception 'a pyramid has five rows' using errcode = '22023';
    end if;
    if exists (
      select 1
      from (
        select t.id, row_number() over (order by t.position, t.id) as capacity
        from public.tierlist_tiers t where t.list_id = target_list
      ) pyramid_row
      where (
        select count(*) from public.tierlist_items placed where placed.tier_id = pyramid_row.id
      ) > pyramid_row.capacity
    ) then
      raise exception 'a pyramid row is full' using errcode = '22023';
    end if;
  end if;

  update public.game_lists set updated_at = now() where id = target_list;
end;
$function$;

-- 0116's definition; a catalogue pick is on the board whatever the
-- libraries hold.
CREATE OR REPLACE FUNCTION public.tierlist_live_ids(target_list uuid)
RETURNS SETOF integer
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  select distinct ti.igdb_id
  from public.game_lists gl
  join public.tierlist_items ti on ti.list_id = gl.id
  where gl.id = target_list
    and (
      ti.from_catalog
      or exists (
        select 1 from public.user_games ug
        where ug.igdb_id = ti.igdb_id
          and (
            ug.profile_id = gl.profile_id
            or ug.profile_id in (
              select c.profile_id from public.list_collaborators c where c.list_id = gl.id
            )
          )
      )
    )
    and not public.author_hidden_from_viewer(gl.profile_id)
    and (
      gl.visibility = 'PUBLIC'
      or gl.profile_id = private.current_profile_id()
      or private.is_list_collaborator(gl.id)
      or (
        gl.visibility = 'FOLLOWERS'
        and exists (
          select 1 from public.follows
          where follower_id = private.current_profile_id() and following_id = gl.profile_id
        )
      )
    );
$$;

-- A board's rows and games are as visible as its list: the list is read
-- through its own policy (visibility, followers, collaborators, blocks and
-- suspended authors), as list_collaborators_read does. The old condition,
-- PUBLIC or the owner, left a follower with the list and none of its rows.
ALTER POLICY tierlist_tiers_visible_read ON public.tierlist_tiers
  USING (EXISTS (SELECT 1 FROM public.game_lists l WHERE l.id = tierlist_tiers.list_id));
ALTER POLICY tierlist_items_visible_read ON public.tierlist_items
  USING (EXISTS (SELECT 1 FROM public.game_lists l WHERE l.id = tierlist_items.list_id));

-- save_tierlist (a definer) is the only writer of a board: the pyramid's
-- rows and capacities, the label, colour and count limits all live there,
-- and the owner's direct writes skipped every one of them. No code path
-- wrote these tables directly as a request role; the owner write policies
-- stay and grant nothing without the privilege.
REVOKE INSERT, UPDATE, DELETE ON public.tierlist_tiers, public.tierlist_items
  FROM uloggd_authenticated, uloggd_anon;

-- ---------------------------------------------------------------------------
-- 5. A reader's own marks on a card.
-- ---------------------------------------------------------------------------

-- Private to the reader: nobody else, the card's owner included, reads them.
-- The centre is always marked and never stored. A mark is on a game, not a
-- cell, so it follows the game when the owner moves it, and goes with it.
CREATE TABLE IF NOT EXISTS public.list_bingo_marks (
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.game_list_items(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (profile_id, item_id)
);
-- The cascade from a game leaving a card, and a card's marks per reader.
CREATE INDEX IF NOT EXISTS list_bingo_marks_item ON public.list_bingo_marks(item_id);
ALTER TABLE public.list_bingo_marks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS list_bingo_marks_own_read ON public.list_bingo_marks;
CREATE POLICY list_bingo_marks_own_read ON public.list_bingo_marks
  FOR SELECT TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
DROP POLICY IF EXISTS list_bingo_marks_own_delete ON public.list_bingo_marks;
CREATE POLICY list_bingo_marks_own_delete ON public.list_bingo_marks
  FOR DELETE TO uloggd_authenticated
  USING (profile_id = (SELECT private.current_profile_id()));
-- The item and its card are read under the reader's own policies, so a card
-- they cannot see (private, followers only, a block either way, a suspended
-- author) cannot be marked, and neither can anything that is not a card.
DROP POLICY IF EXISTS list_bingo_marks_own_insert ON public.list_bingo_marks;
CREATE POLICY list_bingo_marks_own_insert ON public.list_bingo_marks
  FOR INSERT TO uloggd_authenticated
  WITH CHECK (
    profile_id = (SELECT private.current_profile_id())
    AND EXISTS (
      SELECT 1 FROM public.game_list_items i
      JOIN public.game_lists l ON l.id = i.list_id
      WHERE i.id = list_bingo_marks.item_id AND l.kind = 'BINGO'
    )
  );

-- Exactly these, whatever default privileges a database carries: nothing to
-- visitors, and no UPDATE, since a mark has nothing to change.
REVOKE ALL ON public.list_bingo_marks
  FROM PUBLIC, uloggd_anon, uloggd_authenticated, uloggd_backend;
GRANT SELECT, INSERT, DELETE ON public.list_bingo_marks TO uloggd_authenticated, uloggd_backend;

-- Marking is quick work: a whole card by "mark the ones I played" is 24
-- rows, and five cards' worth in five minutes is far past anybody's hand.
CREATE OR REPLACE FUNCTION private.rate_limit_bingo_mark()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
begin
  perform private.claim_rate_limit('bingo_mark', 120, interval '5 minutes');
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.rate_limit_bingo_mark() FROM PUBLIC;

DROP TRIGGER IF EXISTS rate_limit_list_bingo_marks ON public.list_bingo_marks;
CREATE TRIGGER rate_limit_list_bingo_marks
  BEFORE INSERT ON public.list_bingo_marks
  FOR EACH ROW EXECUTE FUNCTION private.rate_limit_bingo_mark();

-- Suspended accounts and sessions owing a second factor change nothing, here
-- as on every table of user content. A mark deleted by a cascade is checked
-- as whoever deleted its game, card or account, and every one of those rows
-- carries this trigger and was checked first, so the cascade adds no refusal
-- of its own (unlike content_likes before 0118).
DROP TRIGGER IF EXISTS require_mfa_for_mutation ON public.list_bingo_marks;
CREATE TRIGGER require_mfa_for_mutation
  BEFORE INSERT OR DELETE ON public.list_bingo_marks
  FOR EACH ROW EXECUTE FUNCTION private.require_mfa_for_mutation();

/*
 * Replaces the caller's marks on one card with `item_ids` (null or empty
 * clears them) and returns the ids now marked, in cell order. Only what
 * changed is written, so a toggle costs one row of the rate limit.
 *
 * SECURITY INVOKER on purpose: every statement runs as the caller, so the
 * card is found through its own read policy and the marks through theirs,
 * and the rules are the ones above rather than a copy of them. Refusals: no
 * identity 42501; a card the caller cannot read P0002; a list that is not a
 * card, or an id that is not a game of this card, 22023 (nothing is
 * written); a suspended account or a missing second factor 42501; the rate
 * limit 53400 with the retry in HINT.
 */
CREATE OR REPLACE FUNCTION public.set_bingo_marks(target_list uuid, item_ids uuid[])
 RETURNS uuid[]
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  wanted uuid[] := coalesce(item_ids, '{}'::uuid[]);
  card_kind text;
  result uuid[];
begin
  if caller is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select l.kind into card_kind from public.game_lists l where l.id = target_list;
  if card_kind is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  if card_kind <> 'BINGO' then raise exception 'not a bingo card' using errcode = '22023'; end if;
  if array_position(wanted, null) is not null or exists (
    select 1 from unnest(wanted) as asked(id)
    where not exists (
      select 1 from public.game_list_items item
      where item.id = asked.id and item.list_id = target_list
    )
  ) then
    raise exception 'not on this card' using errcode = '22023';
  end if;

  delete from public.list_bingo_marks mark
   using public.game_list_items item
   where mark.profile_id = caller
     and item.id = mark.item_id
     and item.list_id = target_list
     and mark.item_id <> all(wanted);

  insert into public.list_bingo_marks(profile_id, item_id)
  select caller, asked.id
  from (select distinct unnest(wanted) as id) asked
  where not exists (
    select 1 from public.list_bingo_marks mark
    where mark.profile_id = caller and mark.item_id = asked.id
  )
  on conflict do nothing;

  select coalesce(array_agg(mark.item_id order by item.cell), '{}'::uuid[]) into result
  from public.list_bingo_marks mark
  join public.game_list_items item on item.id = mark.item_id
  where mark.profile_id = caller and item.list_id = target_list;
  return result;
end;
$function$;

REVOKE ALL ON FUNCTION public.set_bingo_marks(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_bingo_marks(uuid, uuid[]) TO uloggd_authenticated, uloggd_backend;

-- ---------------------------------------------------------------------------
-- 6. The account's data (art. 18 II and V): 0132's export and, since 0142,
--    the account's bingo marks, each with the card it is on. A list's
--    `tier_shape`, its items' `cell` and its placed games' `from_catalog`
--    arrive through to_jsonb with the rest of their rows.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.export_account_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if private.current_profile_id() is not null
     and not private.current_mfa_verified()
     and exists (
       select 1 from uloggd_auth."user" u
        where u.id = private.current_profile_id()
          and (u.two_factor_enabled or u.legacy_mfa_reenrollment)
     ) then
    raise exception 'mfa_required' using errcode = '42501';
  end if;
  return (
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (
      select to_jsonb(p) - 'verified_by'
        from public.profiles p where p.id = private.current_profile_id()
    ),
    'library', (
      select coalesce(jsonb_agg(to_jsonb(g)), '[]'::jsonb)
        from public.user_games g where g.profile_id = private.current_profile_id()
    ),
    'copies', (
      select coalesce(jsonb_agg(to_jsonb(e) order by e.created_at), '[]'::jsonb)
        from public.library_entries e where e.profile_id = private.current_profile_id()
    ),
    'ignored_games', (
      select coalesce(jsonb_agg(to_jsonb(i) order by i.created_at), '[]'::jsonb)
        from public.ignored_games i where i.profile_id = private.current_profile_id()
    ),
    'reviews', (
      select coalesce(jsonb_agg(to_jsonb(r)), '[]'::jsonb)
        from public.reviews r where r.profile_id = private.current_profile_id()
    ),
    'sessions', (
      select coalesce(jsonb_agg(to_jsonb(d)), '[]'::jsonb)
        from public.diary_entries d where d.profile_id = private.current_profile_id()
    ),
    'journeys', (
      select coalesce(jsonb_agg(to_jsonb(j)), '[]'::jsonb)
        from public.journeys j where j.profile_id = private.current_profile_id()
    ),
    'lists', (
      select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
          'items', (
            select coalesce(jsonb_agg(to_jsonb(item) order by item.position, item.created_at), '[]'::jsonb)
              from public.game_list_items item where item.list_id = l.id
          ),
          'tiers', (
            select coalesce(jsonb_agg(to_jsonb(tier) order by tier.position), '[]'::jsonb)
              from public.tierlist_tiers tier where tier.list_id = l.id
          ),
          'tier_items', (
            select coalesce(jsonb_agg(to_jsonb(placed) order by placed.tier_id, placed.position), '[]'::jsonb)
              from public.tierlist_items placed where placed.list_id = l.id
          )
        )), '[]'::jsonb)
        from public.game_lists l where l.profile_id = private.current_profile_id()
    ),
    'list_folders', (
      select coalesce(jsonb_agg(to_jsonb(f) || jsonb_build_object(
          'list_ids', (
            select coalesce(jsonb_agg(item.list_id order by item.created_at), '[]'::jsonb)
              from public.list_folder_items item where item.folder_id = f.id
          )
        ) order by f.position), '[]'::jsonb)
        from public.list_folders f where f.profile_id = private.current_profile_id()
    ),
    'awards', (
      select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at), '[]'::jsonb)
        from public.game_awards a where a.profile_id = private.current_profile_id()
    ),
    'screenshots', (
      select coalesce(jsonb_agg(to_jsonb(s)), '[]'::jsonb)
        from public.screenshots s where s.profile_id = private.current_profile_id()
    ),
    'comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.content_comments c where c.author_id = private.current_profile_id()
    ),
    'profile_comments', (
      select coalesce(jsonb_agg(to_jsonb(c)), '[]'::jsonb)
        from public.profile_comments c where c.author_id = private.current_profile_id()
    ),
    'likes', (
      select coalesce(jsonb_agg(to_jsonb(k) order by k.created_at), '[]'::jsonb)
        from public.content_likes k where k.profile_id = private.current_profile_id()
    ),
    -- Like a like: the mark and what it is on, by id, not the card's
    -- contents, which are its owner's.
    'bingo_marks', (
      select coalesce(jsonb_agg(
          to_jsonb(m) || jsonb_build_object('list_id', i.list_id)
          order by m.created_at, m.item_id
        ), '[]'::jsonb)
        from public.list_bingo_marks m
        join public.game_list_items i on i.id = m.item_id
       where m.profile_id = private.current_profile_id()
    ),
    'follows', (
      select coalesce(jsonb_agg(to_jsonb(f)), '[]'::jsonb)
        from public.follows f where f.follower_id = private.current_profile_id()
    ),
    'drafts', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.drafts d where d.profile_id = private.current_profile_id()
    ),
    'profile_layout', (
      select to_jsonb(layout)
        from public.profile_layouts layout
       where layout.profile_id = private.current_profile_id()
    ),
    'minerals', (
      select coalesce(jsonb_agg(to_jsonb(m)), '[]'::jsonb)
        from public.mineral_grants m where m.profile_id = private.current_profile_id()
    ),
    'recently_viewed', (
      select coalesce(jsonb_agg(to_jsonb(v)), '[]'::jsonb)
        from public.content_views v where v.viewer_id = private.current_profile_id()
    ),
    'developer_apps', (
      select coalesce(jsonb_agg(to_jsonb(d) order by d.created_at), '[]'::jsonb)
        from public.developer_apps d where d.profile_id = private.current_profile_id()
    ),
    -- Without when a report or staff asked for a re-check or a re-review,
    -- or a report hold (since 0132), which the owner view leaves out too
    -- (the column grants above), and with each check's kind as the owner
    -- view shows it.
    'arcade_apps', (
      select coalesce(jsonb_agg(
          to_jsonb(a) - 'report_check_at' - 'rereview_requested_at' - 'next_check_at'
            - 'report_hold_due_at' - 'report_hold_kind' - 'report_hold_released_at'
          || jsonb_build_object(
          'listings', (
            select coalesce(jsonb_agg(to_jsonb(l) || jsonb_build_object(
                'media', (
                  select coalesce(jsonb_agg(to_jsonb(m) order by m.kind, m.position), '[]'::jsonb)
                    from public.arcade_app_media m where m.listing_id = l.id
                )
              ) order by l.number), '[]'::jsonb)
              from public.arcade_listings l where l.app_id = a.id
          ),
          'releases', (
            select coalesce(jsonb_agg(
                to_jsonb(r) - 'review_claimed_by' - 'review_claimed_until' order by r.number
              ), '[]'::jsonb)
              from public.arcade_releases r where r.app_id = a.id
          ),
          'checks', (
            select coalesce(jsonb_agg(
                to_jsonb(c) - 'check_token' - 'requested_by'
                  || jsonb_build_object('kind', private.arcade_owner_check_kind(c))
                order by c.created_at
              ), '[]'::jsonb)
              from public.arcade_url_checks c where c.app_id = a.id
          ),
          'events', (
            select coalesce(jsonb_agg(
                jsonb_build_object('kind', e.kind, 'at', e.at, 'release_id', e.release_id) order by e.at, e.id
              ), '[]'::jsonb)
              from public.arcade_app_events e
             where e.app_id = a.id and not private.arcade_staff_only_event(e.kind)
          )
        ) order by a.created_at), '[]'::jsonb)
        from public.arcade_apps a where a.profile_id = private.current_profile_id()
    ),
    'arcade_developer_terms', (
      select coalesce(jsonb_agg(to_jsonb(t) order by t.accepted_at), '[]'::jsonb)
        from private.arcade_developer_terms t where t.profile_id = private.current_profile_id()
    ),
    'arcade_origins', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.claimed_at), '[]'::jsonb)
        from private.arcade_origins o where o.profile_id = private.current_profile_id()
    ),
    'arcade_publisher_block', (
      select jsonb_build_object('since', b.added_at)
        from private.arcade_publisher_blocks b where b.profile_id = private.current_profile_id()
    ),
    -- Reached only by a session that passed the account's second factor,
    -- or by an account that has none (the refusal above).
    'arcade_dev_overrides', (
      select coalesce(jsonb_agg(to_jsonb(o) order by o.set_at), '[]'::jsonb)
        from public.arcade_dev_overrides o
       where o.profile_id = private.current_profile_id()
    ),
    'arcade_grants', (
      select coalesce(jsonb_agg(to_jsonb(g) order by g.granted_at), '[]'::jsonb)
        from public.arcade_grants g where g.profile_id = private.current_profile_id()
    ),
    -- What uloggd keeps and sends a game about the player's grants (renames,
    -- revokes and their delivery), found by the grant's pairwise subject;
    -- without the worker's lease.
    'arcade_data_events', (
      select coalesce(jsonb_agg(
          to_jsonb(e) - 'lease_token' - 'lease_until' order by e.created_at, e.id
        ), '[]'::jsonb)
        from private.arcade_data_events e
        join public.arcade_grants g on g.app_id = e.app_id and g.subject = e.subject
       where g.profile_id = private.current_profile_id()
    ),
    'arcade_notices', (
      select coalesce(jsonb_agg(to_jsonb(n) order by n.accepted_at), '[]'::jsonb)
        from public.arcade_notices n where n.profile_id = private.current_profile_id()
    ),
    'arcade_plays', (
      select coalesce(jsonb_agg(to_jsonb(p) order by p.started_at), '[]'::jsonb)
        from public.arcade_plays p where p.profile_id = private.current_profile_id()
    ),
    'arcade_reviews', (
      select coalesce(jsonb_agg(to_jsonb(v) order by v.claimed_at), '[]'::jsonb)
        from public.arcade_reviews v where v.reviewer_id = private.current_profile_id()
    )
  )
  where private.current_profile_id() is not null
  );
end;
$function$;
