import assert from "node:assert/strict";
import test from "node:test";
import type { ReactElement } from "react";
import { createShareImageCache } from "@/server/cache/share-image-cache.ts";
import { ogImage, plainOgImage } from "@/server/seo/og-card.tsx";
import { markCardDegraded } from "@/server/seo/og-scope.ts";
import {
  BRIEF_CACHE_CONTROL,
  createShareImages,
  OG_CACHE_CONTROL,
  SHARE_IMAGE_HOURS,
  shareImageMember,
  shareImageResponse,
} from "@/server/seo/share-image-core.ts";

/**
 * The one way a share image route answers: the stored JPEG, or one render
 * within a deadline; a plain card instead of an error; and the headers a
 * previewer and an edge cache read.
 */

const FALLBACK = { eyebrow: "uloggd", title: "uloggd" };

/** A JPEG signature and something that differs between cards. */
async function fakeRender(element: ReactElement) {
  return Buffer.from(
    `\xff\xd8\xff${JSON.stringify(element.props ?? {}).length}`,
    "latin1",
  );
}

function serveWith({
  render = fakeRender,
  ifNoneMatch = null as string | null,
  deadlineMs = 3000,
  cache = createShareImageCache({ store: null }),
} = {}) {
  const warnings: string[] = [];
  const serve = createShareImages({
    cache,
    render,
    ifNoneMatch: async () => ifNoneMatch,
    deadlineMs,
    warn: (line) => warnings.push(line),
  });
  return { serve, warnings };
}

test("a card of anything a person owns is kept an hour; only the site and the catalogue longer", () => {
  // Nothing deletes a card when a review turns private, a shot is deleted or
  // a profile is taken down, so the hour is how long such a card can linger.
  // Only what nobody owns is kept longer: the site's own card and its pages'
  // (their words are in the build), and the catalogue's games and companies.
  const longer = { site: 24, page: 24, game: 12, company: 12 };
  for (const [kind, hours] of Object.entries(SHARE_IMAGE_HOURS))
    assert.equal(hours, longer[kind as keyof typeof longer] ?? 1, kind);
  // An Arcade game belongs to its developer and can be withdrawn.
  assert.equal(SHARE_IMAGE_HOURS.arcade, 1);
});

test("a card is named by kind, locale and subject; anything odd by its hash", () => {
  assert.equal(
    shareImageMember({ kind: "game", lang: "pt-BR", subject: "celeste" }),
    "game:pt-BR:celeste",
  );
  assert.equal(
    shareImageMember({ kind: "year", lang: "en", subject: "ana:2026" }),
    "year:en:ana:2026",
  );
  const odd = shareImageMember({
    kind: "profile",
    lang: "es",
    subject: "名前 with spaces/and slashes",
  });
  assert.match(odd, /^profile:es:[0-9a-f]{32}$/);
  const long = shareImageMember({
    kind: "game",
    lang: "en",
    subject: "a".repeat(400),
  });
  assert.ok(long.length < 64);
});

test("a card is sent as a JPEG with its length, an ETag and the edge's directive", async () => {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);
  const response = shareImageResponse({ bytes, brief: false }, null);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.equal(response.headers.get("content-length"), "6");
  assert.equal(response.headers.get("cache-control"), OG_CACHE_CONTROL);
  assert.match(OG_CACHE_CONTROL, /s-maxage=\d+/);
  assert.match(OG_CACHE_CONTROL, /stale-while-revalidate=\d+/);
  assert.match(response.headers.get("etag")!, /^"[A-Za-z0-9_-]{32}"$/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  // A fallback tells the edge to keep it a minute only.
  const brief = shareImageResponse({ bytes, brief: true }, null);
  assert.equal(brief.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
  assert.match(BRIEF_CACHE_CONTROL, /s-maxage=60\b/);
});

test("a previewer that has the card is answered 304 with no body", async () => {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 9]);
  const etag = shareImageResponse({ bytes, brief: false }, null).headers.get(
    "etag",
  )!;
  for (const header of [etag, `W/${etag}`, `"other", ${etag}`, "*"]) {
    const response = shareImageResponse({ bytes, brief: false }, header);
    assert.equal(response.status, 304, header);
    assert.equal(response.headers.get("etag"), etag);
    assert.equal(response.headers.get("cache-control"), OG_CACHE_CONTROL);
    assert.equal((await response.arrayBuffer()).byteLength, 0);
  }
  const changed = shareImageResponse({ bytes, brief: false }, '"stale"');
  assert.equal(changed.status, 200);
});

