import { mock } from "node:test";

/**
 * Runs `src/proxy.ts` for `tests/unit/proxy-add-account.test.mts` (the login
 * page's add mode) and `tests/unit/proxy-second-factor.test.mts` (a session
 * owing its second factor), and prints what each request was answered with.
 * A child process because the module mocks must be in place before the proxy
 * is imported, `ULOGGD_E2E` is read once at import, and the locale list is
 * `server-only`.
 *
 * Only the edges are replaced: the session (Better Auth and the database
 * behind it), our own API's account reads, and the docs section list. The
 * proxy and Next's own `NextRequest`/`NextResponse` are the real ones.
 */

type Session = {
  user: { id: string; email: string; sessionId: string; mfaVerified: boolean };
  twoFactorEnabled: boolean;
  legacyMfaReenrollment: boolean;
  legacyPasskeyReenrollment: boolean;
  signedInAt: Date;
};
type Case = {
  name: string;
  path: string;
  headers?: Record<string, string>;
  /**
   * `owes-mfa`: an account with two-factor whose session has not given the
   * code. `owes-reenrollment`: an account only marked for re-enrolment, with
   * no code it could give.
   */
  session?: "none" | "signed-in" | "owes-mfa" | "owes-reenrollment";
};

let session: Case["session"] = "none";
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
    sessionFromHeaders: async () => sessionFor(session),
  },
});
mock.module("@/server/api/api-origin", {
  namedExports: {
    orderedOrigins: () => ["http://127.0.0.1:3100"],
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
const { proxy } = await import("../../../src/proxy");

const cases = JSON.parse(process.env.PROBE_CASES ?? "[]") as Case[];
const answers: Record<string, unknown> = {};
for (const item of cases) {
  session = item.session ?? "none";
  reads.length = 0;
  const url = new URL(item.path, "http://localhost:3100");
  const request = new NextRequest(url, {
    headers: { host: url.host, ...item.headers },
  });
  const response = await proxy(request);
  answers[item.name] = {
    status: response.status,
    location: response.headers.get("location"),
    next: response.headers.get("x-middleware-next"),
    reads: [...reads],
  };
}

process.stdout.write(JSON.stringify({ answers }) + "\n");
