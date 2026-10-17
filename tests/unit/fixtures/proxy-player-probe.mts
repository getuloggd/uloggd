import { mock } from "node:test";

/**
 * Runs `src/proxy.ts` against the Arcade player paths, for
 * `tests/unit/proxy-player.test.mts` (and the login page's add mode, for
 * `tests/unit/proxy-add-account.test.mts`, and a session owing its second
 * factor, for `tests/unit/proxy-second-factor.test.mts`), and prints what
 * each request was
 * answered with. A child process because the module mocks must be in place
 * before the proxy is imported, `ULOGGD_E2E` is read once at import, and the
 * locale list is `server-only`.
 *
 * Only the edges are replaced: the session (Better Auth and the database
 * behind it), our own API (the frame-policy read and the account reads), and
 * the docs section list. The branch, the header builder, the URL rules and
 * Next's own `NextRequest`/`NextResponse` are the real ones.
 */

type Session = {
  user: { id: string; email: string; sessionId: string; mfaVerified: boolean };
  twoFactorEnabled: boolean;
  legacyMfaReenrollment: boolean;
  legacyPasskeyReenrollment: boolean;
  signedInAt: Date;
};
type Policy =
  { status: number; body: unknown } | { throws: string } | { text: string };
type Case = {
  name: string;
  path: string;
  /**
   * The address the request arrives at; `http://localhost:3100` unless set.
   * Its host is also the Host header, as a browser sends it, unless the case
   * gives one. The development URL is refused on the site's own hostname, so
   * a case pinning a localhost origin arrives at a site that is not on
   * localhost.
   */
  site?: string;
  headers?: Record<string, string>;
  /**
   * `owes-mfa`: an account with two-factor whose session has not given the
   * code. `owes-reenrollment`: an account only marked for re-enrolment, with
   * no code it could give.
   */
  session?: "none" | "signed-in" | "owes-mfa" | "owes-reenrollment" | "throws";
  policy?: Policy;
};

let session: Case["session"] = "none";
let policy: Policy = { status: 200, body: {} };
const reached: string[] = [];
/** The account reads the proxy made through `apiReader`. */
const reads: string[] = [];

function sessionFor(kind: Case["session"]): Session | null {
  if (kind === "none" || kind === undefined) return null;
  return {
    user: {
      id: "00000000-0000-4000-8000-000000000001",
      email: "player@uloggd-e2e.test",
      sessionId: "session",
      mfaVerified: kind !== "owes-mfa" && kind !== "owes-reenrollment",
    },
    twoFactorEnabled: kind !== "owes-reenrollment",
    legacyMfaReenrollment: kind === "owes-reenrollment",
    legacyPasskeyReenrollment: false,
    signedInAt: new Date(),
  };
}

mock.module("@/server/auth/session", {
  namedExports: {
    sessionFromHeaders: async () => {
      if (session === "throws") throw new Error("database unavailable");
      return sessionFor(session);
    },
  },
});
mock.module("@/server/api/api-origin", {
  namedExports: {
    orderedOrigins: () => ["http://127.0.0.1:3100"],
    reachApi: async (_origins: string[], path: string, init: RequestInit) => {
      reached.push(
        `${path} cookie=${new Headers(init.headers).get("cookie") ?? ""}`,
      );
      if ("throws" in policy) throw new Error(policy.throws);
      if ("text" in policy)
        return new Response(policy.text, {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      return Response.json(policy.body, { status: policy.status });
    },
    apiReader: () => ({
      get: async (path: string) => {
        reads.push(path);
        if (path === "/account/state") return { data: { suspended: false } };
        if (path === "/me") return { owner: { username: "player" } };
        if (path === "/account/birth-date")
          return { data: { birth_date: "1995-06-15" } };
        throw new Error(`unexpected read ${path}`);
      },
    }),
  },
});
mock.module("@/features/docs/api-reference", {
  namedExports: { DOCS_SECTIONS: new Set<string>() },
});

const { NextRequest } = await import("next/server");
const { proxy, config } = await import("../../../src/proxy");

const cases = JSON.parse(process.env.PROBE_CASES ?? "[]") as Case[];
const answers: Record<string, unknown> = {};
for (const item of cases) {
  session = item.session ?? "none";
  policy = item.policy ?? { status: 200, body: {} };
  reached.length = 0;
  reads.length = 0;
  const url = new URL(item.path, item.site ?? "http://localhost:3100");
  const request = new NextRequest(url, {
    headers: { host: url.host, ...item.headers },
  });
  const response = await proxy(request);
  const headers = response.headers;
  const overridden = headers.get("x-middleware-override-headers");
  answers[item.name] = {
    status: response.status,
    location: headers.get("location"),
    rewrite: headers.get("x-middleware-rewrite"),
    next: headers.get("x-middleware-next"),
    csp: headers.get("content-security-policy"),
    cspEntries: [...headers.keys()].filter(
      (key) => key === "content-security-policy",
    ).length,
    xFrameOptions: headers.get("x-frame-options"),
    opener: headers.get("cross-origin-opener-policy"),
    permissions: headers.get("permissions-policy"),
    cacheControl: headers.get("cache-control"),
    overridden: overridden ? overridden.split(",") : null,
    pinned: headers.get("x-middleware-request-x-uloggd-frame-origin"),
    reached: [...reached],
    reads: [...reads],
  };
}

process.stdout.write(
  JSON.stringify({ answers, matcher: config.matcher }) + "\n",
);
