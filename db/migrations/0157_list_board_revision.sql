-- The rest of phase 1 of the collaborative lists plan, and phase 2: the
-- owner approved both on 2026-12-06 ("aprovo tudo").
--
--  1. The second step of 0155's invitation change, as 0146's second step
--     was to send_minerals: public.add_list_collaborator no longer adds
--     anybody. It sends an invitation (public.invite_list_collaborator, with
--     its limits and refusals) and answers null, or the collaboration when the
--     person already collaborates, as it always did. 0155 kept it adding
--     directly for the build that ran before 0155; no replica runs that
--     build once this ships, and nothing in this one calls it.
--  2. A tier list's board gets a revision, so two editors cannot overwrite
--     each other without knowing. game_lists.board_revision counts the
--     saves of the board. public.save_tierlist_at(list, tiers, items,
--     expected_revision) saves only while the board is still at the revision
--     the editor read, and answers the new one; otherwise it changes nothing
--     and refuses with 40001 'board changed' (HINT: the revision there is
--     now), which the API answers as 409 conflict, reason board_changed. A
--     null expected_revision saves whatever is there, as before. The name is
--     new on purpose: 0142 found that an overload with named arguments makes
--     the running build's named call ambiguous. Pyramids are tier lists and
--     save through the same function. Bingo cards have no whole-board save:
--     every change is one cell, already refused with cell_taken.
--
-- The build still serving during the deploy calls save_tierlist(list,
-- tiers, items) by name; it keeps working, now as save_tierlist_at with no
-- expected revision, and its saves move the revision on, so the new build's
-- editors see them as somebody else's change. It never names board_revision.
--
-- Locks. board_revision is a NOT NULL column with a constant default, a
-- change of the catalogue only, but ADD COLUMN takes ACCESS EXCLUSIVE on
-- public.game_lists, which every page reads: it is taken first, with
-- lock_timeout at 100ms and up to 50 tries, as 0132 did, so a long read in
-- the way makes the file wait in short steps instead of queueing every
-- request behind it.
--
-- Safe to run twice: IF NOT EXISTS, CREATE OR REPLACE, grants restated.
--
-- Forward only.

-- 1. The column (the lock of the header).

DO $locks$
DECLARE
  attempt integer := 0;
  runner_timeout text := current_setting('lock_timeout');
BEGIN
  PERFORM set_config('lock_timeout', '100ms', true);
  LOOP
    BEGIN
      LOCK TABLE public.game_lists IN ACCESS EXCLUSIVE MODE;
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

ALTER TABLE public.game_lists
  ADD COLUMN IF NOT EXISTS board_revision bigint NOT NULL DEFAULT 0;

-- 2. Saving a board at a revision.

/*
 * 0142's save_tierlist, with the board's revision: the list's row is locked
 * for the save, so two saves of one board run one after the other and the
 * second sees the first's revision. A save with an expected revision that is
 * no longer the board's changes nothing (40001, the current revision in the
 * HINT); one without saves anyway. Every save moves the revision on by one
 * and answers it. The limits, labels, colours, catalogue picks and pyramid
 * rules are 0142's, unchanged.
 */
CREATE OR REPLACE FUNCTION public.save_tierlist_at(target_list uuid, tiers jsonb, items jsonb, expected_revision bigint)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  owner uuid;
  list_kind text;
  list_shape text;
  current_revision bigint;
  picks integer[];
  tier jsonb;
  item jsonb;
begin
  if private.current_profile_id() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if not exists (select 1 from public.game_lists where id = target_list) then
    raise exception 'list not found' using errcode = 'P0002';
  end if;
  if not private.can_edit_list(target_list) then raise exception 'not an editor' using errcode = '42501'; end if;
  select profile_id, kind, tier_shape, board_revision
    into owner, list_kind, list_shape, current_revision
  from public.game_lists where id = target_list
  for update;
  if owner is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  if list_kind <> 'TIERLIST' then raise exception 'not a tierlist' using errcode = '22023'; end if;
  if expected_revision is not null and expected_revision <> current_revision then
    raise exception 'board changed' using errcode = '40001', hint = current_revision::text;
  end if;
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

  update public.game_lists
     set updated_at = now(), board_revision = board_revision + 1
   where id = target_list
  returning board_revision into current_revision;
  return current_revision;
end;
$function$;

-- The name the build still serving calls, with its named arguments: a save
-- at whatever revision the board is.
CREATE OR REPLACE FUNCTION public.save_tierlist(target_list uuid, tiers jsonb, items jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  perform public.save_tierlist_at(target_list, tiers, items, null);
end;
$function$;

REVOKE ALL ON FUNCTION public.save_tierlist_at(uuid, jsonb, jsonb, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_tierlist_at(uuid, jsonb, jsonb, bigint)
  TO uloggd_authenticated, uloggd_backend;

-- 3. Adding somebody is inviting them.

/*
 * 0111's name, 0155's rules: an invitation the person accepts or not
 * (invite_list_collaborator, with its owner check, limits and refusals).
 * Answers null, since nobody collaborates yet, or the collaboration of
 * somebody already collaborating, as adding them again always did.
 */
CREATE OR REPLACE FUNCTION public.add_list_collaborator(target_list uuid, collaborator_username text)
RETURNS public.list_collaborators
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
declare
  result public.list_collaborators;
begin
  begin
    perform public.invite_list_collaborator(target_list, collaborator_username);
  exception when sqlstate '55006' then
    select c.* into result
      from public.list_collaborators c
      join public.profiles p on p.id = c.profile_id
     where c.list_id = target_list
       and lower(p.username) = lower(trim(collaborator_username));
  end;
  return result;
end;
$$;
