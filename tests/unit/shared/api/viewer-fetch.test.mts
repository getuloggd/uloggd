import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { ACCOUNT_STALE_EVENT } from "@/shared/api/account-change";
import { VIEWER_HEADER, VIEWER_META } from "@/shared/api/viewer-header";
import {
  noticeStaleAccount,
  viewerFetch,
  viewerHeaders,
} from "@/shared/api/viewer-fetch";
import { staleViewer } from "@/server/api/stale-viewer";
import type { authClient as AuthClient } from "@/integrations/better-auth/client";

/**
 * The stale-tab guard beyond v1. `apiRoute` refuses a session write that
 * names another account than the session's (account-scope.test.mts), but
 * the browser also writes to the site's own routes with `fetch` and
 * `XMLHttpRequest` (the uploads, the moderation console, the account's own
 * routes), and those sent no header and checked none: a tab left on one
 * account decided reports, deleted captures or changed a picture as
 * whichever account was active. `viewerFetch` and `viewerHeaders` name the
 * page's account there; `staleViewer` refuses it on the routes. Better
 * Auth's client writes to /api/auth with a fetch of its own, which the scan
 * below cannot see: its calls are read separately and run through the real
 * client (`stale-viewer.test.mts` tests the server's side).
 */

const A = "00000000-0000-4000-8000-00000000000a";
const B = "00000000-0000-4000-8000-00000000000b";

/** A document whose viewer meta says `content`, and a window to hear on. */
function page(content: string) {
  const fired: string[] = [];
  const target = new EventTarget();
  target.addEventListener(ACCOUNT_STALE_EVENT, (event) =>
    fired.push(event.type),
  );
  Object.assign(globalThis, {
    window: target,
    document: {
      querySelector: (selector: string) =>
        selector === `meta[name="${VIEWER_META}"]` ? { content } : null,
    },
  });
  return fired;
}
function leave() {
  delete (globalThis as { window?: unknown }).window;
  delete (globalThis as { document?: unknown }).document;
}

/** Runs `send` against a fetch answering `answer`; what went, and what came. */
async function exchange(send: () => Promise<Response>, answer?: Response) {
  const original = globalThis.fetch;
  let sent: { headers: Headers; init: RequestInit | undefined } | null = null;
  globalThis.fetch = async (_input, init) => {
    sent = { headers: new Headers(init?.headers), init };
    return answer ?? Response.json({ ok: true });
  };
  try {
    const response = await send();
    return { sent: sent!, response };
  } finally {
    globalThis.fetch = original;
  }
}

test("a write names the page's account, a read does not, and nothing else changes", async () => {
  try {
    page(A);
    assert.deepEqual(viewerHeaders(), { [VIEWER_HEADER]: A });
    for (const method of ["POST", "PUT", "PATCH", "DELETE", "delete"]) {
      const { sent } = await exchange(() =>
        viewerFetch("/api/screenshots?id=x", {
          method,
          headers: { "Content-Type": "application/json" },
          body: "{}",
        }),
      );
      assert.equal(sent.headers.get(VIEWER_HEADER), A, method);
      assert.equal(sent.headers.get("content-type"), "application/json");
      assert.equal(sent.init?.body, "{}");
      assert.equal(sent.init?.method, method);
    }
    // A form keeps the boundary the browser writes: no content type is set.
    const form = new FormData();
    const { sent: upload } = await exchange(() =>
      viewerFetch("/api/screenshots", { method: "POST", body: form }),
    );
    assert.equal(upload.init?.body, form);
    assert.equal(upload.headers.get("content-type"), null);
    assert.equal(upload.headers.get(VIEWER_HEADER), A);
    for (const read of [{}, { method: "GET" }, { method: "HEAD" }]) {
      const { sent } = await exchange(() => viewerFetch("/api/x", read));
      assert.equal(sent.headers.get(VIEWER_HEADER), null);
    }
    // Signed out: nobody to name.
    page("");
    assert.deepEqual(viewerHeaders(), {});
    const { sent } = await exchange(() =>
      viewerFetch("/api/x", { method: "POST" }),
    );
    assert.equal(sent.headers.get(VIEWER_HEADER), null);
  } finally {
    leave();
  }
  // On the server there is no page.
  assert.deepEqual(viewerHeaders(), {});
});

