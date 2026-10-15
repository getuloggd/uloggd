import type {
  ArcadeAccessOverview,
  ArcadeCheckDiff,
  ArcadeModerationAction,
  ArcadePublishedPage,
  ArcadeQueuePage,
  ArcadeRereviewCoverage,
  ArcadeReviewItem,
} from "@/features/arcade/contracts";
import { arcadeRefusalMessage } from "@/features/arcade/refusal-messages";
import {
  busyMessage,
  moderate,
} from "@/features/moderation/components/moderation-request";
import { tri, type UiLang } from "@/shared/i18n/ui-text";

/**
 * The Arcade view's reads and writes, through the console's own route.
 *
 * Writes go through `moderate`, the console's one request helper, with the
 * `arcade_*` bodies of the contract; reads are `GET /api/moderation?arcade=`.
 * Either answers with a refusal's reason code when the database gave one, and
 * `arcadeFailure` turns any failure into the sentence the view shows.
 */

export type ArcadeFailure = {
  /** The route's word: refused, conflict, invalid_request, busy, network... */
  error: string;
  /** The reason code from the vocabulary, when the database named one. */
  reason: string | null;
  retryAfter: number | null;
};

export type ArcadeAnswer<T> =
  { ok: true; data: T } | ({ ok: false } & ArcadeFailure);

export async function arcadeAct<T>(
  action: ArcadeModerationAction,
): Promise<ArcadeAnswer<T>> {
  const answer = await moderate(action);
  if (answer.ok) return { ok: true, data: answer.data as T };
  return {
    ok: false,
    error: answer.error ?? "refused",
    reason: answer.reason ?? null,
    retryAfter: answer.retryAfter ?? null,
  };
}

type ReadKind = "queue" | "item" | "published" | "access" | "coverage" | "diff";

/**
 * The definer readers' JSON, whether the route sends it as it is or under
 * `data`. A page is itself `{ data, next }`, so the test is on the shape.
 */
function unwrap<T>(payload: unknown, is: (value: unknown) => boolean) {
  if (is(payload)) return payload as T;
  const inner = (payload as { data?: unknown } | null)?.data;
  return is(inner) ? (inner as T) : null;
}

const isPage = (value: unknown) =>
  typeof value === "object" &&
  value !== null &&
  Array.isArray((value as { data?: unknown }).data);

const SHAPES: Record<ReadKind, (value: unknown) => boolean> = {
  queue: isPage,
  published: isPage,
  item: (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { item_kind?: unknown }).item_kind === "string",
  access: (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { settings?: unknown }).settings === "object",
  coverage: (value) =>
    typeof value === "object" &&
    value !== null &&
    typeof (value as { eligible?: unknown }).eligible === "number" &&
    Array.isArray((value as { apps?: unknown }).apps) &&
    Array.isArray((value as { weeks?: unknown }).weeks),
  // `base` and `head` may both be null (a release with no check yet); the
  // list of checks to pick from is always there.
  diff: (value) =>
    typeof value === "object" &&
    value !== null &&
    Array.isArray((value as { history?: unknown }).history),
};

async function arcadeRead<T>(
  kind: ReadKind,
  params: Record<string, string | null | undefined>,
  signal?: AbortSignal,
): Promise<ArcadeAnswer<T>> {
  const query = new URLSearchParams({ arcade: kind });
  for (const [key, value] of Object.entries(params))
    if (value) query.set(key, value);
  try {
    const response = await fetch(`/api/moderation?${query}`, {
      signal,
      cache: "no-store",
    });
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) {
      const body = payload as {
        error?: unknown;
        reason?: unknown;
        retry_after?: unknown;
      } | null;
      const inner =
        typeof body?.error === "object" && body.error !== null
          ? (body.error as {
              code?: unknown;
              reason?: unknown;
              retry_after?: unknown;
            })
          : null;
      const reason = inner?.reason ?? body?.reason;
      const wait = inner?.retry_after ?? body?.retry_after;
      return {
        ok: false,
        error:
          typeof body?.error === "string"
            ? body.error
            : typeof inner?.code === "string"
              ? inner.code
              : response.status === 404
                ? "not_found"
                : "refused",
        reason: typeof reason === "string" ? reason : null,
        retryAfter: typeof wait === "number" ? wait : null,
      };
    }
    const data = unwrap<T>(payload, SHAPES[kind]);
    if (!data)
      return {
        ok: false,
        error: "invalid_response",
        reason: null,
        retryAfter: null,
      };
    return { ok: true, data };
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") throw error;
    return { ok: false, error: "network", reason: null, retryAfter: null };
  }
}

