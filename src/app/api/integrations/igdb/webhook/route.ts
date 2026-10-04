import { catalogPool } from "@/server/db/catalog-pool";
import {
  readBounded,
  validateWebhook,
  WEBHOOK_MAX_BYTES,
} from "@/features/catalog/sync/igdb-webhook";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * IGDB webhooks for games and companies.
 *
 * validate, read a bounded body, fingerprint, write one durable inbox row,
 * answer 200. Nothing else happens here: no IGDB request, no cache work, no
 * processing. The catalog worker drains the inbox
 * (src/features/catalog/sync/webhook-inbox.ts). A duplicate delivery hits the
 * fingerprint and is acknowledged without a second row.
 */
export async function POST(request: Request) {
  const body = await readBounded(request, WEBHOOK_MAX_BYTES);
  if (body === null)
    return Response.json({ error: "too_large" }, { status: 413 });
  const url = new URL(request.url);
  const event = validateWebhook({
    secret: process.env.IGDB_WEBHOOK_SECRET,
    headers: request.headers,
    search: url.searchParams,
    body,
    agentPrefix: process.env.IGDB_WEBHOOK_USER_AGENT_PREFIX || undefined,
  });
  if ("code" in event)
    return Response.json({ error: event.code }, { status: event.status });
  try {
    await catalogPool().query(
      `insert into catalog.webhook_inbox(endpoint,operation,entity_id,payload,fingerprint)
       values($1,$2,$3,$4::jsonb,$5) on conflict(fingerprint) do nothing`,
      [
        event.endpoint,
        event.operation,
        event.entityId,
        JSON.stringify(event.payload),
        event.fingerprint,
      ],
    );
  } catch {
    // IGDB retries a delivery that was not acknowledged.
    return Response.json({ error: "unavailable" }, { status: 503 });
  }
  return Response.json({ received: true });
}
