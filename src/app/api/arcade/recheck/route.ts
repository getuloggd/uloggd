import { scheduledCheckTarget } from "@/features/arcade/server/arcade-calls";
import { runOpenedCheck } from "@/features/arcade/server/owner-checks";
import {
  readWorkerCall,
  workerAnswer,
} from "@/features/arcade/server/worker-request";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * A scheduled re-check the worker claimed (daily per listed app, within the
 * hour after a report). The check and its token name the row; the database
 * gives the URL to fetch, never the request; the result is recorded by the
 * backend role, which may hide or re-list the game and forgets its caches
 * when it does. 204 done, 409 the claim is gone, 503 the database is not
 * answering (the worker tries again on its next round).
 */
export async function POST(request: Request) {
  const call = await readWorkerCall(request);
  if (!call.ok) return call.response;
  try {
    const target = await scheduledCheckTarget(call.id, call.token);
    if (!target) return workerAnswer(409);
    const outcome = await runOpenedCheck(
      target.app_id,
      {
        check_id: call.id,
        check_token: call.token,
        url: target.url,
        origin: target.origin,
        data_events_url: target.data_events_url,
      },
      target.third_party_origins ?? [],
    );
    return workerAnswer(outcome ? 204 : 409);
  } catch {
    return workerAnswer(503);
  }
}
