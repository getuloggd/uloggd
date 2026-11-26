-- Duplicating a list: anyone signed in copies a list they can read (their
-- own, one they collaborate on, or somebody else's visible list used as a
-- template) into a private draft of their own, and the copy remembers where
-- it came from so it can credit the original while its reader may still see
-- it.
--
-- public.duplicate_game_list is SECURITY INVOKER on purpose, as
-- set_bingo_marks is (0142): every statement in it runs as the caller, so
-- the source list, its games and its board are found through the caller's
-- own read policies (visibility, followers, collaborators, blocks either
-- way, a suspended author) rather than through a copy of those rules that
-- could drift from them, and the copy is written the way its owner's editor
-- writes it: the list and its games under the owner's write policies, the
-- board through save_tierlist, the only writer of a board since 0142. So the
-- copy meets every rule a list built by hand meets (the second factor, a
-- suspended account, the hourly list limit, a card's cells, a pyramid's
-- rows), and no new definer can be called to skip one.
--
-- The build running before this one keeps working: it never calls the new
-- function, reads `duplicated_from` only through `select *` (a nullable
-- column it ignores), and never writes it. A copy made on a new replica is
-- an ordinary private draft on the old one, without the credit line.
--
-- Locks: game_lists takes ACCESS EXCLUSIVE for one ADD COLUMN of a nullable
-- column with no default (a catalogue change; its foreign key checks the
-- existing rows, all null), then SHARE for the index on it (thousands of
-- rows), then the trigger. Nothing else is locked.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, grants restated.
--
-- Forward only.

-- ---------------------------------------------------------------------------
-- 1. Where a copy came from.
-- ---------------------------------------------------------------------------

-- The list a copy was made from, null for every list made any other way. It
-- goes null with the original, so a deleted list is never credited.
ALTER TABLE public.game_lists
  ADD COLUMN IF NOT EXISTS duplicated_from uuid REFERENCES public.game_lists(id) ON DELETE SET NULL;

-- Deleting a list looks up its copies to clear their credit; without this
-- every deletion would read the whole table.
CREATE INDEX IF NOT EXISTS game_lists_duplicated_from_idx
  ON public.game_lists (duplicated_from) WHERE duplicated_from IS NOT NULL;

