import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveJourney,
  giveLibrary,
  giveScreenshot,
  issueApiKey,
  signIn,
  type TestAccount,
} from "./fixtures/account";

/**
 * A clip row as the upload pipeline writes it: a WebM video, its AVIF poster
 * and WebP thumbnail under the owner's clips/ prefix. Inserted directly,
 * because a real upload needs the media host, which tests do not reach.
 */
async function giveClip(owner: TestAccount, description: string) {
  const key = (extension: string) =>
    `clips/${owner.id}/${randomUUID()}.${extension}`;
  const [clip] = await fixtureQuery<{
    id: string;
    public_id: string;
    video_url: string;
  }>(
    owner,
    `insert into public.screenshots
       (profile_id, igdb_id, game_slug, width, height, visibility, media_kind,
        image_url, thumbnail_url, thumbnail_width, thumbnail_height,
        video_url, video_container, video_codec, audio_codec, duration_ms,
        video_bytes, frame_rate, description)
     values ($1, 900001, 'e2e-game-1', 1920, 1080, 'PUBLIC', 'video',
             $2, $3, 640, 360, $4, 'webm', 'vp9', 'opus', 12480, 4000000,
             29.97, $5)
     returning id, public_id, video_url`,
    [owner.id, key("avif"), key("webp"), key("webm"), description],
  );
  return clip;
}

/**
 * The clip's row and the deletes its removal queues. No file stands behind
 * its keys, so a queued delete would wait at the head of the test
 * database's queue for ever. A session's SHOT event claims the clip, and
 * the delete takes that event with it (0138), so this is also the delete of
 * a claimed clip the API and the data clear make.
 */
async function removeClips(owner: TestAccount) {
  await fixtureQuery(
    owner,
    "delete from public.screenshots where profile_id = $1 and media_kind = 'video'",
    [owner.id],
  );
  await fixtureQuery(
    owner,
    "delete from public.media_delete_queue where profile_id = $1",
    [owner.id],
  );
}