export function readArcadeQueue(
  queue: "pending" | "mine" | "rereview",
  cursor: string | null,
  signal?: AbortSignal,
) {
  return arcadeRead<ArcadeQueuePage>(
    "queue",
    { queue, cursor, limit: "50" },
    signal,
  );
}

export function readArcadeItem(
  itemKind: string,
  target: string,
  signal?: AbortSignal,
) {
  return arcadeRead<ArcadeReviewItem>(
    "item",
    { item_kind: itemKind, target },
    signal,
  );
}

export function readArcadePublished(
  search: string,
  cursor: string | null,
  signal?: AbortSignal,
) {
  return arcadeRead<ArcadePublishedPage>(
    "published",
    { q: search.trim() || null, cursor, limit: "50" },
    signal,
  );
}

export function readArcadeAccess(signal?: AbortSignal) {
  return arcadeRead<ArcadeAccessOverview>("access", {}, signal);
}

/** The re-review coverage strip: the quarter's figures and the last draws. */
export function readArcadeCoverage(signal?: AbortSignal) {
  return arcadeRead<ArcadeRereviewCoverage>("coverage", {}, signal);
}

/**
 * Two checks of a release side by side. Without `base` or `head` the reader
 * picks the pair a reviewer most often wants: the newest check against the
 * approval's (or the submission's, or the one before).
 */
export function readArcadeCheckDiff(
  releaseId: string,
  base: string | null,
  head: string | null,
  signal?: AbortSignal,
) {
  return arcadeRead<ArcadeCheckDiff>(
    "diff",
    { release: releaseId, base, head },
    signal,
  );
}

/** What the view says for a failure: the reason's words, or the route's. */
export function arcadeFailure(failure: ArcadeFailure, lang: UiLang) {
  // In the console a locked release or store page is one that left review
  // under the reviewer (withdrawn, or already decided); the developer's
  // words for it ("create a new release") are not the reviewer's to act on.
  if (
    failure.reason === "release_locked" ||
    failure.reason === "listing_locked"
  )
    return tri(
      lang,
      "Este item saiu da revisão: foi retirado ou já decidido. Atualize a fila.",
      "This item left review: it was withdrawn or already decided. Refresh the queue.",
      "Este elemento salió de la revisión: se retiró o ya se decidió. Actualiza la cola.",
    );
  if (failure.reason)
    return arcadeRefusalMessage(failure.reason, lang, failure.retryAfter);
  switch (failure.error) {
    case "busy":
      return busyMessage(lang);
    case "network":
      return tri(
        lang,
        "A conexão caiu antes da resposta. Confira a internet e tente de novo.",
        "The connection dropped before the answer. Check your internet and try again.",
        "La conexión se cayó antes de la respuesta. Revisa tu internet e inténtalo de nuevo.",
      );
    case "not_found":
      return tri(
        lang,
        "Isto não existe mais, ou saiu da fila.",
        "This no longer exists, or it left the queue.",
        "Esto ya no existe, o salió de la cola.",
      );
    case "conflict":
      return tri(
        lang,
        "Isto mudou enquanto você olhava. Atualize e tente de novo.",
        "This changed while you were looking. Refresh and try again.",
        "Esto cambió mientras mirabas. Actualiza e inténtalo de nuevo.",
      );
    case "rate_limited":
      return arcadeRefusalMessage("rate_limited", lang, failure.retryAfter);
    default:
      return tri(
        lang,
        "Não foi possível concluir. Tente de novo.",
        "It could not be done. Try again.",
        "No se pudo completar. Inténtalo de nuevo.",
      );
  }
}