-- The owner's write policies let a person insert and update their own lists
-- directly, so the column needs its own rule, or a list could claim to be
-- based on any list at all, a private one included. A list names its origin
-- only when it is made, and only an origin its maker can read (as
-- duplicate_game_list asks: somebody else's draft is not one); afterwards
-- the credit can only be removed, which is what the foreign key does when the
-- original goes.
--
-- SECURITY INVOKER so the origin is read under the writer's own policies.
-- A write with no identity is the backend's own, which row level security
-- does not restrict either, and a definer writing as the schema owner reads
-- every list; neither is a request.
CREATE OR REPLACE FUNCTION private.guard_list_origin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
begin
  if tg_op = 'UPDATE' then
    if new.duplicated_from is not null and new.duplicated_from is distinct from old.duplicated_from then
      raise exception 'a list keeps its origin' using errcode = '22023';
    end if;
    return new;
  end if;
  if new.duplicated_from is not null
     and private.current_profile_id() is not null
     and not exists (
       select 1 from public.game_lists origin
       where origin.id = new.duplicated_from
         and (not origin.draft or origin.profile_id = private.current_profile_id())
     ) then
    raise exception 'list not found' using errcode = 'P0002';
  end if;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.guard_list_origin() FROM PUBLIC;

CREATE OR REPLACE TRIGGER game_lists_origin_guard
  BEFORE INSERT OR UPDATE OF duplicated_from ON public.game_lists
  FOR EACH ROW EXECUTE FUNCTION private.guard_list_origin();

-- ---------------------------------------------------------------------------
-- 2. Duplicating.
-- ---------------------------------------------------------------------------

/*
 * Copies `source_list` into a new private draft owned by the caller and
 * returns the copy. Its name is `copy_name` trimmed and cut to 100
 * characters (the interface sends "<name> (copy)" in the reader's language),
 * or the original's name when that is empty.
 *
 * Copied: the description, kind, shape and (on a collection) `ranked`; a
 * collection's or card's games with their position, note, mark and cell; a
 * board's rows (label, colour, order) and the games it shows, in their rows
 * and order. A board's game outside the new owner's library becomes a
 * catalogue pick (from_catalog), so it survives the copy's saves; one in it
 * follows the library, as on any board (save_tierlist decides both). A game
 * a board stores but no longer shows (it left every editor's library) is not
 * copied: the copy is what its reader saw. Not copied: likes, comments,
 * views, collaborators, folders, readers' bingo marks, the comment setting.
 * The copy's games are added by the caller.
 *
 * Refusals: a visitor (no grant) or no identity 42501; a list the caller
 * cannot read, somebody else's draft (which a collaborator can read) and a
 * missing list are one and the same P0002 'list not found'; a suspended
 * account or a missing second factor 42501 (require_mfa_for_mutation); more
 * than 10 lists made in an hour 53400 with the retry in HINT (the 'list'
 * limit every new list claims, rate_limit_game_lists, so duplicating is no
 * way around it); a board beyond save_tierlist's limits (more than 26 rows
 * or 1000 games, only possible on a board saved before 0142) 22023.
 * Everything happens in the caller's statement: a refusal leaves nothing.
 *
 * No per-game limit applies: the list items and board tables carry none
 * (the hourly list limit is the only one), so a 1000-game board copies in
 * one call.
 */
CREATE OR REPLACE FUNCTION public.duplicate_game_list(source_list uuid, copy_name text DEFAULT NULL::text)
 RETURNS public.game_lists
 LANGUAGE plpgsql
 SECURITY INVOKER
 SET search_path TO ''
AS $function$
declare
  caller uuid := private.current_profile_id();
  original public.game_lists;
  result public.game_lists;
  clean_name text;
  tier_ids jsonb;
  board_tiers jsonb;
  board_items jsonb;
begin
  if caller is null then raise exception 'authentication required' using errcode = '42501'; end if;

  select * into original from public.game_lists l where l.id = source_list;
  if original.id is null or (original.draft and original.profile_id <> caller) then
    raise exception 'list not found' using errcode = 'P0002';
  end if;

  clean_name := trim(left(trim(coalesce(copy_name, '')), 100));
  if clean_name = '' then clean_name := original.name; end if;

  insert into public.game_lists(
    profile_id, name, description, visibility, draft, ranked, kind, tier_shape, duplicated_from
  )
  values (
    caller, clean_name, original.description, 'PRIVATE', true,
    original.kind = 'COLLECTION' and original.ranked,
    original.kind, original.tier_shape, original.id
  )
  returning * into result;

  if original.kind = 'TIERLIST' then
    -- Fresh row ids, mapped from the original's, and the rows renumbered in
    -- their order (position, then id), which is the order a pyramid's
    -- capacities follow: new random ids must not reorder rows that share a
    -- position.
    select coalesce(jsonb_object_agg(t.id::text, gen_random_uuid()), '{}'::jsonb) into tier_ids
    from public.tierlist_tiers t where t.list_id = original.id;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', tier_ids->>(ranked_tier.id::text),
        'label', ranked_tier.label,
        'color', ranked_tier.color,
        'position', ranked_tier.rank - 1
      ) order by ranked_tier.rank), '[]'::jsonb)
      into board_tiers
    from (
      select t.id, t.label, t.color, row_number() over (order by t.position, t.id) as rank
      from public.tierlist_tiers t where t.list_id = original.id
    ) ranked_tier;

    select coalesce(jsonb_agg(jsonb_build_object(
        'tier_id', tier_ids->>(placed.tier_id::text),
        'igdb_id', placed.igdb_id,
        'game_slug', placed.game_slug,
        'position', placed.position
      ) order by placed.tier_id, placed.position, placed.id), '[]'::jsonb)
      into board_items
    from public.tierlist_items placed
    where placed.list_id = original.id
      and placed.igdb_id in (select public.tierlist_live_ids(original.id));

    perform public.save_tierlist(result.id, board_tiers, board_items);
  else
    insert into public.game_list_items(
      list_id, igdb_id, game_slug, position, note, mark_mode, mark_color, cell, added_by
    )
    select result.id, item.igdb_id, item.game_slug, item.position, item.note,
           item.mark_mode, item.mark_color, item.cell, caller
    from public.game_list_items item
    where item.list_id = original.id;
  end if;

  select * into result from public.game_lists l where l.id = result.id;
  return result;
end;
$function$;

REVOKE ALL ON FUNCTION public.duplicate_game_list(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.duplicate_game_list(uuid, text) TO uloggd_authenticated, uloggd_backend;
