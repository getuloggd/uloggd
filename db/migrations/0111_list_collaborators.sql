-- Shared lists: an owner invites people who can edit a list with them.
--
-- A list was edited by its owner alone, checked in seven functions and the
-- item policies as "profile_id = the caller". A collaborator can now add,
-- remove, reorder, mark and annotate games and arrange a tierlist; the list's
-- name, visibility, folders, deletion and who collaborates stay the owner's.
-- Each item remembers who added it, so a list like "one game each" can say
-- whose pick every game was.
--
-- Forward only. The functions are recreated from their 0102 definitions with
-- the owner check replaced by private.can_edit_list; their grants carry over.

CREATE TABLE IF NOT EXISTS public.list_collaborators (
  list_id uuid NOT NULL REFERENCES public.game_lists(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (list_id, profile_id)
);
CREATE INDEX IF NOT EXISTS list_collaborators_profile
  ON public.list_collaborators(profile_id);
ALTER TABLE public.list_collaborators ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.game_list_items
  ADD COLUMN IF NOT EXISTS added_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

/* Whether the caller collaborates on a list (not whether they own it). */
CREATE OR REPLACE FUNCTION private.is_list_collaborator(target_list uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.current_profile_id() IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.list_collaborators c
    WHERE c.list_id = target_list AND c.profile_id = private.current_profile_id()
  );
$$;

/* Owner or collaborator: who may change a list's games. */
CREATE OR REPLACE FUNCTION private.can_edit_list(target_list uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $$
  SELECT private.current_profile_id() IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.game_lists l
      WHERE l.id = target_list AND l.profile_id = private.current_profile_id()
    )
    OR private.is_list_collaborator(target_list)
  );
$$;

