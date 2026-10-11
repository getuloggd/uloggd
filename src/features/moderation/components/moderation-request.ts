import { tri, type UiLang } from "@/shared/i18n/ui-text";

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
};

export async function moderate(
  body: Record<string, unknown>,
): Promise<ModerationAnswer> {
  try {
    const answer = await fetch("/api/moderation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = (await answer.json().catch(() => null)) as {
      data?: unknown;
      error?: unknown;
      current?: unknown;
    } | null;
    if (!answer.ok)
      return {
        ok: false,
        data: null,
        error: typeof payload?.error === "string" ? payload.error : "refused",
        current: typeof payload?.current === "string" ? payload.current : null,
      };
    return {
      ok: true,
      data: payload?.data ?? null,
      error: null,
      current: null,
    };
  } catch {
    return { ok: false, data: null, error: "network", current: null };
  }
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
