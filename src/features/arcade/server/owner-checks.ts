import "server-only";
import type { ArcadeOwnerView, UrlCheck } from "@/features/arcade/contracts";
import { parseArcadeUrl } from "@/features/arcade/url-rules";
import { registrableDomain } from "@/server/net/registrable-domain";
import {
  arcadeUrlCheckJson,
  runArcadeUrlCheck,
  type ArcadeUrlCheckResult,
} from "./url-check";
import { emptySignals } from "./html-signals";
import { gatherNetworkFacts } from "./network-facts";
import { arcadeIssuer } from "./identity-keys";
import { e2eOrigins } from "./route-input";
import { forgetArcadeApp } from "./playability";
import { sendArcadeMail } from "./arcade-mail";
import {
  completeUrlCheck,
  type CheckOutcome,
  type CheckTarget,
} from "./arcade-calls";

/**
 * Running a URL check from a request: the caller's function opened it
 * (`begin_arcade_url_check` or the staff one) and returned the URL from the
 * release, never from the request; the fetch runs here, on this replica; and
 * the result is recorded through the backend role, which alone may complete
 * a check, once and only with its token.
 */

/**
 * What a check records when it could not run (the rules refuse the URL now,
 * or the checker itself failed): every gate closed, so nothing passes on an
 * error, and the reason kept. The registrable domain is kept only for a host
 * the rules accepted (`host`), and no facts.
 */
function failedResult(
  error: string,
  host: string | null = null,
): ArcadeUrlCheckResult {
  return {
    proof: { ok: false, status: null, error },
    entry: {
      ok: false,
      status: null,
      contentType: null,
      location: null,
      sha256: null,
      bytes: 0,
    },
    framing: { ok: false, xFrameOptions: null, frameAncestors: null },
    network: {
      addresses: [],
      cnameChain: [],
      tlsIssuer: null,
      tlsSpkiSha256: null,
      hsts: null,
      provider: null,
      registrableDomain: host === null ? null : registrableDomain(host),
      facts: null,
    },
    signals: emptySignals(),
    dataEvents: { checked: false, ok: null, error: null },
    error,
  };
}

/**
 * Fetches what the opened check names and records it. Answers the
 * database's outcome, or null when the check was no longer pending (its
 * window passed, or another request completed it first).
 */
export async function runOpenedCheck(
  appId: string,
  target: CheckTarget,
  declaredOrigins: readonly string[] = [],
): Promise<CheckOutcome | null> {
  // The rules again, before anything is fetched: a rule tightened since
  // the release was saved fails its next check rather than being fetched.
  const verdict = parseArcadeUrl(target.url, "entry", {
    e2eOrigins: e2eOrigins(),
  });
  let result: ArcadeUrlCheckResult;
  if (!verdict.ok) result = failedResult(verdict.reason);
  else
    try {
      result = await runArcadeUrlCheck(
        {
          appId,
          url: verdict.href,
          dataEventsUrl: target.data_events_url,
          // The site the game must admit in frame-ancestors: the one
          // players open, which is the token issuer too. Not
          // NEXT_PUBLIC_SITE_URL, which the build inlines, so a build
          // served for E2E would demand https://uloggd.com from the
          // fixture on localhost.
          siteOrigin: arcadeIssuer(),
          declaredOrigins,
        },
        // The network facts, while staff have lookups on: gathered with
        // the check, recorded with it, never deciding it.
        { networkFacts: gatherNetworkFacts },
      );
    } catch {
      result = failedResult("checker_failed", new URL(verdict.origin).hostname);
    }
  const outcome = await completeUrlCheck(
    target.check_id,
    target.check_token,
    arcadeUrlCheckJson(result),
  );
  // A check can hide an app (two invariant failures, or a provider and key
  // change) or list it again, and the frame policy and play state cached in
  // Redis would otherwise outlive that by half a minute.
  if (outcome && outcome.status_before !== outcome.status_after) {
    await forgetArcadeApp(outcome.app_id, outcome.slug);
    // Players can no longer open it, and the owner hears it from us first,
    // with why: a provider change and two failed checks ask different
    // things of them. The game is named as its approved listing names it.
    if (outcome.status_after === "hidden")
      void sendArcadeMail(outcome.app_id, null, {
        kind: "app_hidden",
        hidden_reason: outcome.hidden_reason ?? null,
      });
    // A passing check that lists a hidden game again says so too, exactly
    // when its notice does (0128 withholds it while a flag, a denied host or
    // a ban still keeps the game off), or the hiding email would stay the
    // last word on a game that is back.
    else if (
      outcome.status_before === "hidden" &&
      outcome.status_after === "listed" &&
      outcome.restored_notified === true
    )
      void sendArcadeMail(outcome.app_id, null, {
        kind: "app_restored",
        note: null,
        by: "checks",
      });
  }
  return outcome;
}

/** The third-party origins a release declared, for the check's signals. */
export function declaredOf(view: ArcadeOwnerView | null, releaseId: string) {
  return (
    view?.releases
      .find((one) => one.id === releaseId)
      ?.third_parties.map((party) => party.origin) ?? []
  );
}

/**
 * The check a release's view now shows: the one just completed, unless a
 * later one finished in between, which is then the truer answer.
 */
export function releaseCheck(
  view: ArcadeOwnerView | null,
  releaseId: string,
): UrlCheck | null {
  return view?.releases.find((one) => one.id === releaseId)?.last_check ?? null;
}