REVOKE ALL ON FUNCTION private.is_list_collaborator(uuid), private.can_edit_list(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.is_list_collaborator(uuid), private.can_edit_list(uuid)
  TO uloggd_authenticated, uloggd_anon, uloggd_backend;

-- Who collaborates is as visible as the list: anyone who can read the list
-- sees its collaborators. Changes only go through the functions below.
DROP POLICY IF EXISTS list_collaborators_read ON public.list_collaborators;
CREATE POLICY list_collaborators_read ON public.list_collaborators
  FOR SELECT TO uloggd_anon, uloggd_authenticated
  USING (EXISTS (SELECT 1 FROM public.game_lists l WHERE l.id = list_id));
GRANT SELECT ON public.list_collaborators TO uloggd_anon, uloggd_authenticated, uloggd_backend;

-- A collaborator reads the list and its games even while it is private or a
-- draft, and writes its games. Permissive, so they add to the owner's.
DROP POLICY IF EXISTS game_lists_collaborator_read ON public.game_lists;
CREATE POLICY game_lists_collaborator_read ON public.game_lists
  FOR SELECT TO uloggd_authenticated USING (private.is_list_collaborator(id));
DROP POLICY IF EXISTS game_list_items_collaborator_read ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_read ON public.game_list_items
  FOR SELECT TO uloggd_authenticated USING (private.is_list_collaborator(list_id));
DROP POLICY IF EXISTS game_list_items_collaborator_insert ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_insert ON public.game_list_items
  FOR INSERT TO uloggd_authenticated WITH CHECK (private.is_list_collaborator(list_id));
DROP POLICY IF EXISTS game_list_items_collaborator_update ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_update ON public.game_list_items
  FOR UPDATE TO uloggd_authenticated
  USING (private.is_list_collaborator(list_id)) WITH CHECK (private.is_list_collaborator(list_id));
DROP POLICY IF EXISTS game_list_items_collaborator_delete ON public.game_list_items;
CREATE POLICY game_list_items_collaborator_delete ON public.game_list_items
  FOR DELETE TO uloggd_authenticated USING (private.is_list_collaborator(list_id));
DROP POLICY IF EXISTS tierlist_tiers_collaborator_read ON public.tierlist_tiers;
CREATE POLICY tierlist_tiers_collaborator_read ON public.tierlist_tiers
  FOR SELECT TO uloggd_authenticated USING (private.is_list_collaborator(list_id));
DROP POLICY IF EXISTS tierlist_items_collaborator_read ON public.tierlist_items;
CREATE POLICY tierlist_items_collaborator_read ON public.tierlist_items
  FOR SELECT TO uloggd_authenticated USING (private.is_list_collaborator(list_id));

/*
 * The owner invites by username: an existing, unbanned account that is not
 * the owner, not blocked either way, up to twenty per list. Adding someone
 * already there changes nothing.
 */
CREATE OR REPLACE FUNCTION public.add_list_collaborator(target_list uuid, collaborator_username text)
RETURNS public.list_collaborators
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  owner uuid;
  invited uuid;
  result public.list_collaborators;
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  select profile_id into owner from public.game_lists where id = target_list;
  if owner is null or owner <> private.current_profile_id() then
    raise exception 'list not found' using errcode = '42501';
  end if;
  select id into invited from public.profiles
  where lower(username) = lower(trim(collaborator_username));
  if invited is null then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  if invited = owner then
    raise exception 'owner already edits' using errcode = '22023';
  end if;
  if public.users_blocked(owner, invited) then
    raise exception 'profile not found' using errcode = 'P0002';
  end if;
  select * into result from public.list_collaborators
  where list_id = target_list and profile_id = invited;
  if found then
    return result;
  end if;
  if (select count(*) from public.list_collaborators where list_id = target_list) >= 20 then
    raise exception 'too many collaborators' using errcode = '22023';
  end if;
  insert into public.list_collaborators(list_id, profile_id, added_by)
  values (target_list, invited, owner)
  on conflict (list_id, profile_id) do update set list_id = excluded.list_id
  returning * into result;
  return result;
end;
$$;

/* The owner removes a collaborator, or a collaborator leaves. */
CREATE OR REPLACE FUNCTION public.remove_list_collaborator(target_list uuid, collaborator uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
begin
  if private.current_profile_id() is null then
    raise exception 'authentication required' using errcode = '42501';
  end if;
  if collaborator <> private.current_profile_id() and not exists (
    select 1 from public.game_lists
    where id = target_list and profile_id = private.current_profile_id()
  ) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  delete from public.list_collaborators
  where list_id = target_list and profile_id = collaborator;
end;
$$;

REVOKE ALL ON FUNCTION public.add_list_collaborator(uuid, text), public.remove_list_collaborator(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_list_collaborator(uuid, text), public.remove_list_collaborator(uuid, uuid)
  TO uloggd_authenticated, uloggd_backend;

-- The editing functions, now for owner or collaborator.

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
  insert into public.game_list_items(list_id, igdb_id, game_slug, position, added_by)
  values(target_list, game_id, trim(game_slug), coalesce((select max(position) + 1 from public.game_list_items where list_id = target_list), 0), private.current_profile_id())
  on conflict(list_id, igdb_id) do update set game_slug = excluded.game_slug
  returning * into result;
  return result;
end;
$function$;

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
  if not private.can_edit_list(target_list) then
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
  if not private.can_edit_list(target_list) then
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
  if not private.can_edit_list(target_list) then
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
  if not private.can_edit_list(target_list) then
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
  if not private.can_edit_list(target_list) then
    raise exception 'list not found' using errcode = '42501';
  end if;
  update public.game_list_items set note = nullif(trim(item_note), '')
  where id = item_id and list_id = target_list returning * into result;
  if result.id is null then raise exception 'item not found' using errcode = 'P0002'; end if;
  return result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner uuid;
  list_kind text;
  tier jsonb;
  item jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  select profile_id, kind into owner, list_kind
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
    -- Skips a game that has left the library, or whose tier was not in the set.
    insert into public.tierlist_items(list_id, tier_id, igdb_id, game_slug, position)
    select
      target_list,
      (item->>'tier_id')::uuid,
      (item->>'igdb_id')::integer,
      item->>'game_slug',
      coalesce((item->>'position')::integer, 0)
    where exists (
      select 1 from public.tierlist_tiers t
      where t.id = (item->>'tier_id')::uuid and t.list_id = target_list
    )
    and exists (
      select 1 from public.user_games g
      where g.profile_id = private.current_profile_id()
        and g.igdb_id = (item->>'igdb_id')::integer
    )
    on conflict (list_id, igdb_id) do nothing;
  end loop;

  update public.game_lists set updated_at = now() where id = target_list;
end;
$function$;

/*
 * A tierlist shows the games still in its editors' libraries: the owner's,
 * and on a shared list each collaborator's too, or a collaborator's pick
 * would vanish from the board. A collaborator also sees a private board.
 */
CREATE OR REPLACE FUNCTION public.tierlist_live_ids(target_list uuid)
 RETURNS SETOF integer
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select distinct ti.igdb_id
  from public.game_lists gl
  join public.tierlist_items ti on ti.list_id = gl.id
  where gl.id = target_list
    and exists (
      select 1 from public.user_games ug
      where ug.igdb_id = ti.igdb_id
        and (
          ug.profile_id = gl.profile_id
          or ug.profile_id in (
            select c.profile_id from public.list_collaborators c where c.list_id = gl.id
          )
        )
    )
    and not public.viewer_blocked_with(gl.profile_id)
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
$function$;
