import "server-only";
import { apiError, type ApiErrorCode } from "@/server/api/errors";
import { ApiFailure } from "@/server/api/route";
import {
  ARCADE_REFUSALS,
  isArcadeUrlDeniedDetail,
  type ArcadeRefusalReason,
} from "@/features/arcade/contracts";
import { postgresError } from "./refusal-reason";

/**
 * An Arcade refusal from the database, as the API's answer.
 *
 * The definer functions raise with `MESSAGE` set to one reason code and an
 * `ERRCODE` naming its class (`arcade-contract.md` section 1). The class
 * gives the status; the reason goes out as `error.reason`, which the
 * interface turns into words (`refusal-messages.ts`). Only a reason in the
 * contract's vocabulary is passed on: anything else raised at those codes
 * was not planned, and an unplanned message is a description of the schema,
 * so it answers with the class alone, as `apiRoute` does for every other
 * route.
 */

const CLASS_BY_SQLSTATE: Record<string, ApiErrorCode> = {
  "42501": "forbidden",
  P0002: "not_found",
  "22023": "invalid_request",
  "55006": "conflict",
  "53400": "rate_limited",
};

const KNOWN = new Map<string, ApiErrorCode>(
  (
    Object.entries(ARCADE_REFUSALS) as [
      keyof typeof ARCADE_REFUSALS,
      readonly string[],
    ][]
  ).flatMap(([code, reasons]) =>
    code === "unavailable"
      ? []
      : reasons.map((reason) => [reason, code as ApiErrorCode] as const),
  ),
);

/** What the API says beside a reason; the interface says it better, in three languages. */
const SAID: Partial<Record<ArcadeRefusalReason, string>> = {
  not_owner: "This is not an app of yours.",
  not_allowlisted: "Arcade publishing is invite-only during the preview.",
  two_factor_required: "Turn on two-factor authentication first.",
  mfa_required: "Complete two-factor verification to continue.",
  email_unverified: "Verify the account's email first.",
  account_too_new: "The account is too new to publish on Arcade.",
  adult_required: "Publishing on Arcade is for adults.",
  terms_required: "Accept the current Arcade developer terms first.",
  banned: "This account cannot use Arcade.",
  not_playable: "This game is not available to play.",
  age_restricted: "This game is not available at the account's age.",
  birth_date_required: "Add a birth date to the account first.",
  account_suspended: "The account is suspended.",
  grant_required: "The game has not been authorized for this account.",
  scope_not_declared: "The game did not declare that permission.",
  play_inactive: "That play is no longer running.",
  passkey_required: "Sign in with a passkey to do this.",
  own_app: "Nobody reviews or reports their own app.",
  not_reviewer: "Only named reviewers can do this.",
  claim_required: "Claim the review first.",
  play_time_required: "Play the game as the reviewer persona first.",
  admin_required: "Only an admin can do this.",
  remove_from_arcade_first: "Remove the app from Arcade first.",
  same_reviewer:
    "A re-review needs a reviewer other than the one who approved the live release.",
  publisher_blocked: "This account cannot publish on Arcade.",
  reauthentication_required:
    "Sign in again to do this: the session has to have started in the last 15 minutes.",
  app_not_found: "No Arcade app with that id.",
  release_not_found: "No release with that id.",
  listing_not_found: "No listing with that id.",
  play_not_found: "No play with that id.",
  check_not_found: "No check with that id.",
  override_not_found: "There is no active development URL for this app.",
  slug_invalid: "That slug is not allowed.",
  slug_reserved: "That slug is reserved.",
  url_invalid: "That URL is not valid.",
  url_denied: "That URL cannot be used on Arcade.",
  data_events_url_required:
    "A release that asks for identify needs a data events URL.",
  nickname_invalid: "That nickname is not allowed.",
  nonce_invalid: "That nonce is not valid.",
  fields_invalid: "Some fields are not valid.",
  media_invalid: "That image cannot be used here.",
  slug_taken: "That slug is taken.",
  origin_in_use: "Another app already uses that origin.",
  release_locked: "A submitted release cannot change.",
  listing_locked: "A submitted listing cannot change.",
  release_not_approved: "That release is not approved.",
  check_required: "Run a URL check first.",
  check_failed: "The URL check did not pass.",
  check_stale: "The URL check is too old; run it again.",
  approval_too_old: "The approval is too old; submit the release again.",
  provider_changed: "The hosting provider changed since the approval.",
  rollback_too_far: "Only the previous live release can be restored.",
  review_claimed: "Somebody else holds that review.",
  already_enabled: "Arcade is already enabled for this app.",
  override_expired: "The development URL expired; save it again to renew it.",
  arcade_app_limit: "The account holds as many Arcade games as it may.",
  domain_too_new: "The domain was registered too recently for Arcade.",
  terms_not_ready:
    "Open publishing waits for the terms version counsel approved.",
  lease_lost: "The lease on this job is gone.",
  identity_unavailable: "Identity tokens are unavailable right now.",
};

