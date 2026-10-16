import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { ApiError, api, isAccountChanged } from "@/shared/api/api-client";
import {
  VIEWER_HEADER,
  VIEWER_META,
  pageViewer,
} from "@/shared/api/viewer-header";

/**
 * The site's API client names, on every write, the account its page was
 * rendered for, read from the locale layout's `<meta>` at the moment of the
 * write. `apiRoute` refuses a session write naming another account (a tab
 * left open after "Mudar de conta" in another one); see
 * `tests/unit/server/api/account-scope.test.mts`.
 */

const A = "00000000-0000-4000-8000-00000000000a";

/** A document whose viewer meta says `content`, or has none. */
function page(content: string | null) {
  (globalThis as { document?: unknown }).document = {
    querySelector: (selector: string) =>
      content !== null && selector === `meta[name="${VIEWER_META}"]`
        ? { content }
        : null,
  };
}

async function sent(run: () => Promise<unknown>) {
  const original = globalThis.fetch;
  let headers: Headers | null = null;
  globalThis.fetch = async (_input, init) => {
    headers = new Headers(init?.headers);
    return Response.json({ data: null });
  };
  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
  return headers! as Headers;
}

test("writes name the page's account, reads do not", async () => {
  try {
    page(A);
    assert.equal(pageViewer(), A);
    for (const write of [
      () => api.post("/x", { a: 1 }),
      () => api.patch("/x", { a: 1 }),
      () => api.put("/x", { a: 1 }),
      () => api.delete("/x"),
      () => api.post("/x", new FormData()),
    ])
      assert.equal((await sent(write)).get(VIEWER_HEADER), A);
    const read = await sent(() => api.get("/x"));
    assert.equal(read.get(VIEWER_HEADER), null);
    // The JSON body still says what it is.
    assert.equal(
      (await sent(() => api.post("/x", { a: 1 }))).get("content-type"),
      "application/json",
    );
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
});

test("a signed-out page, or none at all, names nobody", async () => {
  try {
    page("");
    assert.equal(pageViewer(), null);
    assert.equal(
      (await sent(() => api.post("/x", { a: 1 }))).get(VIEWER_HEADER),
      null,
    );
    page(null);
    assert.equal(pageViewer(), null);
  } finally {
    delete (globalThis as { document?: unknown }).document;
  }
  // On the server there is no document.
  assert.equal(pageViewer(), null);
  assert.equal(
    (await sent(() => api.post("/x", { a: 1 }))).get(VIEWER_HEADER),
    null,
  );
});

test("the refusal reads as a changed account and nothing else does", () => {
  assert.equal(
    isAccountChanged(
      new ApiError("conflict", "x", 409, { reason: "account_changed" }),
    ),
    true,
  );
  assert.equal(isAccountChanged(new ApiError("conflict", "x", 409)), false);
  assert.equal(
    isAccountChanged(
      new ApiError("forbidden", "x", 403, { reason: "account_changed" }),
    ),
    false,
  );
  assert.equal(isAccountChanged(new Error("account_changed")), false);
});

test("the locale layout writes the viewer meta from the browser's active account", async () => {
  // The session's account, also while it owes its second factor and the
  // page acts as nobody (`getAuthUser` is null): the code step is that
  // account's page, and the other tabs follow the browser to it once.
  const layout = await readFile("src/app/[lang]/layout.tsx", "utf8");
  assert.match(
    layout,
    /const active = \(await getAuthSession\(\)\)\?\.user\.id \?\? "";/,
  );
  assert.match(layout, /<meta name=\{VIEWER_META\} content=\{active\} \/>/);
});
