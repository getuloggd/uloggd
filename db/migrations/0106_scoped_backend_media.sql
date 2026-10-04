-- Trusted processing writes server-detected fields, with the same owner and
-- mutation triggers as ordinary requests. The backend role has no RLS bypass.
CREATE POLICY backend_owned_screenshots ON public.screenshots TO uloggd_backend
  USING (profile_id=private.current_profile_id()) WITH CHECK (profile_id=private.current_profile_id());
CREATE POLICY backend_owned_drafts ON public.drafts TO uloggd_backend
  USING (profile_id=private.current_profile_id()) WITH CHECK (profile_id=private.current_profile_id());
CREATE POLICY backend_owned_diary_images ON public.diary_entry_images TO uloggd_backend
  USING (profile_id=private.current_profile_id()) WITH CHECK (profile_id=private.current_profile_id());
CREATE POLICY backend_owned_imports ON public.backloggd_imports TO uloggd_backend
  USING (profile_id=private.current_profile_id()) WITH CHECK (profile_id=private.current_profile_id());
