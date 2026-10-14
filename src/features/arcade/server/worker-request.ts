import "server-only";
import { timingSafeEqual } from "node:crypto";
import { workerRequestSchema } from "@/features/arcade/contracts";

/**
 * The Arcade worker's calls to its own replica (`arcade-contract.md`
 * section 3), guarded as `/api/push/dispatch` is: reachable from outside, and
 * safe because nothing happens without the secret and a live lease, and the
 * URL fetched always comes from the claimed row, never from the request.
 */

/** The most a worker body can be: `{"id": uuid, "token": uuid}` with room. */
export const WORKER_BODY_MAX = 512;

export type WorkerCall =
  { ok: true; id: string; token: string } | { ok: false; response: Response };

const answer = (status: number) => ({
  ok: false as const,
  response: new Response(null, {
    status,
    headers: { "Cache-Control": "no-store" },
  }),
});

/** The body as bytes, refusing anything past the cap without reading it all. */
async function cappedBody(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? 0);
  if (declared > WORKER_BODY_MAX) return "too_large" as const;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > WORKER_BODY_MAX) {
      await reader.cancel().catch(() => {});
      return "too_large" as const;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

/**
 * The checked call, or the answer to give instead: 503 without a configured
 * secret, 401 for a wrong one, 413 past the cap, 400 for anything but
 * exactly `{id, token}`.
 */
export async function readWorkerCall(request: Request): Promise<WorkerCall> {
  const configured = process.env.ARCADE_DISPATCH_SECRET;
  if (!configured) return answer(503);
  const secret = request.headers.get("x-arcade-secret");
  if (
    !secret ||
    Buffer.byteLength(secret) !== Buffer.byteLength(configured) ||
    !timingSafeEqual(Buffer.from(secret), Buffer.from(configured))
  )
    return answer(401);
  const bytes = await cappedBody(request).catch(() => null);
  if (bytes === "too_large") return answer(413);
  if (!bytes) return answer(400);
  let body: unknown;
  try {
    body = JSON.parse(Buffer.from(bytes).toString("utf8"));
  } catch {
    return answer(400);
  }
  const parsed = workerRequestSchema.safeParse(body);
  if (!parsed.success) return answer(400);
  return { ok: true, id: parsed.data.id, token: parsed.data.token };
}

export function workerAnswer(status: number) {
  return answer(status).response;
}
