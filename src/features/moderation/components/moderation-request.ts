import { tri, type UiLang } from "@/shared/i18n/ui-text";
import { viewerFetch } from "@/shared/api/viewer-fetch";

/**
 * One staff action, through the console's own route.
 *
 * The permission check lives in the definer functions the route calls. This
 * only carries the ask across and says how it went. One copy for the whole
 * console: the dialogs and the staff removal each had their own, without the
 * try/catch, so a dropped connection mid-ban left a spinner and every button
 * on the page disabled until a reload.
 */
export type ModerationAnswer = {
  ok: boolean;
  data: unknown;
  /**
   * The route's word for the refusal: conflict, refused, invalid_request,
   * busy (met another write on the same rows; nothing was saved, and the
   * same action again is expected to go through)...
   */
  error: string | null;
  /** On a conflict, the status the report is in now. */
  current: string | null;
  /**
   * The refusal's reason code, when the route sent one (Arcade's actions
   * answer `{ error: { code, reason } }`), and the seconds to wait on a
   * rate limit.
   */
  reason?: string | null;
  retryAfter?: number | null;
  /**
   * What an Arcade refusal adds beside its reason: the input it is about
   * (`field`, such as `pattern`) and why, when the reason alone does not say
   * (`detail`, such as `network` on a refused address).
   */
  field?: string | null;
  detail?: string | null;
  /**
   * When the write had committed, by the server's clock (null when it said
   * nothing). The console draws a decision until a read taken after this.
   */
  at?: string | null;
};

export async function moderate(
  body: Record<string, unknown>,
): Promise<ModerationAnswer> {
  try {
    const answer = await viewerFetch("/api/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await answer.json().catch(() => null)) as {
      data?: unknown;
      error?: unknown;
      current?: unknown;
      at?: unknown;
    } | null;
    if (!answer.ok) {
      // The console's own words are a string; Arcade's actions answer the
      // API's envelope, whose code and reason are read from inside it.
      const said =
        typeof payload?.error === "object" && payload.error !== null
          ? (payload.error as {
              code?: unknown;
              reason?: unknown;
              retry_after?: unknown;
              field?: unknown;
              detail?: unknown;
            })
          : null;
      const top = payload as {
        reason?: unknown;
        retry_after?: unknown;
        field?: unknown;
        detail?: unknown;
      };
      const reason = said?.reason ?? top?.reason;
      const wait = said?.retry_after ?? top?.retry_after;
      const field = said?.field ?? top?.field;
      const detail = said?.detail ?? top?.detail;
      return {
        ok: false,
        data: null,
        error:
          typeof payload?.error === "string"
            ? payload.error
            : typeof said?.code === "string"
              ? said.code
              : "refused",
        current: typeof payload?.current === "string" ? payload.current : null,
        reason: typeof reason === "string" ? reason : null,
        retryAfter: typeof wait === "number" ? wait : null,
        field: typeof field === "string" ? field : null,
        detail: typeof detail === "string" ? detail : null,
      };
    }
    const at = typeof payload?.at === "string" ? payload.at : null;
    return {
      ok: true,
      data: payload?.data ?? null,
      error: null,
      current: null,
      at,
    };
  } catch {
    return { ok: false, data: null, error: "network", current: null };
  }
}

/** One report of a decision and the status it was seen in. */
export type DecisionTarget = { report: string; expected: string | null };

/** How a decision sent in parts went, every part's answers together. */
export type ChunkedAnswer = {
  /** Every part was answered. */
  ok: boolean;
  /** The answers of the parts that were, in order (`BulkOutcome` rows). */
  outcomes: unknown[];
  /** The first part's refusal that stopped the rest (`ModerationAnswer.error`). */
  error: string | null;
  /** Reports never sent, because a part before them failed. */
  unsent: number;
  /** When the last part that was answered had committed, by the server. */
  at: string | null;
};

/** Splits a list into parts of at most `size`, in order. */
export function inChunks<T>(items: readonly T[], size: number): T[][] {
  const parts: T[][] = [];
  for (let start = 0; start < items.length; start += size)
    parts.push(items.slice(start, start + size));
  return parts;
}

/**
 * One move over any number of reports, sent in parts of at most
 * `MODERATION_BULK_LIMIT` (the most one call and `moderate_reports` take).
 * An account reported by a crowd has more open reports than that, and a case
 * the console could not decide at all is the case it most needs to.
 *
 * Each part is its own transaction, so the parts before a failure stand: the
 * answers say which reports were decided, and how many were never sent.
 */
export async function decideInChunks(
  targets: readonly DecisionTarget[],
  status: string,
  note: string | null,
  limit: number,
  send: (body: Record<string, unknown>) => Promise<ModerationAnswer> = moderate,
): Promise<ChunkedAnswer> {
  const outcomes: unknown[] = [];
  let sent = 0;
  let at: string | null = null;
  for (const part of inChunks(targets, limit)) {
    const answer = await send({ do: "decide", reports: part, status, note });
    if (!answer.ok)
      return {
        ok: false,
        outcomes,
        error: answer.error,
        unsent: targets.length - sent,
        at,
      };
    outcomes.push(...((answer.data ?? []) as unknown[]));
    sent += part.length;
    at = answer.at ?? at;
  }
  return { ok: true, outcomes, error: null, unsent: 0, at };
}

/**
 * What to say for a "busy" answer: the action met another one writing the
 * same rows (a deadlock, or a lock that waited too long), the database rolled
 * it back whole, and trying again is the way forward.
 */
export function busyMessage(lang: UiLang) {
  return tri(
    lang,
    "Outra ação estava mexendo nos mesmos dados, e nada foi gravado. Tente de novo.",
    "Another action was changing the same data, and nothing was saved. Try again.",
    "Otra acción estaba modificando los mismos datos y no se guardó nada. Inténtalo de nuevo.",
  );
}
