import type { ImageProcessingPhase } from "@/server/media/user-image";

/** Streams real stages on the upload request; ordinary callers keep the JSON API. */
export function imageResponse(
  request: Request,
  work: (phase: (value: ImageProcessingPhase) => void) => Promise<Response>,
) {
  if (!request.headers.get("accept")?.includes("application/x-ndjson"))
    return work(() => {});
  const encoder = new TextEncoder();
  let closed = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: unknown) => {
        if (!closed)
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
      };
      try {
        const result = await work((phase) => emit({ phase }));
        emit({ result: await result.json(), status: result.status });
      } catch {
        emit({ result: { error: "service_unavailable" }, status: 503 });
      } finally {
        if (!closed) {
          closed = true;
          controller.close();
        }
      }
    },
    cancel() {
      closed = true;
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
