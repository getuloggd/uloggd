import "server-only";
import type { PoolClient } from "pg";
import { ApiFailure } from "@/server/api/route";

/**
 * Layout media: the images an owner uploads to place in their Profile Studio
 * layout, referenced by id in the document and never by URL.
 *
 * Every statement against `public.profile_layout_media` and its functions is
 * here and nowhere else, so a renamed function or a changed signature in the
 * migration (0119, data-guardian's) is a one-line change. The database holds
 * the rules: the owner reads their own rows through the table's policy, the
 * writes go through definer functions that count the quota and the rate
 * limit, and a visitor only ever sees the rows the published document names,
 * through `profile_layout_media_for`. Nothing here decides who may do what.
 */

/**
 * Images an account may keep for its layout; the database counts the same
 * (0123). A still layout image is encoded towards 300 KB
 * (`IMAGE_PRESETS.layout`), so 15 of them fit in the bytes limit with room
 * left for an animation or two.
 */
export const LAYOUT_MEDIA_LIMIT = 15;
/** Stored bytes an account's layout images may add up to (10485760 in SQL). */
export const LAYOUT_MEDIA_BYTES_LIMIT = 10 * 1024 * 1024;
/** A public id, the same shape as a screenshot's. */
export const LAYOUT_MEDIA_ID = /^[0-9A-Za-z]{8,24}$/;

type Row = {
  id: string;
  storage_key: string;
  width: number;
  height: number;
  bytes: number;
  animated: boolean;
  created_at: Date | string;
};

/** One image as the owner's endpoints answer it. `url` is the storage key until the API boundary resolves it. */
export type LayoutMediaItem = {
  id: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  animated: boolean;
  created_at: string;
};

export type LayoutMediaQuota = {
  limit: number;
  count: number;
  bytes_limit: number;
  bytes: number;
};

/** What a layout reader needs to draw an id: the file and its size. */
export type ResolvedLayoutMedia = Record<
  string,
  { url: string; width: number; height: number; animated: boolean }
>;

const iso = (value: Date | string) =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const item = (row: Row): LayoutMediaItem => ({
  id: row.id,
  url: row.storage_key,
  width: row.width,
  height: row.height,
  bytes: row.bytes,
  animated: row.animated,
  created_at: iso(row.created_at),
});

const resolved = (
  rows: Pick<Row, "id" | "storage_key" | "width" | "height" | "animated">[],
): ResolvedLayoutMedia =>
  Object.fromEntries(
    rows.map((row) => [
      row.id,
      {
        url: row.storage_key,
        width: row.width,
        height: row.height,
        animated: row.animated,
      },
    ]),
  );

/** How much of the quota the owner has used, read under their own policy. */
export async function readLayoutMediaQuota(
  client: PoolClient,
  profileId: string,
): Promise<LayoutMediaQuota> {
  const { rows } = await client.query<{ count: string; bytes: string }>(
    `select count(*) as count, coalesce(sum(bytes), 0) as bytes
       from public.profile_layout_media where profile_id = $1`,
    [profileId],
  );
  return {
    limit: LAYOUT_MEDIA_LIMIT,
    count: Number(rows[0]?.count ?? 0),
    bytes_limit: LAYOUT_MEDIA_BYTES_LIMIT,
    bytes: Number(rows[0]?.bytes ?? 0),
  };
}

/**
 * Charges the account's upload allowance and checks the count, before any
 * decoding or inference is paid for. Raises the rate limit as 53400 (which
 * `apiRoute` answers as 429) and the quota as the refusal `quotaRefusal`
 * recognises.
 */
export async function claimLayoutMediaSlot(client: PoolClient) {
  await client.query("select public.claim_layout_media_slot()");
}

export async function recordLayoutMedia(
  client: PoolClient,
  file: {
    key: string;
    width: number;
    height: number;
    bytes: number;
    animated: boolean;
  },
): Promise<LayoutMediaItem> {
  const { rows } = await client.query<Row>(
    `select id, storage_key, width, height, bytes, animated, created_at
       from public.record_layout_media(key => $1, width => $2, height => $3, bytes => $4, animated => $5)`,
    [file.key, file.width, file.height, file.bytes, file.animated],
  );
  if (!rows[0]) throw new ApiFailure("internal", "The image was not recorded.");
  return item(rows[0]);
}

