/**
 * What the switcher shows about one of the browser's accounts, read in a
 * transaction of that account's own (`asOwner`), so RLS answers as it.
 *
 * It names no account: the transaction's identity is the only input, which
 * keeps one identity per transaction and leaves a caller nothing to point at
 * somebody else. The profile row is public anyway; the suspension is read
 * from `profile_moderation_state`, whose policy shows a row to its owner (and
 * staff) only, the way `profile_suspension` reads it. No email: the switcher
 * shows avatar, name and handle.
 *
 * No `server-only` marker, so tests/db runs this exact text as the real
 * roles; it holds no secret.
 */
export const DEVICE_ACCOUNT_PROFILE_SQL = `select p.id,
       p.username,
       p.display_name,
       p.avatar_url,
       p.verified,
       exists (
         select 1 from public.profile_moderation_state state
          where state.profile_id = p.id
            and (state.banned_until is null or state.banned_until > now())
       ) as suspended
  from public.profiles p
 where p.id = private.current_profile_id()`;

export type DeviceAccountProfileRow = {
  id: string;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  verified: boolean;
  suspended: boolean;
};
