import { parseArcadeUrl } from "@/features/arcade/url-rules";
import {
  completeDataEvent,
  dataEventPayload,
} from "@/features/arcade/server/arcade-calls";
import {
  arcadeSigningAvailable,
  signArcadeToken,
} from "@/features/arcade/server/identity-keys";
import { publicFetch, PublicFetchError } from "@/server/net/public-fetch";
import { e2eOrigins } from "@/features/arcade/server/route-input";
import { sendArcadeMail } from "@/features/arcade/server/arcade-mail";
import {
  readWorkerCall,
  workerAnswer,
} from "@/features/arcade/server/worker-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** An event token is valid for a week (`arcade-contract.md` section 5). */
const EVENT_TOKEN_SECONDS = 604_800;
/** Any 2xx within 5 seconds is a delivery (`arcade.md` 5.5). */
const DELIVERY_TIMEOUT_MS = 5_000;

/**
 * A data event the worker claimed: a player revoked, forgot, renamed or
 * deleted their account, and the game's server must hear it (LGPD art. 18
 * §6). The payload comes from the leased row; the URL is the data events URL
 * of the app's live or newest approved release, through the static rules
 * again and the SSRF-safe fetcher. 204 delivered or given up, 202 a retry is
 * scheduled, 409 the lease is gone, 503 no signing key or no database.
 */
export async function POST(request: Request) {
  const call = await readWorkerCall(request);
  if (!call.ok) return call.response;
  // Without a key there is nothing to send, and the lease is left to lapse
  // so the event is tried again once a key is back.
  if (!arcadeSigningAvailable()) return workerAnswer(503);
  try {
    const payload = await dataEventPayload(call.id, call.token);
    if (!payload) return workerAnswer(409);

    let delivered = false;
    let error: string | null = null;
    const verdict = parseArcadeUrl(payload.url, "data_events", {
      e2eOrigins: e2eOrigins(),
    });
    if (!verdict.ok) error = verdict.reason;
    else {
      const issuedAt = Math.floor(Date.now() / 1000);
      const token = signArcadeToken("uloggd-arcade-event+jwt", {
        aud: payload.app_id,
        sub: payload.subject,
        event: payload.event,
        ...(payload.event === "nickname_changed" && payload.nickname
          ? { nickname: payload.nickname }
          : {}),
        iat: issuedAt,
        exp: issuedAt + EVENT_TOKEN_SECONDS,
        // The event's own id: a retry of the same event carries the same
        // jti, so a game's server that deduplicates by it acts once.
        jti: call.id,
      });
      try {
        const response = await publicFetch(verdict.href, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ event_token: token }),
          maxBytes: 4096,
          timeoutMs: DELIVERY_TIMEOUT_MS,
          e2eOrigins: e2eOrigins(),
        });
        delivered = response.status >= 200 && response.status < 300;
        if (!delivered) error = `http_${response.status}`;
      } catch (failure) {
        error =
          failure instanceof PublicFetchError
            ? failure.code
            : "connection_failed";
      }
    }

    const outcome = await completeDataEvent(
      call.id,
      call.token,
      delivered,
      error,
    );
    if (!outcome) return workerAnswer(409);
    // At most one a day per app, which the database counts.
    if (outcome.first_failure_today)
      void sendArcadeMail(outcome.app_id, null, {
        kind: "data_events_failing",
      });
    return workerAnswer(outcome.state === "retry" ? 202 : 204);
  } catch {
    return workerAnswer(503);
  }
}
