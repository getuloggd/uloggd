import type { Pool } from "pg";

/**
 * The playable embed registry (`catalog.game_embeds`), kept up to date out
 * of any request.
 *
 * - `syncEmbeds` loads what the provider says. In "listing" mode (the
 *   `embeds-discover` job, reading spawnd.gg itself) it fails safe: a listing
 *   with fewer than half the rows the registry serves today writes nothing,
 *   and a row the listing misses is removed only when two listings in a row
 *   have missed it (`missed_listings`). In "seed" mode (a file loaded by
 *   hand with `embeds:sync --file=`) it adds and updates and never removes.
 *   A provider id is never replaced by null: a row without one is skipped,
 *   and a known game id is kept when the new row does not carry it. A demo
 *   with no IGDB id is matched to a game by its Steam id
 *   (`catalog.games.steam_app_id`). Rows are never deleted.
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

export type EmbedSyncMode = "listing" | "seed";

/** Listings in a row that may miss a row before it is removed. */
export const MISSES_BEFORE_REMOVAL = 2;

/**
 * Whether a listing can be trusted with the registry: it parsed something,
 * and at least half of what the registry serves today. Anything less is a
 * changed page, a challenge or a partial answer, not half the catalogue
 * leaving overnight.
 */
export function listingIsTrustworthy(parsed: number, served: number) {
  return parsed > 0 && parsed * 2 >= served;
}

// What a listed row becomes. A verified state stands until verification
// changes it; the provider can still move a row to or from "coming soon",
// or bring it back.
const STATUS = `case
  when excluded.status='coming_soon' then 'coming_soon'
  when catalog.game_embeds.status in ('removed','coming_soon','unknown') then 'active'
  else catalog.game_embeds.status end`;
const PLAYABLE = `case
  when excluded.status='coming_soon' then false
  when catalog.game_embeds.status in ('removed','coming_soon','unknown') then true
  else catalog.game_embeds.playable end`;

export async function syncEmbeds(
  db: Pool,
  games: ProviderEmbed[],
  { mode = "seed" }: { mode?: EmbedSyncMode } = {},
) {
  const valid = [
    ...new Map(
      games
        .filter(
          (game) =>
            Number.isSafeInteger(game.spawnd_id) &&
            (game.spawnd_id as number) > 0 &&
            typeof game.embed_url === "string" &&
            game.embed_url.startsWith("https://"),
        )
        .map((game) => [String(game.spawnd_id), game]),
    ).values(),
  ];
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
  const report = {
    mode,
    providerRows: games.length,
    skippedWithoutId: games.length - valid.length,
    /** Rows the registry served (anything not removed) before this run. */
    served: 0,
    written: 0,
    missed: 0,
    removed: 0,
    matchedBySteam: 0,
    aborted: null as null | "untrustworthy_listing",
    /** Whether what the registry serves changed, so its cache must go. */
    changed: false,
  };
  const client = await db.connect();
  try {
    await client.query("begin");
    const {
      rows: [served],
    } = await client.query<{ count: number }>(
      "select count(*)::int as count from catalog.game_embeds where provider='spawnd' and status<>'removed'",
    );
    report.served = served.count;
    if (
      mode === "listing" &&
      !listingIsTrustworthy(rows.length, served.count)
    ) {
      await client.query("rollback");
      report.aborted = "untrustworthy_listing";
      return report;
    }
    // Only rows that change are written, so the count says whether the
    // registry did.
    const { rowCount: written } = await client.query(
      `insert into catalog.game_embeds(provider,external_id,game_id,steam_app_id,embed_url,page_url,status,metadata,playable)
       select 'spawnd',external_id,game_id,steam_app_id,embed_url,page_url,status,metadata,status='active'
       from jsonb_to_recordset($1::jsonb) as e(external_id text,game_id bigint,steam_app_id bigint,embed_url text,
         page_url text,status text,metadata jsonb)
       on conflict(provider,external_id) do update set
         game_id=coalesce(excluded.game_id,catalog.game_embeds.game_id),
         steam_app_id=coalesce(excluded.steam_app_id,catalog.game_embeds.steam_app_id),
         embed_url=excluded.embed_url,page_url=coalesce(excluded.page_url,catalog.game_embeds.page_url),
         metadata=excluded.metadata,status=${STATUS},playable=${PLAYABLE},missed_listings=0,updated_at=now()
       where (catalog.game_embeds.game_id,catalog.game_embeds.steam_app_id,catalog.game_embeds.embed_url,
           catalog.game_embeds.page_url,catalog.game_embeds.metadata,catalog.game_embeds.status,
           catalog.game_embeds.playable,catalog.game_embeds.missed_listings)
         is distinct from (coalesce(excluded.game_id,catalog.game_embeds.game_id),
           coalesce(excluded.steam_app_id,catalog.game_embeds.steam_app_id),excluded.embed_url,
           coalesce(excluded.page_url,catalog.game_embeds.page_url),excluded.metadata,${STATUS},${PLAYABLE},0::smallint)`,
      [JSON.stringify(rows)],
    );
    report.written = written ?? 0;
    if (mode === "listing") {
      const { rows: missed } = await client.query<{ removed: boolean }>(
        `update catalog.game_embeds set missed_listings=missed_listings+1,
           status=case when missed_listings+1>=$2 then 'removed' else status end,
           playable=case when missed_listings+1>=$2 then false else playable end,
           updated_at=now()
         where provider='spawnd' and status<>'removed' and not (external_id = any($1::text[]))
         returning status='removed' as removed`,
        [rows.map((row) => row.external_id), MISSES_BEFORE_REMOVAL],
      );
      report.missed = missed.length;
      report.removed = missed.filter((row) => row.removed).length;
    }
    // A demo spawnd gives no IGDB id is matched by Steam id, to the game the
    // catalogue would show for it: a main game, remake or remaster first,
    // then the better-described entry.
    const { rowCount: matched } = await client.query(
      `update catalog.game_embeds e set game_id=m.game_id,updated_at=now()
       from (
         select distinct on (x.id) x.id,g.id as game_id
         from catalog.game_embeds x
         join catalog.games g on g.steam_app_id=x.steam_app_id and g.deleted_at is null
         where x.provider='spawnd' and x.game_id is null and x.steam_app_id is not null
         order by x.id,(coalesce(g.category,0) in (0,8,9)) desc,g.catalog_relevance_score desc,g.id
       ) m
       where e.id=m.id`,
    );
    report.matchedBySteam = matched ?? 0;
    await client.query("commit");
    report.changed =
      report.written > 0 || report.removed > 0 || report.matchedBySteam > 0;
    return report;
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