test("the refusal, in either shape, asks the page for a reload and stays readable", async () => {
  try {
    const fired = page(A);
    const plain = await exchange(
      () => viewerFetch("/api/moderation", { method: "POST" }),
      Response.json({ error: "account_changed" }, { status: 409 }),
    );
    assert.deepEqual(fired, [ACCOUNT_STALE_EVENT]);
    // The caller reads the answer as it always has.
    assert.equal(plain.response.status, 409);
    assert.deepEqual(await plain.response.json(), {
      error: "account_changed",
    });
    await exchange(
      () => viewerFetch("/api/v1/account/data", { method: "DELETE" }),
      Response.json(
        { error: { code: "conflict", reason: "account_changed" } },
        { status: 409 },
      ),
    );
    assert.equal(fired.length, 2);
    // Any other conflict, or the word under another status, is the
    // caller's own business.
    for (const answer of [
      Response.json(
        { error: "conflict", current: "RESOLVED" },
        { status: 409 },
      ),
      Response.json({ error: "too_many_images" }, { status: 409 }),
      new Response("<html>", { status: 409 }),
      Response.json({ error: "account_changed" }, { status: 403 }),
    ])
      await exchange(() => viewerFetch("/api/x", { method: "POST" }), answer);
    assert.equal(fired.length, 2);
    // The uploads through XMLHttpRequest read their own answer.
    assert.equal(noticeStaleAccount(409, { error: "account_changed" }), true);
    assert.equal(noticeStaleAccount(409, null), false);
    assert.equal(fired.length, 3);
  } finally {
    leave();
  }
});

test("a route refuses a write naming another account, and only that", () => {
  const request = (headers: Record<string, string>) =>
    new Request("http://localhost/api/screenshots", {
      method: "POST",
      headers,
    });
  // The previous build, or a caller that names nobody: no check.
  assert.equal(staleViewer(request({}), A), null);
  assert.equal(staleViewer(request({ [VIEWER_HEADER]: A }), A), null);
  const refused = staleViewer(request({ [VIEWER_HEADER]: B }), A);
  assert.equal(refused?.status, 409);
  return refused!
    .json()
    .then((body) => assert.deepEqual(body, { error: "account_changed" }));
});

async function sources(directory: string): Promise<string[]> {
  const entries = await readdir(directory, { withFileTypes: true });
  return (
    await Promise.all(
      entries.map((entry) => {
        const file = path.join(directory, entry.name);
        return entry.isDirectory()
          ? sources(file)
          : /\.(ts|tsx)$/.test(entry.name)
            ? [file]
            : [];
      }),
    )
  )
    .flat()
    .map((file) => file.split(path.sep).join("/"));
}

/** The text of a call from its opening parenthesis to the closing one. */
function callAt(source: string, open: number) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    if (source[index] === "(") depth += 1;
    else if (source[index] === ")" && --depth === 0)
      return source.slice(open, index + 1);
  }
  return source.slice(open);
}

