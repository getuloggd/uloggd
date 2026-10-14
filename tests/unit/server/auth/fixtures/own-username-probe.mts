import { mock } from "node:test";

/**
 * Runs `ownUsername` for one scenario and prints what it did: the address it
 * redirected to, the username it returned, or that it threw something else.
 * Run in a child process by `own-username.test.mts`, because module mocks
 * have to be in place before the module is imported.
 */
const scenario = process.argv[2] as
  "signed-out" | "session-without-me" | "no-username" | "ok";

// As Next's own: a redirect is a thrown error whose digest names the address.
mock.module("next/navigation", {
  namedExports: {
    redirect: (url: string) => {
      throw Object.assign(new Error("NEXT_REDIRECT"), {
        digest: `NEXT_REDIRECT;replace;${url};307;`,
      });
    },
  },
});
mock.module("@/server/api/api-server", {
  namedExports: {
    serverApi: { get: async () => null },
    settleServer: async () =>
      scenario === "signed-out" || scenario === "session-without-me"
        ? { data: null, error: new Error("me failed") }
        : {
            data: {
              owner: { username: scenario === "no-username" ? null : "ana" },
            },
            error: null,
          },
  },
});
mock.module("@/server/auth/session", {
  namedExports: {
    getAuthUser: async () =>
      scenario === "signed-out" ? null : { id: "user", email: "a@b.c" },
  },
});

const { ownUsername } = await import("@/server/auth/own-username");
let answer: Record<string, string | null>;
try {
  answer = { username: await ownUsername("pt-BR", "/pt-BR/library") };
} catch (error) {
  const digest = (error as { digest?: unknown }).digest;
  answer =
    typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")
      ? { redirect: digest.split(";")[2] }
      : { threw: (error as Error).message };
}
console.log(JSON.stringify(answer));
