import { expect, test } from "@playwright/test";

/**
 * The pictures that appear when somebody pastes a link.
 *
 * Never tested, and it showed. Two of these routes were unreachable in ways no
 * unit test could see: the card for the locale root was answered by the proxy
 * with a 404, and once that was fixed, with a redirect to the login page,
 * because a link previewer arrives without cookies and anything outside the
 * public list is bounced. Both were found by requesting the URL, which is
 * exactly the kind of check worth automating.
 *
 * Requested the way a previewer requests them: no session, no referrer, just
 * the address out of the page's own markup.
 */

/**
 * The first three bytes of every JPEG. The cards are drawn as PNG and sent
 * as JPEG since 2026-10-25 (src/server/seo/og-render.ts): four to seven
 * times smaller, and under the size some previewers are reported to skip.
 */
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

const PAGES = [
  ["home", "/pt-BR"],
  ["a profile", "/pt-BR/u/UesleiDev"],
  ["a game", "/pt-BR/game/e2e-game-1"],
  // No card of their own: socialMetadata names the locale's for them.
  ["the developers page", "/pt-BR/developers"],
  ["the Arcade directory", "/pt-BR/arcade"],
] as const;

for (const [label, path] of PAGES) {
  test(`${label} advertises a card that actually renders`, async ({
    page,
    request,
  }) => {
    await page.goto(path);
    const declared = await page
      .locator('meta[property="og:image"]')
      .first()
      .getAttribute("content");
    expect(declared, `${label} declares no og:image`).toBeTruthy();

    // The tag carries an absolute production URL; only the path is ours to
    // request against the server under test.
    const target = new URL(declared!).pathname + new URL(declared!).search;
    const response = await request.get(target);

    expect(
      response.status(),
      `${label} advertises ${target}, which answered ${response.status()}`,
    ).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/jpeg");

    const body = await response.body();
    expect(
      body.subarray(0, 3).equals(JPEG_SIGNATURE),
      `${target} answered 200 but the bytes are not a JPEG`,
    ).toBe(true);
    // A card that renders to almost nothing is a card that failed quietly;
    // one past 300 KB is one some previewers are reported to skip.
    expect(body.byteLength).toBeGreaterThan(5_000);
    expect(body.byteLength).toBeLessThan(300_000);
    expect(Number(response.headers()["content-length"])).toBe(body.byteLength);
  });
}

test("a card is cached by whatever sits in front of it", async ({
  request,
}) => {
  // The reason unfurls were slow: every card answered `max-age=0,
  // must-revalidate`, so each paste of a link paid a full render again. The
  // shared cache directive is the fix, and it is invisible to every other test.
  const response = await request.get("/pt-BR/opengraph-image");
  expect(response.status()).toBe(200);
  const cacheControl = response.headers()["cache-control"] ?? "";
  expect(cacheControl, "the card tells caches to keep nothing").toMatch(
    /s-maxage=\d+/,
  );
  expect(cacheControl).toMatch(/stale-while-revalidate=\d+/);

  // A previewer that already has it is told so, and sent no bytes.
  const etag = response.headers()["etag"];
  expect(etag, "the card carries no ETag").toBeTruthy();
  const again = await request.get("/pt-BR/opengraph-image", {
    headers: { "If-None-Match": etag },
  });
  expect(again.status()).toBe(304);
  expect((await again.body()).byteLength).toBe(0);
});

test("cards are reachable without an account", async ({ request }) => {
  // A previewer has no cookies. The proxy answers anything outside its public
  // list with a redirect to the login page, and a card that redirects is a
  // link that unfurls as nothing.
  for (const path of ["/pt-BR/opengraph-image", "/pt-BR/twitter-image"]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} did not answer directly`).toBe(200);
  }
});