test.describe("public content API", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("a clip reads as a clip wherever a screenshot is read, and a shot as before", async ({
    request,
  }) => {
    const owner = await createAccount("contentclip");
    const liker = await createAccount("contentclipfan");
    accounts.push(owner, liker);
    const shot = await giveScreenshot(owner, {
      game: 1,
      description: "A shot beside the clip",
    });
    const clip = await giveClip(owner, "A clip of the first boss");
    try {
      async function read(path: string, headers?: Record<string, string>) {
        const response = await request.get(path, { headers });
        expect(response.status(), path + " " + (await response.text())).toBe(
          200,
        );
        return response.json();
      }
      const media = new RegExp(`^https?://[^/]+/${clip.video_url}$`);
      const isClip = (item: Record<string, unknown>) => {
        expect(item.kind).toBe("clip");
        expect(item).not.toHaveProperty("media_kind");
        expect(String(item.video_url)).toMatch(media);
        expect(String(item.image_url)).toMatch(
          new RegExp(`^https?://[^/]+/clips/${owner.id}/[0-9a-f-]{36}\\.avif$`),
        );
        expect(item).toMatchObject({
          video_container: "webm",
          video_codec: "vp9",
          audio_codec: "opus",
          duration_ms: 12480,
          frame_rate: 29.97,
          video_bytes: 4000000,
        });
      };
      const isShot = (item: Record<string, unknown>) => {
        expect(item.kind).toBe("shot");
        for (const field of ["media_kind", "video_url", "frame_rate"])
          expect(item).not.toHaveProperty(field);
      };
      const byId = (items: Record<string, unknown>[], publicId: string) =>
        items.find((item) => item.public_id === publicId)!;
      // The feed's entries are the cards' own shape, in camelCase.
      const entryOf = (items: Record<string, unknown>[], publicId: string) =>
        items.find((item) => item.publicId === publicId)!;

      // The gallery: both kinds, counted apart for the tabs.
      const base = `/api/v1/profiles/${owner.username}/screenshots`;
      const both = await read(base);
      expect(both).toMatchObject({ total: 2, shot_count: 1, clip_count: 1 });
      isClip(byId(both.data, clip.public_id));
      isShot(byId(both.data, shot.public_id));
      // A tab narrows the page, its totals and its games, never the tab counts.
      const clips = await read(`${base}?kind=clips`);
      expect(clips.data).toHaveLength(1);
      isClip(clips.data[0]);
      expect(clips).toMatchObject({
        total: 1,
        matching: 1,
        shot_count: 1,
        clip_count: 1,
      });
      expect(clips.games).toEqual([
        expect.objectContaining({ game_slug: "e2e-game-1", count: 1 }),
      ]);
      const shots = await read(`${base}?kind=shots&spoilers=safe`);
      expect(shots.data).toHaveLength(1);
      isShot(shots.data[0]);
      expect((await request.get(`${base}?kind=videos`)).status()).toBe(400);

      // The detail, the feed and the index.
      isClip((await read(`/api/v1/screenshots/${clip.public_id}`)).data);
      isShot((await read(`/api/v1/screenshots/${shot.public_id}`)).data);
      const feed = await read(
        `/api/v1/activity?kinds=screenshot&profile=${owner.id}`,
      );
      const clipEntry = entryOf(feed.data, clip.public_id);
      expect(clipEntry).toMatchObject({
        kind: "screenshot",
        mediaKind: "clip",
        durationMs: 12480,
      });
      expect(String(clipEntry.videoUrl)).toMatch(media);
      const shotEntry = entryOf(feed.data, shot.public_id);
      expect(shotEntry).toMatchObject({ mediaKind: "shot" });
      expect(shotEntry).not.toHaveProperty("videoUrl");
      const index = await read("/api/v1/index");
      expect(byId(index.data.screenshots, clip.public_id)).toMatchObject({
        kind: "clip",
      });

      // A session that claims both, as the play bar's "Shot" does: among its
      // moments the clip carries its video, absolute like its poster, for
      // the card's preview, and the shot has none.
      await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
      const run = await giveJourney(owner, {
        game: 1,
        title: "A run with a clip",
        sessions: [{ daysAgo: 1, minutes: 20 }],
      });
      await fixtureQuery(
        owner,
        `insert into public.diary_entry_events (entry_id, profile_id, kind, screenshot_id)
         select entry.id, $1, 'SHOT', shot.id
           from public.diary_entries entry
           join public.screenshots shot on shot.id = any($3::uuid[])
          where entry.profile_id = $1 and entry.journey_id = $2::uuid`,
        [owner.id, run.id, [shot.id, clip.id]],
      );
      const sessions = await read(
        `/api/v1/journal/journeys/${run.public_id}/entries`,
      );
      const moments = sessions.moments[sessions.data[0].id];
      expect(moments).toHaveLength(2);
      const clipMoment = byId(moments, clip.public_id);
      expect(clipMoment).toMatchObject({ kind: "clip", duration_ms: 12480 });
      expect(String(clipMoment.video_url)).toMatch(media);
      const shotMoment = byId(moments, shot.public_id);
      expect(shotMoment.kind).toBe("shot");
      expect(shotMoment).not.toHaveProperty("video_url");

      // The owner's own list, through a key.
      const ownKey = await issueApiKey(owner, [
        "screenshots.read",
        "profile.read",
      ]);
      const owned = await read("/api/v1/screenshots", {
        Authorization: `Bearer ${ownKey.token}`,
      });
      isClip(byId(owned.data, clip.public_id));
      isShot(byId(owned.data, shot.public_id));

      // A like on the clip tells its owner, and the notice opens the clip.
      const fanKey = await issueApiKey(liker, ["likes.write"]);
      const liked = await request.post("/api/v1/likes", {
        headers: { Authorization: `Bearer ${fanKey.token}` },
        data: { on: "screenshot", id: clip.id },
      });
      expect(liked.status(), await liked.text()).toBe(200);
      const inbox = await read("/api/v1/notifications", {
        Authorization: `Bearer ${ownKey.token}`,
      });
      expect(
        (inbox.data as { kind: string; path: string | null }[]).find(
          (row) => row.kind === "screenshot_like",
        )?.path,
      ).toBe(`clip/${clip.public_id}`);

      // The session's own page reads its events, and each moment carries its
      // own marks apart from the session's: a clip marked sensitive inside a
      // session marked neither way is still known to be one, so the page can
      // hold back its preview.
      await fixtureQuery(
        owner,
        "update public.screenshots set sensitive = true where profile_id = $1 and id = $2",
        [owner.id, clip.id],
      );
      const entry = await read(
        `/api/v1/journal/entries/${sessions.data[0].public_id}`,
      );
      expect(entry.data).toMatchObject({
        contains_spoilers: false,
        sensitive: false,
      });
      const eventOf = (publicId: string) =>
        (entry.events as Record<string, unknown>[]).find(
          (event) => event.screenshot_public_id === publicId,
        );
      expect(eventOf(clip.public_id)).toMatchObject({
        kind: "SHOT",
        screenshot_kind: "clip",
        contains_spoilers: false,
        sensitive: true,
      });
      expect(eventOf(shot.public_id)).toMatchObject({
        kind: "SHOT",
        screenshot_kind: "shot",
        contains_spoilers: false,
        sensitive: false,
      });
    } finally {
      await removeClips(owner);
    }
  });
  test("details preserve public visibility, galleries and owner editors", async ({
    context,
    request,
    page,
  }) => {
    test.setTimeout(180000);
    const owner = await createAccount("contentread");
    accounts.push(owner);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    const journey = await giveJourney(owner, {
      game: 1,
      title: "API detail journey",
      sessions: [{ daysAgo: 1, minutes: 35, note: "API detail session" }],
    });
    await giveScreenshot(owner, { game: 1, description: "API detail capture" });
    await signIn(context, owner);
    const reviews: Record<string, { id: string; public_id: string }> = {};
    for (const visibility of ["PUBLIC", "PRIVATE"]) {
      const made = await context.request.post("/api/v1/reviews", {
        data: {
          igdb_id: visibility === "PUBLIC" ? 900001 : 900002,
          game_slug: visibility === "PUBLIC" ? "e2e-game-1" : "e2e-game-2",
          title: visibility + " detail review",
          rating: 80,
          rating_mode: "score_100",
          content: "API detail review body",
          visibility,
        },
      });
      expect(made.status(), await made.text()).toBe(201);
      reviews[visibility] = (await made.json()).data;
    }
    async function read(path: string) {
      const response = await request.get(path);
      expect(response.status(), path + " " + (await response.text())).toBe(200);
      return response.json();
    }
    const review = await read("/api/v1/reviews/" + reviews.PUBLIC.public_id);
    expect(review.data.profiles.username).toBe(owner.username);
    expect(review.context.like.like_count).toBe(0);
    expect(
      (
        await request.get("/api/v1/reviews/" + reviews.PRIVATE.public_id)
      ).status(),
    ).toBe(404);
    expect(
      (
        await context.request.get("/api/v1/reviews/" + reviews.PRIVATE.id)
      ).status(),
    ).toBe(200);
    const journal = await read("/api/v1/journal/journeys/" + journey.public_id);
    expect(journal.public_sessions).toBe(1);
    const sessions = await read(
      "/api/v1/journal/journeys/" + journey.public_id + "/entries",
    );
    expect(sessions.summary[0].minutes).toBe(35);
    const entry = await read(
      "/api/v1/journal/entries/" + sessions.data[0].public_id,
    );
    expect(entry.data.note).toBe("API detail session");
    expect(entry.images).toEqual([]);
    const shots = await read(
      "/api/v1/profiles/" + owner.username + "/screenshots",
    );
    expect(shots.data[0].sensitive).toBe(false);
    const shot = await read("/api/v1/screenshots/" + shots.data[0].public_id);
    expect(shot.data.description).toBe("API detail capture");
    const lists = [];
    for (const kind of ["COLLECTION", "TIERLIST"]) {
      const made = await context.request.post("/api/v1/lists", {
        data: { name: "API detail " + kind, kind },
      });
      expect(made.status(), await made.text()).toBe(201);
      const list = (await made.json()).data;
      lists.push(list);
      const detail = await read("/api/v1/lists/" + list.public_id);
      expect(detail.data.owned).toBe(false);
      if (kind === "TIERLIST")
        expect(
          (await read("/api/v1/lists/" + list.public_id + "/tiers")).data.items,
        ).toEqual([]);
    }
    const index = await read("/api/v1/index");
    expect(
      index.data.reviews.some(
        (row: { public_id: string }) =>
          row.public_id === reviews.PUBLIC.public_id,
      ),
    ).toBe(true);
    expect(
      index.data.reviews.some(
        (row: { public_id: string }) =>
          row.public_id === reviews.PRIVATE.public_id,
      ),
    ).toBe(false);
    const sitemap = await request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    const xml = await sitemap.text();
    expect(xml).toContain("<urlset");
    expect(xml).not.toContain("/review/" + reviews.PRIVATE.public_id);
    for (const path of [
      "/review/" + reviews.PUBLIC.public_id,
      "/review/" + reviews.PRIVATE.public_id,
      "/entry/" + entry.data.public_id,
      "/shot/" + shot.data.public_id,
      "/journal/" + journey.public_id,
      ...lists.map((list) => "/lists/" + list.public_id),
      "/u/" + owner.username,
      "/wallet/" + owner.username,
      "/library/" + owner.username,
      "/reviews/" + owner.username,
      "/gallery/" + owner.username,
      "/lists/" + owner.username,
      "/u/" + owner.username + "/year/" + new Date().getFullYear(),
      "/game/e2e-game-1",
    ]) {
      // Each page's own card, at the address the page names. Next serves the
      // cards of a route group under a hashed name (`opengraph-image-<hash>`),
      // so the bare `/opengraph-image` beside a page answers 404, and a
      // previewer reads the address from the page anyway. The private
      // review's page is its owner's alone, so the owner reads its address;
      // the card itself is asked for without an account, as a previewer does.
      const reader = path.includes(reviews.PRIVATE.public_id)
        ? context.request
        : request;
      const html = await reader.get("/pt-BR" + path);
      expect(html.status(), path).toBe(200);
      const declared = /<meta property="og:image" content="([^"]+)"/.exec(
        await html.text(),
      )?.[1];
      expect(declared, path + " names no og:image").toBeTruthy();
      // An absolute production address; only its path is ours to ask.
      const named = new URL(declared!.replaceAll("&amp;", "&"));
      // A session's page names its game's cover when the game has one, as
      // every fixture game does, and its own card only without one
      // (entry/[id]/page.tsx); a journey's names the game's picture, or its
      // cover (journal/[id]/page.tsx). That is what a previewer gets there:
      // here E2E Game 01's cover, served by the harness (`e2eCoverUrl`).
      if (path.startsWith("/entry/") || path.startsWith("/journal/")) {
        expect(named.pathname, path).toBe("/api/e2e/cover/900001");
        const cover = await request.get(named.pathname + named.search);
        expect(cover.status(), named.pathname).toBe(200);
        expect(cover.headers()["content-type"]).toMatch(/^image\//);
        continue;
      }
      expect(
        named.pathname.startsWith("/pt-BR" + path + "/opengraph-image"),
        path + " names " + named.pathname,
      ).toBe(true);
      const url = named.pathname + named.search;
      const image = await request.get(url);
      expect(
        image.status(),
        url + " " + (image.status() === 200 ? "" : await image.text()),
      ).toBe(200);
      expect(image.headers()["content-type"]).toContain("image/jpeg");
      const bytes = await image.body();
      expect([...bytes.subarray(0, 3)], url + " is not a JPEG").toEqual([
        0xff, 0xd8, 0xff,
      ]);
      expect(bytes.byteLength, url).toBeGreaterThan(5_000);
      expect(bytes.byteLength, url).toBeLessThan(300_000);
      expect(image.headers()["cache-control"], url).toContain("s-maxage=");
      if (path.includes(reviews.PRIVATE.public_id)) {
        const signedImage = await context.request.get(url);
        expect(await signedImage.body()).toEqual(await image.body());
      }
    }
    await context.route(
      (url) => /supabase\.(co|in)$/.test(url.hostname),
      (route) => route.abort(),
    );
    for (const path of [
      "/review/" + reviews.PUBLIC.public_id,
      "/entry/" + entry.data.public_id,
      "/shot/" + shot.data.public_id,
      "/journal/" + journey.public_id,
      ...lists.flatMap((list) => [
        "/lists/" + list.public_id,
        "/lists/" + list.public_id + "?edit=1",
      ]),
    ]) {
      const response = await page.goto("/pt-BR" + path);
      expect(response?.status(), path).toBe(200);
      if (path.startsWith("/shot/"))
        await expect(
          page
            .getByRole("main")
            .getByText("API detail capture", { exact: true }),
        ).toBeVisible();
      else await expect(page.locator("main h1").first()).toBeVisible();
    }
  });
});

