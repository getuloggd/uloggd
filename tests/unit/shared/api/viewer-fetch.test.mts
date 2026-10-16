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

/**
 * The stale-tab guard beyond v1. `apiRoute` refuses a session write that
 * names another account than the session's (account-scope.test.mts), but
 * the browser also writes to the site's own routes with `fetch` and
 * `XMLHttpRequest` (the uploads, the moderation console, the account's own
 * routes), and those sent no header and checked none: a tab left on one
 * account decided reports, deleted captures or changed a picture as
 * whichever account was active. `viewerFetch` and `viewerHeaders` name the
 * page's account there; `staleViewer` refuses it on the routes.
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
