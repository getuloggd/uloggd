import assert from "node:assert/strict";
import test from "node:test";
import {
  KlipyUnavailable,
  klipyCategories,
  klipyCategoryLocale,
  klipyLocale,
  klipySearch,
  klipyShare,
  klipyTrending,
} from "@/integrations/klipy/klipy-client";
import { klipyAppKey, klipyEnabled } from "@/integrations/klipy/klipy-key";

/**
 * The browser's KLIPY client (docs/architecture/rich-text.md, "GIFs in
 * comments"): the public key in the path, `content_filter=medium` and the
 * reader's language on every call, no cookies, no referrer, and nothing that
 * names the reader. Without the key the build offers no GIFs at all.
 */

const KEY = "test-klipy-key";

type Seen = { url: URL; init: RequestInit | undefined };

/** Runs `run` with the key set and `fetch` answering `answer`, and what was asked. */
async function withKlipy(
  answer: (url: URL) => Response,
  run: () => Promise<unknown>,
  key: string | null = KEY,
) {
  const seen: Seen[] = [];
  const realFetch = globalThis.fetch;
  const realKey = process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  if (key === null) delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  else process.env.NEXT_PUBLIC_KLIPY_APP_KEY = key;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    seen.push({ url, init });
    return answer(url);
  }) as typeof fetch;
  try {
    await run();
  } finally {
    globalThis.fetch = realFetch;
    if (realKey === undefined) delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
    else process.env.NEXT_PUBLIC_KLIPY_APP_KEY = realKey;
  }
  return seen;
}

const page = () =>
  Response.json({
    result: true,
    data: { data: [], current_page: 1, per_page: 24, has_next: true },
  });

test("the key decides whether GIFs are offered at all", () => {
  const real = process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
  try {
    delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
    assert.equal(klipyEnabled(), false);
    process.env.NEXT_PUBLIC_KLIPY_APP_KEY = "  ";
    assert.equal(klipyEnabled(), false);
    process.env.NEXT_PUBLIC_KLIPY_APP_KEY = KEY;
    assert.equal(klipyEnabled(), true);
    assert.equal(klipyAppKey(), KEY);
  } finally {
    if (real === undefined) delete process.env.NEXT_PUBLIC_KLIPY_APP_KEY;
    else process.env.NEXT_PUBLIC_KLIPY_APP_KEY = real;
  }
});

test("each language asks KLIPY in its own place and words", () => {
  assert.deepEqual(
    (["pt-BR", "en", "es"] as const).map((lang) => [
      klipyLocale(lang),
      klipyCategoryLocale(lang),
    ]),
    [
      ["br", "pt_BR"],
      ["us", "en_US"],
      ["es", "es_ES"],
    ],
  );
});

test("trending and search go to KLIPY from the browser with the filter and the place, naming nobody", async () => {
  const seen = await withKlipy(page, async () => {
    const trending = await klipyTrending({ lang: "pt-BR" });
    assert.equal(trending.has_next, true);
    await klipySearch({ q: "chefe final", lang: "es", page: 2 });
  });
  assert.equal(seen.length, 2);
  const [trending, search] = seen;
  assert.equal(trending.url.origin, "https://api.klipy.com");
  assert.equal(trending.url.pathname, `/api/v1/${KEY}/gifs/trending`);
  assert.equal(search.url.pathname, `/api/v1/${KEY}/gifs/search`);
  assert.deepEqual(Object.fromEntries(trending.url.searchParams), {
    page: "1",
    per_page: "24",
    locale: "br",
    format_filter: "webp,mp4,jpg",
    content_filter: "medium",
  });
  assert.deepEqual(Object.fromEntries(search.url.searchParams), {
    q: "chefe final",
    page: "2",
    per_page: "24",
    locale: "es",
    format_filter: "webp,mp4,jpg",
    content_filter: "medium",
  });
  // No cookies, and not the page's address: the site's own policy would
  // send its origin.
  for (const { init } of seen) {
    assert.equal(init?.credentials, "omit");
    assert.equal(init?.referrerPolicy, "no-referrer");
  }
});

test("the categories come in the reader's language, with the filter", async () => {
  let list: unknown;
  const seen = await withKlipy(
    () =>
      Response.json({
        result: true,
        data: {
          locale: "pt_BR",
          categories: [
            { category: "Vitória", query: "vitória", preview_url: null },
            { category: "", query: "" },
          ],
        },
      }),
    async () => {
      list = await klipyCategories({ lang: "pt-BR" });
    },
  );
  assert.equal(seen[0].url.pathname, `/api/v1/${KEY}/gifs/categories`);
  assert.equal(seen[0].url.searchParams.get("locale"), "pt_BR");
  assert.equal(seen[0].url.searchParams.get("content_filter"), "medium");
  assert.equal(seen[0].init?.referrerPolicy, "no-referrer");
  assert.deepEqual(list, [
    { category: "Vitória", query: "vitória", preview_url: null },
  ]);
});

test("a refusal, the test key's limit included, is KLIPY being unavailable", async () => {
  await withKlipy(
    () => new Response("{}", { status: 429 }),
    () =>
      assert.rejects(
        klipySearch({ q: "a", lang: "en" }),
        (error) => error instanceof KlipyUnavailable && error.status === 429,
      ),
  );
  await withKlipy(
    () => Response.json({ result: false }),
    () => assert.rejects(klipyTrending({ lang: "en" }), KlipyUnavailable),
  );
  // No key in this build: nothing is asked of KLIPY.
  const seen = await withKlipy(
    page,
    () =>
      assert.rejects(
        klipyTrending({ lang: "en" }),
        (error) => error instanceof KlipyUnavailable && error.status === 0,
      ),
    null,
  );
  assert.equal(seen.length, 0);
  // A category failure is not kept: the next opening asks again.
  await withKlipy(
    () => new Response("{}", { status: 503 }),
    () => assert.rejects(klipyCategories({ lang: "en" }), KlipyUnavailable),
  );
  const again = await withKlipy(
    () => Response.json({ result: true, data: { categories: [] } }),
    () => klipyCategories({ lang: "en" }),
  );
  assert.equal(again.length, 1);
});

test("the share event posts the search that led to the GIF, and never fails the comment", async () => {
  const seen = await withKlipy(
    () => Response.json({ result: true }),
    () => klipyShare("e2e-boss-down", { q: "chefe", lang: "pt-BR" }),
  );
  assert.equal(seen.length, 1);
  const [{ url, init }] = seen;
  assert.equal(url.pathname, `/api/v1/${KEY}/gifs/share/e2e-boss-down`);
  assert.equal(url.searchParams.get("content_filter"), "medium");
  assert.equal(url.searchParams.get("locale"), "br");
  assert.equal(init?.method, "POST");
  assert.equal(init?.credentials, "omit");
  assert.equal(init?.referrerPolicy, "no-referrer");
  assert.equal(init?.keepalive, true);
  // The search alone: no `customer_id`.
  assert.deepEqual(JSON.parse(String(init?.body)), { q: "chefe" });
  // From trending the search is empty; a failure is swallowed.
  const failed = await withKlipy(
    () => {
      throw new TypeError("network down");
    },
    () => klipyShare("e2e-victory-dance", { q: "", lang: "en" }),
  );
  assert.deepEqual(JSON.parse(String(failed[0].init?.body)), { q: "" });
});