/**
 * A public read asked for by nobody in particular is the same answer for
 * everybody, so the browser may keep it briefly and a page returned to does
 * not wait for the database to repeat itself. A read carrying an account is
 * about that account (what it liked, follows, owns) and is never kept.
 */
test.describe("public reads may be reused by the browser", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("anonymous reads say so, and nothing else does", async ({
    request,
    context,
  }) => {
    const anonymous = await request.get("/api/v1/games?page=1");
    expect(anonymous.status()).toBe(200);
    expect(anonymous.headers()["cache-control"]).toMatch(
      /private, max-age=\d+/,
    );

    // A failure is not an answer, and outliving what caused it is the one
    // thing a cached error does.
    const missing = await request.get("/api/v1/profiles/nobody-here-at-all-zz");
    expect(missing.headers()["cache-control"]).toBeUndefined();

    const owner = await createAccount("cachehdr");
    accounts.push(owner);
    await signIn(context, owner);
    const signedIn = await context.request.get("/api/v1/games?page=1");
    expect(signedIn.status()).toBe(200);
    expect(signedIn.headers()["cache-control"]).toBeUndefined();

    // Except where the answer holds nothing of the reader's: the search
    // tabs' counts say how long they stay true, and the copy is still
    // private and kept per credential.
    const counts = await context.request.get("/api/v1/search/counts");
    expect(counts.status()).toBe(200);
    expect(counts.headers()["cache-control"]).toMatch(/^private, max-age=60/);

    // The most liked lists and the public gallery are the same for everybody
    // but carry this reader's like marks, which their hearts toggle: a kept
    // copy from before a like would turn the next press into an unlike.
    const popular = await context.request.get(
      "/api/v1/search/lists?kind=ALL&sort=likes&limit=3",
    );
    expect(popular.status()).toBe(200);
    expect(popular.headers()["cache-control"]).toBeUndefined();
    const gallery = await context.request.get(
      "/api/v1/activity?kinds=screenshot&spoilers=hide&limit=6",
    );
    expect(gallery.status()).toBe(200);
    expect(gallery.headers()["cache-control"]).toBeUndefined();
    // Asked by nobody, they keep the half-minute copy every public read has.
    const anonymousPopular = await request.get(
      "/api/v1/search/lists?kind=ALL&sort=likes&limit=3",
    );
    expect(anonymousPopular.headers()["cache-control"]).toMatch(
      /^private, max-age=30/,
    );

    // And a feed about particular people is nobody's to keep.
    const feed = await context.request.get(
      `/api/v1/activity?kinds=screenshot&profile=${owner.id}`,
    );
    expect(feed.status()).toBe(200);
    expect(feed.headers()["cache-control"]).toBeUndefined();
  });
});
