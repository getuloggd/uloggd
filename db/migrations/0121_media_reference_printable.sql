-- Legacy media addresses without control characters.
--
-- The reason is the one in 0120: an address can end up inside a CSS
-- `url("...")` on somebody else's screen, where a control character ends
-- the string early.
--
-- Legacy media addresses (https://(cdn.)imgchest.com/...) are still accepted
-- by `valid_media_reference` with anything after the host, and that function
-- stays as it is: it is immutable and sits in CHECK constraints, so
-- tightening it would make every later update of a legacy row fail, a
-- moderator's removal included. Instead a trigger on each column that holds
-- such an address refuses a control character in a NEW or CHANGED value
-- (22023, invalid_request). Rows already stored are not touched, so nothing
-- is scanned. A storage key cannot hold one (`valid_media_reference` checks
-- its shape), so the previous build, which writes keys only, is unaffected.
--
-- Locks. CREATE TRIGGER takes SHARE ROW EXCLUSIVE on its table and keeps it
-- to the commit: readers, and the FOR KEY SHARE every foreign key check
-- takes, go on; writers of these four tables wait for this file, which only
-- changes the catalogue. `profiles` comes first because an account deletion
-- holds `profiles` and then cascades into the other three: this file either
-- waits for the deletion before it holds anything, or the deletion waits for
-- this file before it reaches them, and neither can wait for the other in a
-- circle. The journal images come before the screenshots because
-- `erase_account_data` writes them in that order. Nothing here touches
-- `user_games` (0120 and 0122). CREATE OR REPLACE TRIGGER takes the same
-- lock on a second run; dropping the trigger first would take ACCESS
-- EXCLUSIVE.
--
-- Control characters here are U+0001 to U+001F and U+007F to U+009F, spelled
-- as code points so that the rule does not depend on the database locale.
--
-- Forward only.

/**
 * Refuses a control character in the columns named as trigger arguments,
 * when the row is inserted or the value changes. A value that was stored
 * before this rule and is not being changed passes, so editing the caption
 * of an old screenshot, or a moderator removing it, still works.
 */
CREATE OR REPLACE FUNCTION private.refuse_control_characters()
RETURNS trigger
LANGUAGE plpgsql SET search_path TO '' AS $$
declare
  field text;
  candidate text;
begin
  foreach field in array tg_argv loop
    candidate := to_jsonb(new) ->> field;
    if candidate ~ '[\u0001-\u001f\u007f-\u009f]'
       and (tg_op = 'INSERT' or candidate is distinct from (to_jsonb(old) ->> field)) then
      raise exception '% must not contain control characters', field
        using errcode = '22023';
    end if;
  end loop;
  return new;
end;
$$;
REVOKE ALL ON FUNCTION private.refuse_control_characters() FROM PUBLIC;

-- Every column whose check accepts a legacy address, in the lock order
-- above. Profile images are written by `replace_profile_media`, which takes
-- a new key only, but it can put back an address from
-- `profile_image_history`, so the profile's own columns carry the rule.
CREATE OR REPLACE TRIGGER media_reference_printable
  BEFORE INSERT OR UPDATE OF avatar_url, banner_url ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION private.refuse_control_characters('avatar_url', 'banner_url');

CREATE OR REPLACE TRIGGER media_reference_printable
  BEFORE INSERT OR UPDATE OF image_url ON public.diary_entry_images
  FOR EACH ROW EXECUTE FUNCTION private.refuse_control_characters('image_url');

CREATE OR REPLACE TRIGGER media_reference_printable
  BEFORE INSERT OR UPDATE OF image_url ON public.screenshots
  FOR EACH ROW EXECUTE FUNCTION private.refuse_control_characters('image_url');

CREATE OR REPLACE TRIGGER media_reference_printable
  BEFORE INSERT OR UPDATE OF icon_url ON public.developer_apps
  FOR EACH ROW EXECUTE FUNCTION private.refuse_control_characters('icon_url');