test("every write the browser sends with fetch names the page's account", async () => {
  // Those that need not, and why: nobody's account is in them (error
  // reports, an anonymous visitor's age), the sign-out of every account
  // (nothing left to be stale about), the API client and the accounts
  // routes (they name it themselves), and the play's end sent as the page
  // goes (a beacon carries no header, and the play it ends is the page's
  // own, which another account's session cannot end).
  const exempt = [
    /^\(\s*"\/api\/telemetry"/,
    /^\(\s*"\/api\/age\/confirm"/,
    /^\(\s*"\/api\/arcade\/end"/,
    /^\(\s*`\/\$\{lang\}\/auth\/signout`/,
    /^\(\s*`\/api\/v1\$\{path\}`/,
  ];
  const unnamed: string[] = [];
  for (const file of await sources("src")) {
    if (/^src\/(app\/api|server|integrations)\//.test(file)) continue;
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(/(?<![\w.$])fetch\(/g)) {
      const call = callAt(source, match.index + "fetch".length);
      const write =
        /\bmethod\b/.test(call) && !/method:\s*"(GET|HEAD)"/.test(call);
      if (write && !exempt.some((pattern) => pattern.test(call)))
        unnamed.push(`${file}: fetch${call.slice(0, 60)}`);
    }
    if (
      /new XMLHttpRequest\(/.test(source) &&
      !/viewerHeaders\(\)/.test(source)
    )
      unnamed.push(`${file}: XMLHttpRequest`);
  }
  assert.deepEqual(unnamed, []);
});

test("every site route outside v1 that writes as the session checks the page's account", async () => {
  const unchecked: string[] = [];
  for (const file of await sources("src/app/api")) {
    if (!file.endsWith("/route.ts") || file.startsWith("src/app/api/v1/"))
      continue;
    const source = await readFile(file, "utf8");
    if (/apiRoute\(/.test(source)) continue;
    const handlers = source.split(/(?=^export async function )/m);
    for (const handler of handlers) {
      const name = /^export async function (POST|PUT|PATCH|DELETE)\b/.exec(
        handler,
      )?.[1];
      if (!name || !/getAuthUser\(|sessionFromHeaders\(/.test(handler))
        continue;
      if (!/staleViewer\(request, (current\.)?user\.id\)/.test(handler))
        unchecked.push(`${file} ${name}`);
    }
  }
  assert.deepEqual(unchecked, []);
});

type Client = typeof AuthClient;

/**
 * Each `authClient` call the site makes, as a call that can run here. A new
 * call in `src` fails the scan below until it is added: to this list when it
 * reaches the server, or to NOT_REQUESTS when it does not.
 */
const AUTH_CALLS: Record<string, (client: Client) => Promise<unknown>> = {
  getSession: (client) => client.getSession(),
  revokeOtherSessions: (client) => client.revokeOtherSessions(),
  changeEmail: (client) => client.changeEmail({ newEmail: "new@example.com" }),
  changePassword: (client) =>
    client.changePassword({ currentPassword: "old-1", newPassword: "new-1" }),
  resetPassword: (client) =>
    client.resetPassword({ newPassword: "new-1", token: "token" }),
  requestPasswordReset: (client) =>
    client.requestPasswordReset({ email: "a@example.com" }),
  sendVerificationEmail: (client) =>
    client.sendVerificationEmail({ email: "a@example.com" }),
  "signIn.email": (client) =>
    client.signIn.email({ email: "a@example.com", password: "secret-1" }),
  "signIn.social": (client) => client.signIn.social({ provider: "google" }),
  "signIn.passkey": (client) => client.signIn.passkey(),
  "signUp.email": (client) =>
    client.signUp.email({
      email: "a@example.com",
      password: "secret-1",
      name: "A",
    }),
  "passkey.addPasskey": (client) => client.passkey.addPasskey({ name: "Key" }),
  "passkey.deletePasskey": (client) =>
    client.passkey.deletePasskey({ id: "key" }),
  "passkey.updatePasskey": (client) =>
    client.passkey.updatePasskey({ id: "key", name: "Key" }),
  "passkey.listUserPasskeys": (client) => client.passkey.listUserPasskeys(),
  "twoFactor.enable": (client) => client.twoFactor.enable({ password: "p-1" }),
  "twoFactor.disable": (client) =>
    client.twoFactor.disable({ password: "p-1" }),
  "twoFactor.generateBackupCodes": (client) =>
    client.twoFactor.generateBackupCodes({ password: "p-1" }),
  "twoFactor.verifyTotp": (client) =>
    client.twoFactor.verifyTotp({ code: "000000" }),
  "twoFactor.verifyBackupCode": (client) =>
    client.twoFactor.verifyBackupCode({ code: "backup" }),
};
const NOT_REQUESTS: Record<string, string> = {
  useSession: "a React hook over the session getSession reads",
  getLastUsedLoginMethod: "reads a cookie in the browser",
};

type AuthRequest = { method: string; path: string; viewer: string | null };

/**
 * The client keeps the fetch it finds when it is created, for the life of
 * the module: this one, which hands each request to the page of the test
 * running now.
 */
const authFetch: { to: typeof fetch } = {
  to: async () => Response.json({}),
};
const forwardAuthFetch: typeof fetch = (input, init) =>
  authFetch.to(input, init);

/**
 * The real auth client in a page rendered for A, with a fetch that records
 * what it is sent and answers with `state.answer`, and a WebAuthn that
 * always says yes, so the passkey ceremonies reach their second request.
 */
async function authPage() {
  const fired = page(A);
  Object.assign(globalThis.window as object, {
    location: new URL("http://localhost:3100/pt-BR/settings"),
  });
  const sent: AuthRequest[] = [];
  const state = {
    answer: (requestPath: string): Response =>
      requestPath.endsWith("/passkey/generate-register-options")
        ? Response.json({
            challenge: "AAAA",
            user: { id: "AAAA", name: "a", displayName: "a" },
            rp: { name: "uloggd", id: "localhost" },
            pubKeyCredParams: [],
          })
        : requestPath.endsWith("/passkey/generate-authenticate-options")
          ? Response.json({ challenge: "AAAA" })
          : Response.json({}),
  };
  authFetch.to = async (input, init) => {
    const url = new URL(
      input instanceof Request ? input.url : String(input),
      "http://localhost:3100",
    );
    sent.push({
      method: (init?.method ?? "GET").toUpperCase(),
      path: url.pathname,
      viewer: new Headers(init?.headers).get(VIEWER_HEADER),
    });
    return state.answer(url.pathname);
  };
  globalThis.fetch = forwardAuthFetch;
  const buffer = new Uint8Array([1, 2, 3]).buffer;
  const credential = {
    id: "AQID",
    rawId: buffer,
    type: "public-key",
    authenticatorAttachment: "platform",
    getClientExtensionResults: () => ({}),
  };
  Object.assign(globalThis, {
    PublicKeyCredential: function PublicKeyCredential() {},
  });
  // How many times the device's dialog to make a passkey was opened.
  const dialogs = { create: 0 };
  Object.defineProperty(globalThis.navigator, "credentials", {
    configurable: true,
    value: {
      create: async () => {
        dialogs.create += 1;
        return {
          ...credential,
          response: { attestationObject: buffer, clientDataJSON: buffer },
        };
      },
      get: async () => ({
        ...credential,
        response: {
          authenticatorData: buffer,
          clientDataJSON: buffer,
          signature: buffer,
          userHandle: null,
        },
      }),
    },
  });
  const { authClient } = await import("@/integrations/better-auth/client");
  return { authClient, sent, fired, state, dialogs };
}

function leaveAuthPage(fetchBefore: typeof fetch) {
  globalThis.fetch = fetchBefore;
  leave();
  delete (globalThis as { PublicKeyCredential?: unknown }).PublicKeyCredential;
  delete (globalThis.navigator as { credentials?: unknown }).credentials;
}

/**
 * The read that starts adding a passkey, which the server checks as a write
 * (`ceremonyStartPaths`): it opens the device's passkey dialog.
 */
const REGISTER_OPTIONS = "/api/auth/passkey/generate-register-options";

/** Every `authClient.<call>(` in the site's code, by its dotted name. */
async function authClientCalls() {
  const found = new Map<string, string>();
  for (const file of await sources("src")) {
    if (file === "src/integrations/better-auth/client.ts") continue;
    const source = await readFile(file, "utf8");
    for (const match of source.matchAll(/\bauthClient((?:\.[\w$]+)+)\(/g))
      found.set(match[1].slice(1), file);
  }
  return found;
}

test("every call the site makes through Better Auth's client names the page's account on its writes", async () => {
  const fetchBefore = globalThis.fetch;
  try {
    // One client: another would send its writes without the header.
    const clients: string[] = [];
    for (const file of await sources("src"))
      if (/\bcreateAuthClient\(/.test(await readFile(file, "utf8")))
        clients.push(file);
    assert.deepEqual(clients, ["src/integrations/better-auth/client.ts"]);

    const calls = await authClientCalls();
    const unknown = [...calls]
      .filter(([name]) => !(name in AUTH_CALLS) && !(name in NOT_REQUESTS))
      .map(([name, file]) => `${file}: authClient.${name}`);
    assert.deepEqual(unknown, []);
    // The writes a stale tab sent as whichever account was active.
    for (const name of [
      "revokeOtherSessions",
      "changeEmail",
      "passkey.addPasskey",
      "passkey.deletePasskey",
      "passkey.updatePasskey",
    ])
      assert.ok(calls.has(name), `the site no longer calls ${name}`);

    const { authClient, sent } = await authPage();
    for (const name of calls.keys()) {
      if (name in NOT_REQUESTS) continue;
      sent.length = 0;
      await AUTH_CALLS[name](authClient);
      assert.ok(sent.length > 0, `${name} sent nothing`);
      for (const request of sent)
        assert.equal(
          request.viewer,
          request.method === "GET" && request.path !== REGISTER_OPTIONS
            ? null
            : A,
          `${name}: ${request.method} ${request.path}`,
        );
    }

    // Those writes, by what reached the server.
    const exchanged = async (call: (client: Client) => Promise<unknown>) => {
      sent.length = 0;
      await call(authClient);
      return sent.map(
        (request) => `${request.method} ${request.path} ${request.viewer}`,
      );
    };
    assert.deepEqual(await exchanged(AUTH_CALLS.revokeOtherSessions), [
      `POST /api/auth/revoke-other-sessions ${A}`,
    ]);
    assert.deepEqual(await exchanged(AUTH_CALLS.changeEmail), [
      `POST /api/auth/change-email ${A}`,
    ]);
    assert.deepEqual(await exchanged(AUTH_CALLS["passkey.addPasskey"]), [
      `GET ${REGISTER_OPTIONS} ${A}`,
      `POST /api/auth/passkey/verify-registration ${A}`,
    ]);
    assert.deepEqual(await exchanged(AUTH_CALLS["passkey.deletePasskey"]), [
      `POST /api/auth/passkey/delete-passkey ${A}`,
    ]);
    assert.deepEqual(await exchanged(AUTH_CALLS["passkey.updatePasskey"]), [
      `POST /api/auth/passkey/update-passkey ${A}`,
    ]);
  } finally {
    leaveAuthPage(fetchBefore);
  }
});

test("a write Better Auth refuses as stale asks the page for a reload, and the caller still reads its error", async () => {
  const fetchBefore = globalThis.fetch;
  try {
    const { authClient, fired, state } = await authPage();
    state.answer = () =>
      Response.json(
        {
          error: "account_changed",
          code: "ACCOUNT_CHANGED",
          message: "This page was opened for another account.",
        },
        { status: 409 },
      );
    const { error } = await authClient.revokeOtherSessions();
    assert.equal(error?.status, 409);
    assert.deepEqual(fired, [ACCOUNT_STALE_EVENT]);
    // Better Auth's other refusals are the caller's own business.
    state.answer = () =>
      Response.json(
        { code: "MFA_REQUIRED", message: "Complete two-factor verification." },
        { status: 403 },
      );
    await authClient.revokeOtherSessions();
    assert.deepEqual(fired, [ACCOUNT_STALE_EVENT]);
  } finally {
    leaveAuthPage(fetchBefore);
  }
});

test("adding a passkey from a stale tab stops at the options, before the device's dialog opens", async () => {
  const fetchBefore = globalThis.fetch;
  try {
    const { authClient, sent, fired, state, dialogs } = await authPage();
    state.answer = () =>
      Response.json(
        {
          error: "account_changed",
          code: "ACCOUNT_CHANGED",
          message: "This page was opened for another account.",
        },
        { status: 409 },
      );
    const { error } = await authClient.passkey.addPasskey({ name: "Key" });
    assert.equal(error?.status, 409);
    // The options named the page's account and were refused: the device
    // never made a key, nothing was sent to store one, and the page offers
    // the reload.
    assert.deepEqual(
      sent.map(
        (request) => `${request.method} ${request.path} ${request.viewer}`,
      ),
      [`GET ${REGISTER_OPTIONS} ${A}`],
    );
    assert.equal(dialogs.create, 0);
    assert.deepEqual(fired, [ACCOUNT_STALE_EVENT]);
  } finally {
    leaveAuthPage(fetchBefore);
  }
});