const BY_CLASS: Record<ApiErrorCode, string> = {
  unauthorized: "This request carries no identity.",
  forbidden: "The rules refuse this.",
  invalid_key: "This key is unknown, revoked or expired.",
  key_revoked: "This key is revoked.",
  key_expired: "This key has expired.",
  insufficient_scope: "This key does not hold the scope.",
  rate_limited: "The account's own limit for this action is full.",
  not_found: "Not found.",
  invalid_request: "That value is not allowed here.",
  conflict: "That is in the way of this.",
  internal: "The request could not be completed.",
};

/**
 * Whether a word from the database reads as an input's name, the shape the
 * routes give `field`. Anything else (a sentence, a value) is not passed on.
 */
function fieldName(word: string | null): word is string {
  return !!word && /^[a-z0-9_.-]{1,60}$/.test(word);
}

/** A refusal the route itself decides, in the same shape as the database's. */
export function arcadeFailure(
  reason: Exclude<ArcadeRefusalReason, "identity_unavailable" | "rate_limited">,
  extra?: Record<string, unknown>,
) {
  const code = KNOWN.get(reason) ?? "forbidden";
  return new ApiFailure(code, SAID[reason] ?? BY_CLASS[code], {
    reason,
    ...extra,
  });
}

/**
 * The refusal an error stands for, or null when it is not one (an outage, a
 * bug): `apiRoute` then answers it as any other error.
 */
export function arcadeRefusal(error: unknown): ApiFailure | null {
  if (error instanceof ApiFailure) return error;
  const { code, message, hint, detail } = postgresError(error);
  const classed = code ? CLASS_BY_SQLSTATE[code] : undefined;
  if (!classed) return null;
  // A rate limit is answered the way every limit is: how long to wait.
  if (classed === "rate_limited")
    return new ApiFailure("rate_limited", BY_CLASS.rate_limited, {
      reason: "rate_limited",
      retry_after: Number(hint) > 0 ? Math.ceil(Number(hint)) : 60,
    });
  // Some functions prefix the reason with their own name ("launch: ..."), as
  // other definers do; the reason is the last word either way.
  const reason = message.replace(/^[a-z_]+: /, "").trim();
  const known = KNOWN.get(reason);
  // A known reason answers with its own class, which is the contract's even
  // when a function raised it with a neighbouring code.
  // An input refusal names the field in DETAIL (`entry_url`,
  // `tags.2`), as the route's own refusals do in `field`. A `url_denied`
  // may say why instead (`idn`, `network`, 0130 and 0131): that goes out
  // as `detail`, and the input it is about, which those functions put in
  // HINT (`entry_url`, `third_parties.1.origin`, `url`), as `field`.
  const beside =
    reason === "url_denied" && isArcadeUrlDeniedDetail(detail)
      ? { ...(fieldName(hint) ? { field: hint } : {}), detail }
      : known === "invalid_request" && fieldName(detail)
        ? { field: detail }
        : {};
  if (known)
    return new ApiFailure(
      known,
      SAID[reason as ArcadeRefusalReason] ?? BY_CLASS[known],
      { reason, ...beside },
    );
  return new ApiFailure(classed, BY_CLASS[classed]);
}

/** The status a refusal answers with, for routes that build their own response. */
export function refusalResponse(
  failure: ApiFailure,
  headers?: Record<string, string>,
) {
  return apiError(failure.code, failure.detail, failure.extra, headers);
}

/** 503 with `identity_unavailable`: no signing key on this replica. */
export function identityUnavailable(headers?: Record<string, string>) {
  return Response.json(
    {
      error: {
        code: "unavailable",
        message: SAID.identity_unavailable,
        reason: "identity_unavailable",
      },
    },
    { status: 503, headers },
  );
}
