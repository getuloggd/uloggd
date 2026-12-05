import "server-only";
import type { PoolClient } from "pg";
import { ApiFailure } from "@/server/api/route";
import { resolveUsername } from "@/features/connections/server/api/social";
import type {
  TransferPreview,
  TransferReceipt,
} from "@/features/wallet/mineral-transfer";
import { readTransferRefusal } from "./transfer-refusals";

type Client = Pick<PoolClient, "query">;

/** A database refusal of a send, in the API's own shape, or null. */
export function transferRefusal(error: unknown) {
  const refusal = readTransferRefusal(error);
  return refusal
    ? new ApiFailure(refusal.code, refusal.said, refusal.extra)
    : null;
}

/** Whether the send was refused only for want of a proof of presence. */
export function wantsConfirmation(error: unknown) {
  return readTransferRefusal(error)?.extra.reason === "confirmation_required";
}

export type TransferInput = {
  username: string;
  items: Record<string, number>;
  note: string | null;
  requestKey: string | null;
};

/**
 * One send, in the caller's transaction. `proven` says the route has just
 * accepted the owner's password, a code or a recent sign-in
 * (`src/server/api/presence.ts`); the database reads it as
 * `uloggd.presence_verified` for this transaction only and decides whether
 * the send needed it.
 */
export async function sendMinerals(
  client: Client,
  input: TransferInput,
  proven: boolean,
): Promise<TransferReceipt> {
  if (proven)
    await client.query(
      "select set_config('uloggd.presence_verified', 'true', true)",
    );
  const recipient = await resolveUsername(client, input.username);
  const { rows } = await client.query<{
    transfer_id: string;
    replayed: boolean;
  }>(
    `select transfer_id, replayed from public.transfer_minerals(
       recipient => $1, items => $2::jsonb, note => $3, request_key => $4)`,
    [recipient, JSON.stringify(input.items), input.note, input.requestKey],
  );
  return {
    id: rows[0].transfer_id,
    username: input.username,
    replayed: rows[0].replayed,
  };
}

/**
 * Who would receive, what the caller may send them right now, and the
 * caller's own balances, for the dialog. Advice only: the send reads all of
 * it again under its lock.
 */
export async function readTransferPreview(
  client: Client,
  username: string,
): Promise<TransferPreview> {
  const { rows } = await client.query<TransferPreview>(
    `with target as (
       select id, username, display_name, avatar_url, verified, created_at
         from public.profiles
        where lower(username) = lower($1)
        limit 1)
     select to_jsonb(target) as recipient,
            (select to_jsonb(a) from public.mineral_transfer_allowance(target.id) a) as allowance,
            coalesce((select jsonb_agg(m order by m.rank)
                        from public.profile_minerals(private.current_profile_id()) m),
                     '[]'::jsonb) as wallet
       from target`,
    [username],
  );
  if (!rows[0]) throw new ApiFailure("not_found", "No account with that name.");
  return rows[0];
}

/** Marks the caller's received transfers as unwrapped; all of them by default. */
export async function openGifts(client: Client, ids: string[] | null) {
  const { rows } = await client.query<{ opened: number }>(
    "select public.open_mineral_gifts(gifts => $1::uuid[]) as opened",
    [ids],
  );
  return rows[0]?.opened ?? 0;
}

/**
 * The transfers the caller took part in, newest first, at most fifty.
 *
 * Left joins: since 0146 a transfer outlives a deleted account (the column is
 * emptied, the minerals stay where they went), and the row says "removed
 * account" rather than vanishing from the other side's history.
 */
export async function readTransfers(client: Client, profileId: string) {
  const { rows: transfers } = await client.query(
    `select move.id, move.sender_id, move.recipient_id, move.note,
            move.created_at, move.opened_at, move.confirmed,
            sender.username as sender_username,
            sender.display_name as sender_display_name,
            sender.avatar_url as sender_avatar_url,
            recipient.username as recipient_username,
            recipient.display_name as recipient_display_name,
            recipient.avatar_url as recipient_avatar_url,
            coalesce(
              (select json_agg(json_build_object(
                        'mineral', item.mineral, 'amount', item.amount)
                        order by rate.rank)
                 from public.mineral_transfer_items item
                 join public.mineral_rates() rate on rate.mineral = item.mineral
                where item.transfer_id = move.id),
              '[]'::json) as items
       from public.mineral_transfers move
       left join public.profiles sender on sender.id = move.sender_id
       left join public.profiles recipient on recipient.id = move.recipient_id
      where move.sender_id = $1 or move.recipient_id = $1
      order by move.created_at desc
      limit 50`,
    [profileId],
  );

  return transfers;
}
