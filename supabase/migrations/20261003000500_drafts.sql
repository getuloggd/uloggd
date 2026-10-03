-- Drafts: things somebody started making and has not published yet.
--
-- Three kinds of thing are made here, and a draft means something different
-- for each, so there are three mechanisms rather than one table pretending:
--
-- * A review, a session and a screenshot are written in a composer and only
--   exist once published. Their drafts are the composer's state, kept in
--   `public.drafts` until they are published or thrown away. Nothing of them
--   reaches a feed, a count, an average or a level until then, because
--   nothing of them exists in the tables those read.
-- * A list, and a tierlist, are built over time after they are created. Their
--   draft is the list itself, marked as one, and held private until it is
--   published. Private is already owner-only on every path that reads lists,
--   which is what makes the mark safe without auditing each of them.
-- * An award edition already has a DRAFT status of its own.
--
-- `/drafts` reads all three.

create table public.drafts (
  id uuid primary key default gen_random_uuid(),
  public_id text not null unique default public.new_public_id(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  kind text not null check (kind in ('review', 'session', 'screenshot')),
  title text not null default '' check (char_length(title) <= 200),
  igdb_id integer not null check (igdb_id > 0),
  game_slug text not null check (game_slug ~ '^[a-z0-9-]{1,80}$'),
  -- What the composer had on screen. Bounded: a review's text tops out at a
  -- few tens of kilobytes, and nothing else in a composer is large.
  payload jsonb not null default '{}'::jsonb
    check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 131072),
  -- A screenshot draft's image. Uploaded, processed and screened by the
  -- server when the draft is saved, and written by that route alone: the
  -- columns are not granted to the browser, so the screening result cannot be
  -- set by the person it would hold back.
  image_url text,
  image_width integer,
  image_height integer,
  image_sensitive_detected boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (image_url is null or kind = 'screenshot')
);
create index drafts_owner_idx on public.drafts (profile_id, updated_at desc, id desc);

alter table public.drafts enable row level security;
create policy drafts_owner_read on public.drafts for select to authenticated
  using (profile_id = auth.uid());
create policy drafts_owner_insert on public.drafts for insert to authenticated
  with check (profile_id = auth.uid());
create policy drafts_owner_update on public.drafts for update to authenticated
  using (profile_id = auth.uid()) with check (profile_id = auth.uid());
create policy drafts_owner_delete on public.drafts for delete to authenticated
  using (profile_id = auth.uid());
grant select, delete on public.drafts to authenticated;
grant insert (profile_id, kind, title, igdb_id, game_slug, payload)
  on public.drafts to authenticated;
grant update (title, payload) on public.drafts to authenticated;
grant all privileges on public.drafts to service_role;

-- A ceiling on how many, and on how often they are saved. Saving is a press,
-- not every keystroke, so a hundred and twenty in ten minutes is generous.
create function private.guard_draft() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if (select count(*) from public.drafts where profile_id = new.profile_id) >= 200 then
      raise exception 'draft limit reached' using errcode = '53400';
    end if;
  elsif new.profile_id <> old.profile_id or new.kind <> old.kind
    or new.public_id <> old.public_id or new.id <> old.id then
    raise exception 'draft identity is immutable' using errcode = '22023';
  end if;
  perform private.claim_rate_limit('draft.save', 120, interval '10 minutes');
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.guard_draft() from public, anon, authenticated;
create trigger drafts_guard before insert or update on public.drafts
  for each row execute function private.guard_draft();
create trigger require_mfa_for_mutation before insert or update or delete on public.drafts
  for each row execute function private.require_mfa_for_mutation();

-- The image goes to the same deletion queue every other image does, and is
-- kept while anything still points at it: publishing a screenshot draft hands
-- the image to the screenshot, and deleting the draft afterwards must not take
-- it.
create trigger draft_media_cleanup after delete or update of image_url on public.drafts
  for each row execute function public.enqueue_old_media('image_url');

create or replace function public.media_is_referenced(key text)
returns boolean
language sql stable security definer set search_path = ''
as $$
 select exists(select 1 from public.profiles where avatar_url=key or banner_url=key)
 or exists(select 1 from public.profile_image_history where image_url=key)
 or exists(select 1 from public.screenshots where image_url=key)
 or exists(select 1 from public.diary_entry_images where image_url=key)
 or exists(select 1 from public.drafts where image_url=key)
$$;

-- Lists. A draft list is a private list with the mark: the check is what
-- keeps it private, so no reader has to know drafts exist.
alter table public.game_lists add column draft boolean not null default false;
alter table public.game_lists add constraint game_lists_draft_private
  check (not draft or visibility = 'PRIVATE');

-- Saving a draft list's settings keeps it private. The settings dialog sends
-- a visibility like any other list's; for a draft that is a choice deferred to
-- publishing, not a failed save.
create or replace function public.update_game_list(target_list uuid, list_name text, list_description text default null, list_visibility public."Visibility" default 'PUBLIC', list_ranked boolean default null)
returns public.game_lists
language plpgsql security definer set search_path = ''
as $$
declare result public.game_lists;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if char_length(trim(list_name)) not between 1 and 100 then raise exception 'invalid name' using errcode = '22023'; end if;
  if char_length(trim(coalesce(list_description, ''))) > 500 then raise exception 'description too long' using errcode = '22023'; end if;
  update public.game_lists set
    name = trim(list_name),
    description = nullif(trim(list_description), ''),
    visibility = case when draft then 'PRIVATE'::public."Visibility" else list_visibility end,
    ranked = coalesce(list_ranked, ranked),
    updated_at = now()
  where id = target_list and profile_id = auth.uid()
  returning * into result;
  if result.id is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  return result;
end;
$$;

-- Marking a list as a draft, and publishing one. Owner only; publishing is
-- where the visibility is finally chosen.
create function public.set_game_list_draft(target_list uuid, is_draft boolean, next_visibility public."Visibility" default 'PUBLIC')
returns public.game_lists
language plpgsql security definer set search_path = ''
as $$
declare result public.game_lists;
begin
  if auth.uid() is null then raise exception 'authentication required' using errcode = '42501'; end if;
  update public.game_lists set
    draft = is_draft,
    visibility = case when is_draft then 'PRIVATE'::public."Visibility" else next_visibility end,
    updated_at = now()
  where id = target_list and profile_id = auth.uid()
  returning * into result;
  if result.id is null then raise exception 'list not found' using errcode = 'P0002'; end if;
  return result;
end;
$$;
revoke all on function public.set_game_list_draft(uuid, boolean, public."Visibility") from public, anon;
grant execute on function public.set_game_list_draft(uuid, boolean, public."Visibility") to authenticated;
