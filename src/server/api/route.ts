import "server-only";
import { scheduleMediaCleanup } from "@/server/media/media-cleanup";
import { resolveMediaValues } from "@/features/media/media-url";
import type { PoolClient } from "pg";
import { identifyRequest } from "@/server/auth/api-identity";
import { holdsScope, type ApiIdentity } from "@/server/auth/identity";
import { apiError } from "./errors";
import {
  claimRate,
  rateHeaders,
  retryAfterSeconds,
  type RateBucket,
} from "./limit";
import { asOwner } from "./owner";
import { RECENT_SIGN_IN_MESSAGE, signedInRecently } from "./presence-rules";
import { VIEWER_HEADER } from "@/shared/api/viewer-header";

/** What a browser-cached answer depends on: who asked. */
const PER_CREDENTIAL = "Cookie, Authorization";

export type ApiContext = {
  request: Request;
  identity: ApiIdentity;
  db: <T>(run: (client: PoolClient) => Promise<T>) => Promise<T>;
};

export class ApiFailure extends Error {
  constructor(
    readonly code: Parameters<typeof apiError>[0],
    readonly detail: string,
    readonly extra?: Record<string, unknown>,
  ) {
    super(detail);
  }
}

type PostgresError = { code?: string; message?: string; hint?: string };

/** Refusals raised deliberately, whose wording is part of the answer. */
const SPOKEN = new Set([
  "comments unavailable",
  "interaction unavailable",
  "not the owner",
  "account is private",
]);

/**
 * A wall's own ceilings (`create_profile_comment`: five replies a minute and
 * forty a day), in seconds. They are older than the shared limiter and raise
 * their words at P0001 with no wait in the hint, yet they are the same
 * refusal as a post comment's 53400 and get the same answer. With no hint the
 * wait given is the ceiling's whole window: longer than needed, but never too
 * short. Only these words: anything else at P0001 stays `internal`, and
 * `comment-routes.test.mts` fails if the function's words change.
 */
const WALL_COMMENT_LIMITS = new Map([
  ["comment rate limit", 60],
  ["daily comment limit", 86_400],
]);

/**
 * The database is where the rules live, so its refusals are answers, not
 * failures. Only the codes raised deliberately carry their message outward;
 * anything else stays `internal`, because an unplanned error message is a
 * description of the schema.
 */
function fromDatabase(error: unknown, headers: Record<string, string>) {
  const { code, message, hint } = (error ?? {}) as PostgresError;
  const said = (message ?? "").replace(/^[a-z_]+: /, "");
  if (code === "23505")
    return apiError("conflict", "That already exists.", undefined, headers);
  // Something of the caller's is in the way and the database named it: a
  // session already open, which the interface answers by offering that one
  // rather than by reporting a constraint.
  if (code === "55006")
    return apiError(
      "conflict",
      said || "That is already in use.",
      undefined,
      headers,
    );
  if (code === "22023" || code === "23514" || code === "23502")
    return apiError(
      "invalid_request",
      code === "22023" ? said : "That value is not allowed here.",
      undefined,
      headers,
    );
  const wallWindow = code === "P0001" ? WALL_COMMENT_LIMITS.get(said) : null;
  if (code === "53400" || wallWindow)
    return apiError(
      "rate_limited",
      "The account's own limit for this action is full.",
      { retry_after: Number(hint) || wallWindow || 60 },
      headers,
    );
  if (code === "42501")
    return apiError(
      "forbidden",
      // A block and a closed comment section are the target's rules, not a
      // secret: the website has always said which one it hit, and a 403 that
      // will not say why is a worse answer than one that will. Anything else
      // raised at this code was not planned for, and an unplanned message is
      // a description of the schema.
      SPOKEN.has(said) ? said : "The rules refuse this.",
      undefined,
      headers,
    );
  if (code === "P0002")
    return apiError("not_found", said || "Not found.", undefined, headers);
  return null;
}

