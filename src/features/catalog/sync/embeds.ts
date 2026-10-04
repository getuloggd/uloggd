import type { Pool } from "pg";

/**
 * The playable embed registry (`catalog.game_embeds`), kept up to date out
 * of any request.
 *
 * - `syncEmbeds` loads what the provider catalogue says (for spawnd, the file
 *   `npm run spawnd:sync` produces). A provider id is never replaced by null:
 *   a row without one is skipped, and a known game id is kept when the new
 *   row does not carry it. Rows the provider no longer lists become
 *   `removed`, never deleted.
 * - `verifyEmbeds` asks each embed URL whether it still answers. Success makes
 *   a row `active`; a timeout or server error counts as a failure and three
 *   in a row make it `temporarily_unavailable`; two "not found" answers in a
 *   row make it `removed`. A failure never makes a demo `coming_soon`: that
 *   status only comes from the provider saying so.
 *
 * A page reads the registry and renders; it never asks the provider.
 */
export type ProviderEmbed = {
  spawnd_id: number | null;
  igdb_id: number | null;
  steam_app_id: number | null;
  name: string;
  slug: string;
  description: string | null;
  embed_description: string | null;
  game_type: string;
  status: string;
  released: boolean | null;
  release_date: string | null;
  platforms: string[];
  game_url: string;
  embed_url: string;
  stores: Record<string, string>;
  wishlist_url: string | null;
};

export async function syncEmbeds(db: Pool, games: ProviderEmbed[]) {
  const valid = games.filter(
    (game) =>
      Number.isSafeInteger(game.spawnd_id) &&
      (game.spawnd_id as number) > 0 &&
      typeof game.embed_url === "string" &&
      game.embed_url.startsWith("https://"),
  );
  const rows = valid.map((game) => ({
    external_id: String(game.spawnd_id),
    game_id: Number.isSafeInteger(game.igdb_id) ? game.igdb_id : null,
    steam_app_id: Number.isSafeInteger(game.steam_app_id)
      ? game.steam_app_id
      : null,
    embed_url: game.embed_url,
    page_url: game.game_url?.startsWith("https://") ? game.game_url : null,
    // The provider says whether a demo is playable or only announced; a
    // published demo starts active until verification says otherwise.
    status: game.status === "coming_soon" ? "coming_soon" : "active",
    metadata: {
      name: game.name,
      slug: game.slug,
      description: game.description,
      embed_description: game.embed_description,
      game_type: game.game_type,
      released: game.released,
      release_date: game.release_date,
      platforms: game.platforms,
      stores: game.stores,
      wishlist_url: game.wishlist_url,
      provider_status: game.status,
    },
  }));
  const client = await db.connect();
  try {
    await client.query("begin");
    const { rowCount: written } = await client.query(
      `insert into catalog.game_embeds(provider,external_id,game_id,steam_app_id,embed_url,page_url,status,metadata,playable)
       select 'spawnd',external_id,game_id,steam_app_id,embed_url,page_url,status,metadata,status='active'
       from jsonb_to_recordset($1::jsonb) as e(external_id text,game_id bigint,steam_app_id bigint,embed_url text,
         page_url text,status text,metadata jsonb)
       on conflict(provider,external_id) do update set
         game_id=coalesce(excluded.game_id,catalog.game_embeds.game_id),
         steam_app_id=coalesce(excluded.steam_app_id,catalog.game_embeds.steam_app_id),
         embed_url=excluded.embed_url,page_url=coalesce(excluded.page_url,catalog.game_embeds.page_url),
         metadata=excluded.metadata,
         -- A verified state stands until verification changes it; the provider
         -- can still move a row to or from "coming soon", or bring it back.
         status=case
           when excluded.status='coming_soon' then 'coming_soon'
           when catalog.game_embeds.status in ('removed','coming_soon','unknown') then 'active'
           else catalog.game_embeds.status end,
         playable=case
           when excluded.status='coming_soon' then false
           when catalog.game_embeds.status in ('removed','coming_soon','unknown') then true
           else catalog.game_embeds.playable end,
         updated_at=now()`,
      [JSON.stringify(rows)],
    );
    const { rowCount: removed } = await client.query(
      `update catalog.game_embeds set status='removed',playable=false,updated_at=now()
       where provider='spawnd' and status<>'removed' and not (external_id = any($1::text[]))`,
      [rows.map((row) => row.external_id)],
    );
    await client.query("commit");
    return {
      providerRows: games.length,
      skippedWithoutId: games.length - valid.length,
      written: written ?? 0,
      removed: removed ?? 0,
    };
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export type ProbeResult = "ok" | "not_found" | "failed";

/** One GET with a deadline; the body is discarded unread. */
export async function probeEmbed(
  url: string,
  timeoutMs = 8000,
  fetcher: typeof fetch = fetch,
): Promise<ProbeResult> {
  try {
    const response = await fetcher(url, {
      method: "GET",
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "User-Agent": "uloggd-embed-check/1.0 (+https://uloggd.com)" },
    });
    await response.body?.cancel().catch(() => {});
    if (response.ok) return "ok";
    if (response.status === 404 || response.status === 410) return "not_found";
    return "failed";
  } catch {
    return "failed";
  }
}

export async function verifyEmbeds(
  db: Pool,
  probe: (url: string) => Promise<ProbeResult> = (url) => probeEmbed(url),
) {
  const { rows } = await db.query<{
    id: string;
    embed_url: string;
    status: string;
    failure_count: number;
  }>(
    "select id,embed_url,status,failure_count from catalog.game_embeds where status in ('active','temporarily_unavailable','unknown') order by last_checked_at nulls first,id",
  );
  const counts = {
    checked: 0,
    active: 0,
    temporarily_unavailable: 0,
    removed: 0,
  };
  for (const row of rows) {
    const result = await probe(row.embed_url);
    counts.checked++;
    if (result === "ok") {
      counts.active++;
      await db.query(
        "update catalog.game_embeds set status='active',playable=true,failure_count=0,last_checked_at=now(),last_success_at=now(),updated_at=now() where id=$1",
        [row.id],
      );
      continue;
    }
    const failures = Number(row.failure_count) + 1;
    const status =
      result === "not_found" && failures >= 2
        ? "removed"
        : failures >= 3
          ? "temporarily_unavailable"
          : row.status === "unknown"
            ? "unknown"
            : row.status;
    if (status === "removed") counts.removed++;
    if (status === "temporarily_unavailable") counts.temporarily_unavailable++;
    await db.query(
      `update catalog.game_embeds set status=$2,playable=($2='active'),failure_count=$3,last_checked_at=now(),updated_at=now() where id=$1`,
      [row.id, status, failures],
    );
  }
  return counts;
}
