import type {
  ArcadeAccessOverview,
  ArcadeCheckDiff,
  ArcadeModerationAction,
  ArcadePublishedPage,
  ArcadePublishedState,
  ArcadeQueuePage,
  ArcadeRereviewCoverage,
  ArcadeReviewItem,
} from "@/features/arcade/contracts";
import {
  arcadeRefusalMessage,
  arcadeUrlRefusal,
} from "@/features/arcade/refusal-messages";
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
  /** The input the refusal is about (`pattern`, `entry_url`), when it named one. */
  field?: string | null;
  /** Why, when the reason alone does not say (`network` on `url_denied`). */
  detail?: string | null;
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
    field: answer.field ?? null,
    detail: answer.detail ?? null,
  };
}

/**
 * What a whole-domain denylist entry for a host would keep
 * (`GET /api/moderation?arcade=domain`): the host's registrable domain under
 * the Public Suffix List and the pattern, `*.` and that domain, both null for
 * a host that has none (a public suffix itself, such as `github.io`).
 */
export type ArcadeDomainPreview = {
  host: string;
  registrable_domain: string | null;
  pattern: string | null;
};

type ReadKind =
  "queue" | "item" | "published" | "access" | "coverage" | "diff" | "domain";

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

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const SHAPES: Record<ReadKind, (value: unknown) => boolean> = {
  queue: isPage,
  published: isPage,
  item: (value) => isObject(value) && typeof value.item_kind === "string",
  access: (value) =>
    isObject(value) &&
    isObject(value.settings) &&
    Array.isArray(value.publishers) &&
    Array.isArray(value.reviewers) &&
    Array.isArray(value.denylist),
  coverage: (value) =>
    isObject(value) &&
    typeof value.eligible === "number" &&
    Array.isArray(value.apps) &&
    Array.isArray(value.weeks),
  // `base` and `head` may both be null (a release with no check yet); the
  // list of checks to pick from is always there.
  diff: (value) => isObject(value) && Array.isArray(value.history),
  // A pattern is a string or null, never missing: a body without it is not
  // the preview.
  domain: (value) =>
    isObject(value) &&
    typeof value.host === "string" &&
    (typeof value.pattern === "string" || value.pattern === null),
};

/** A refused read, from its status and the body the route sent. */
function readFailure(response: Response, payload: unknown): ArcadeFailure {
  const body = isObject(payload) ? payload : null;
  const inner = isObject(body?.error) ? body.error : null;
  const reason = inner?.reason ?? body?.reason;
  const wait = inner?.retry_after ?? body?.retry_after;
  const field = inner?.field ?? body?.field;
  const detail = inner?.detail ?? body?.detail;
  return {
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
    field: typeof field === "string" ? field : null,
    detail: typeof detail === "string" ? detail : null,
  };
}

const NETWORK_FAILURE: ArcadeFailure = {
  error: "network",
  reason: null,
  retryAfter: null,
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
    if (!response.ok) return { ok: false, ...readFailure(response, payload) };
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
    return { ok: false, ...NETWORK_FAILURE };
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

/**
 * The published games, by name, address or app id, narrowed to a state
 * (0132): all of them, those a report hold hid, those with open reports, or
 * the suspended ones. `all` is the reader's default, so it is not sent.
 */
export function readArcadePublished(
  search: string,
  cursor: string | null,
  state: ArcadePublishedState = "all",
  signal?: AbortSignal,
) {
  return arcadeRead<ArcadePublishedPage>(
    "published",
    {
      q: search.trim() || null,
      cursor,
      limit: "50",
      state: state === "all" ? null : state,
    },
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

/** What a whole-domain denylist entry for `host` would keep, before it is added. */
export function readArcadeDomain(host: string, signal?: AbortSignal) {
  return arcadeRead<ArcadeDomainPreview>("domain", { host }, signal);
}

/** The most reports one `arcade_app` action takes, as the route does. */
export const ARCADE_ACTION_REPORTS = 100;

/**
 * The open reports of a game, as its case lists them (`GET
 * /api/moderation?case=ARCADE_APP:<id>`, open first): what putting back a
 * game a report hold hid dismisses, when staff ask for it. A game nobody
 * reported has no case, which is no report rather than a failure.
 */
export async function readArcadeOpenReports(
  appId: string,
  signal?: AbortSignal,
): Promise<ArcadeAnswer<string[]>> {
  const query = new URLSearchParams({ case: `ARCADE_APP:${appId}` });
  try {
    const response = await fetch(`/api/moderation?${query}`, {
      signal,
      cache: "no-store",
    });
    if (response.status === 404) return { ok: true, data: [] };
    const payload = (await response.json().catch(() => null)) as unknown;
    if (!response.ok) return { ok: false, ...readFailure(response, payload) };
    const detail = isObject(payload) ? payload.case : null;
    const reports = isObject(detail) ? detail.reports : null;
    if (!Array.isArray(reports))
      return {
        ok: false,
        error: "invalid_response",
        reason: null,
        retryAfter: null,
      };
    const ids = reports
      .filter(
        (report): report is { id: string; status: string } =>
          isObject(report) &&
          typeof report.id === "string" &&
          (report.status === "OPEN" || report.status === "REVIEWING"),
      )
      .map((report) => report.id);
    return { ok: true, data: ids.slice(0, ARCADE_ACTION_REPORTS) };
  } catch (error) {
    if ((error as { name?: string })?.name === "AbortError") throw error;
    return { ok: false, ...NETWORK_FAILURE };
  }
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
  // Approving refuses a release whose domain is younger than
  // `min_domain_age_days` (0131); the developer's words for it ("use an
  // older domain or try again later") are not the reviewer's to act on.
  if (failure.reason === "domain_too_new")
    return tri(
      lang,
      "O domínio deste lançamento foi registrado há menos tempo do que o Arcade exige; a aprovação espera até ele atingir a idade mínima.",
      "This release's domain was registered more recently than Arcade allows; approval waits until it reaches the minimum age.",
      "El dominio de este lanzamiento se registró hace menos tiempo del que Arcade exige; la aprobación espera hasta que alcance la antigüedad mínima.",
    );
  // A refused address that says why (an approval the network denylist
  // stops, 0131) says it in those words rather than the generic refusal.
  const address = arcadeUrlRefusal(failure.reason, failure.detail, lang);
  if (address) return address;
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