type PublicContext = Omit<ApiContext, "identity"> & {
  identity: ApiIdentity | null;
};
type RouteOptions = {
  scope?: string;
  bucket: RateBucket;
  status?: number;
  /**
   * Refuses a key outright, whatever it holds.
   *
   * For the handful of things that are the account rather than its contents:
   * the sessions it is signed in on, the providers it signs in with, its name,
   * everything it has ever written, and the keys themselves. A key that could
   * mint another key is a key that grants itself every scope, and a key that
   * could ask for the export is one leak away from the whole account. None of
   * it is anything an integration was given a key to do.
   */
  sessionOnly?: boolean;
  /**
   * How long a browser may keep this answer, in seconds, for a reader who is
   * signed in.
   *
   * Only for reads that hold nothing of the reader's: the search tabs'
   * counts. Never for an answer carrying a mark the page lets the reader
   * change, such as a like: `POST /api/v1/likes` flips the like, so a copy
   * kept from before the reader's last press draws the heart as it was, and
   * the next press undoes the one just made. The most liked lists and the
   * public gallery were kept this way until their cards could be liked.
   * Returning nothing means the usual rule, which is that only a request
   * carrying no identity is cacheable at all. The copy is always `private`
   * and kept per credential.
   */
  browserCache?: (request: Request) => number | null;
  /**
   * Whether this request's answer is built from the caller's own private
   * data, on a route whose other answers may be kept. It then says
   * `Cache-Control: private, no-store`, whoever asked, so neither the browser
   * nor anything between keeps a copy: the catalogue search narrowed to the
   * viewer's own shelves is otherwise the same answer for everybody, and an
   * anonymous one is kept for half a minute.
   */
  personal?: (request: Request) => boolean;
  /**
   * Refuses a session that did not start in the last few minutes, with
   * `reason: "reauthentication_required"`, as the password route does.
   *
   * For the few writes whose damage outlives the session that made them:
   * putting a new site in front of players, or taking a game away from them.
   * A cookie copied weeks ago is enough to read and to edit a draft, and not
   * enough for those. Implies `sessionOnly`, since a key has no sign-in.
   */
  recentSignIn?: boolean;
  /**
   * A feature's own reading of a database refusal, consulted before the
   * generic one: Arcade's definers raise a reason the answer carries as
   * `error.reason` (`features/arcade/server/refusals.ts`). Null falls through.
   */
  refusal?: (error: unknown) => ApiFailure | null;
  /**
   * Every answer, refusals included, says `Cache-Control: no-store`: for the
   * routes outside v1 whose answers are one play's state at one moment.
   */
  noStore?: boolean;
};
export function apiRoute(
  options: RouteOptions & {
    public: true;
    handle: (context: PublicContext) => Promise<unknown>;
  },
): (request: Request) => Promise<Response>;
export function apiRoute(
  options: RouteOptions & {
    public?: false;
    handle: (context: ApiContext) => Promise<unknown>;
  },
): (request: Request) => Promise<Response>;
export function apiRoute(
  options: RouteOptions & {
    public?: boolean;
    handle:
      | ((context: ApiContext) => Promise<unknown>)
      | ((context: PublicContext) => Promise<unknown>);
  },
) {
  async function answer(request: Request) {
    const asked = await identifyRequest(request);
    if (!asked && (!options.public || request.headers.get("authorization")))
      return request.headers.get("authorization")
        ? apiError("invalid_key", "This key is unknown, revoked or expired.")
        : apiError("unauthorized", "This request carries no identity.");

    // A tab left open on one account, in a browser that has switched to
    // another since, would otherwise write as whichever account is active
    // now. The site's client says which account its page was rendered for
    // (VIEWER_HEADER); a write naming another one is refused before anything
    // runs, and the page offers a reload. No header is no check (the
    // previous build), and a key has no browser to be stale in. The site's
    // routes outside v1 make the same check (`staleViewer`).
    const read = request.method === "GET" || request.method === "HEAD";
    if (!read && asked?.kind === "session") {
      const viewer = request.headers.get(VIEWER_HEADER);
      if (viewer && viewer !== asked.profileId)
        return apiError(
          "conflict",
          "This page was opened for another account. Reload it to continue.",
          { reason: "account_changed" },
        );
    }

    // A session that still owes its second factor (a switch into a
    // two-factor account, a passkey sign-in before its code) is nobody here
    // until the code is given: a public read is answered as it would be to
    // anybody, and everything else is refused before the handler runs. The
    // database refuses such a session's writes only on the tables that carry
    // `require_mfa_for_mutation`, and its reads not at all, so leaving this
    // to it would let whoever is at the browser read the account and write
    // to the rest. The stale-tab check above still comes first: a tab left on
    // another account is told to reload, not to give a code.
    const owing = asked?.kind === "session" && asked.secondFactorOwed === true;
    if (owing && !options.public)
      return apiError(
        "forbidden",
        "Complete two-factor verification to continue.",
        { reason: "mfa_required" },
      );
    const identity = owing ? null : asked;

    if (
      (options.sessionOnly || options.recentSignIn) &&
      identity?.kind !== "session"
    )
      return apiError(
        "forbidden",
        "This is only reachable while signed in, never with a key.",
      );

    // The identity above says who, not when they signed in, so the session
    // is read once more, only on the routes that ask. Imported here because
    // the session module brings Better Auth with it, which no other route
    // needs to load for this.
    if (options.recentSignIn) {
      const { sessionFromHeaders } = await import("@/server/auth/session");
      const current = await sessionFromHeaders(request.headers).catch(
        () => null,
      );
      if (!current || !signedInRecently(current.signedInAt))
        return apiError("forbidden", RECENT_SIGN_IN_MESSAGE, {
          reason: "reauthentication_required",
        });
    }

    if (options.scope && identity && !holdsScope(identity, options.scope))
      return apiError(
        "insufficient_scope",
        `This key does not hold ${options.scope}.`,
        { scope: options.scope },
      );

    // A session spends the account's own allowances, which the database
    // already counts on every write it guards. Charging it a second time
    // against a key's ceiling would only cap the website at the rate we sell
    // to integrations, and there is no key to name in the headers anyway.
    let headers: Record<string, string> = {};
    if (identity?.kind === "key") {
      let verdict;
      try {
        verdict = await claimRate(identity.keyId, options.bucket);
      } catch {
        return apiError("internal", "The request could not be completed.");
      }

      headers = rateHeaders(verdict);
      if (!verdict.allowed)
        return apiError(
          "rate_limited",
          "This key has used its allowance for now.",
          { retry_after: retryAfterSeconds(verdict) },
          headers,
        );
    }

    // A public read asked for by nobody in particular is the same answer for
    // everybody, so the browser may keep it for half a minute: going back to a
    // page it already read no longer waits for the database to say the same
    // thing again. Private, because it is only the browser that is allowed to
    // reuse it, and only when the request carries no identity: with one, the
    // answer holds what that account liked, follows and owns. Neither this nor
    // the copy below is kept for a session owing its code, answered as
    // nobody: once the code is given its cookies are the same, and the
    // browser would read the anonymous copy back for the account.
    const cacheable = options.public && !identity && !owing && read;
    // Some reads hold nothing of the reader's even when somebody is signed
    // in: the search tabs' counts. Those routes say so themselves, and how
    // long their answer stays true (`browserCache`, which says why an answer
    // with like marks is never one of them). Still private, and per
    // credential.
    const ownCache =
      read && !cacheable && !owing ? (options.browserCache?.(request) ?? 0) : 0;

    try {
      // A personal answer is nobody's to keep, and that wins over both. Asked
      // inside the try because the route reads the address to know, and an
      // address it cannot read must still get the error shape below rather
      // than escape as the framework's bare 500.
      const personal = read && (options.personal?.(request) ?? false);
      const handle = options.handle as (
        context: PublicContext,
      ) => Promise<unknown>;
      const body = await handle({
        request,
        identity,
        db: (run) =>
          asOwner(
            identity?.profileId ?? null,
            run,
            identity?.kind === "session" && identity.mfaVerified,
            identity?.kind === "session" && identity.passkeyVerified,
          ),
      });
      if (!read) scheduleMediaCleanup();
      // An answer with no body (a 204) or a status of its own (a 503) is
      // built by the handler and passed on as it is.
      if (body instanceof Response) return body;
      return Response.json(resolveMediaValues(body), {
        status: options.status ?? 200,
        // Only the answer, never a failure: a cached error would outlive
        // whatever caused it. Kept per credential: the browser reuses a copy
        // only for the cookies (or the key) it was asked with, so signing in,
        // or switching to another account in this browser, never reads the
        // previous identity's like marks back out of its cache.
        headers: personal
          ? { ...headers, "Cache-Control": "private, no-store" }
          : cacheable
            ? {
                ...headers,
                "Cache-Control":
                  "private, max-age=30, stale-while-revalidate=120",
                Vary: PER_CREDENTIAL,
              }
            : ownCache > 0
              ? {
                  ...headers,
                  "Cache-Control": `private, max-age=${ownCache}, stale-while-revalidate=${ownCache * 4}`,
                  Vary: PER_CREDENTIAL,
                }
              : headers,
      });
    } catch (error) {
      if (error instanceof ApiFailure)
        return apiError(error.code, error.detail, error.extra, headers);
      const own = options.refusal?.(error);
      if (own) return apiError(own.code, own.detail, own.extra, headers);
      const translated = fromDatabase(error, headers);
      if (translated) return translated;
      return apiError(
        "internal",
        "The request could not be completed.",
        undefined,
        headers,
      );
    }
  }

  return async function handler(request: Request) {
    const response = await answer(request);
    if (options.noStore) response.headers.set("Cache-Control", "no-store");
    return response;
  };
}
