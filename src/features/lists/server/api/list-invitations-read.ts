import "server-only";
import type { PoolClient } from "pg";
import type {
  PendingListInvitation,
  ReceivedListInvitation,
} from "@/features/lists/list-invitations";

/**
 * The invitations on a list that are still waiting, oldest first. Row level
 * security shows them to the list's owner alone (0155): anybody else reads
 * none, so this is safe to answer to whoever asks.
 */
export async function readPendingInvitations(
  client: PoolClient,
  listId: string,
) {
  const { rows } = await client.query<PendingListInvitation>(
    `select i.profile_id, p.username, p.display_name, p.avatar_url, p.verified,
            i.role, i.created_at, i.expires_at
       from public.list_invitations i
       join public.profiles p on p.id = i.profile_id
      where i.list_id = $1
      order by i.created_at asc`,
    [listId],
  );
  return rows;
}

/**
 * The invitations waiting on the caller, newest first. The lists may be
 * private and so unreadable to the invitee until they accept, so the
 * database hands over what the notification already says (name, kind, who
 * invited) through public.received_list_invitations(). The role comes from
 * the invitation itself, which row level security shows its invitee (0155);
 * the function predates roles (0159).
 */
export async function readReceivedInvitations(
  client: PoolClient,
  profileId: string,
) {
  const { rows } = await client.query<
    Omit<ReceivedListInvitation, "invited_by"> & {
      invited_by: string;
      inviter_username: string;
      inviter_display_name: string | null;
      inviter_avatar_url: string | null;
      inviter_verified: boolean;
    }
  >(
    `select r.*, i.role
       from public.received_list_invitations() r
       join public.list_invitations i
         on i.list_id = r.list_id and i.profile_id = $1`,
    [profileId],
  );
  return rows.map((row): ReceivedListInvitation => ({
    list_id: row.list_id,
    list_public_id: row.list_public_id,
    list_name: row.list_name,
    list_kind: row.list_kind,
    invited_by: {
      profile_id: row.invited_by,
      username: row.inviter_username,
      display_name: row.inviter_display_name,
      avatar_url: row.inviter_avatar_url,
      verified: row.inviter_verified,
    },
    role: row.role,
    created_at: row.created_at,
    expires_at: row.expires_at,
  }));
}