test("the If-None-Match of the request decides the 304 through the whole path", async () => {
  const first = await serveWith().serve(
    { kind: "site", lang: "en", subject: "home" },
    async () => ogImage({ eyebrow: "x", title: "uloggd" }),
    FALLBACK,
  );
  const etag = first.headers.get("etag");
  const { serve } = serveWith({ ifNoneMatch: etag });
  const again = await serve(
    { kind: "site", lang: "en", subject: "home" },
    async () => ogImage({ eyebrow: "x", title: "uloggd" }),
    FALLBACK,
  );
  assert.equal(again.status, 304);
});

test("a subject that could not be read is a plain card, kept a minute", async () => {
  const { serve } = serveWith();
  const response = await serve(
    { kind: "profile", lang: "en", subject: "nobody" },
    async () => plainOgImage({ eyebrow: "PROFILE", title: "uloggd" }),
    FALLBACK,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
});

test("a card that lost a picture to a passing failure is kept a minute", async () => {
  const { serve } = serveWith();
  const response = await serve(
    { kind: "game", lang: "en", subject: "celeste" },
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 1));
      markCardDegraded();
      return ogImage({ eyebrow: "GAME", title: "Celeste" });
    },
    FALLBACK,
  );
  assert.equal(response.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
  // A render in another card's scope is not marked by this one.
  const clean = await serve(
    { kind: "game", lang: "en", subject: "hades" },
    async () => ogImage({ eyebrow: "GAME", title: "Hades" }),
    FALLBACK,
  );
  assert.equal(clean.headers.get("cache-control"), OG_CACHE_CONTROL);
});

test("a card that throws is the plain card, never an error", async () => {
  const { serve, warnings } = serveWith();
  const response = await serve(
    { kind: "review", lang: "pt-BR", subject: "Ab23456789" },
    async () => {
      throw new Error("IGDB request failed (429)");
    },
    FALLBACK,
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/jpeg");
  assert.equal(response.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /^\[og\] review fell back to the plain card: IGDB/);
});

test("a card past its deadline answers plain, and the real one replaces it when drawn", async () => {
  const written: { member: string; brief: boolean }[] = [];
  const cache = createShareImageCache({
    store: {
      read: async () => null,
      write: async (member, value) => {
        written.push({ member, brief: value[0] === 1 });
        return true;
      },
      claim: async () => true,
      release: async () => undefined,
    },
  });
  const { serve, warnings } = serveWith({ deadlineMs: 20, cache });
  const started = Date.now();
  const response = await serve(
    { kind: "list", lang: "en", subject: "Tt23456789" },
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 80));
      return ogImage({ eyebrow: "LIST", title: "Slow" });
    },
    FALLBACK,
  );
  assert.ok(Date.now() - started < 70, "the previewer did not wait for it");
  assert.equal(response.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
  assert.match(warnings[0], /took longer than 20 ms/);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(written, [
    { member: "list:en:Tt23456789", brief: true },
    { member: "list:en:Tt23456789", brief: false },
  ]);
});

test("when even the plain card cannot be drawn, the logo answers instead of a 500", async () => {
  const { serve } = serveWith({
    render: async () => {
      throw new Error("renderer unavailable");
    },
  });
  const response = await serve(
    { kind: "site", lang: "en", subject: "home" },
    async () => ogImage({ eyebrow: "x", title: "uloggd" }),
    FALLBACK,
  );
  assert.equal(response.status, 307);
  assert.equal(response.headers.get("location"), "/logo.jpg");
  assert.equal(response.headers.get("cache-control"), BRIEF_CACHE_CONTROL);
});