/** The owner's images, newest first, each saying whether a layout names it. */
export async function listLayoutMedia(
  client: PoolClient,
  profileId: string,
): Promise<(LayoutMediaItem & { in_use: boolean })[]> {
  const { rows } = await client.query<Row>(
    `select id, storage_key, width, height, bytes, animated, created_at
       from public.profile_layout_media where profile_id = $1
      order by created_at desc, id desc`,
    [profileId],
  );
  if (rows.length === 0) return [];
  const { rows: usage } = await client.query<{ id: string; in_use: boolean }>(
    "select id, in_use from public.layout_media_in_use($1::text[])",
    [rows.map((row) => row.id)],
  );
  const inUse = new Set(usage.filter((one) => one.in_use).map((one) => one.id));
  return rows.map((row) => ({ ...item(row), in_use: inUse.has(row.id) }));
}

/**
 * Removes one of the owner's images. False when there is no such row of
 * theirs; a 409 `in_use` when a layout still names it and `force` is off.
 * The table's trigger queues the file for the cleanup worker.
 */
export async function removeLayoutMedia(
  client: PoolClient,
  id: string,
  force: boolean,
): Promise<boolean> {
  try {
    const { rows } = await client.query<{ removed: boolean }>(
      "select public.remove_layout_media($1, $2) as removed",
      [id, force],
    );
    return rows[0]?.removed === true;
  } catch (error) {
    const { code, hint, message } = (error ?? {}) as {
      code?: string;
      hint?: string;
      message?: string;
    };
    if (
      code === "55006" &&
      (hint === "in_use" || /in use/i.test(message ?? ""))
    )
      throw new ApiFailure(
        "conflict",
        "A layout still uses this image. Remove it from the layout first, or send force=true.",
        { reason: "in_use" },
      );
    throw error;
  }
}

/** Every image of the owner's, for the editor: the draft may name any of them. */
export async function readOwnLayoutMedia(
  client: PoolClient,
  profileId: string,
): Promise<ResolvedLayoutMedia> {
  const { rows } = await client.query<Row>(
    `select id, storage_key, width, height, animated
       from public.profile_layout_media where profile_id = $1`,
    [profileId],
  );
  return resolved(rows);
}

/**
 * Whether a document names an id, the way the database decides it: a random
 * id of eight or more characters quoted as a JSON string does not occur by
 * accident, so a text search is exact enough, and a false positive only
 * keeps an entry a page will not draw. The document is serialized once and
 * the answer is a test to run for each id.
 */
export function layoutNames(document: unknown): (id: string) => boolean {
  const text = JSON.stringify(document) ?? "";
  return (id) => text.includes(`"${id}"`);
}

/**
 * The images a visitor may draw: the ones the published document names,
 * through the definer function that applies the profile's visibility, and
 * never a draft-only upload. The profile is the id the layout read already
 * resolved, so the name is looked up once per request. The published
 * document is checked again here, so an entry the function returned that the
 * document the page is drawing does not name is dropped rather than handed
 * out.
 */
export async function readPublishedLayoutMedia(
  client: PoolClient,
  profileId: string,
  published: unknown,
): Promise<ResolvedLayoutMedia> {
  const { rows } = await client.query<Row>(
    `select id, storage_key, width, height, animated
       from public.profile_layout_media_for(target => $1::uuid)`,
    [profileId],
  );
  const names = layoutNames(published);
  return resolved(rows.filter((row) => names(row.id)));
}

/**
 * The quota refusal, as the database raises it: 22023 with the hint
 * `quota_exceeded` (0119), which `apiRoute` would otherwise answer as a 400
 * about the request. It is a 409 about the account, with the limit and what
 * it holds, so the editor can say which to remove.
 */
export function layoutMediaQuotaRefusal(
  error: unknown,
  quota: LayoutMediaQuota | null,
): ApiFailure | null {
  const { code, hint } = (error ?? {}) as { code?: string; hint?: string };
  if (code !== "22023" || hint !== "quota_exceeded") return null;
  return quotaExceeded(quota);
}

export function quotaExceeded(quota: LayoutMediaQuota | null) {
  return new ApiFailure(
    "conflict",
    `An account may keep ${LAYOUT_MEDIA_LIMIT} layout images and ${Math.round(LAYOUT_MEDIA_BYTES_LIMIT / 1024 / 1024)} MB of them.`,
    {
      reason: "quota_exceeded",
      limit: LAYOUT_MEDIA_LIMIT,
      count: quota?.count ?? LAYOUT_MEDIA_LIMIT,
      bytes_limit: LAYOUT_MEDIA_BYTES_LIMIT,
      bytes: quota?.bytes ?? 0,
    },
  );
}
