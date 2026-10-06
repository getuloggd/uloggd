-- Shared lists stay tidy: a collaborator adds games and looks after their
-- own picks, and the order is the owner's.
--
-- 0111 let every collaborator remove, mark, annotate and reorder any game in
-- the list. With several people on one list that is a list anybody can
-- rearrange or empty, so:
--
--   * reordering (drag, arrows, "to the top") is the owner's alone;
--   * removing a game, its mark and its note belong to the owner and to
--     whoever added that game;
--   * adding stays open to every collaborator, and a tierlist is still
--     arranged together.
--
-- Forward only. The functions are recreated from their 0111 definitions with
-- the check narrowed; their grants carry over.

/* Whether the caller owns a list. */
CREATE OR REPLACE FUNCTION private.owns_list(target_list uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.current_profile_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.game_lists l
    WHERE l.id = target_list AND l.profile_id = private.current_profile_id()
  );
$$;

/* The owner, or the collaborator who added this game. */
CREATE OR REPLACE FUNCTION private.can_edit_list_item(target_list uuid, target_item uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.owns_list(target_list) OR (
    private.is_list_collaborator(target_list) AND EXISTS (
      SELECT 1 FROM public.game_list_items item
      WHERE item.id = target_item AND item.list_id = target_list
        AND item.added_by = private.current_profile_id()
    )
  );
$$;

REVOKE ALL ON FUNCTION private.owns_list(uuid), private.can_edit_list_item(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.owns_list(uuid), private.can_edit_list_item(uuid, uuid)
  TO uloggd_authenticated, uloggd_anon, uloggd_backend;

-- Direct writes by a collaborator reach only the rows they added. Positions
-- move through the functions below, which check for the owner.
DROP POLICY IF EXISTS game_list_items_collaborator_update ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_update ON public.game_list_items
  FOR UPDATE TO uloggd_authenticated
  USING (private.is_list_collaborator(list_id) AND added_by = private.current_profile_id())
  WITH CHECK (private.is_list_collaborator(list_id) AND added_by = private.current_profile_id());
DROP POLICY IF EXISTS game_list_items_collaborator_delete ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_delete ON public.game_list_items
  FOR DELETE TO uloggd_authenticated
  USING (private.is_list_collaborator(list_id) AND added_by = private.current_profile_id());

CREATE OR REPLACE FUNCTION public.move_list_item(target_list uuid, item_id uuid, direction text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare current_position integer;
declare neighbor_id uuid;
declare neighbor_position integer;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if direction not in ('up', 'down', 'top') then raise exception 'invalid direction' using errcode = '22023'; end if;
  if not private.owns_list(target_list) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  select item.position into current_position from public.game_list_items item
  where item.id = item_id and item.list_id = target_list;
  if current_position is null then raise exception 'item not found' using errcode = 'P0002'; end if;

  if direction = 'top' then
    if current_position = 0 then return false; end if;
    update public.game_list_items set position = -1 where id = item_id;
    with ordered as (
      select id, row_number() over(order by position, created_at) - 1 as new_position
      from public.game_list_items where list_id = target_list
    )
    update public.game_list_items item set position = ordered.new_position
    from ordered where item.id = ordered.id and item.position <> ordered.new_position;
    return true;
  end if;

  if direction = 'up' then
    select item.id, item.position into neighbor_id, neighbor_position from public.game_list_items item
    where item.list_id = target_list and item.position < current_position
    order by item.position desc limit 1;
  else
    select item.id, item.position into neighbor_id, neighbor_position from public.game_list_items item
    where item.list_id = target_list and item.position > current_position
    order by item.position asc limit 1;
  end if;
  if neighbor_id is null then return false; end if;

  update public.game_list_items set position = neighbor_position where id = item_id;
  update public.game_list_items set position = current_position where id = neighbor_id;
  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.place_list_item(target_list uuid, item_id uuid, new_position integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare item_count integer;
declare target_index numeric;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not private.owns_list(target_list) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  if not exists(select 1 from public.game_list_items where id = item_id and list_id = target_list) then
    raise exception 'item not found' using errcode = 'P0002';
  end if;

  select count(*) into item_count from public.game_list_items where list_id = target_list;
  target_index := greatest(0, least(new_position, item_count - 1)) - 0.5;

  with others as (
    select item.id, (row_number() over (order by item.position, item.created_at) - 1)::numeric as sort_key
    from public.game_list_items item
    where item.list_id = target_list and item.id <> item_id
  ),
  keyed as (
    select id, sort_key from others
    union all
    select item_id, target_index
  ),
  ranked as (
    select id, row_number() over (order by sort_key) - 1 as final_position from keyed
  )
  update public.game_list_items item set position = ranked.final_position
  from ranked
  where item.id = ranked.id and item.position <> ranked.final_position;

  return true;
end;
$function$;

CREATE OR REPLACE FUNCTION public.remove_game_from_list(target_list uuid, game_id integer)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare removed boolean;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not (
    private.owns_list(target_list)
    or exists (
      select 1 from public.game_list_items item
      where item.list_id = target_list and item.igdb_id = game_id
        and private.can_edit_list_item(target_list, item.id)
    )
  ) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.game_list_items where list_id = target_list and igdb_id = game_id;
  removed := found;
  with ordered as (select id, row_number() over(order by position, created_at) - 1 as new_position from public.game_list_items where list_id = target_list)
  update public.game_list_items item set position = ordered.new_position from ordered where item.id = ordered.id;
  return removed;
end; $function$;

CREATE OR REPLACE FUNCTION public.set_list_item_mark(target_list uuid, item_id uuid, mode text DEFAULT NULL::text, colour text DEFAULT NULL::text)
 RETURNS public.game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  result public.game_list_items;
  chosen text := case
    when colour is null then null
    -- A literal arrives in whatever case the colour input produced. One
    -- spelling per colour, so two identical marks are identical rows.
    when colour like '#%' then lower(colour)
    else upper(colour)
  end;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if not private.can_edit_list_item(target_list, item_id) then
    raise exception 'not the owner' using errcode = '42501';
  end if;
  if mode is not null and mode not in ('COLOR', 'DIM') then
    raise exception 'invalid mark mode' using errcode = '22023';
  end if;
  if chosen is not null
     and chosen not in (
       'RED', 'ORANGE', 'YELLOW', 'GREEN', 'CYAN', 'BLUE', 'PURPLE',
       'PINK', 'NEUTRAL'
     )
     and chosen !~ '^#[0-9a-f]{6}$' then
    raise exception 'invalid mark colour' using errcode = '22023';
  end if;

  update public.game_list_items
  set
    mark_mode = mode,
    mark_color = case when mode = 'COLOR' then chosen else null end
  where id = item_id and list_id = target_list
  returning * into result;
  if result.id is null then
    raise exception 'item not found' using errcode = 'P0002';
  end if;

  update public.game_lists set updated_at = now() where id = target_list;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.set_list_item_note(target_list uuid, item_id uuid, item_note text DEFAULT NULL::text)
 RETURNS public.game_list_items
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result public.game_list_items;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(coalesce(item_note, ''))) > 300 then raise exception 'note too long' using errcode = '22023'; end if;
  if not private.can_edit_list_item(target_list, item_id) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  update public.game_list_items set note = nullif(trim(item_note), '')
  where id = item_id and list_id = target_list returning * into result;
  if result.id is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;
