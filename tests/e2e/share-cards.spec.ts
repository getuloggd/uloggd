import { expect, test } from "@playwright/test";
import { CARD_IMAGE_ID } from "@/server/seo/card-design";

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
  // The site's card, named by socialMetadata (siteCardPath).
  ["home", "/pt-BR"],
  ["a profile", "/pt-BR/u/UesleiDev"],
  ["a game", "/pt-BR/game/e2e-game-1"],
  // Cards of their own since 2026-10-25, beside each page.
  ["the developers page", "/pt-BR/developers"],
  ["the Arcade directory", "/pt-BR/arcade"],
  ["a company", "/pt-BR/company/uloggd-e2e"],
  ["the about page", "/pt-BR/about"],
  ["the search page", "/pt-BR/search"],
  // The documentation's card is not beside its page (a catch-all route
  // takes no metadata image); each page names it by address.
  ["a documentation page", "/pt-BR/developers/docs/authentication"],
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
    // One address per card: there are no twitter-image routes, and Next
    // fills twitter:image from og:image.
    expect(
      await page
        .locator('meta[name="twitter:image"]')
        .first()
        .getAttribute("content"),
      `${label} names another picture for Twitter`,
    ).toBe(declared);

    // The tag carries an absolute production URL; only the path is ours to
    // request against the server under test.
    const target = new URL(declared!).pathname + new URL(declared!).search;
    // Every card is named by the design it is drawn in (card-design.ts): a
    // chat app keeps a preview by its address, and the home's had stayed
    // `/pt-BR/opengraph-image` through a redesign, so it kept the old card.
    expect(
      new URL(declared!).pathname.split("/").at(-1),
      `${label} names ${target}, not a card of this design`,
    ).toBe(CARD_IMAGE_ID);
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
  page,
  request,
}) => {
  // The reason unfurls were slow: every card answered `max-age=0,
  // must-revalidate`, so each paste of a link paid a full render again. The
  // shared cache directive is the fix, and it is invisible to every other test.
  // The about card, not the site's: the site's card draws the catalogue's
  // most logged covers, the test catalogue has none, and a card without its
  // art is kept a minute (`s-maxage=60`, no stale-while-revalidate) by
  // design. The about card reads nothing, so it is always the full card.
  await page.goto("/pt-BR/about");
  const declared = await page
    .locator('meta[property="og:image"]')
    .first()
    .getAttribute("content");
  expect(declared, "the about page declares no og:image").toBeTruthy();
  const target = new URL(declared!).pathname + new URL(declared!).search;
  const response = await request.get(target);
  expect(response.status()).toBe(200);
  expect(
    response.headers()["cache-control"] ?? "",
    "the card tells caches to keep nothing",
  ).toMatch(/s-maxage=\d+/);

  // A draw past its 3 s deadline answers the plain card for a minute (on a
  // busy test machine too); the full card follows, and it is that one that
  // carries stale-while-revalidate.
  let etag: string | undefined;
  await expect
    .poll(
      async () => {
        const answer = await request.get(target);
        etag = answer.headers()["etag"];
        return answer.headers()["cache-control"];
      },
      { message: `${target} stayed the plain card`, timeout: 15_000 },
    )
    .toMatch(/s-maxage=\d+.*stale-while-revalidate=\d+/);

  // A previewer that already has it is told so, and sent no bytes.
  expect(etag, "the card carries no ETag").toBeTruthy();
  const again = await request.get(target, {
    headers: { "If-None-Match": etag! },
  });
  expect(again.status()).toBe(304);
  expect((await again.body()).byteLength).toBe(0);
});

test("a card with metadata of its own is drawn on request, not kept by Next", async ({
  page,
  request,
}) => {
  // `generateImageMetadata` once made Next prerender each card on its first
  // request and keep the answer (share-images.md, "Never prerendered"), and
  // every card has it now, the site's included (for the design's id in its
  // address). The checks per page cannot tell a card Next kept from one it
  // drew, so this one asks for one directly. Two signs show it from outside:
  // Next marks with `x-nextjs-cache` whatever it answers from its own cache,
  // and a kept card never answers 304, since the static render could not
  // read `If-None-Match`. The about card reads nothing, so it never falls
  // back for want of data.
  await page.goto("/pt-BR/about");
  const declared = await page
    .locator('meta[property="og:image"]')
    .first()
    .getAttribute("content");
  expect(declared, "the about page declares no og:image").toBeTruthy();
  const target = new URL(declared!).pathname + new URL(declared!).search;

  const first = await request.get(target);
  expect(first.status()).toBe(200);
  expect(
    first.headers()["x-nextjs-cache"],
    `${target} was answered from Next's cache: the route was prerendered`,
  ).toBeUndefined();

  // A draw past its deadline answers the plain card for a minute, and the
  // real card then replaces it in Redis, ETag and all. Wait for the real one
  // so the 304 below compares the same bytes.
  let etag: string | undefined;
  await expect
    .poll(
      async () => {
        const response = await request.get(target);
        etag = response.headers()["etag"];
        return response.headers()["cache-control"];
      },
      { message: `${target} stayed the plain card`, timeout: 15_000 },
    )
    .toMatch(/stale-while-revalidate=\d+/);
  expect(etag, "the card carries no ETag").toBeTruthy();

  const again = await request.get(target, {
    headers: { "If-None-Match": etag! },
  });
  expect(
    again.status(),
    `${target} ignored If-None-Match: the route was prerendered`,
  ).toBe(304);
  expect(again.headers()["x-nextjs-cache"]).toBeUndefined();
});

test("cards are reachable without an account", async ({ request }) => {
  // A previewer has no cookies. The proxy answers anything outside its public
  // list with a redirect to the login page, and a card that redirects is a
  // link that unfurls as nothing. (The pages' own cards are asked for without
  // an account above, at the address each page names.)
  const response = await request.get(
    `/pt-BR/opengraph-image/${CARD_IMAGE_ID}`,
    {
      maxRedirects: 0,
    },
  );
  expect(response.status(), "the site's card did not answer directly").toBe(
    200,
  );
});

test("a card's old address answers 404", async ({ request }) => {
  // The site's and the documentation's cards had no id until the design's
  // (card-design.ts). Their bare addresses are still in chats that unfurled
  // them, and in the previous build's pages while a deploy rolls: they must
  // answer a real 404, not an HTML page with a 200 where a picture was asked
  // for. The documentation's is answered by the proxy: past it, the docs
  // catch-all's notFound() comes after the layout has streamed a 200.
  for (const path of [
    "/pt-BR/opengraph-image",
    "/pt-BR/developers/docs/card/index/opengraph-image",
  ]) {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status(), `${path} still answers`).toBe(404);
  }
});
