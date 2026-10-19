import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveLibrary,
  giveJourney,
  giveScreenshot,
  issueApiKey,
  makeStaff,
  signIn,
  type TestAccount,
} from "./fixtures/account";

test.describe("public profile reads", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.setTimeout(90_000);
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
  });

  test("anonymous reads work and keys still need their scope", async ({
    request,
  }) => {
    const owner = await createAccount("publicapi");
    accounts.push(owner);
    await giveLibrary(owner, [
      { game: 1, status: "PLAYING" },
      { game: 2, status: "COMPLETED" },
    ]);
    // On hold: a game that was played, in the library, and on none of the
    // shelves counted below. It is what tells "played" (COMPLETED alone, the
    // "Jogados" chip) apart from "any status that means it was played".
    await fixtureQuery(
      owner,
      `insert into public.user_games(profile_id,igdb_id,game_slug,status,playing,backlog,updated_at)
       values($1,900003,'e2e-game-3','ON_HOLD',false,false,now())`,
      [owner.id],
    );
    const base = `/api/v1/profiles/${owner.username}`;
    const profile = await request.get(base);
    expect(profile.status()).toBe(200);
    const body = await profile.json();
    expect(body.data.username).toBe(owner.username);
    for (const field of ["birth_date", "role", "email", "age_assurance_method"])
      expect(body.data).not.toHaveProperty(field);

    const first = await request.get(`${base}/library?limit=1`);
    expect(first.status()).toBe(200);
    const firstPage = await first.json();
    expect(firstPage.data).toHaveLength(1);
    expect(firstPage.has_more).toBe(true);
    const second = await (
      await request.get(`${base}/library?limit=1&page=2`)
    ).json();
    expect(second.data).toHaveLength(1);
    expect(second.has_more).toBe(true);
    const third = await (
      await request.get(`${base}/library?limit=1&page=3`)
    ).json();
    expect(third.data).toHaveLength(1);
    expect(third.has_more).toBe(false);
    expect(
      new Set(
        [firstPage, second, third].map(
          (page) => (page.data as { igdb_id: number }[])[0].igdb_id,
        ),
      ).size,
    ).toBe(3);
    for (const suffix of [
      "/summary",
      "/connections",
      "/minerals",
      `/year/${new Date().getUTCFullYear()}`,
    ])
      expect((await request.get(base + suffix)).status(), suffix).toBe(200);
    // The shelves, counted the way the library page filters them: the
    // finished game is played, the one being played is playing, and the one
    // on hold is neither. Nobody is signed in, so nobody is followed either
    // way.
    const summary = (await (await request.get(`${base}/summary`)).json()).data;
    expect(summary).toMatchObject({
      library: 3,
      played: 1,
      playing: 1,
      backlog: 0,
      wishlist: 0,
      viewer_follows: false,
      follows_viewer: false,
    });
    // Each library row of the year says whether it is a game played in it:
    // one being played, one finished and one on hold, all added this year,
    // are. The year has its own, wider rule (year-library.ts): adding a game
    // already on hold is playing it that year, even though it is not on the
    // "Jogados" shelf above.
    const year = await (
      await request.get(`${base}/year/${new Date().getUTCFullYear()}`)
    ).json();
    expect(
      (year.data.library as { played: boolean }[]).map((row) => row.played),
    ).toEqual([true, true, true]);
    expect((await request.get(`${base}/library?limit=1.5`)).status()).toBe(400);
    expect((await request.get(`${base}/library?page=1001`)).status()).toBe(400);
    expect(
      (
        await request.get(base, {
          headers: { Authorization: "Bearer invalid" },
        })
      ).status(),
    ).toBe(401);
    const key = await issueApiKey(owner, ["profile.read"]);
    const headers = { Authorization: `Bearer ${key.token}` };
    expect((await request.get(base, { headers })).status()).toBe(200);
    expect((await request.get(`${base}/library`, { headers })).status()).toBe(
      403,
    );
  });

  test("RLS distinguishes the owner, followers and anonymous visitors", async ({
    context,
    browser,
    request,
  }) => {
    const owner = await createAccount("publicowner");
    const follower = await createAccount("publicfollow");
    accounts.push(owner, follower);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    await signIn(context, owner);
    const library = `/api/v1/profiles/${owner.username}/library`;
    const changed = await context.request.patch("/api/v1/profile", {
      data: { library_visibility: "FOLLOWERS" },
    });
    expect(changed.status()).toBe(200);
    // The standalone request fixture has no browser cookies.
    expect((await (await request.get(library)).json()).data).toEqual([]);
    expect(
      (await (await context.request.get(library)).json()).data,
    ).toHaveLength(1);
    const other = await browser.newContext({
      baseURL: "http://localhost:3100",
    });
    try {
      await signIn(other, follower);
      expect((await (await other.request.get(library)).json()).data).toEqual(
        [],
      );
      expect(
        (
          await other.request.put(`/api/v1/social/following/${owner.username}`)
        ).status(),
      ).toBe(200);
      expect(
        (await (await other.request.get(library)).json()).data,
      ).toHaveLength(1);
      // "Follows you" is the other direction: the owner reading the follower's
      // summary is followed by them, and follows nobody back.
      const back = (
        await (
          await context.request.get(
            `/api/v1/profiles/${follower.username}/summary`,
          )
        ).json()
      ).data;
      expect(back).toMatchObject({
        viewer_follows: false,
        follows_viewer: true,
      });
      expect(
        (
          await context.request.patch("/api/v1/profile", {
            data: { library_visibility: "PRIVATE" },
          })
        ).status(),
      ).toBe(200);
      expect((await (await other.request.get(library)).json()).data).toEqual(
        [],
      );
      expect(
        (await (await context.request.get(library)).json()).data,
      ).toHaveLength(1);
      // The shelves follow the same rule as the library: a library the
      // reader may not see counts nothing on any of them.
      const summary = `/api/v1/profiles/${owner.username}/summary`;
      expect(
        (await (await other.request.get(summary)).json()).data,
      ).toMatchObject({
        library: 0,
        playing: 0,
        played: 0,
        viewer_follows: true,
      });
      expect(
        (await (await context.request.get(summary)).json()).data,
      ).toMatchObject({ library: 1, playing: 1, follows_viewer: false });
    } finally {
      await other.close();
    }
  });

  test("profile resources hydrate visible content and keep private content out", async ({
    context,
    request,
    page,
  }) => {
    const owner = await createAccount("publiccontent");
    accounts.push(owner);
    await giveLibrary(owner, [{ game: 1, status: "PLAYING" }]);
    await giveJourney(owner, {
      game: 1,
      title: "API journey",
      sessions: [{ daysAgo: 1, minutes: 45, note: "Visible session" }],
    });
    await giveScreenshot(owner, {
      game: 1,
      description: "Visible capture 100%",
      sensitive: true,
    });
    await giveScreenshot(owner, {
      game: 2,
      description: "Hidden capture",
      visibility: "PRIVATE",
    });
    await signIn(context, owner);
    for (const visibility of ["PUBLIC", "PRIVATE"]) {
      const created = await context.request.post("/api/v1/reviews", {
        data: {
          igdb_id: visibility === "PUBLIC" ? 900001 : 900002,
          game_slug: visibility === "PUBLIC" ? "e2e-game-1" : "e2e-game-2",
          title: `${visibility} review`,
          content: "API content",
          rating: 80,
          rating_mode: "score_100",
          visibility,
        },
      });
      expect(created.status(), await created.text()).toBe(201);
    }
    const made = await context.request.post("/api/v1/lists", {
      data: { name: "API collection" },
    });
    expect(made.status()).toBe(201);
    const list = (await made.json()).data;
    expect(
      (
        await context.request.post(`/api/v1/lists/${list.id}/items`, {
          data: { igdb_id: 900001, game_slug: "e2e-game-1" },
        })
      ).status(),
    ).toBe(201);
    expect(
      (
        await context.request.post("/api/v1/comments", {
          data: {
            on: "profile",
            id: owner.username,
            body: "API profile conversation",
          },
        })
      ).status(),
    ).toBe(201);
    const base = `/api/v1/profiles/${owner.username}`;
    async function publicBody(path: string) {
      const response = await request.get(path);
      expect(response.status(), path).toBe(200);
      return response.json();
    }
    const reviews = await publicBody(`${base}/reviews?kinds=review`);
    expect(reviews.data.map((entry: { title: string }) => entry.title)).toEqual(
      ["PUBLIC review"],
    );
    const gallery = await publicBody(`${base}/screenshots?q=100%25`);
    expect(gallery.total).toBe(1);
    expect(gallery.data[0].description).toBe("Visible capture 100%");
    // A visitor's read carries the flag, so a gallery can veil the capture.
    expect(gallery.data[0].sensitive).toBe(true);
    // Who a capture is shown to is the owner's to know, and a fixture capture
    // has no thumbnail, which a reader answers by drawing image_url.
    expect(gallery.data[0]).not.toHaveProperty("visibility");
    expect(gallery.data[0]).toMatchObject({
      thumbnail_url: null,
      thumbnail_width: null,
      thumbnail_height: null,
    });
    // Every game the visitor may see, named by the catalogue, with a count.
    expect(gallery.games).toEqual([
      {
        igdb_id: 900001,
        game_slug: "e2e-game-1",
        name: "E2E Game 01",
        count: 1,
      },
    ]);
    // A game is found by its name, and by its slug written as words.
    for (const q of ["game 01", "e2e game 1"]) {
      const found = await publicBody(
        `${base}/screenshots?q=${encodeURIComponent(q)}`,
      );
      expect(found.matching, q).toBe(1);
      expect(found.data[0].description, q).toBe("Visible capture 100%");
    }
    expect((await publicBody(`${base}/screenshots?q=nowhere`)).matching).toBe(
      0,
    );
    // The owner's own read carries each capture's visibility, the private
    // one included, and every game in name order.
    const own = await context.request.get(`${base}/screenshots?sort=old`);
    expect(own.status()).toBe(200);
    const mine = await own.json();
    expect(
      (mine.data as { visibility: string }[]).map((shot) => shot.visibility),
    ).toEqual(["PUBLIC", "PRIVATE"]);
    expect((mine.games as { name: string }[]).map((game) => game.name)).toEqual(
      ["E2E Game 01", "E2E Game 02"],
    );
    // A thumbnail is stored as a key and read as a URL on the media origin.
    await fixtureQuery(
      owner,
      `update public.screenshots
          set thumbnail_url = 'screenshots/' || profile_id || '/' || gen_random_uuid() || '.webp',
              thumbnail_width = 640, thumbnail_height = 480
        where profile_id = $1 and visibility = 'PUBLIC'`,
      [owner.id],
    );
    try {
      const thumbed = (await publicBody(`${base}/screenshots`)).data[0];
      expect(thumbed.thumbnail_url).toMatch(
        new RegExp(
          `^https?://.+/screenshots/${owner.id}/[0-9a-f-]{36}\\.webp$`,
        ),
      );
      expect(thumbed).toMatchObject({
        thumbnail_width: 640,
        thumbnail_height: 480,
      });
    } finally {
      // No file stands behind that key, so the delete it queues would wait
      // at the head of the test database's queue for ever.
      await fixtureQuery(
        owner,
        `update public.screenshots
            set thumbnail_url = null, thumbnail_width = null, thumbnail_height = null
          where profile_id = $1`,
        [owner.id],
      );
      await fixtureQuery(
        owner,
        "delete from public.media_delete_queue where profile_id = $1",
        [owner.id],
      );
    }
    const lists = await publicBody(`${base}/lists`);
    expect(lists.data[0].count).toBe(1);
    expect(lists.data[0].covers).toHaveLength(1);
    const social = await publicBody(`${base}/social`);
    expect(social.data.comments[0].body).toBe("API profile conversation");
    expect(social.data.viewer_wallet).toEqual([]);
    const activity = await publicBody(
      `/api/v1/activity?profile=${owner.id}&kinds=diary`,
    );
    expect(activity.data[0].minutes).toBe(45);
    expect(activity.data[0].journeyTitle).toBe("API journey");
    const logs = await publicBody(
      `/api/v1/games/e2e-game-1/activity?profile=${owner.id}&kinds=diary`,
    );
    expect(logs.minutes).toBe(45);
    expect(logs.days).toBe(1);
    for (const path of [
      `/pt-BR/u/${owner.username}`,
      `/pt-BR/lists/${owner.username}`,
      `/pt-BR/reviews/${owner.username}`,
      `/pt-BR/gallery/${owner.username}`,
      "/pt-BR/game/e2e-game-1/logs",
    ]) {
      const response = await page.goto(path);
      expect(response?.status(), path).toBe(200);
      await expect(page.locator("main h1").first()).toBeVisible();
    }
  });

  test("people search leaves a suspended account out of the page and the total", async ({
    request,
  }) => {
    const person = await createAccount("publicbanned");
    accounts.push(person);
    const search = `/api/v1/search/people?q=${person.username}`;
    const before = await (await request.get(search)).json();
    expect(
      (before.data as { username: string }[]).map((row) => row.username),
    ).toContain(person.username);
    await fixtureQuery(
      person,
      `insert into public.profile_moderation_state (profile_id, banned_until, reason)
       values ($1, now() + interval '1 day', 'e2e suspension')`,
      [person.id],
    );
    const after = await (await request.get(search)).json();
    expect(
      (after.data as { username: string }[]).map((row) => row.username),
    ).not.toContain(person.username);
    expect(after.total).toBe(before.total - 1);
  });

  test("a capture moderation removed is in nobody's gallery, a moderator's included", async ({
    context,
  }) => {
    const owner = await createAccount("publicremoved");
    const moderator = await createAccount("publicmoderator");
    accounts.push(owner, moderator);
    await giveScreenshot(owner, { game: 1, description: "Kept capture" });
    const removed = await giveScreenshot(owner, {
      game: 2,
      description: "Removed capture",
    });
    await fixtureQuery(
      owner,
      "update public.screenshots set deleted_at = now() where profile_id = $1 and id = $2",
      [owner.id, removed.id],
    );
    // Moderators may still read the row, for the case it belongs to; the
    // gallery and its counts are what nobody should see it in.
    await makeStaff(moderator);
    await signIn(context, moderator);
    const base = `/api/v1/profiles/${owner.username}`;
    const read = await context.request.get(`${base}/screenshots`);
    expect(read.status(), await read.text()).toBe(200);
    const gallery = await read.json();
    expect(
      (gallery.data as { description: string }[]).map(
        (shot) => shot.description,
      ),
    ).toEqual(["Kept capture"]);
    expect(gallery).toMatchObject({ total: 1, safe_count: 1, matching: 1 });
    expect(
      (gallery.games as { game_slug: string }[]).map((game) => game.game_slug),
    ).toEqual(["e2e-game-1"]);
    const summary = await context.request.get(`${base}/summary`);
    expect((await summary.json()).data).toMatchObject({
      screenshots: 1,
      screenshot_games: 1,
    });
  });

  test("lists sorted by size put the biggest first on every page", async ({
    context,
    request,
  }) => {
    const owner = await createAccount("publicsizes");
    accounts.push(owner);
    await signIn(context, owner);
    const make = async (name: string, games: number[]) => {
      const made = await context.request.post("/api/v1/lists", {
        data: { name },
      });
      expect(made.status(), await made.text()).toBe(201);
      const id = (await made.json()).data.id as string;
      for (const game of games) {
        const added = await context.request.post(`/api/v1/lists/${id}/items`, {
          data: { igdb_id: 900_000 + game, game_slug: `e2e-game-${game}` },
        });
        expect(added.status(), await added.text()).toBe(201);
      }
    };
    // The biggest is made first, so it is the one changed longest ago and the
    // recent order is the size order reversed. A page of one cannot come out
    // right by sorting the page after the read.
    await make("Three games", [1, 2, 3]);
    await make("One game", [4]);
    await make("No games", []);
    const names: string[] = [];
    for (const offset of [0, 1, 2]) {
      const page = await request.get(
        `/api/v1/profiles/${owner.username}/lists?sort=size&limit=1&offset=${offset}`,
      );
      expect(page.status(), await page.text()).toBe(200);
      names.push(
        ...((await page.json()).data as { name: string }[]).map(
          (list) => list.name,
        ),
      );
    }
    expect(names).toEqual(["Three games", "One game", "No games"]);
  });
});
