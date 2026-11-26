import { expect, test, type APIResponse } from "@playwright/test";
import bcrypt from "bcrypt";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createPublisher, signInVerified } from "./fixtures/arcade";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  fixtureQuery,
  giveIgnoredGames,
  giveLibrary,
  giveScreenshot,
  issueApiKey,
  makePrivate,
  revokeApiKey,
  signIn,
  type TestAccount,
} from "./fixtures/account";
import { forgetContactMessage } from "./fixtures/contact";

/**
 * The public API answering real requests.
 *
 * The contract test in tests/unit holds the routes, the scopes and the
 * documentation to each other by reading them, which catches drift but proves
 * nothing about a request. This makes the requests: a real key, over the wire,
 * against the real database.
 *
 * Every account here is made by the spec and deleted afterwards, and the key
 * hangs off the profile, so cleanup is the same single call the other
 * signed-in specs use and cannot reach anybody else's rows.
 */
test.describe("api v1", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  // The allowances are per key but the database is shared, and each spec makes
  // an account, so these do not overlap.
  test.describe.configure({ mode: "serial" });
  // Each test makes its own accounts against the real project and walks a
  // resource end to end, which is more round trips than the default thirty
  // seconds allows once a few of them queue behind each other.
  test.setTimeout(90_000);

  const accounts: TestAccount[] = [];

  test.afterAll(async () => {
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });

  async function account(label: string) {
    const made = await createAccount(label);
    accounts.push(made);
    return made;
  }

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

  test("a key says what it is and who it acts as", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apime");
    const key = await issueApiKey(owner, ["library.read"]);

    const response = await request.get("/api/v1/me", {
      headers: bearer(key.token),
    });
    expect(response.status()).toBe(200);

    const body = await response.json();
    expect(body.key.id).toBe(key.id);
    expect(body.key.scopes).toEqual(["library.read"]);
    expect(body.owner.username).toBe(owner.username);
  });

  test("nothing but a live key is answered", async ({ request }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apibad");
    const key = await issueApiKey(owner, []);

    // Every way of presenting a wrong key answers alike on purpose, so a
    // token cannot be probed for which kind of wrong it is.
    const refusals = [
      { name: "not a key at all", headers: bearer("hello") },
      {
        name: "the right shape, unknown",
        headers: bearer(`ulg_live_${"0".repeat(32)}`),
      },
    ];
    for (const refusal of refusals) {
      const response = await request.get("/api/v1/me", {
        headers: refusal.headers,
      });
      expect(response.status(), refusal.name).toBe(401);
      expect((await response.json()).error.code, refusal.name).toBe(
        "invalid_key",
      );
    }

    // Carrying nothing at all is a different answer: it is what a browser
    // with no session sends, and calling that a bad key would name a key
    // nobody presented.
    const bare = await request.get("/api/v1/me", { headers: {} });
    expect(bare.status()).toBe(401);
    expect((await bare.json()).error.code).toBe("unauthorized");

    expect(
      (
        await request.get("/api/v1/me", { headers: bearer(key.token) })
      ).status(),
    ).toBe(200);
    await revokeApiKey(owner, key.id);
    const after = await request.get("/api/v1/me", {
      headers: bearer(key.token),
    });
    expect(after.status()).toBe(401);
    expect((await after.json()).error.code).toBe("invalid_key");
  });

  test("a scope the key does not hold is refused, and named", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiscope");
    const key = await issueApiKey(owner, ["library.read"]);

    const response = await request.get("/api/v1/reviews", {
      headers: bearer(key.token),
    });
    expect(response.status()).toBe(403);

    const body = await response.json();
    expect(body.error.code).toBe("insufficient_scope");
    expect(body.error.scope).toBe("reviews.read");

    // The one it does hold still works, so the refusal was the scope and not
    // the key.
    expect(
      (
        await request.get("/api/v1/library", { headers: bearer(key.token) })
      ).status(),
    ).toBe(200);
  });

  test("a key reads its owner's library and nobody else's", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const mine = await account("apimine");
    const theirs = await account("apitheirs");

    await giveLibrary(mine, [
      { game: 1, status: "PLAYING" },
      { game: 2, status: "BACKLOG" },
    ]);
    await giveLibrary(theirs, [
      { game: 3, status: "PLAYING" },
      { game: 4, status: "COMPLETED" },
      { game: 5, status: "BACKLOG" },
    ]);

    const key = await issueApiKey(mine, ["library.read"]);
    const response = await request.get("/api/v1/library", {
      headers: bearer(key.token),
    });
    expect(response.status()).toBe(200);

    const body = await response.json();
    expect(body.page.total_items).toBe(2);
    expect(
      new Set(body.data.map((row: { igdb_id: number }) => row.igdb_id)),
    ).toEqual(new Set([900_001, 900_002]));
  });

  test("a write lands, and the read that follows sees it", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiwrite");
    const key = await issueApiKey(owner, ["library.read", "library.write"]);

    const written = await request.post("/api/v1/library", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_007,
        game_slug: "e2e-game-7",
        status: "PLAYING",
        rating: 90,
      },
    });
    expect(written.status()).toBe(200);
    expect((await written.json()).data.status).toBe("PLAYING");

    const read = await request.get("/api/v1/library", {
      headers: bearer(key.token),
    });
    const rows = (await read.json()).data as {
      igdb_id: number;
      quick_rating: number | null;
    }[];
    const row = rows.find((one) => one.igdb_id === 900_007);
    expect(row).toBeTruthy();
    expect(row?.quick_rating).toBe(90);

    // And back out again, which is the half a write is not finished without.
    const gone = await request.delete("/api/v1/library/900007", {
      headers: bearer(key.token),
    });
    expect(gone.status()).toBe(200);
    const again = await request.delete("/api/v1/library/900007", {
      headers: bearer(key.token),
    });
    expect(again.status()).toBe(404);
    const empty = await request.get("/api/v1/library", {
      headers: bearer(key.token),
    });
    expect((await empty.json()).page.total_items).toBe(0);
  });

  test("a library entry is changed in place, and can be emptied", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    // The database takes covers from the catalog's own host and nowhere else,
    // so this is not a placeholder that could be any address.
    const COVER = "https://images.igdb.com/igdb/image/upload/t_cover_big/x.jpg";
    const owner = await account("apilib");
    const key = await issueApiKey(owner, ["library.read", "library.write"]);

    // PATCH needs the row to exist, because it reads the slug from it.
    const missing = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { status: "ON_HOLD" },
    });
    expect(missing.status()).toBe(404);

    await request.post("/api/v1/library", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_011,
        game_slug: "e2e-game-11",
        status: "PLAYING",
        rating: 70,
      },
    });

    // ON_HOLD is what the website calls "shelved". It was in the database and
    // in the interface, and refused by this route until now.
    const shelved = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { status: "ON_HOLD", cover_url: COVER },
    });
    expect(shelved.status(), await shelved.text()).toBe(200);
    const after = (await shelved.json()).data;
    expect(after.status).toBe("ON_HOLD");
    expect(after.custom_cover_url).toBe(COVER);
    expect(after.quick_rating).toBe(70);

    // Absent leaves a rating alone; null is the only way to say "none".
    const kept = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { liked: true },
    });
    expect((await kept.json()).data.quick_rating).toBe(70);

    const cleared = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { rating: null },
    });
    expect(cleared.status()).toBe(200);
    expect((await cleared.json()).data.quick_rating).toBeNull();

    const elsewhere = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { cover_url: "https://example.com/cover.png" },
    });
    expect(elsewhere.status()).toBe(400);
    expect((await elsewhere.json()).error.reason).toBe("invalid_cover_url");

    // A form feed would end a quoted url() in the styles a cover is drawn
    // with; nothing past the exact address the site builds is taken.
    const smuggled = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { cover_url: `${COVER}\f);position:fixed` },
    });
    expect(smuggled.status()).toBe(400);
    expect((await smuggled.json()).error.reason).toBe("invalid_cover_url");
    const still = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: { liked: false },
    });
    expect((await still.json()).data.custom_cover_url).toBe(COVER);

    const nothing = await request.patch("/api/v1/library/900011", {
      headers: bearer(key.token),
      data: {},
    });
    expect(nothing.status()).toBe(400);
  });

  test("a request that sends nothing to change is told what it may send", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apibody");
    const key = await issueApiKey(owner, ["library.write"]);

    const empty = await request.post("/api/v1/library", {
      headers: bearer(key.token),
      data: { igdb_id: 900_001, game_slug: "e2e-game-1" },
    });
    expect(empty.status()).toBe(400);
    expect((await empty.json()).error.message).toContain("status");

    // The quick rating is the one-to-ten scale stored ten times larger, so a
    // number in between is refused here rather than by the database.
    const offScale = await request.post("/api/v1/library", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_001,
        game_slug: "e2e-game-1",
        rating: 88,
      },
    });
    expect(offScale.status()).toBe(400);
    expect((await offScale.json()).error.message).toContain("multiple of 10");
  });

  test("a list item can be noted, moved and taken out", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiitem");
    const key = await issueApiKey(owner, ["lists.read", "lists.write"]);

    const list = await request.post("/api/v1/lists", {
      headers: bearer(key.token),
      data: { name: "A list" },
    });
    const listId = (await list.json()).data.id as string;

    const added = await request.post(`/api/v1/lists/${listId}/items`, {
      headers: bearer(key.token),
      data: { igdb_id: 900_012, game_slug: "e2e-game-12" },
    });
    expect(added.status()).toBe(201);
    const itemId = (await added.json()).data.id as string;

    const noted = await request.patch(
      `/api/v1/lists/${listId}/items/${itemId}`,
      { headers: bearer(key.token), data: { note: "why it is here" } },
    );
    expect(noted.status()).toBe(200);
    expect((await noted.json()).data.note).toBe("why it is here");

    // Position and direction say the same thing two ways, so sending both is
    // a request that does not mean anything.
    const both = await request.patch(
      `/api/v1/lists/${listId}/items/${itemId}`,
      {
        headers: bearer(key.token),
        data: { position: 0, direction: "up" },
      },
    );
    expect(both.status()).toBe(400);

    const removed = await request.delete(
      `/api/v1/lists/${listId}/items/${itemId}`,
      { headers: bearer(key.token) },
    );
    expect(removed.status()).toBe(200);

    const missing = await request.delete(
      `/api/v1/lists/${listId}/items/${itemId}`,
      { headers: bearer(key.token) },
    );
    expect(missing.status()).toBe(404);
  });

  test("a picture has to be a picture, and arrive as a form", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apishot");
    const key = await issueApiKey(owner, ["screenshots.write"]);

    // Only the refusals, on purpose. A real upload re-encodes the image and
    // puts it on the image host, and a suite that did that on every run would
    // be publishing files to an outside service to prove a route works.
    const json = await request.post("/api/v1/screenshots", {
      headers: { ...bearer(key.token), "Content-Type": "application/json" },
      data: { igdb_id: 900_001 },
    });
    expect(json.status()).toBe(400);
    expect((await json.json()).error.message).toContain("multipart/form-data");

    const noImage = await request.post("/api/v1/screenshots", {
      headers: bearer(key.token),
      multipart: { igdb_id: "900001", game_slug: "e2e-game-1" },
    });
    expect(noImage.status()).toBe(400);
    expect((await noImage.json()).error.message).toContain("image is required");

    const notAnImage = await request.post("/api/v1/screenshots", {
      headers: bearer(key.token),
      multipart: {
        igdb_id: "900001",
        game_slug: "e2e-game-1",
        image: {
          name: "notes.txt",
          mimeType: "text/plain",
          buffer: Buffer.from("this is not a picture"),
        },
      },
    });
    expect(notAnImage.status()).toBe(400);
    expect((await notAnImage.json()).error.message).toContain("JPEG");
  });

  test("a clip is held to the server's own rules, with a reason a client can act on", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiclip");
    const key = await issueApiKey(owner, ["screenshots.write"]);
    const fields = { igdb_id: "900001", game_slug: "e2e-game-1" };
    const fixture = async (name: string) => ({
      name,
      mimeType: name.endsWith(".mp4") ? "video/mp4" : "video/webm",
      buffer: await readFile(`media-native/fixtures/${name}`),
    });
    type Part = string | { name: string; mimeType: string; buffer: Buffer };
    const send = (multipart: Record<string, Part>, token = key.token) =>
      request.post("/api/v1/screenshots", {
        headers: bearer(token),
        multipart: { ...fields, ...multipart },
      });
    const refusal = async (response: APIResponse) =>
      (await response.json()).error as {
        code: string;
        reason?: string;
        retry_after?: number;
      };

    // Refused by the native probe in the server, before anything is stored:
    // the clips the module's own tests refuse, sent as a client would.
    for (const [name, code] of [
      ["hevc.mp4", "clip_codec"],
      ["two-video.webm", "clip_tracks"],
      ["keyframes-5s.webm", "clip_keyframes"],
      ["long-70s.webm", "clip_duration"],
    ]) {
      const refused = await send({ video: await fixture(name) });
      expect(refused.status(), name).toBe(400);
      expect(await refusal(refused), name).toMatchObject({
        code: "invalid_request",
        reason: code,
      });
    }
    // Over 7 MiB, refused by its size alone.
    const heavy = await send({
      video: {
        name: "heavy.webm",
        mimeType: "video/webm",
        buffer: Buffer.alloc(7 * 1024 * 1024 + 1),
      },
    });
    expect(heavy.status()).toBe(400);
    expect((await refusal(heavy)).reason).toBe("clip_size");
    // A picture and a clip at once is neither.
    const both = await send({
      video: await fixture("vp9-opus.webm"),
      image: {
        name: "logo.jpg",
        mimeType: "image/jpeg",
        buffer: await readFile("public/logo.jpg"),
      },
    });
    expect(both.status()).toBe(400);
    // Publishing is screenshots.write's.
    const reader = await issueApiKey(owner, ["screenshots.read"]);
    const unscoped = await send(
      { video: await fixture("vp9-opus.webm") },
      reader.token,
    );
    expect(unscoped.status()).toBe(403);

    // A day's ten clips used: refused from the quota before the clip is
    // read, which is why a clip that breaks the rules gets this answer.
    await fixtureQuery(
      owner,
      `insert into private.rate_events (profile_id, action)
       select $1::uuid, 'clip_publish' from generate_series(1, 10)`,
      [owner.id],
    );
    try {
      const full = await send({ video: await fixture("hevc.mp4") });
      expect(full.status()).toBe(429);
      const day = await refusal(full);
      expect(day).toMatchObject({
        code: "rate_limited",
        reason: "clip_quota_daily",
      });
      expect(day.retry_after).toBeGreaterThan(86_000);
    } finally {
      // The ledger has no tie to the profile, so deleting the account would
      // leave these behind.
      await fixtureQuery(
        owner,
        "delete from private.rate_events where profile_id = $1",
        [owner.id],
      );
    }
  });

  test("following an account works, and a private one becomes a request", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const follower = await account("apifol");
    const open = await account("apiopen");
    const shut = await account("apishut");
    await makePrivate(shut);

    const key = await issueApiKey(follower, ["social.read", "social.write"]);

    // The success path, which is the one that was missing when this endpoint
    // shipped writing straight to the follows table: the database revokes that
    // insert precisely so a private account cannot be followed past its own
    // question, and nothing here tested more than the refusals.
    const followed = await request.put(
      `/api/v1/social/following/${open.username}`,
      { headers: bearer(key.token) },
    );
    expect(followed.status()).toBe(200);
    expect(await followed.json()).toMatchObject({
      data: { following: true, requested: false },
    });

    const asked = await request.put(
      `/api/v1/social/following/${shut.username}`,
      { headers: bearer(key.token) },
    );
    expect(asked.status()).toBe(200);
    expect(await asked.json()).toMatchObject({
      data: { following: false, requested: true },
    });

    const listed = await request.get("/api/v1/social/following", {
      headers: bearer(key.token),
    });
    expect((await listed.json()).page.total_items).toBe(1);

    await request.delete(`/api/v1/social/following/${open.username}`, {
      headers: bearer(key.token),
    });
    const empty = await request.get("/api/v1/social/following", {
      headers: bearer(key.token),
    });
    expect((await empty.json()).page.total_items).toBe(0);
  });

  test("a block is listed, and only in the direction that exists", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiblock");
    const other = await account("apiother");
    const key = await issueApiKey(owner, ["social.read", "social.write"]);
    const otherKey = await issueApiKey(other, ["social.read"]);

    const blocked = await request.put(
      `/api/v1/social/blocks/${other.username}`,
      { headers: bearer(key.token) },
    );
    expect(blocked.status()).toBe(200);

    const mine = await request.get("/api/v1/social/blocks", {
      headers: bearer(key.token),
    });
    expect((await mine.json()).page.total_items).toBe(1);

    // The search beside the list reads a _ as an underscore: in place of one
    // of the handle's letters it finds nobody, where it once matched any
    // character and found this block.
    const search = async (q: string) => {
      const response = await request.get(
        "/api/v1/social/blocks?q=" + encodeURIComponent(q),
        { headers: bearer(key.token) },
      );
      expect(response.status(), q).toBe(200);
      return (await response.json()).page.total_items;
    };
    expect(await search(other.username)).toBe(1);
    expect(await search("_" + other.username.slice(1))).toBe(0);

    // The other side cannot see it. Being blocked is not a thing an account is
    // told, and no key changes that.
    const theirs = await request.get("/api/v1/social/blocks", {
      headers: bearer(otherKey.token),
    });
    expect((await theirs.json()).page.total_items).toBe(0);

    const itself = await request.put(
      `/api/v1/social/blocks/${owner.username}`,
      { headers: bearer(key.token) },
    );
    expect(itself.status()).toBe(400);

    const undone = await request.delete(
      `/api/v1/social/blocks/${other.username}`,
      { headers: bearer(key.token) },
    );
    expect(undone.status()).toBe(200);
    const cleared = await request.get("/api/v1/social/blocks", {
      headers: bearer(key.token),
    });
    expect((await cleared.json()).page.total_items).toBe(0);
  });

  test("the catalog answers a search and a single game", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apicat");
    const key = await issueApiKey(owner, ["catalog.read"]);

    const search = await request.get("/api/v1/games?q=e2e", {
      headers: bearer(key.token),
    });
    expect(search.status()).toBe(200);
    const found = await search.json();
    expect(found.page.size).toBe(24);
    expect(Array.isArray(found.data)).toBe(true);
    // The credit a card prints under the name, with the page it links to:
    // the fixture games' developer, never their publisher. Checked on a list
    // that has games in it, or the loop below would pass on an empty answer.
    const credit = { name: "uloggd E2E", slug: "uloggd-e2e" };
    expect(found.data.length).toBeGreaterThan(0);
    for (const game of found.data)
      expect(game.primary_company, game.slug).toEqual(credit);

    const one = await request.get("/api/v1/games/e2e-game-1", {
      headers: bearer(key.token),
    });
    expect(one.status()).toBe(200);
    const game = (await one.json()).data;
    expect(game.slug).toBe("e2e-game-1");
    expect(game.primary_company).toEqual(credit);

    // The same account, which has nothing, answering its own collections. An
    // empty page is an answer and not a missing one: a client that read 200
    // with nothing in it as a failure would break on every new account.
    const wider = await issueApiKey(owner, ["screenshots.read", "social.read"]);
    for (const path of ["/api/v1/screenshots", "/api/v1/social/followers"]) {
      const response = await request.get(path, {
        headers: bearer(wider.token),
      });
      expect(response.status(), path).toBe(200);
      const body = await response.json();
      expect(body.data, path).toEqual([]);
      expect(body.page.total_items, path).toBe(0);
      expect(body.page.has_more, path).toBe(false);
    }
  });

  test("a people search looks for what was typed, an underscore included", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const person = await account("apifind");
    const key = await issueApiKey(person, ["profile.read"]);
    const find = async (q: string) => {
      const response = await request.get(
        "/api/v1/search/people?q=" + encodeURIComponent(q),
        { headers: bearer(key.token) },
      );
      expect(response.status(), q).toBe(200);
      return (await response.json()) as {
        data: { username: string }[];
        total: number;
      };
    };
    const exact = await find(person.username);
    expect(exact.data.map((row) => row.username)).toContain(person.username);
    // The handle with an underscore put inside it. Deleted, as the guard for
    // a filter string this query no longer is once did, it was the handle
    // again and found this account; escaped, it asks for an underscore that
    // no handle here has.
    const split = person.username.slice(0, 6) + "_" + person.username.slice(6);
    expect((await find(split)).total).toBe(0);
  });

  test("the catalog filters by the asker's own games, only with library.read, and nobody keeps the answer", async ({
    request,
    context,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apishelf");
    const stranger = await account("apishelfx");
    await giveLibrary(owner, [
      { game: 1, status: "COMPLETED" },
      { game: 2, status: "PLAYING" },
      { game: 3, status: "BACKLOG" },
    ]);
    await giveIgnoredGames(owner, [4]);
    await giveLibrary(stranger, [{ game: 5, status: "COMPLETED" }]);

    // Nobody at all is refused, rather than answered with an empty shelf
    // that would look like a result.
    const anonymous = await request.get("/api/v1/games?played=1");
    expect(anonymous.status()).toBe(401);
    expect((await anonymous.json()).error.code).toBe("unauthorized");

    // A key for the catalogue alone may not read its owner's shelves, and
    // says which scope it lacked; it still searches the public catalogue.
    const catalogOnly = await issueApiKey(owner, ["catalog.read"]);
    const refused = await request.get("/api/v1/games?library=1", {
      headers: bearer(catalogOnly.token),
    });
    expect(refused.status()).toBe(403);
    const refusal = await refused.json();
    expect(refusal.error.code).toBe("insufficient_scope");
    expect(refusal.error.scope).toBe("library.read");
    expect(
      (
        await request.get("/api/v1/games?q=e2e", {
          headers: bearer(catalogOnly.token),
        })
      ).status(),
    ).toBe(200);

    const key = await issueApiKey(owner, ["catalog.read", "library.read"]);
    const found = async (path: string, token = key.token) => {
      const response = await request.get(path, { headers: bearer(token) });
      expect(response.status(), path).toBe(200);
      // About one account: neither the browser nor anything between keeps it.
      expect(response.headers()["cache-control"], path).toBe(
        "private, no-store",
      );
      const body = await response.json();
      return new Set(body.data.map((game: { id: number }) => game.id));
    };
    expect(await found("/api/v1/games?library=1")).toEqual(
      new Set([900_001, 900_002, 900_003]),
    );
    expect(await found("/api/v1/games?played=1")).toEqual(new Set([900_001]));
    expect(await found("/api/v1/games?library=1&unplayed=1")).toEqual(
      new Set([900_002, 900_003]),
    );
    // Games 01 to 09, less the one played and the one ignored. The stranger's
    // finished game 5 is still there: nobody else's shelf filters this one.
    expect(
      await found("/api/v1/games?q=E2E%20Game%200&unplayed=1&hideIgnored=1"),
    ).toEqual(
      new Set([900_002, 900_003, 900_005, 900_006, 900_007, 900_008, 900_009]),
    );
    // And the stranger's own key reads the stranger's shelf, not the owner's.
    const theirs = await issueApiKey(stranger, [
      "catalog.read",
      "library.read",
    ]);
    expect(await found("/api/v1/games?played=1", theirs.token)).toEqual(
      new Set([900_005]),
    );

    // The site's own session, which holds every scope, reads the same.
    await signIn(context, owner);
    const session = await context.request.get("/api/v1/games?played=1");
    expect(session.status()).toBe(200);
    expect(session.headers()["cache-control"]).toBe("private, no-store");
    expect(
      new Set(
        (await session.json()).data.map((game: { id: number }) => game.id),
      ),
    ).toEqual(new Set([900_001]));
  });

  test("a profile reads back what was written to it", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiprof");
    const key = await issueApiKey(owner, ["profile.read", "profile.write"]);

    const before = await request.get("/api/v1/profile", {
      headers: bearer(key.token),
    });
    expect(before.status()).toBe(200);
    expect((await before.json()).data.username).toBe(owner.username);

    const changed = await request.patch("/api/v1/profile", {
      headers: bearer(key.token),
      data: { bio: "written by a key", pronouns: "they/them" },
    });
    expect(changed.status()).toBe(200);

    // The fields left out have to survive, because the function underneath
    // takes the whole set and would clear anything not sent back.
    const after = await request.get("/api/v1/profile", {
      headers: bearer(key.token),
    });
    const profile = (await after.json()).data;
    expect(profile.bio).toBe("written by a key");
    expect(profile.pronouns).toBe("they/them");
    expect(profile.display_name).toBe(`E2E apiprof`);
  });

  test("a list is made, read, renamed and removed", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apilist");
    const key = await issueApiKey(owner, ["lists.read", "lists.write"]);

    const made = await request.post("/api/v1/lists", {
      headers: bearer(key.token),
      data: { name: "Before", description: "a description" },
    });
    const list = (await made.json()).data;

    const listed = await request.get("/api/v1/lists", {
      headers: bearer(key.token),
    });
    expect((await listed.json()).page.total_items).toBe(1);

    // Reachable by its public id as well as its own, and carrying whether the
    // reader may write to it.
    const byPublicId = await request.get(`/api/v1/lists/${list.public_id}`, {
      headers: bearer(key.token),
    });
    expect(byPublicId.status()).toBe(200);
    const read = (await byPublicId.json()).data;
    expect(read.id).toBe(list.id);
    expect(read.owned).toBe(true);
    expect(read.items).toEqual([]);

    const renamed = await request.patch(`/api/v1/lists/${list.id}`, {
      headers: bearer(key.token),
      data: { name: "After" },
    });
    expect((await renamed.json()).data.name).toBe("After");
    // What was not sent keeps its value.
    expect(
      (
        await (
          await request.get(`/api/v1/lists/${list.id}`, {
            headers: bearer(key.token),
          })
        ).json()
      ).data.description,
    ).toBe("a description");

    const removed = await request.delete(`/api/v1/lists/${list.id}`, {
      headers: bearer(key.token),
    });
    expect(removed.status()).toBe(200);
    const gone = await request.get("/api/v1/lists", {
      headers: bearer(key.token),
    });
    expect((await gone.json()).page.total_items).toBe(0);
  });

  test("a session is logged, changed and removed", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apidiary");
    const key = await issueApiKey(owner, ["journal.read", "journal.write"]);

    const logged = await request.post("/api/v1/journal/entries", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_021,
        game_slug: "e2e-game-21",
        minutes: 45,
        note: "first sitting",
        played_on: "2026-01-04",
      },
    });
    expect(logged.status()).toBe(201);
    const entry = (await logged.json()).data;
    expect(entry.minutes).toBe(45);

    const listed = await request.get("/api/v1/journal/entries", {
      headers: bearer(key.token),
    });
    expect((await listed.json()).page.total_items).toBe(1);

    const changed = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(key.token),
      data: { minutes: 90 },
    });
    expect(changed.status()).toBe(200);
    const after = (await changed.json()).data;
    expect(after.minutes).toBe(90);
    expect(after.note).toBe("first sitting");

    const removed = await request.delete(
      `/api/v1/journal/entries/${entry.id}`,
      { headers: bearer(key.token) },
    );
    expect(removed.status()).toBe(200);
    const gone = await request.get("/api/v1/journal/entries", {
      headers: bearer(key.token),
    });
    expect((await gone.json()).page.total_items).toBe(0);
  });

  test("a calendar of days, and the fields a session gained", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apidays");
    const key = await issueApiKey(owner, ["journal.read", "journal.write"]);

    const journey = await request.post("/api/v1/journal/journeys", {
      headers: bearer(key.token),
      data: { igdb_id: 900_013, game_slug: "e2e-game-13", title: "First run" },
    });
    const journeyId = (await journey.json()).data.id;

    const marked = await request.put("/api/v1/journal/days", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_013,
        game_slug: "e2e-game-13",
        days: ["2026-09-01", "2026-09-02"],
        journey_id: journeyId,
      },
    });
    expect(marked.status(), await marked.text()).toBe(200);
    expect((await marked.json()).data.added).toBe(2);

    // A day already covered is left alone rather than refused, so asking again
    // changes nothing and says so.
    const again = await request.put("/api/v1/journal/days", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_013,
        game_slug: "e2e-game-13",
        days: ["2026-09-01"],
        journey_id: journeyId,
      },
    });
    expect((await again.json()).data.added).toBe(0);

    const future = await request.put("/api/v1/journal/days", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_013,
        game_slug: "e2e-game-13",
        days: ["2999-01-01"],
      },
    });
    expect(future.status()).toBe(400);

    // A session carries a clock time and a journey now, and neither could be
    // set through this route before.
    const logged = await request.post("/api/v1/journal/entries", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_013,
        game_slug: "e2e-game-13",
        played_on: "2026-09-03",
        started_at: "21:30",
        minutes: 45,
        journey_id: journeyId,
        comments_scope: "NOBODY",
      },
    });
    expect(logged.status(), await logged.text()).toBe(201);
    const entry = (await logged.json()).data;
    expect(entry.started_at).toBe("21:30:00");
    expect(entry.journey_id).toBe(journeyId);

    const hidden = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(key.token),
      data: { sensitive: true, started_at: "08:05:00" },
    });
    expect(hidden.status(), await hidden.text()).toBe(200);
    const changed = (await hidden.json()).data;
    expect(changed.sensitive).toBe(true);
    expect(changed.started_at).toBe("08:05:00");
    expect(changed.comments_scope).toBe("NOBODY");

    const swept = await request.delete(
      `/api/v1/journal/days?igdb_id=900013&days=2026-09-01,2026-09-02&journey_id=${journeyId}`,
      { headers: bearer(key.token) },
    );
    expect(swept.status(), await swept.text()).toBe(200);
    expect((await swept.json()).data.removed).toBe(2);

    const left = await request.get("/api/v1/journal/entries", {
      headers: bearer(key.token),
    });
    const days = ((await left.json()).data as { played_on: string }[]).map(
      (one) => one.played_on,
    );
    expect(days).toEqual(["2026-09-03"]);
  });

  test("a session is never dated before its game came out", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apirelease");
    const stranger = await account("apireleaseb");
    const key = await issueApiKey(owner, ["journal.read", "journal.write"]);
    const theirs = await issueApiKey(stranger, ["journal.write"]);
    // E2E Game 61 came out on 2025-06-15 (src/integrations/igdb/igdb-e2e.ts),
    // so the first day a session of it may have is the 14th, a day of grace
    // for the time zones east of UTC.
    const game = { igdb_id: 900_061, game_slug: "e2e-game-61" };
    const refusal = {
      code: "invalid_request",
      message:
        "A session cannot be dated before the game came out (2025-06-15).",
      reason: "before_release",
      release_date: "2025-06-15",
    };

    const early = await request.post("/api/v1/journal/entries", {
      headers: bearer(key.token),
      data: { ...game, played_on: "2025-06-13" },
    });
    expect(early.status(), await early.text()).toBe(400);
    expect((await early.json()).error).toEqual({
      ...refusal,
      field: "played_on",
    });

    const grace = await request.post("/api/v1/journal/entries", {
      headers: bearer(key.token),
      data: { ...game, played_on: "2025-06-14", minutes: 30 },
    });
    expect(grace.status(), await grace.text()).toBe(201);
    const entry = (await grace.json()).data;

    const moved = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(key.token),
      data: { played_on: "2025-06-01" },
    });
    expect(moved.status(), await moved.text()).toBe(400);
    expect((await moved.json()).error).toEqual({
      ...refusal,
      field: "played_on",
    });

    // The refused move was rolled back, and a change that leaves the dates
    // alone goes through.
    const timed = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(key.token),
      data: { minutes: 60 },
    });
    expect(timed.status(), await timed.text()).toBe(200);
    const kept = (await timed.json()).data;
    expect(kept.played_on).toBe("2025-06-14");
    expect(kept.minutes).toBe(60);

    // Somebody else's public session is not theirs to move, and the answer is
    // the one it always was: not found, without the game's release.
    const foreign = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(theirs.token),
      data: { played_on: "2025-06-01" },
    });
    expect(foreign.status(), await foreign.text()).toBe(404);
    expect((await foreign.json()).error.reason).toBeUndefined();

    // A session dated before the rule existed stays, and keeps taking every
    // edit that leaves its dates as they are, the way the website sends one.
    await fixtureQuery(
      owner,
      `update public.diary_entries set played_on = '2025-06-01'
        where profile_id = $1 and id = $2`,
      [owner.id, entry.id],
    );
    const noted = await request.patch(`/api/v1/journal/entries/${entry.id}`, {
      headers: bearer(key.token),
      data: { played_on: "2025-06-01", ended_on: null, note: "an old one" },
    });
    expect(noted.status(), await noted.text()).toBe(200);
    expect((await noted.json()).data.played_on).toBe("2025-06-01");

    const stroke = await request.put("/api/v1/journal/days", {
      headers: bearer(key.token),
      data: { ...game, days: ["2025-06-10"] },
    });
    expect(stroke.status(), await stroke.text()).toBe(400);
    expect((await stroke.json()).error).toEqual({ ...refusal, field: "days" });

    // E2E Game 60 comes out a year from the day the harness started, so the
    // timer has nothing to time yet.
    const timer = await request.post("/api/v1/journal/sessions", {
      headers: bearer(key.token),
      data: { igdb_id: 900_060, game_slug: "e2e-game-60" },
    });
    expect(timer.status(), await timer.text()).toBe(400);
    const refused = (await timer.json()).error;
    expect(refused.reason).toBe("before_release");
    expect(refused.field).toBe("igdb_id");
  });

  test("a play session's note is held to the journal's 1000", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apinote");
    const key = await issueApiKey(owner, ["journal.read", "journal.write"]);
    const tooLong = {
      code: "invalid_request",
      message: "note must be text of at most 1000 characters.",
    };

    // Closing writes the note into the entry's own column, which once made
    // a note past 1000 an internal error here rather than a field to fix.
    const opened = await request.post("/api/v1/journal/sessions", {
      headers: bearer(key.token),
      data: { igdb_id: 900_021, game_slug: "e2e-game-21" },
    });
    expect(opened.status(), await opened.text()).toBe(201);
    const session = (await opened.json()).data;

    const long = await request.patch(`/api/v1/journal/sessions/${session.id}`, {
      headers: bearer(key.token),
      data: { minutes: 30, note: "a".repeat(1001) },
    });
    expect(long.status(), await long.text()).toBe(400);
    expect((await long.json()).error).toEqual(tooLong);

    // Refused before the database, so the session is still open to close.
    const closed = await request.patch(
      `/api/v1/journal/sessions/${session.id}`,
      {
        headers: bearer(key.token),
        data: { minutes: 30, note: "a".repeat(1000) },
      },
    );
    expect(closed.status(), await closed.text()).toBe(200);
    expect((await closed.json()).data.note).toHaveLength(1000);

    const longer = await request.patch(
      `/api/v1/journal/entries/${session.id}`,
      {
        headers: bearer(key.token),
        data: { note: "b".repeat(1001) },
      },
    );
    expect(longer.status(), await longer.text()).toBe(400);
    expect((await longer.json()).error).toEqual(tooLong);

    const rewritten = await request.patch(
      `/api/v1/journal/entries/${session.id}`,
      { headers: bearer(key.token), data: { note: "b".repeat(1000) } },
    );
    expect(rewritten.status(), await rewritten.text()).toBe(200);
    expect((await rewritten.json()).data.note).toBe("b".repeat(1000));
  });

  test("a journey is started, renamed and removed", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apijour");
    const key = await issueApiKey(owner, ["journal.read", "journal.write"]);

    const nameless = await request.post("/api/v1/journal/journeys", {
      headers: bearer(key.token),
      data: { igdb_id: 900_022, game_slug: "e2e-game-22" },
    });
    expect(nameless.status()).toBe(400);

    const started = await request.post("/api/v1/journal/journeys", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_022,
        game_slug: "e2e-game-22",
        title: "First run",
      },
    });
    expect(started.status()).toBe(201);
    const journey = (await started.json()).data;

    const listed = await request.get("/api/v1/journal/journeys", {
      headers: bearer(key.token),
    });
    expect((await listed.json()).page.total_items).toBe(1);

    const renamed = await request.patch(
      `/api/v1/journal/journeys/${journey.id}`,
      { headers: bearer(key.token), data: { title: "Second run" } },
    );
    expect((await renamed.json()).data.title).toBe("Second run");

    // A date and a state set, listed with the run, then emptied through
    // `clear`; one field cannot be set and cleared at once.
    const dated = await request.patch(
      `/api/v1/journal/journeys/${journey.id}`,
      {
        headers: bearer(key.token),
        data: { started_on: "2026-01-02", status: "PLAYING" },
      },
    );
    expect((await dated.json()).data.started_on).toBe("2026-01-02");
    const relisted = await request.get("/api/v1/journal/journeys", {
      headers: bearer(key.token),
    });
    expect((await relisted.json()).data[0].started_on).toBe("2026-01-02");
    const cleared = await request.patch(
      `/api/v1/journal/journeys/${journey.id}`,
      {
        headers: bearer(key.token),
        data: { clear: ["started_on", "status"] },
      },
    );
    const clearedRun = (await cleared.json()).data;
    expect(clearedRun.started_on).toBeNull();
    expect(clearedRun.status).toBeNull();
    const both = await request.patch(`/api/v1/journal/journeys/${journey.id}`, {
      headers: bearer(key.token),
      data: { started_on: "2026-01-02", clear: ["started_on"] },
    });
    expect(both.status()).toBe(400);
    const unknown = await request.patch(
      `/api/v1/journal/journeys/${journey.id}`,
      { headers: bearer(key.token), data: { clear: ["title"] } },
    );
    expect(unknown.status()).toBe(400);

    const removed = await request.delete(
      `/api/v1/journal/journeys/${journey.id}`,
      { headers: bearer(key.token) },
    );
    expect(removed.status()).toBe(200);
  });

  test("a review is written, changed, read and removed", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apirev");
    const key = await issueApiKey(owner, ["reviews.read", "reviews.write"]);

    const written = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_023,
        game_slug: "e2e-game-23",
        title: "Before",
        content: "Some words about it.",
        rating: 90,
        rating_mode: "score_100",
      },
    });
    expect(written.status()).toBe(201);
    const review = (await written.json()).data;
    expect(review.rating).toBe(90);

    const listed = await request.get("/api/v1/reviews", {
      headers: bearer(key.token),
    });
    expect((await listed.json()).page.total_items).toBe(1);

    const changed = await request.patch(`/api/v1/reviews/${review.id}`, {
      headers: bearer(key.token),
      data: { title: "After" },
    });
    expect(changed.status()).toBe(200);
    const after = (await changed.json()).data;
    expect(after.title).toBe("After");
    // Everything not sent keeps its value, which is the whole point of the
    // read the update does before it writes.
    expect(after.content).toBe("Some words about it.");
    expect(after.rating).toBe(90);

    const removed = await request.delete(`/api/v1/reviews/${review.id}`, {
      headers: bearer(key.token),
    });
    expect(removed.status()).toBe(200);
    const gone = await request.get("/api/v1/reviews", {
      headers: bearer(key.token),
    });
    expect((await gone.json()).page.total_items).toBe(0);
  });

  test("a conversation, on a post and on a profile alike", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apitalk");
    const key = await issueApiKey(owner, [
      "reviews.write",
      "comments.read",
      "comments.write",
      "likes.write",
    ]);

    const review = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_017,
        game_slug: "e2e-game-17",
        content: "Something to reply to.",
        rating: 80,
        rating_mode: "score_100",
      },
    });
    expect(review.status(), await review.text()).toBe(201);
    const reviewId = (await review.json()).data.id;

    const said = await request.post("/api/v1/comments", {
      headers: bearer(key.token),
      data: { on: "review", id: reviewId, body: "First." },
    });
    expect(said.status(), await said.text()).toBe(201);
    const first = (await said.json()).data;
    const commentId = first.id;
    expect(first).toMatchObject({
      contains_spoilers: false,
      author_spoilers: false,
      staff_spoilers: false,
    });

    // The author marks their own reply as a spoiler as they write it.
    const reply = await request.post("/api/v1/comments", {
      headers: bearer(key.token),
      data: {
        on: "review",
        id: reviewId,
        body: "Answering myself.",
        parent_id: commentId,
        contains_spoilers: true,
      },
    });
    expect(reply.status(), await reply.text()).toBe(201);
    const replyId = (await reply.json()).data.id;
    expect((await reply.json()).data).toMatchObject({
      contains_spoilers: true,
      author_spoilers: true,
      staff_spoilers: false,
    });
    const notABoolean = await request.post("/api/v1/comments", {
      headers: bearer(key.token),
      data: {
        on: "review",
        id: reviewId,
        body: "Words.",
        contains_spoilers: "yes",
      },
    });
    expect(notABoolean.status()).toBe(400);

    const listed = await request.get(
      `/api/v1/comments?on=review&id=${reviewId}`,
      { headers: bearer(key.token) },
    );
    expect(listed.status()).toBe(200);
    const rows = (await listed.json()).data as {
      id: string;
      body: string;
      parent_id: string | null;
      contains_spoilers: boolean;
      removed_by_staff: boolean;
    }[];
    expect(rows).toHaveLength(2);
    expect(rows[0].body).toBe("First.");
    expect(rows[1].parent_id).toBe(commentId);
    // The first carries no flag; the reply its author's mark, apart from
    // staff's.
    expect(rows[0]).toMatchObject({
      contains_spoilers: false,
      removed_by_staff: false,
    });
    expect(rows[1]).toMatchObject({
      contains_spoilers: true,
      author_spoilers: true,
      staff_spoilers: false,
    });

    // The id alone is enough: the route finds which of the two tables it is in.
    const edited = await request.patch(`/api/v1/comments/${commentId}`, {
      headers: bearer(key.token),
      data: { body: "First, rewritten." },
    });
    expect(edited.status(), await edited.text()).toBe(200);
    expect((await edited.json()).data.body).toBe("First, rewritten.");

    // An edit that does not name the mark keeps it, and one that does
    // changes the author's alone.
    const kept = await request.patch(`/api/v1/comments/${replyId}`, {
      headers: bearer(key.token),
      data: { body: "Answering myself, again." },
    });
    expect(kept.status(), await kept.text()).toBe(200);
    expect((await kept.json()).data.contains_spoilers).toBe(true);
    const unmarked = await request.patch(`/api/v1/comments/${replyId}`, {
      headers: bearer(key.token),
      data: { body: "Answering myself, again.", contains_spoilers: false },
    });
    expect((await unmarked.json()).data).toMatchObject({
      contains_spoilers: false,
      author_spoilers: false,
    });
    // A moderator's mark is not the author's to clear.
    await fixtureQuery(
      owner,
      "update public.content_comments set staff_spoilers = true where author_id = $1 and id = $2",
      [owner.id, commentId],
    );
    const staffMarked = await request.patch(`/api/v1/comments/${commentId}`, {
      headers: bearer(key.token),
      data: { body: "First, rewritten.", contains_spoilers: false },
    });
    expect(staffMarked.status(), await staffMarked.text()).toBe(200);
    expect((await staffMarked.json()).data).toMatchObject({
      contains_spoilers: true,
      author_spoilers: false,
      staff_spoilers: true,
    });

    const liked = await request.post("/api/v1/likes", {
      headers: bearer(key.token),
      data: { on: "content_comment", id: commentId },
    });
    expect(liked.status(), await liked.text()).toBe(200);
    expect((await liked.json()).data).toMatchObject({
      liked: true,
      like_count: 1,
    });

    // The same call turns it back over, which is the whole shape of it.
    const unliked = await request.post("/api/v1/likes", {
      headers: bearer(key.token),
      data: { on: "content_comment", id: commentId },
    });
    expect((await unliked.json()).data).toMatchObject({
      liked: false,
      like_count: 0,
    });

    // A reply under a profile is the same resource, addressed by name.
    const onProfile = await request.post("/api/v1/comments", {
      headers: bearer(key.token),
      data: { on: "profile", id: owner.username, body: "On my own wall." },
    });
    expect(onProfile.status(), await onProfile.text()).toBe(201);
    const wallId = (await onProfile.json()).data.id;

    const wall = await request.get(
      `/api/v1/comments?on=profile&id=${owner.username}`,
      { headers: bearer(key.token) },
    );
    const onWall = (await wall.json()).data;
    expect(onWall).toHaveLength(1);
    expect(onWall[0]).toMatchObject({
      contains_spoilers: false,
      removed_by_staff: false,
    });
    // The author's mark works the same on a profile's wall.
    const wallMarked = await request.patch(`/api/v1/comments/${wallId}`, {
      headers: bearer(key.token),
      data: { body: "On my own wall.", contains_spoilers: true },
    });
    expect(wallMarked.status(), await wallMarked.text()).toBe(200);
    const markedWall = (
      await (
        await request.get(`/api/v1/comments?on=profile&id=${owner.username}`, {
          headers: bearer(key.token),
        })
      ).json()
    ).data;
    expect(markedWall[0]).toMatchObject({
      contains_spoilers: true,
      author_spoilers: true,
      staff_spoilers: false,
    });

    const goneWall = await request.delete(`/api/v1/comments/${wallId}`, {
      headers: bearer(key.token),
    });
    expect(goneWall.status()).toBe(200);
    const gone = await request.delete(`/api/v1/comments/${commentId}`, {
      headers: bearer(key.token),
    });
    expect(gone.status()).toBe(200);

    // A comment with a reply stays as a tombstone, and its author deleting
    // it is not moderation removing it.
    const afterDelete = await request.get(
      `/api/v1/comments?on=review&id=${reviewId}`,
      { headers: bearer(key.token) },
    );
    const tombstone = (
      (await afterDelete.json()).data as {
        id: string;
        body: string;
        deleted_at: string | null;
        removed_by_staff: boolean;
      }[]
    ).find((row) => row.id === commentId);
    expect(tombstone).toMatchObject({ body: "", removed_by_staff: false });
    expect(tombstone?.deleted_at).toBeTruthy();

    const missing = await request.delete(`/api/v1/comments/${commentId}`, {
      headers: bearer(key.token),
    });
    expect(missing.status()).toBe(404);
  });

  test("one comment opens with its chain, its replies and its item, by uuid or public id", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apione");
    const stranger = await account("apionex");
    const key = await issueApiKey(owner, [
      "reviews.write",
      "comments.read",
      "comments.write",
    ]);
    const noScope = await issueApiKey(owner, ["reviews.read"]);
    const strangerKey = await issueApiKey(stranger, ["comments.read"]);

    const posted = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_033,
        game_slug: "e2e-game-33",
        content: "A thread to open.",
        rating: 60,
        rating_mode: "score_100",
      },
    });
    expect(posted.status(), await posted.text()).toBe(201);
    const review = (await posted.json()).data as {
      id: string;
      public_id: string;
    };

    type Row = {
      id: string;
      public_id: string;
      parent_id: string | null;
      body: string;
      deleted_at: string | null;
    };
    const say = async (
      on: string,
      id: string,
      body: string,
      parent?: string,
    ) => {
      const said = await request.post("/api/v1/comments", {
        headers: bearer(key.token),
        data: { on, id, body, parent_id: parent },
      });
      expect(said.status(), await said.text()).toBe(201);
      return (await said.json()).data as Row;
    };
    const root = await say("review", review.id, "The root.");
    const middle = await say("review", review.id, "In between.", root.id);
    const focal = await say("review", review.id, "This one.", middle.id);
    const reply = await say("review", review.id, "Below it.", focal.id);
    const below = await say("review", review.id, "Further down.", reply.id);
    await say("review", review.id, "Another thread.");

    const open = async (id: string, headers = bearer(key.token)) =>
      request.get(`/api/v1/comments/${id}`, { headers });
    const byUuid = await open(focal.id);
    expect(byUuid.status(), await byUuid.text()).toBe(200);
    const one = await byUuid.json();
    expect(one.data).toMatchObject({
      id: focal.id,
      public_id: focal.public_id,
      body: "This one.",
      on: "review",
      gif: null,
    });
    expect(typeof one.data.like_count).toBe("number");
    expect(one.ancestors.map((row: Row) => row.id)).toEqual([
      root.id,
      middle.id,
    ]);
    expect(one.replies.map((row: Row) => row.id)).toEqual([reply.id, below.id]);
    // What POST takes to answer there, and the item's own page.
    expect(one.target).toMatchObject({
      on: "review",
      id: review.id,
      public_id: review.public_id,
      path: `review/${review.public_id}`,
      variant: null,
      game: { igdb_id: 900_033 },
      comments_scope: "EVERYONE",
      author: { id: owner.id, username: owner.username },
      viewer_follows_author: false,
    });
    expect(one.target.title).toBe(one.target.game.name);

    // The links' public id finds the same comment.
    const byPublicId = await open(focal.public_id);
    expect(byPublicId.status(), await byPublicId.text()).toBe(200);
    expect((await byPublicId.json()).data.id).toBe(focal.id);

    // A visitor reads a public review's comment; a key needs comments.read.
    const visitor = await request.get(`/api/v1/comments/${focal.public_id}`);
    expect(visitor.status(), await visitor.text()).toBe(200);
    const refused = await open(focal.id, bearer(noScope.token));
    expect(refused.status()).toBe(403);
    expect((await refused.json()).error.code).toBe("insufficient_scope");
    expect((await open("not-a-comment-id", bearer(key.token))).status()).toBe(
      400,
    );
    expect((await open("00000000-0000-4000-8000-000000000000")).status()).toBe(
      404,
    );

    // A removed comment keeps its page and its place in the chain.
    const removed = await request.delete(`/api/v1/comments/${middle.id}`, {
      headers: bearer(key.token),
    });
    expect(removed.status()).toBe(200);
    const after = await (await open(focal.id)).json();
    expect(after.ancestors[1]).toMatchObject({ id: middle.id, body: "" });
    expect(after.ancestors[1].deleted_at).toBeTruthy();
    const tombstone = await open(middle.public_id);
    expect(tombstone.status()).toBe(200);
    const page = await tombstone.json();
    expect(page.data.deleted_at).toBeTruthy();
    expect(page.replies.map((row: Row) => row.id)).toEqual([
      focal.id,
      reply.id,
      below.id,
    ]);

    // A private review's comment is not found by anybody else.
    const hidden = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_034,
        game_slug: "e2e-game-34",
        content: "Only for me.",
        rating: 50,
        rating_mode: "score_100",
        visibility: "PRIVATE",
      },
    });
    expect(hidden.status(), await hidden.text()).toBe(201);
    const secret = await say(
      "review",
      (await hidden.json()).data.id,
      "A note to myself.",
    );
    expect((await open(secret.id)).status()).toBe(200);
    expect(
      (await request.get(`/api/v1/comments/${secret.public_id}`)).status(),
    ).toBe(404);
    expect((await open(secret.id, bearer(strangerKey.token))).status()).toBe(
      404,
    );

    // A wall's comment: its item is the profile, addressed by name.
    const wallRoot = await say("profile", owner.username, "On my wall.");
    const wallReply = await say(
      "profile",
      owner.username,
      "Answering on my wall.",
      wallRoot.id,
    );
    const wall = await open(wallReply.public_id);
    expect(wall.status(), await wall.text()).toBe(200);
    const onWall = await wall.json();
    expect(onWall.data.on).toBe("profile");
    expect(onWall.ancestors.map((row: Row) => row.id)).toEqual([wallRoot.id]);
    expect(onWall.target).toMatchObject({
      on: "profile",
      id: owner.username,
      public_id: null,
      path: `u/${owner.username}`,
      comments_scope: null,
      author: { id: owner.id, username: owner.username },
    });
  });

  test("a comment carries one GIF from KLIPY, or is the GIF alone", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apigif");
    const key = await issueApiKey(owner, [
      "reviews.write",
      "comments.read",
      "comments.write",
    ]);
    const GIF = {
      provider: "klipy",
      slug: "victory-dance",
      title: "Victory dance",
      width: 220,
      height: 124,
      mp4: "https://static.klipy.com/ii/e2e/victory.mp4",
      webp: "https://static1.klipy.com/ii/e2e/victory.webp",
      poster: "https://static2.klipy.com/ii/e2e/victory.jpg",
    };

    const posted = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_035,
        game_slug: "e2e-game-35",
        content: "Answer with a GIF.",
        rating: 70,
        rating_mode: "score_100",
      },
    });
    expect(posted.status(), await posted.text()).toBe(201);
    const reviewId = (await posted.json()).data.id as string;
    const comment = (data: Record<string, unknown>) =>
      request.post("/api/v1/comments", {
        headers: bearer(key.token),
        data: { on: "review", id: reviewId, ...data },
      });

    // A GIF alone is a comment, stored with an empty body.
    const alone = await comment({ gif: GIF });
    expect(alone.status(), await alone.text()).toBe(201);
    const gifOnly = (await alone.json()).data;
    expect(gifOnly).toMatchObject({ body: "", gif: GIF });
    const withWords = (
      await (await comment({ body: "Look.", gif: GIF })).json()
    ).data;
    expect(withWords).toMatchObject({ body: "Look.", gif: GIF });
    const plain = (await (await comment({ body: "No GIF." })).json()).data;
    expect(plain.gif).toBeNull();

    // Only KLIPY's media, in exactly the stored shape; and words or a GIF.
    for (const gif of [
      { ...GIF, mp4: "https://media.example/victory.mp4" },
      { ...GIF, webp: "http://static.klipy.com/ii/e2e/victory.webp" },
      { ...GIF, id: 42 },
      { ...GIF, width: 5000 },
      [GIF, GIF],
      // What jsonb cannot keep: a 400 here, not the database's 500.
      { ...GIF, title: "Victory\u0000dance" },
      { ...GIF, title: "Victory \ud83d" },
    ]) {
      const refused = await comment({ body: "With this.", gif });
      expect(refused.status(), JSON.stringify(gif)).toBe(400);
      expect((await refused.json()).error.code).toBe("invalid_request");
    }
    expect((await comment({})).status()).toBe(400);
    expect((await comment({ body: "   " })).status()).toBe(400);

    const listed = async () =>
      (
        await (
          await request.get(`/api/v1/comments?on=review&id=${reviewId}`, {
            headers: bearer(key.token),
          })
        ).json()
      ).data as {
        id: string;
        body: string;
        gif: unknown;
        deleted_at: string | null;
      }[];
    const rows = await listed();
    expect(rows.find((row) => row.id === gifOnly.id)).toMatchObject({
      body: "",
      gif: GIF,
      deleted_at: null,
    });
    expect(rows.find((row) => row.id === plain.id)?.gif).toBeNull();

    // A rewrite without gif keeps it, null removes it, a GIF replaces it.
    const patch = (id: string, data: Record<string, unknown>) =>
      request.patch(`/api/v1/comments/${id}`, {
        headers: bearer(key.token),
        data,
      });
    const kept = await patch(withWords.id, { body: "Look again." });
    expect(kept.status(), await kept.text()).toBe(200);
    expect((await kept.json()).data.gif).toEqual(GIF);
    const dropped = await patch(withWords.id, {
      body: "Look again.",
      gif: null,
    });
    expect((await dropped.json()).data.gif).toBeNull();
    const swapped = await patch(plain.id, { body: "", gif: GIF });
    expect(swapped.status(), await swapped.text()).toBe(200);
    expect((await swapped.json()).data).toMatchObject({ body: "", gif: GIF });
    // Taking the GIF from a comment with no words would leave it empty.
    const emptied = await patch(gifOnly.id, { body: "", gif: null });
    expect(emptied.status()).toBe(400);

    // Deleting clears the GIF with the words.
    const deleted = await request.delete(`/api/v1/comments/${gifOnly.id}`, {
      headers: bearer(key.token),
    });
    expect(deleted.status()).toBe(200);
    const tombstone = (await listed()).find((row) => row.id === gifOnly.id);
    expect(tombstone).toMatchObject({ body: "", gif: null });
    expect(tombstone?.deleted_at).toBeTruthy();

    // The wall carries it through the profile's social read too.
    const onWall = await request.post("/api/v1/comments", {
      headers: bearer(key.token),
      data: { on: "profile", id: owner.username, gif: GIF },
    });
    expect(onWall.status(), await onWall.text()).toBe(201);
    const wallId = (await onWall.json()).data.id;
    const social = await request.get(
      `/api/v1/profiles/${owner.username}/social`,
    );
    expect(social.status(), await social.text()).toBe(200);
    const wallRow = (
      (await social.json()).data.comments as { id: string; gif: unknown }[]
    ).find((row) => row.id === wallId);
    expect(wallRow?.gif).toEqual(GIF);
  });

  test("a report says it arrived and nothing else", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const reporter = await account("apiflag");
    const subject = await account("apiflagged");
    const key = await issueApiKey(reporter, ["social.write"]);

    const sent = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: {
        on: "PROFILE",
        username: subject.username,
        reason: "SPAM",
        details: "Posting the same thing everywhere.",
      },
    });
    expect(sent.status(), await sent.text()).toBe(201);
    expect((await sent.json()).data.received).toBe(true);

    // One open report per person per thing: the second is a conflict, not a
    // failure, and not a second card in the queue.
    const again = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: { on: "PROFILE", username: subject.username, reason: "HARASSMENT" },
    });
    expect(again.status(), await again.text()).toBe(409);
    expect((await again.json()).error.code).toBe("conflict");

    // A spoiler is something posted; an account is not one.
    const spoiledAccount = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: { on: "PROFILE", username: subject.username, reason: "SPOILER" },
    });
    expect(spoiledAccount.status()).toBe(400);

    // On a post it is accepted, and the same holds for content: a second
    // report on the same list while the first is open is a conflict.
    const subjectKey = await issueApiKey(subject, ["lists.write"]);
    const made = await request.post("/api/v1/lists", {
      headers: bearer(subjectKey.token),
      data: { name: "Ending revealed" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data;
    const spoiler = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: {
        on: "LIST",
        id: list.id,
        username: subject.username,
        reason: "SPOILER",
      },
    });
    expect(spoiler.status(), await spoiler.text()).toBe(201);
    const spoilerAgain = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: {
        on: "LIST",
        id: list.id,
        username: subject.username,
        reason: "VIOLENCE",
      },
    });
    expect(spoilerAgain.status()).toBe(409);

    // OTHER names no rule, so it has to say what is wrong, in at least ten
    // characters. That is checked before the open report above is, so the
    // answer names what is missing rather than the duplicate.
    for (const details of [undefined, "   too short   "]) {
      const vagueOther = await request.post("/api/v1/reports", {
        headers: bearer(key.token),
        data: {
          on: "PROFILE",
          username: subject.username,
          reason: "OTHER",
          ...(details === undefined ? {} : { details }),
        },
      });
      expect(vagueOther.status()).toBe(400);
      expect((await vagueOther.json()).error.message).toMatch(
        /OTHER needs details/,
      );
    }
    const second = await request.post("/api/v1/lists", {
      headers: bearer(subjectKey.token),
      data: { name: "Something else" },
    });
    expect(second.status(), await second.text()).toBe(201);
    const said = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: {
        on: "LIST",
        id: (await second.json()).data.id,
        username: subject.username,
        reason: "OTHER",
        details: "The description links to a scam site.",
      },
    });
    expect(said.status(), await said.text()).toBe(201);

    // Anything that is not a profile has to say what it is about.
    const vague = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: { on: "LIST", username: subject.username, reason: "SPAM" },
    });
    expect(vague.status()).toBe(400);

    const itself = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: { on: "PROFILE", username: reporter.username, reason: "SPAM" },
    });
    expect(itself.status()).toBe(400);

    // There is no read side, on purpose.
    const peek = await request.get("/api/v1/reports", {
      headers: bearer(key.token),
    });
    expect(peek.status()).toBe(405);
  });

  test("a notification arrives resolved, with somewhere to go", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const author = await account("apinote");
    const reader = await account("apinoter");
    const authorKey = await issueApiKey(author, [
      "reviews.write",
      "profile.read",
      "profile.write",
    ]);
    const readerKey = await issueApiKey(reader, [
      "comments.write",
      "likes.write",
    ]);

    const review = await request.post("/api/v1/reviews", {
      headers: bearer(authorKey.token),
      data: {
        igdb_id: 900_029,
        game_slug: "e2e-game-29",
        content: "Worth replying to.",
        rating: 70,
        rating_mode: "score_100",
      },
    });
    const reviewId = (await review.json()).data.id;

    // Somebody else replies, which is what makes a notification exist.
    const said = await request.post("/api/v1/comments", {
      headers: bearer(readerKey.token),
      data: { on: "review", id: reviewId, body: "Replying." },
    });
    expect(said.status(), await said.text()).toBe(201);

    const inbox = await request.get("/api/v1/notifications", {
      headers: bearer(authorKey.token),
    });
    expect(inbox.status(), await inbox.text()).toBe(200);
    const body = await inbox.json();
    const rows = body.data as {
      id: string;
      kind: string;
      read_at: string | null;
      actor: { username: string } | null;
      path: string | null;
      comment_path: string | null;
    }[];
    const item = rows.find((one) => one.kind === "post_comment");
    expect(item).toBeTruthy();
    expect(item?.actor?.username).toBe(reader.username);
    // Resolved, not a bare id: the address of the post plus the anchor.
    expect(item?.path).toMatch(/^review\/[^/]+#comment-[^/]+$/);
    // And the comment's own page, named by the same public id.
    const replied = (await said.json()).data.public_id;
    expect(item?.path?.endsWith(`#comment-${replied}`)).toBe(true);
    expect(item?.comment_path).toBe(`comment/${replied}`);
    expect(item?.read_at).toBeNull();

    const read = await request.patch(`/api/v1/notifications/${item!.id}`, {
      headers: bearer(authorKey.token),
    });
    expect(read.status(), await read.text()).toBe(200);
    const firstTime = (await read.json()).data.read_at;
    expect(firstTime).toBeTruthy();

    // Reading it again does not move the time it was read.
    const again = await request.patch(`/api/v1/notifications/${item!.id}`, {
      headers: bearer(authorKey.token),
    });
    expect((await again.json()).data.read_at).toBe(firstTime);

    // A reply that is a GIF alone has no words to be its title; the item
    // says it carries a GIF, so the sentence can say so rather than end on
    // nothing. The reply with words carries none.
    const pictured = await request.post("/api/v1/comments", {
      headers: bearer(readerKey.token),
      data: {
        on: "review",
        id: reviewId,
        gif: {
          provider: "klipy",
          slug: "victory-dance",
          title: "Victory dance",
          width: 220,
          height: 124,
          mp4: "https://static.klipy.com/ii/e2e/victory.mp4",
          webp: "https://static1.klipy.com/ii/e2e/victory.webp",
          poster: "https://static2.klipy.com/ii/e2e/victory.jpg",
        },
      },
    });
    expect(pictured.status(), await pictured.text()).toBe(201);
    const gifAlone = (await pictured.json()).data.public_id;
    const later = (
      await (
        await request.get("/api/v1/notifications", {
          headers: bearer(authorKey.token),
        })
      ).json()
    ).data as {
      id: string;
      kind: string;
      target_title: string | null;
      comment_path: string | null;
      comment_gif: boolean;
    }[];
    expect(
      later.find((one) => one.comment_path === `comment/${gifAlone}`),
    ).toMatchObject({
      kind: "post_comment",
      target_title: null,
      comment_gif: true,
    });
    expect(later.find((one) => one.id === item!.id)).toMatchObject({
      target_title: "Replying.",
      comment_gif: false,
    });

    const preferred = await request.patch("/api/v1/notifications/preferences", {
      headers: bearer(authorKey.token),
      data: { comments_enabled: false },
    });
    expect(preferred.status(), await preferred.text()).toBe(200);
    expect((await preferred.json()).data.comments_enabled).toBe(false);
    // The switches it was not told about keep what they had.
    expect((await preferred.json()).data.follows_enabled).toBe(true);

    const empty = await request.patch("/api/v1/notifications/preferences", {
      headers: bearer(authorKey.token),
      data: {},
    });
    expect(empty.status()).toBe(400);
  });

  test("the settings that are a column apiece are set and read back", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiprefs");
    const key = await issueApiKey(owner, ["profile.read", "profile.write"]);

    const saved = await request.patch("/api/v1/profile", {
      headers: bearer(key.token),
      data: {
        display_name: "Ada",
        is_private: true,
        profile_visibility: "FOLLOWERS",
        content_comment_scope: "NOBODY",
        profile_comment_scope: "FOLLOWERS",
        custom_cover_scope: "EVERYONE",
        library_visibility: "PRIVATE",
        steam_playing_visible: false,
        twitch_live_visible: false,
        drawer: "a shelf of things",
      },
    });
    expect(saved.status(), await saved.text()).toBe(200);

    const mine = await request.get("/api/v1/profile", {
      headers: bearer(key.token),
    });
    expect(await mine.json()).toMatchObject({
      data: {
        display_name: "Ada",
        is_private: true,
        profile_visibility: "FOLLOWERS",
        content_comment_scope: "NOBODY",
        profile_comment_scope: "FOLLOWERS",
        custom_cover_scope: "EVERYONE",
        library_visibility: "PRIVATE",
        steam_playing_visible: false,
        twitch_live_visible: false,
        drawer: "a shelf of things",
      },
    });

    // A second PATCH that names one field leaves the other nine alone: each
    // goes through its own function, and the ones nobody mentioned are not
    // sent at all.
    const one = await request.patch("/api/v1/profile", {
      headers: bearer(key.token),
      data: { is_private: false },
    });
    expect(one.status()).toBe(200);
    const after = (
      await (
        await request.get("/api/v1/profile", { headers: bearer(key.token) })
      ).json()
    ).data;
    expect(after.is_private).toBe(false);
    expect(after.display_name).toBe("Ada");
    expect(after.content_comment_scope).toBe("NOBODY");
    expect(after.drawer).toBe("a shelf of things");

    // The cover scope is OWN or EVERYONE, and nothing else, whatever the
    // other scopes happen to accept.
    const wrong = await request.patch("/api/v1/profile", {
      headers: bearer(key.token),
      data: { custom_cover_scope: "FOLLOWERS" },
    });
    expect(wrong.status()).toBe(400);
  });

  test("a request to follow a private account is queued, and answered", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const guarded = await account("apigate");
    const asker = await account("apiasker");
    await makePrivate(guarded);
    const theirs = await issueApiKey(guarded, ["social.read", "social.write"]);
    const asking = await issueApiKey(asker, ["social.write"]);

    const asked = await request.put(
      `/api/v1/social/following/${guarded.username}`,
      { headers: bearer(asking.token) },
    );
    expect(asked.status(), await asked.text()).toBe(200);
    expect((await asked.json()).data.requested).toBe(true);

    const queue = await request.get("/api/v1/social/follow-requests", {
      headers: bearer(theirs.token),
    });
    expect(queue.status(), await queue.text()).toBe(200);
    const waiting = (await queue.json()).data as { username: string }[];
    expect(waiting.map((one) => one.username)).toContain(asker.username);

    // The search narrows the same list rather than a copy of it.
    const found = await request.get(
      `/api/v1/social/follow-requests?q=${asker.username.slice(0, 8)}`,
      { headers: bearer(theirs.token) },
    );
    expect((await found.json()).data).toHaveLength(1);

    const accepted = await request.put(
      `/api/v1/social/follow-requests/${asker.username}`,
      { headers: bearer(theirs.token) },
    );
    expect(accepted.status(), await accepted.text()).toBe(200);

    const emptied = await request.get("/api/v1/social/follow-requests", {
      headers: bearer(theirs.token),
    });
    expect((await emptied.json()).data).toHaveLength(0);

    // Answering one that nobody sent is a 404, not a silent success.
    const again = await request.put(
      `/api/v1/social/follow-requests/${asker.username}`,
      { headers: bearer(theirs.token) },
    );
    expect(again.status()).toBe(404);

    const followers = await request.get("/api/v1/social/followers", {
      headers: bearer(theirs.token),
    });
    const names = ((await followers.json()).data as { username: string }[]).map(
      (one) => one.username,
    );
    expect(names).toContain(asker.username);

    // Every waiting request at once: PUT with {"all": true} accepts, DELETE
    // with ?all=true declines, and each says how many. Without `all` both are
    // refused before anything is answered.
    const second = await account("apiaskb");
    const third = await account("apiaskc");
    for (const person of [second, third]) {
      const theirKey = await issueApiKey(person, ["social.write"]);
      const sent = await request.put(
        `/api/v1/social/following/${guarded.username}`,
        { headers: bearer(theirKey.token) },
      );
      expect((await sent.json()).data.requested).toBe(true);
    }
    const bare = await request.put("/api/v1/social/follow-requests", {
      headers: bearer(theirs.token),
      data: {},
    });
    expect(bare.status()).toBe(400);
    const bareDecline = await request.delete("/api/v1/social/follow-requests", {
      headers: bearer(theirs.token),
    });
    expect(bareDecline.status()).toBe(400);
    const readOnly = await issueApiKey(guarded, ["social.read"]);
    const unscoped = await request.put("/api/v1/social/follow-requests", {
      headers: bearer(readOnly.token),
      data: { all: true },
    });
    expect(unscoped.status()).toBe(403);
    expect(
      (
        (
          await (
            await request.get("/api/v1/social/follow-requests", {
              headers: bearer(theirs.token),
            })
          ).json()
        ).data as unknown[]
      ).length,
    ).toBe(2);

    const all = await request.put("/api/v1/social/follow-requests", {
      headers: bearer(theirs.token),
      data: { all: true },
    });
    expect(all.status(), await all.text()).toBe(200);
    expect((await all.json()).data).toEqual({ approved: 2 });

    const latecomer = await account("apiaskd");
    const lateKey = await issueApiKey(latecomer, ["social.write"]);
    await request.put(`/api/v1/social/following/${guarded.username}`, {
      headers: bearer(lateKey.token),
    });
    const declined = await request.delete(
      "/api/v1/social/follow-requests?all=true",
      { headers: bearer(theirs.token) },
    );
    expect(declined.status(), await declined.text()).toBe(200);
    expect((await declined.json()).data).toEqual({ declined: 1 });
    // An empty queue answers 0, not a failure.
    const none = await request.delete(
      "/api/v1/social/follow-requests?all=true",
      { headers: bearer(theirs.token) },
    );
    expect((await none.json()).data).toEqual({ declined: 0 });

    const everyone = (
      (
        await (
          await request.get("/api/v1/social/followers", {
            headers: bearer(theirs.token),
          })
        ).json()
      ).data as { username: string }[]
    ).map((one) => one.username);
    expect(everyone).toEqual(
      expect.arrayContaining([asker.username, second.username, third.username]),
    );
    expect(everyone).not.toContain(latecomer.username);
  });

  test("a tierlist is born with rows, and saved whole", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apitier");
    const key = await issueApiKey(owner, [
      "lists.read",
      "lists.write",
      "library.write",
    ]);
    const S = "11111111-1111-4111-8111-111111111111";
    const A = "22222222-2222-4222-8222-222222222222";

    const made = await request.post("/api/v1/lists", {
      headers: bearer(key.token),
      data: { name: "Best of", kind: "TIERLIST" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data;
    expect(list.kind).toBe("TIERLIST");
    expect(list.tier_shape).toBe("ROWS");
    // A tierlist made by inserting the row alone would have no tiers; the
    // function that creates it seeds five.
    expect(list.ranked).toBe(false);

    // The game has to be in the owner's library: a tierlist places what
    // somebody has, and the database skips anything else rather than storing a
    // row about a game that left.
    await request.post("/api/v1/library", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_031,
        game_slug: "e2e-game-31",
        status: "COMPLETED",
      },
    });
    await request.post(`/api/v1/lists/${list.id}/items`, {
      headers: bearer(key.token),
      data: { igdb_id: 900_031, game_slug: "e2e-game-31" },
    });

    // The tiers carry their own ids, because the items name them and both are
    // rewritten whole on every save.
    const saved = await request.put(`/api/v1/lists/${list.id}/tiers`, {
      headers: bearer(key.token),
      data: {
        tiers: [
          { id: S, label: "S", color: "#e35d6a", position: 0 },
          { id: A, label: "A", color: "#f0883e", position: 1 },
        ],
        items: [
          {
            tier_id: S,
            igdb_id: 900_031,
            game_slug: "e2e-game-31",
            position: 0,
          },
        ],
      },
    });
    expect(saved.status(), await saved.text()).toBe(200);

    const half = await request.put(`/api/v1/lists/${list.id}/tiers`, {
      headers: bearer(key.token),
      data: { tiers: [] },
    });
    expect(half.status()).toBe(400);

    // A plain collection has no tiers to save into, and says so.
    const plain = await request.post("/api/v1/lists", {
      headers: bearer(key.token),
      data: { name: "Just a shelf" },
    });
    const shelf = (await plain.json()).data;
    expect(shelf.kind).toBe("COLLECTION");
    const refused = await request.put(`/api/v1/lists/${shelf.id}/tiers`, {
      headers: bearer(key.token),
      data: { tiers: [], items: [] },
    });
    expect(refused.status()).toBe(400);
  });

  test("a pyramid holds k games in its k-th row, and says why it refuses", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apipyr");
    const key = await issueApiKey(owner, ["lists.read", "lists.write"]);
    const headers = bearer(key.token);

    // Only a tier list has a shape.
    const wrong = await request.post("/api/v1/lists", {
      headers,
      data: { name: "Not a pyramid", kind: "BINGO", tier_shape: "PYRAMID" },
    });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).error.field).toBe("tier_shape");

    const made = await request.post("/api/v1/lists", {
      headers,
      data: {
        name: "Pyramid " + owner.username,
        kind: "TIERLIST",
        tier_shape: "PYRAMID",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const list = (await made.json()).data;
    expect(list.kind).toBe("TIERLIST");
    expect(list.tier_shape).toBe("PYRAMID");

    // Born with five rows, each saying how many games it holds.
    const born = await request.get(`/api/v1/lists/${list.id}/tiers`, {
      headers,
    });
    expect(born.status(), await born.text()).toBe(200);
    const board = (await born.json()).data;
    expect(board.tierShape).toBe("PYRAMID");
    expect(
      (board.tiers as { capacity: number }[]).map((tier) => tier.capacity),
    ).toEqual([1, 2, 3, 4, 5]);
    const tiers = (
      board.tiers as {
        id: string;
        label: string;
        color: string;
        position: number;
      }[]
    ).map(({ id, label, color, position }) => ({ id, label, color, position }));
    const into = (tier: string, games: number[]) =>
      games.map((game, position) => ({
        tier_id: tier,
        igdb_id: 900_000 + game,
        game_slug: `e2e-game-${game}`,
        position,
      }));
    const save = (data: unknown) =>
      request.put(`/api/v1/lists/${list.id}/tiers`, { headers, data });

    // Games from the catalogue, in nobody's library: kept as picks (0142).
    const fits = await save({
      tiers,
      items: [...into(tiers[0].id, [41]), ...into(tiers[1].id, [42, 43])],
    });
    expect(fits.status(), await fits.text()).toBe(200);

    const crowded = await save({ tiers, items: into(tiers[0].id, [41, 42]) });
    expect(crowded.status()).toBe(400);
    expect((await crowded.json()).error.reason).toBe("pyramid_row_full");
    const sixth = await save({
      tiers: [
        ...tiers,
        { id: randomUUID(), label: "E", color: "#8b949e", position: 5 },
      ],
      items: [],
    });
    expect(sixth.status()).toBe(400);
    expect((await sixth.json()).error.reason).toBe("pyramid_rows");

    // A refused save leaves the board as it was.
    const kept = (
      await (
        await request.get(`/api/v1/lists/${list.id}/tiers`, { headers })
      ).json()
    ).data;
    expect(
      (kept.items as { igdbId: number }[])
        .map((item) => item.igdbId)
        .sort((a, b) => a - b),
    ).toEqual([900_041, 900_042, 900_043]);

    // Every list answer says the shape.
    const detail = await request.get(`/api/v1/lists/${list.public_id}`, {
      headers,
    });
    expect((await detail.json()).data.tier_shape).toBe("PYRAMID");
    const mine = (
      await (await request.get("/api/v1/lists", { headers })).json()
    ).data as { id: string; tier_shape: string }[];
    expect(mine.find((one) => one.id === list.id)?.tier_shape).toBe("PYRAMID");
    const found = await request.get(
      `/api/v1/search/lists?kind=TIERLIST&q=${encodeURIComponent("Pyramid " + owner.username)}`,
    );
    expect(found.status(), await found.text()).toBe(200);
    const [preview] = (await found.json()).data;
    expect(preview.tierShape).toBe("PYRAMID");
    // Its miniature is the whole pyramid, the empty rows included.
    expect(preview.tierRows).toHaveLength(5);
  });

  test("a bingo card holds 24 games in its cells, and every reader marks their own", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apibingo");
    const friend = await account("apibingof");
    const reader = await account("apibingor");
    const scopes = ["lists.read", "lists.write"];
    const keyFor = async (person: TestAccount) => ({
      headers: bearer((await issueApiKey(person, scopes)).token),
    });
    const ownerKey = await keyFor(owner);
    const friendKey = await keyFor(friend);
    const readerKey = await keyFor(reader);

    const made = await request.post("/api/v1/lists", {
      ...ownerKey,
      data: { name: "Bingo " + owner.username, kind: "BINGO" },
    });
    expect(made.status(), await made.text()).toBe(201);
    const card = (await made.json()).data;
    expect(card.kind).toBe("BINGO");
    expect(card.tier_shape).toBe("ROWS");
    // A card has cells, not a board.
    expect(
      (await request.get(`/api/v1/lists/${card.id}/tiers`, ownerKey)).status(),
    ).toBe(404);

    const add = (
      key: { headers: Record<string, string> },
      game: number,
      cell?: number,
    ) =>
      request.post(`/api/v1/lists/${card.id}/items`, {
        ...key,
        data: {
          igdb_id: 900_000 + game,
          game_slug: `e2e-game-${game}`,
          ...(cell === undefined ? {} : { cell }),
        },
      });

    // Into the cell chosen, or the first free one.
    const chosen = await add(ownerKey, 1, 7);
    expect(chosen.status(), await chosen.text()).toBe(201);
    const first = (await chosen.json()).data;
    expect(first.cell).toBe(7);
    const next = await add(ownerKey, 2);
    expect(next.status(), await next.text()).toBe(201);
    expect((await next.json()).data.cell).toBe(0);
    const centre = await add(ownerKey, 3, 12);
    expect(centre.status()).toBe(400);
    expect((await centre.json()).error.reason).toBe("invalid_cell");
    const taken = await add(ownerKey, 3, 7);
    expect(taken.status()).toBe(409);
    expect((await taken.json()).error.reason).toBe("cell_taken");

    // A collaborator adds; only the owner moves games between cells.
    const invited = await request.post(
      `/api/v1/lists/${card.id}/collaborators`,
      { ...ownerKey, data: { username: friend.username } },
    );
    expect(invited.status(), await invited.text()).toBe(201);
    const theirs = await add(friendKey, 4, 20);
    expect(theirs.status(), await theirs.text()).toBe(201);
    const their = (await theirs.json()).data;
    const refused = await request.patch(
      `/api/v1/lists/${card.id}/items/${their.id}`,
      { ...friendKey, data: { cell: 1 } },
    );
    expect(refused.status()).toBe(403);
    // Onto a taken cell, the two swap.
    const swapped = await request.patch(
      `/api/v1/lists/${card.id}/items/${their.id}`,
      { ...ownerKey, data: { cell: 7 } },
    );
    expect(swapped.status(), await swapped.text()).toBe(200);
    expect((await swapped.json()).data.cell).toBe(7);
    const after = (
      await (
        await request.get(`/api/v1/lists/${card.public_id}`, ownerKey)
      ).json()
    ).data as { items: { id: string; igdb_id: number; cell: number }[] };
    // In cell order.
    expect(after.items.map((item) => [item.igdb_id, item.cell])).toEqual([
      [900_002, 0],
      [900_004, 7],
      [900_001, 20],
    ]);

    // Up to 24 games; the 25th is refused with a reason.
    for (let game = 5; game <= 25; game += 1) {
      const filled = await add(ownerKey, game);
      expect(filled.status(), await filled.text()).toBe(201);
    }
    const full = await add(ownerKey, 26);
    expect(full.status()).toBe(400);
    expect((await full.json()).error.reason).toBe("card_full");

    // Every reader marks their own card, and sees only their own marks.
    const before = await (
      await request.get(`/api/v1/lists/${card.public_id}`, readerKey)
    ).json();
    expect(before.viewer_marks).toEqual([]);
    const ids = (before.data.items as { id: string }[]).map((item) => item.id);
    expect(ids).toHaveLength(24);
    const marks = `/api/v1/lists/${card.id}/marks`;
    const marked = await request.put(marks, {
      ...readerKey,
      data: { item_ids: [ids[5], ids[0], ids[2]] },
    });
    expect(marked.status(), await marked.text()).toBe(200);
    // Answered in cell order, which is the order the card reads in.
    expect((await marked.json()).data.item_ids).toEqual([
      ids[0],
      ids[2],
      ids[5],
    ]);
    expect(
      (
        await (
          await request.get(`/api/v1/lists/${card.public_id}`, readerKey)
        ).json()
      ).viewer_marks,
    ).toEqual([ids[0], ids[2], ids[5]]);
    // Nobody else sees them, the card's owner included, and a visitor has
    // none to see and nothing to send them with.
    expect(
      (
        await (
          await request.get(`/api/v1/lists/${card.public_id}`, ownerKey)
        ).json()
      ).viewer_marks,
    ).toEqual([]);
    expect(
      (await (await request.get(`/api/v1/lists/${card.public_id}`)).json())
        .viewer_marks,
    ).toEqual([]);
    expect(
      (await request.put(marks, { data: { item_ids: [] } })).status(),
    ).toBe(401);

    // A mark is on a game: it follows the game the owner moves.
    const moved = await request.patch(
      `/api/v1/lists/${card.id}/items/${ids[0]}`,
      { ...ownerKey, data: { cell: 24 } },
    );
    expect(moved.status(), await moved.text()).toBe(200);
    const followed = (
      await (
        await request.get(`/api/v1/lists/${card.public_id}`, readerKey)
      ).json()
    ).viewer_marks as string[];
    expect([...followed].sort()).toEqual([ids[0], ids[2], ids[5]].sort());

    const stranger = await request.put(marks, {
      ...readerKey,
      data: { item_ids: [randomUUID()] },
    });
    expect(stranger.status()).toBe(400);
    expect((await stranger.json()).error.reason).toBe("not_on_card");
    const shelf = await request.post("/api/v1/lists", {
      ...ownerKey,
      data: { name: "Just a shelf" },
    });
    const notACard = await request.put(
      `/api/v1/lists/${(await shelf.json()).data.id}/marks`,
      { ...readerKey, data: { item_ids: [] } },
    );
    expect(notACard.status()).toBe(400);
    expect((await notACard.json()).error.reason).toBe("not_a_card");
    const readOnly = await issueApiKey(reader, ["lists.read"]);
    expect(
      (
        await request.put(marks, {
          headers: bearer(readOnly.token),
          data: { item_ids: [] },
        })
      ).status(),
    ).toBe(403);
    const cleared = await request.put(marks, {
      ...readerKey,
      data: { item_ids: [] },
    });
    expect((await cleared.json()).data.item_ids).toEqual([]);

    // The previews draw the card, and the filters find it as itself.
    const found = await request.get(
      `/api/v1/search/lists?kind=COLLECTION,BINGO&q=${encodeURIComponent("Bingo " + owner.username)}`,
    );
    expect(found.status(), await found.text()).toBe(200);
    const [preview] = (await found.json()).data;
    expect(preview.kind).toBe("BINGO");
    expect(preview.bingoCells).toHaveLength(25);
    expect(preview.bingoCells[12]).toBeNull();
    expect(
      (preview.bingoCells as unknown[]).filter((cell) => cell !== null),
    ).toHaveLength(24);
    const profile = await request.get(
      `/api/v1/profiles/${owner.username}/lists?mode=BINGO`,
    );
    expect(profile.status(), await profile.text()).toBe(200);
    expect(
      ((await profile.json()).data as { id: string }[]).map((one) => one.id),
    ).toEqual([card.id]);

    // A card the reader can no longer see cannot be marked.
    const hidden = await request.patch(`/api/v1/lists/${card.id}`, {
      ...ownerKey,
      data: { visibility: "PRIVATE" },
    });
    expect(hidden.status(), await hidden.text()).toBe(200);
    expect(
      (
        await request.put(marks, { ...readerKey, data: { item_ids: [] } })
      ).status(),
    ).toBe(404);
  });

  test("a list anyone can read is duplicated into a private draft, crediting somebody else's original", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const author = await account("apidupa");
    const copier = await account("apidupc");
    const authorKey = {
      headers: bearer(
        (await issueApiKey(author, ["lists.read", "lists.write"])).token,
      ),
    };
    const copierKey = {
      headers: bearer(
        (await issueApiKey(copier, ["lists.read", "lists.write"])).token,
      ),
    };

    // The author's public pyramid, with games from the catalogue on its
    // board, and a private collection nobody else may read.
    const made = await request.post("/api/v1/lists", {
      ...authorKey,
      data: {
        name: "Template " + author.username,
        description: "Rank them",
        kind: "TIERLIST",
        tier_shape: "PYRAMID",
      },
    });
    expect(made.status(), await made.text()).toBe(201);
    const pyramid = (await made.json()).data;
    const board = (
      await (
        await request.get(`/api/v1/lists/${pyramid.id}/tiers`, authorKey)
      ).json()
    ).data as {
      tiers: { id: string; label: string; color: string; position: number }[];
    };
    const tiers = board.tiers.map(({ id, label, color, position }) => ({
      id,
      label,
      color,
      position,
    }));
    const placed = await request.put(`/api/v1/lists/${pyramid.id}/tiers`, {
      ...authorKey,
      data: {
        tiers,
        items: [
          {
            tier_id: tiers[0].id,
            igdb_id: 900_051,
            game_slug: "e2e-game-51",
            position: 0,
          },
          {
            tier_id: tiers[1].id,
            igdb_id: 900_052,
            game_slug: "e2e-game-52",
            position: 0,
          },
        ],
      },
    });
    expect(placed.status(), await placed.text()).toBe(200);
    const secret = (
      await (
        await request.post("/api/v1/lists", {
          ...authorKey,
          data: { name: "Secret", visibility: "PRIVATE" },
        })
      ).json()
    ).data;

    // A key without lists.write, and nobody at all, are refused.
    const readOnly = await issueApiKey(copier, ["lists.read"]);
    const unscoped = await request.post(
      `/api/v1/lists/${pyramid.id}/duplicate`,
      { headers: bearer(readOnly.token), data: { name: "No" } },
    );
    expect(unscoped.status()).toBe(403);
    expect((await unscoped.json()).error.code).toBe("insufficient_scope");
    expect(
      (
        await request.post(`/api/v1/lists/${pyramid.id}/duplicate`, {
          data: { name: "No" },
        })
      ).status(),
    ).toBe(401);

    // Somebody else's visible list, by its public id, as a template.
    const copied = await request.post(
      `/api/v1/lists/${pyramid.public_id}/duplicate`,
      { ...copierKey, data: { name: `${pyramid.name} (copy)` } },
    );
    expect(copied.status(), await copied.text()).toBe(201);
    const copy = (await copied.json()).data;
    // The shape POST /api/v1/lists answers, and a private draft of the
    // copier's.
    expect(Object.keys(copy).sort()).toEqual(
      [
        "comments_scope",
        "created_at",
        "description",
        "draft",
        "id",
        "kind",
        "name",
        "public_id",
        "ranked",
        "tier_shape",
        "visibility",
      ].sort(),
    );
    expect(copy.id).not.toBe(pyramid.id);
    expect(copy.name).toBe(`${pyramid.name} (copy)`);
    expect(copy.description).toBe("Rank them");
    expect(copy.kind).toBe("TIERLIST");
    expect(copy.tier_shape).toBe("PYRAMID");
    expect(copy.draft).toBe(true);
    expect(copy.visibility).toBe("PRIVATE");

    // Its board came with it, the games in nobody's library included.
    const copiedBoard = (
      await (
        await request.get(`/api/v1/lists/${copy.id}/tiers`, copierKey)
      ).json()
    ).data as { tierShape: string; items: { igdbId: number }[] };
    expect(copiedBoard.tierShape).toBe("PYRAMID");
    expect(
      copiedBoard.items.map((item) => item.igdbId).sort((a, b) => a - b),
    ).toEqual([900_051, 900_052]);

    // The copy credits the original to its owner, and is the copier's.
    const read = (
      await (
        await request.get(`/api/v1/lists/${copy.public_id}`, copierKey)
      ).json()
    ).data;
    expect(read.owned).toBe(true);
    const credit = read.duplicated_from;
    expect(credit.public_id).toBe(pyramid.public_id);
    expect(credit.name).toBe(pyramid.name);
    expect(credit.owner.username).toBe(author.username);
    expect(Object.keys(credit.owner).sort()).toEqual([
      "display_name",
      "username",
    ]);

    // A list the copier may not read is not there at all.
    const hidden = await request.post(`/api/v1/lists/${secret.id}/duplicate`, {
      ...copierKey,
      data: {},
    });
    expect(hidden.status()).toBe(404);
    expect((await hidden.json()).error.code).toBe("not_found");

    // A copy of one's own list credits nobody; with no name it keeps the
    // original's.
    const own = await request.post(`/api/v1/lists/${secret.id}/duplicate`, {
      ...authorKey,
    });
    expect(own.status(), await own.text()).toBe(201);
    const ownCopy = (await own.json()).data;
    expect(ownCopy.name).toBe("Secret");
    expect(ownCopy.kind).toBe("COLLECTION");
    expect(
      (
        await (
          await request.get(`/api/v1/lists/${ownCopy.id}`, authorKey)
        ).json()
      ).data.duplicated_from,
    ).toBeNull();

    // Once the original is gone, so is the credit; the copy stays.
    const removed = await request.delete(
      `/api/v1/lists/${pyramid.id}`,
      authorKey,
    );
    expect(removed.status()).toBe(200);
    const orphan = await request.get(`/api/v1/lists/${copy.id}`, copierKey);
    expect(orphan.status()).toBe(200);
    expect((await orphan.json()).data.duplicated_from).toBeNull();
  });

  test("the wallet answers, and a claim does not pay twice", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiwallet");
    const key = await issueApiKey(owner, ["profile.read", "profile.write"]);

    const first = await request.post("/api/v1/minerals", {
      headers: bearer(key.token),
    });
    expect(first.status(), await first.text()).toBe(200);
    const gained = (await first.json()).data as unknown[];

    // Keyed on the account and the level, so the second call inserts nothing.
    const second = await request.post("/api/v1/minerals", {
      headers: bearer(key.token),
    });
    expect((await second.json()).data).toHaveLength(0);

    const wallet = await request.get("/api/v1/minerals", {
      headers: bearer(key.token),
    });
    expect(wallet.status()).toBe(200);
    const held = (await wallet.json()).data;
    expect(held.grants).toHaveLength(gained.length);
    expect(held.transfers).toEqual([]);

    // An amount that is not a whole number above zero never reaches the
    // database, which is the only place that knows what the sender has.
    const nonsense = await request.post("/api/v1/minerals/transfers", {
      headers: bearer(key.token),
      data: { username: owner.username, items: { QUARTZ: 0 } },
    });
    expect(nonsense.status()).toBe(400);
  });

  test("what the account looked at, and what it is told about", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiseen");
    const key = await issueApiKey(owner, ["profile.read", "profile.write"]);

    const seen = await request.get("/api/v1/history", {
      headers: bearer(key.token),
    });
    expect(seen.status(), await seen.text()).toBe(200);
    expect((await seen.json()).data).toEqual([]);

    const cleared = await request.delete("/api/v1/history", {
      headers: bearer(key.token),
    });
    expect(cleared.status()).toBe(200);
    // The count, not a flat "done": nothing was there to remove.
    expect((await cleared.json()).data.removed).toBe(0);

    const registered = await request.post("/api/v1/notifications/devices", {
      headers: bearer(key.token),
      data: {
        endpoint: `https://push.example/${owner.username}`,
        p256dh: "a-public-key",
        auth: "a-secret",
        device_label: "a test",
      },
    });
    expect(registered.status(), await registered.text()).toBe(201);
    const device = (await registered.json()).data;

    // The same browser re-subscribing returns the same endpoint, so this
    // updates rather than making a second row.
    const again = await request.post("/api/v1/notifications/devices", {
      headers: bearer(key.token),
      data: {
        endpoint: `https://push.example/${owner.username}`,
        p256dh: "a-newer-key",
        auth: "a-secret",
      },
    });
    expect(again.status()).toBe(201);

    const devices = await request.get("/api/v1/notifications/devices", {
      headers: bearer(key.token),
    });
    expect((await devices.json()).data).toHaveLength(1);

    const forgotten = await request.delete(
      `/api/v1/notifications/devices/${device.id}`,
      { headers: bearer(key.token) },
    );
    expect(forgotten.status()).toBe(200);
  });

  test("what is read about somebody else", async ({ request }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apilooker");
    const other = await account("apilooked");
    const key = await issueApiKey(owner, ["social.read", "social.write"]);

    await request.put(`/api/v1/social/following/${other.username}`, {
      headers: bearer(key.token),
    });

    const theirs = await request.get(
      `/api/v1/profiles/${other.username}/connections?tab=followers`,
      { headers: bearer(key.token) },
    );
    expect(theirs.status(), await theirs.text()).toBe(200);
    const rows = (await theirs.json()).data as {
      created_at: string;
      person: { username: string; viewer_follows: boolean };
    }[];
    expect(rows).toHaveLength(1);
    expect(rows[0].person.username).toBe(owner.username);
    // The viewer's own relationship comes back with the row rather than
    // costing a request per card.
    expect(rows[0].person.viewer_follows).toBe(false);

    // The cursor is the created_at of the last row returned.
    const nothingLeft = await request.get(
      `/api/v1/profiles/${other.username}/connections?tab=followers&before=${encodeURIComponent(rows[0].created_at)}`,
      { headers: bearer(key.token) },
    );
    expect((await nothingLeft.json()).data).toHaveLength(0);

    const levels = await request.get(
      `/api/v1/profiles/levels?ids=${owner.id},${other.id}`,
      { headers: bearer(key.token) },
    );
    expect(levels.status(), await levels.text()).toBe(200);
    expect((await levels.json()).data).toHaveLength(2);

    // "Never verified" is an answer, not a refusal.
    const badge = await request.get(
      `/api/v1/profiles/${other.username}/verification`,
      { headers: bearer(key.token) },
    );
    expect(badge.status()).toBe(200);
    expect((await badge.json()).data?.verified_at ?? null).toBeNull();

    // The same read, addressed by id, because that is what a page that already
    // loaded the row is holding.
    const byId = await request.get(
      `/api/v1/profiles/${other.id}/verification`,
      { headers: bearer(key.token) },
    );
    expect(byId.status()).toBe(200);
  });

  test("the account answers its own questions, signed in", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiown");
    const context = await browser.newContext();
    await signIn(context, owner);
    const web = context.request;

    const free = await web.get(
      `/api/v1/account/username?q=${owner.username}zz`,
    );
    expect(free.status(), await free.text()).toBe(200);
    expect((await free.json()).data.available).toBe(true);

    const taken = await web.get(`/api/v1/account/username?q=${owner.username}`);
    expect((await taken.json()).data.available).toBe(false);

    // Not even shaped like a name is an answer of false, not an error.
    const nonsense = await web.get("/api/v1/account/username?q=..");
    expect(nonsense.status()).toBe(200);
    expect((await nonsense.json()).data.available).toBe(false);

    const sessions = await web.get("/api/v1/account/sessions");
    expect(sessions.status(), await sessions.text()).toBe(200);
    expect(((await sessions.json()).data as unknown[]).length).toBeGreaterThan(
      0,
    );

    const identities = await web.get("/api/v1/account/identities");
    expect(identities.status()).toBe(200);

    // The record behind the infraction count, newest first, so the settings
    // card can say what each entry was.
    const clean = await web.get("/api/v1/account/state");
    expect(clean.status(), await clean.text()).toBe(200);
    expect((await clean.json()).data).toMatchObject({
      infractions: 0,
      infraction_history: [],
    });
    await fixtureQuery(
      owner,
      `insert into public.profile_infractions (profile_id, reason, details, created_at)
       values ($1, 'Aviso', 'An older warning.', now() - interval '2 days'),
              ($1, 'Aviso', null, now())`,
      [owner.id],
    );
    const recorded = (await (await web.get("/api/v1/account/state")).json())
      .data;
    expect(recorded.infractions).toBe(2);
    expect(
      (recorded.infraction_history as { details: string | null }[]).map(
        (entry) => entry.details,
      ),
    ).toEqual([null, "An older warning."]);
    expect(Object.keys(recorded.infraction_history[0]).sort()).toEqual([
      "created_at",
      "details",
      "expires_at",
      "id",
      "reason",
    ]);

    const everything = await web.get("/api/v1/account/export");
    expect(everything.status(), await everything.text()).toBe(200);
    expect((await everything.json()).data).toHaveProperty("exported_at");

    // A category that is not one of the names is refused rather than guessed.
    const guessed = await web.delete("/api/v1/account/data?category=");
    expect(guessed.status()).toBe(400);

    const emptied = await web.delete("/api/v1/account/data?category=views");
    expect(emptied.status(), await emptied.text()).toBe(200);
    expect((await emptied.json()).data.category).toBe("views");

    // A key made here, and revoked here, both only because there is a session.
    // A key belongs to an app and holds the app's permissions, so the app
    // comes first; a key asked for without one is refused, not guessed.
    const orphan = await web.post("/api/v1/account/keys", {
      data: { name: "from the site" },
    });
    expect(orphan.status()).toBe(400);
    expect((await orphan.json()).error.code).toBe("invalid_request");
    const app = await web.post("/api/v1/account/apps", {
      data: { name: "From the site" },
    });
    expect(app.status(), await app.text()).toBe(201);
    const appId = (await app.json()).data.id;
    const scoped = await web.patch(`/api/v1/account/apps/${appId}`, {
      data: { scopes: ["catalog.read"] },
    });
    expect(scoped.status(), await scoped.text()).toBe(200);
    const issued = await web.post("/api/v1/account/keys", {
      data: { app_id: appId, name: "from the site" },
    });
    expect(issued.status(), await issued.text()).toBe(201);
    const made = (await issued.json()).data;
    expect(made.token).toMatch(/^ulg_live_[0-9a-f]{32}$/);
    const holding = await web.get("/api/v1/me", {
      headers: { Authorization: `Bearer ${made.token}` },
    });
    expect(holding.status(), await holding.text()).toBe(200);
    expect((await holding.json()).key.scopes).toEqual(["catalog.read"]);

    const revoked = await web.delete(`/api/v1/account/keys/${made.id}`);
    expect(revoked.status()).toBe(200);

    // And it stops working on the very next request.
    const dead = await web.get("/api/v1/me", {
      headers: { Authorization: `Bearer ${made.token}` },
    });
    expect(dead.status()).toBe(401);

    await context.close();
  });

  test("an app says where its game stands on Arcade, and a key reads none of it", async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    // Arcade needs an account it lets publish, on a session past its
    // second factor; the plain app and the one with a game are both its.
    const publisher = await createPublisher("apiarc");
    accounts.push(publisher);
    const context = await browser.newContext();
    try {
      await signInVerified(context, publisher);
      const web = context.request;

      const plain = await web.post("/api/v1/account/apps", {
        data: { name: "Without a game" },
      });
      expect(plain.status(), await plain.text()).toBe(201);
      const plainApp = (await plain.json()).data;
      // The member is there from the first answer, null without Arcade.
      expect(plainApp.arcade).toBeNull();

      const made = await web.post("/api/v1/account/apps", {
        data: { name: "With a game" },
      });
      expect(made.status(), await made.text()).toBe(201);
      const gameId = (await made.json()).data.id as string;
      const place = await web.get(`/api/v1/account/apps/${gameId}/arcade`);
      expect(place.status(), await place.text()).toBe(200);
      const eligibility = (await place.json()).data.eligibility;
      const terms = eligibility.terms.current;
      // 0130's members: the publishing mode (another spec may switch it, so
      // only its type here), no block, and no limit for an invited account.
      expect(typeof eligibility.open_publishing).toBe("boolean");
      expect(eligibility.blocked).toBe(false);
      expect(eligibility.arcade_apps).toEqual({ used: 0, limit: null });
      const slug = `e2e-apps-${randomBytes(3).toString("hex")}`;
      // A version other than the one this server shows is named and
      // refused, and enables nothing.
      const oldTerms = await web.post(`/api/v1/account/apps/${gameId}/arcade`, {
        data: { slug, terms_version: "2020-01-01" },
      });
      expect(oldTerms.status(), await oldTerms.text()).toBe(403);
      expect((await oldTerms.json()).error).toMatchObject({
        code: "forbidden",
        reason: "terms_required",
        field: "terms_version",
      });
      const enabled = await web.post(`/api/v1/account/apps/${gameId}/arcade`, {
        data: { slug, terms_version: terms },
      });
      expect(enabled.status(), await enabled.text()).toBe(201);
      const after = await web.get(`/api/v1/account/apps/${gameId}/arcade`);
      expect((await after.json()).data.eligibility.arcade_apps).toEqual({
        used: 1,
        limit: null,
      });

      // Accepting the current terms again answers them as eligibility reads
      // them; the hash is the server's, and a version not current is named.
      const accepted = await web.post("/api/v1/account/arcade/terms", {
        data: { terms_version: terms },
      });
      expect(accepted.status(), await accepted.text()).toBe(200);
      expect(await accepted.json()).toEqual({
        data: { terms: { current: terms, accepted: terms } },
      });
      const stale = await web.post("/api/v1/account/arcade/terms", {
        data: { terms_version: "2020-01-01" },
      });
      expect(stale.status(), await stale.text()).toBe(403);
      expect((await stale.json()).error).toMatchObject({
        code: "forbidden",
        reason: "terms_required",
        field: "terms_version",
      });
      const hashed = await web.post("/api/v1/account/arcade/terms", {
        data: { terms_version: terms, terms_sha256: "a".repeat(64) },
      });
      expect(hashed.status(), await hashed.text()).toBe(400);
      expect((await hashed.json()).error.reason).toBe("fields_invalid");

      const listed = await web.get("/api/v1/account/apps");
      expect(listed.status(), await listed.text()).toBe(200);
      const apps = (await listed.json()).data as {
        id: string;
        arcade: Record<string, unknown> | null;
      }[];
      expect(apps.find((app) => app.id === plainApp.id)?.arcade).toBeNull();
      expect(apps.find((app) => app.id === gameId)?.arcade).toEqual({
        slug,
        status: "draft",
        hidden_reason: null,
        notice: null,
        live_release_number: null,
        listing: {
          approved: false,
          pending: null,
          draft: false,
          rejected: false,
        },
        releases: { draft: 0, pending: 0, ready: 0, rejected_latest: false },
        data_events: { pending: 0, held: 0, failed: 0 },
      });
      const one = await web.get(`/api/v1/account/apps/${gameId}`);
      expect(one.status(), await one.text()).toBe(200);
      expect((await one.json()).data.arcade).toMatchObject({
        slug,
        status: "draft",
      });

      // No development URL yet, and the owner reads that as null.
      const none = await web.get(
        `/api/v1/account/apps/${gameId}/arcade/override`,
      );
      expect(none.status(), await none.text()).toBe(200);
      expect(none.headers()["cache-control"]).toBe("no-store");
      expect((await none.json()).data).toEqual({ override: null });

      // A key reaches none of it, whatever it holds.
      const key = await issueApiKey(publisher, ["profile.read"]);
      for (const path of [
        "/api/v1/account/apps",
        `/api/v1/account/apps/${gameId}`,
        `/api/v1/account/apps/${gameId}/arcade/override`,
      ]) {
        const withKey = await request.get(path, {
          headers: bearer(key.token),
        });
        expect(withKey.status(), path).toBe(403);
        expect((await withKey.json()).error.code).toBe("forbidden");
      }
      // Nor does it accept terms for the person.
      const keyTerms = await request.post("/api/v1/account/arcade/terms", {
        headers: bearer(key.token),
        data: { terms_version: terms },
      });
      expect(keyTerms.status()).toBe(403);
      expect((await keyTerms.json()).error.code).toBe("forbidden");
    } finally {
      await context.close();
    }
  });

  test("clearing data and deleting the account ask the owner to be present", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiproof");
    const context = await browser.newContext();
    await signIn(context, owner);
    const web = context.request;

    // No password and a session that just started: that is the proof.
    const fresh = await web.delete("/api/v1/account/data?category=views");
    expect(fresh.status(), await fresh.text()).toBe(200);
    // Better Auth checks the origin of a signed-in write, as a browser sends it.
    const auth = {
      headers: { origin: new URL(testInfo.project.use.baseURL!).origin },
    };
    const passkeyOptions = "/api/auth/passkey/generate-register-options";
    expect((await web.get(passkeyOptions)).status()).toBe(200);

    // The same session an hour later is somebody who may have walked away.
    await fixtureQuery(
      owner,
      "update uloggd_auth.session set created_at = now() - interval '1 hour' where user_id = $1",
      [owner.id],
    );
    const stale = await web.delete("/api/v1/account/data?category=views");
    expect(stale.status(), await stale.text()).toBe(403);
    const staleError = (await stale.json()).error;
    expect(staleError.code).toBe("forbidden");
    expect(staleError.reason).toBe("reauthentication_required");
    expect(staleError.second_factor).toBe(false);
    const staleDelete = await web.delete("/api/account", {
      data: { confirmation: `@${owner.username}` },
    });
    expect(staleDelete.status()).toBe(403);
    expect((await staleDelete.json()).error).toBe("reauthentication_required");

    // Nor can that session make itself recent: whatever would hand it a fresh
    // session, a second factor or a passkey asks for a new sign-in as well.
    for (const path of [
      "/api/auth/two-factor/enable",
      "/api/auth/two-factor/disable",
      "/api/auth/two-factor/generate-backup-codes",
      "/api/auth/two-factor/get-totp-uri",
      "/api/auth/passkey/verify-registration",
    ]) {
      const refused = await web.post(path, { ...auth, data: {} });
      expect(refused.status(), path).toBe(403);
      expect((await refused.json()).code, path).toBe("RECENT_SIGN_IN_REQUIRED");
    }
    const staleOptions = await web.get(passkeyOptions);
    expect(staleOptions.status()).toBe(403);
    expect((await staleOptions.json()).code).toBe("RECENT_SIGN_IN_REQUIRED");
    // Refused before anything ran: the session is the same old one.
    const unchanged = await web.delete("/api/v1/account/data?category=views");
    expect((await unchanged.json()).error.reason).toBe(
      "reauthentication_required",
    );

    // With a password, the password is the proof, however fresh the session.
    const password = "present-and-correct-1";
    await fixtureQuery(
      owner,
      `insert into uloggd_auth.account (account_id, provider_id, user_id, password, updated_at)
       values ($1::text, 'credential', $1::text::uuid, $2, now())`,
      [owner.id, await bcrypt.hash(password, 10)],
    );
    const asked = await web.delete("/api/v1/account/data?category=views");
    expect(asked.status()).toBe(403);
    expect((await asked.json()).error.reason).toBe("password_required");
    // The same old session, now with a password, meets the endpoints' own
    // rules again: two-factor asks for the password, a passkey does not.
    const enable = await web.post("/api/auth/two-factor/enable", {
      ...auth,
      data: {},
    });
    expect(enable.status()).toBe(400);
    expect((await enable.json()).code).toBe("INVALID_PASSWORD");
    expect((await web.get(passkeyOptions)).status()).toBe(200);
    const wrong = await web.delete("/api/v1/account/data?category=views", {
      data: { password: "not-the-password-1" },
    });
    expect(wrong.status()).toBe(403);
    expect((await wrong.json()).error.reason).toBe("password_incorrect");
    const right = await web.delete("/api/v1/account/data?category=views", {
      data: { password },
    });
    expect(right.status(), await right.text()).toBe(200);
    expect((await right.json()).data.category).toBe("views");

    const wrongDelete = await web.delete("/api/account", {
      data: { confirmation: `@${owner.username}`, password: "nope-nope-1" },
    });
    expect(wrongDelete.status()).toBe(403);
    expect((await wrongDelete.json()).error).toBe("password_incorrect");
    const deleted = await web.delete("/api/account", {
      data: { confirmation: `@${owner.username}`, password },
    });
    expect(deleted.status(), await deleted.text()).toBe(200);
    expect((await deleted.json()).deleted).toBe(true);

    await context.close();
  });

  test("clearing data waits for a second factor the session still owes", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apimfa");
    await giveScreenshot(owner, { game: 1, description: "Kept for the code" });
    // Two-factor on, and a session that has not typed the code: an OAuth
    // sign-in by somebody who holds the provider account and not the
    // authenticator. No password and a fresh session, so the presence check
    // alone asks for nothing, and screenshots carry no two-factor trigger of
    // their own in the database.
    await fixtureQuery(
      owner,
      'update uloggd_auth."user" set two_factor_enabled = true where id = $1',
      [owner.id],
    );
    const context = await browser.newContext();
    await signIn(context, owner);
    const web = context.request;
    const screenshots = async () =>
      (
        await fixtureQuery<{ count: number }>(
          owner,
          "select count(*)::int as count from public.screenshots where profile_id = $1",
          [owner.id],
        )
      )[0].count;

    const owed = await web.delete("/api/v1/account/data?category=screenshots");
    expect(owed.status(), await owed.text()).toBe(403);
    expect((await owed.json()).error).toMatchObject({
      code: "forbidden",
      reason: "mfa_required",
    });
    expect(await screenshots()).toBe(1);

    // The code typed in: the same session clears as it always did.
    await fixtureQuery(
      owner,
      "update uloggd_auth.session set mfa_verified = true where user_id = $1",
      [owner.id],
    );
    const cleared = await web.delete(
      "/api/v1/account/data?category=screenshots",
    );
    expect(cleared.status(), await cleared.text()).toBe(200);
    expect((await cleared.json()).data).toEqual({
      category: "screenshots",
      removed: 1,
    });
    expect(await screenshots()).toBe(0);

    await context.close();
  });

  test("a review keeps everything it was given, and lets go of it", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apifull");
    const key = await issueApiKey(owner, [
      "reviews.read",
      "reviews.write",
      "journal.read",
      "journal.write",
      "library.read",
      "library.write",
    ]);

    const journey = await request.post("/api/v1/journal/journeys", {
      headers: bearer(key.token),
      data: { igdb_id: 900_037, game_slug: "e2e-game-37", title: "One run" },
    });
    const journeyId = (await journey.json()).data.id;

    // Every field the form sends, in the names this route documents. The
    // website used to speak the definer function's argument names, so a review
    // written on the site arrived here with none of these recognised and was
    // stored empty.
    const written = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_037,
        game_slug: "e2e-game-37",
        title: "A title",
        content: "Words about it.",
        rating: 90,
        rating_mode: "score_100",
        visibility: "PUBLIC",
        contains_spoilers: true,
        mastered: true,
        replay: true,
        platform: "PC",
        started_on: "2026-01-02",
        finished_on: "2026-02-03",
        journey_id: journeyId,
        aspects: [
          { label: "Story", rating: 9, note: "holds up", custom: false },
          { label: "Combat", rating: 7, note: null, custom: true },
        ],
      },
    });
    expect(written.status(), await written.text()).toBe(201);
    const review = (await written.json()).data;
    expect(review.title).toBe("A title");
    expect(review.content).toBe("Words about it.");
    expect(review.rating).toBe(90);
    expect(review.rating_mode).toBe("score_100");
    expect(review.contains_spoilers).toBe(true);

    const listed = await request.get("/api/v1/reviews", {
      headers: bearer(key.token),
    });
    const mine = ((await listed.json()).data as Record<string, unknown>[])[0];
    expect(mine.journey_id).toBe(journeyId);

    // A review carries its rating onto the library card.
    const card = await request.get("/api/v1/library", {
      headers: bearer(key.token),
    });
    const entry = (
      (await card.json()).data as {
        igdb_id: number;
        quick_rating: number | null;
      }[]
    ).find((one) => one.igdb_id === 900_037);
    expect(entry?.quick_rating).toBe(90);

    const nonsense = await request.post("/api/v1/reviews", {
      headers: bearer(key.token),
      data: {
        igdb_id: 900_037,
        game_slug: "e2e-game-37",
        rating: 50,
        rating_mode: "score_100",
        aspects: [{ label: "", rating: 3 }],
      },
    });
    expect(nonsense.status()).toBe(400);

    // And taking the review away takes the rating off the card with it, which
    // a plain delete of the row would not have done.
    const gone = await request.delete(`/api/v1/reviews/${review.id}`, {
      headers: bearer(key.token),
    });
    expect(gone.status(), await gone.text()).toBe(200);

    const after = await request.get("/api/v1/library", {
      headers: bearer(key.token),
    });
    const left = (
      (await after.json()).data as {
        igdb_id: number;
        quick_rating: number | null;
      }[]
    ).find((one) => one.igdb_id === 900_037);
    expect(left?.quick_rating).toBeNull();

    const again = await request.delete(`/api/v1/reviews/${review.id}`, {
      headers: bearer(key.token),
    });
    expect(again.status()).toBe(404);
  });

  test("nothing reports success when nothing changed", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apinull");
    const stranger = await account("apinullb");
    const key = await issueApiKey(owner, [
      "journal.write",
      "social.write",
      "profile.read",
    ]);
    const theirs = await issueApiKey(stranger, ["journal.write"]);

    const journey = await request.post("/api/v1/journal/journeys", {
      headers: bearer(theirs.token),
      data: { igdb_id: 900_041, game_slug: "e2e-game-41", title: "Theirs" },
    });
    const notMine = (await journey.json()).data.id;

    // Somebody else's journey, and one that never existed, both answer 404
    // rather than reporting a deletion that did not happen.
    for (const id of [notMine, "00000000-0000-4000-8000-000000000000"]) {
      const refused = await request.delete(`/api/v1/journal/journeys/${id}`, {
        headers: bearer(key.token),
      });
      expect(refused.status(), id).toBe(404);
    }

    // A report has to point at something that is actually theirs.
    const misdirected = await request.post("/api/v1/reports", {
      headers: bearer(key.token),
      data: {
        on: "DIARY",
        id: "00000000-0000-4000-8000-000000000000",
        username: stranger.username,
        reason: "SPAM",
      },
    });
    expect(misdirected.status()).toBe(404);

    // Half a row is not a page.
    const fraction = await request.get("/api/v1/history?limit=1.5", {
      headers: bearer(key.token),
    });
    expect(fraction.status(), await fraction.text()).toBe(400);
  });

  test("every answer carries what is left of the allowance", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apirate");
    const key = await issueApiKey(owner, ["library.read"]);

    const seen: number[] = [];
    let reset = "";
    for (let call = 0; call < 3; call += 1) {
      const response = await request.get("/api/v1/library", {
        headers: bearer(key.token),
      });
      expect(response.status()).toBe(200);
      expect(response.headers()["x-ratelimit-limit"]).toBe("600");
      seen.push(Number(response.headers()["x-ratelimit-remaining"]));
      const at = response.headers()["x-ratelimit-reset"];
      // Anchored to the oldest call in the window, so it must not move away as
      // the caller keeps trying.
      if (reset) expect(at).toBe(reset);
      reset = at;
    }

    expect(seen).toEqual([599, 598, 597]);
  });
  test("a signed-in session is answered without a key", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apisess");
    const context = await browser.newContext();
    await signIn(context, owner);

    const mine = await context.request.get("/api/v1/me");
    expect(mine.status()).toBe(200);
    const body = await mine.json();
    // A session is the account itself, so there is no key to name.
    expect(body.key).toBeNull();
    expect(body.owner.username).toBe(owner.username);
    // And no key means no key allowance to report.
    expect(mine.headers()["x-ratelimit-limit"]).toBeUndefined();

    // A scope it never held, on a route a key would need one for.
    const library = await context.request.get("/api/v1/library");
    expect(library.status()).toBe(200);

    await context.close();
  });

  test("the account itself is out of reach of every key", async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apiself");
    // Every scope there is, which is the point: none of them opens this.
    const key = await issueApiKey(owner, [
      "profile.read",
      "profile.write",
      "social.read",
      "social.write",
      "catalog.read",
    ]);

    for (const path of [
      "/api/v1/account/keys",
      "/api/v1/account/sessions",
      "/api/v1/account/identities",
      "/api/v1/account/export",
    ]) {
      const refused = await request.get(path, { headers: bearer(key.token) });
      expect(refused.status(), path).toBe(403);
      expect((await refused.json()).error.code, path).toBe("forbidden");
    }

    // The same person, signed in, is answered.
    const context = await browser.newContext();
    await signIn(context, owner);
    const mine = await context.request.get("/api/v1/account/keys");
    expect(mine.status()).toBe(200);
    expect(Array.isArray((await mine.json()).data)).toBe(true);
    await context.close();
  });

  test("a cookie is refused when the request came from somewhere else", async ({
    browser,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await account("apicsrf");
    const context = await browser.newContext();
    await signIn(context, owner);

    const forged = await context.request.put("/api/v1/social/blocks/uloggd", {
      headers: { Origin: "https://not-uloggd.example" },
    });
    expect(forged.status()).toBe(401);
    expect((await forged.json()).error.code).toBe("unauthorized");

    await context.close();
  });
});

/**
 * A feed entry, read by somebody: whether they liked it, and whose cover art
 * they see.
 *
 * The feed reads everything around its entries (the viewer's cover
 * preference, the custom covers it allows, likes and comments for every kind)
 * in a single statement. The comparisons against the old reader were run
 * signed out, and these are the two answers that only exist signed in.
 */
test.describe("a feed read by a signed-in viewer", () => {
  test.skip(!canSignIn, "needs a database fixture connection");
  const accounts: TestAccount[] = [];
  test.afterAll(async () => {
    // One at a time, as every spec deletes its accounts: the suite's rule,
    // which tests/unit/shared/architecture/e2e-teardown.test.mts holds it to.
    for (const account of accounts) await destroyAccount(account);
    accounts.length = 0;
  });
  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const COVER = "https://images.igdb.com/igdb/image/upload/t_cover_big/y.jpg";

  test("says what the viewer liked and follows their cover preference", async ({
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const author = await createAccount("feedauthor");
    const viewer = await createAccount("feedviewer");
    accounts.push(author, viewer);
    const writes = await issueApiKey(author, [
      "reviews.write",
      "library.write",
    ]);
    const reads = await issueApiKey(viewer, [
      "likes.write",
      "profile.read",
      "profile.write",
      "reviews.read",
    ]);

    await request.post("/api/v1/library", {
      headers: bearer(writes.token),
      data: { igdb_id: 900_019, game_slug: "e2e-game-19", status: "PLAYING" },
    });
    const covered = await request.patch("/api/v1/library/900019", {
      headers: bearer(writes.token),
      data: { cover_url: COVER },
    });
    expect(covered.status(), await covered.text()).toBe(200);
    const review = await request.post("/api/v1/reviews", {
      headers: bearer(writes.token),
      data: {
        igdb_id: 900_019,
        game_slug: "e2e-game-19",
        content: "Worth reading in a feed.",
        rating: 90,
        rating_mode: "score_100",
      },
    });
    expect(review.status(), await review.text()).toBe(201);
    const reviewId = (await review.json()).data.id as string;

    const liked = await request.post("/api/v1/likes", {
      headers: bearer(reads.token),
      data: { on: "review", id: reviewId },
    });
    expect(liked.status(), await liked.text()).toBe(200);

    const read = async (headers?: Record<string, string>) => {
      const response = await request.get(
        `/api/v1/profiles/${author.username}/reviews`,
        { headers },
      );
      expect(response.status(), await response.text()).toBe(200);
      const entries = (await response.json()).data as {
        id: string;
        likes: number;
        likedByViewer: boolean;
        game: { coverUrl: string } | null;
      }[];
      const entry = entries.find((one) => one.id === reviewId);
      expect(entry, "the review is in the feed").toBeTruthy();
      return entry!;
    };

    // The viewer shares the author's art: the author's cover is what they see.
    const everyone = await request.patch("/api/v1/profile", {
      headers: bearer(reads.token),
      data: { custom_cover_scope: "EVERYONE" },
    });
    expect(everyone.status(), await everyone.text()).toBe(200);
    const shared = await read(bearer(reads.token));
    expect(shared.likes).toBe(1);
    expect(shared.likedByViewer).toBe(true);
    expect(shared.game?.coverUrl).toBe(COVER);

    // Otherwise only their own art counts, and they have none for this game.
    const onlyMine = await request.patch("/api/v1/profile", {
      headers: bearer(reads.token),
      data: { custom_cover_scope: "OWN" },
    });
    expect(onlyMine.status(), await onlyMine.text()).toBe(200);
    const own = await read(bearer(reads.token));
    expect(own.likedByViewer).toBe(true);
    expect(own.game?.coverUrl).not.toBe(COVER);

    // Nobody in particular: the count, no like of their own, no custom art.
    const anonymous = await read();
    expect(anonymous.likes).toBe(1);
    expect(anonymous.likedByViewer).toBe(false);
    expect(anonymous.game?.coverUrl).not.toBe(COVER);
  });
});

/**
 * A message to the team from the contact page: the one write in v1 that
 * needs no account. Stored as nobody or as the account, refused to a key and
 * for a field the database will not take, and stopped at the sender's limit,
 * which the database counts. The test server sends no email.
 */
test.describe("a message to the team", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");

  test("arrives signed out or in, refuses a key and a bad field, and stops at the sender's limit", async ({
    browser,
    request,
  }, testInfo) => {
    test.skip(testInfo.project.name.startsWith("mobile"));
    const owner = await createAccount("apicontact");
    const stored: string[] = [];
    const context = await browser.newContext();
    try {
      // A client address of its own, so earlier runs' messages do not count
      // against this one.
      const [a, b, c] = randomBytes(3);
      const visitor = { "x-forwarded-for": `10.${a}.${b}.${c}` };
      const message = {
        subject: "bug",
        name: " E2E ",
        email: "e2e@uloggd-e2e.test",
        message: "The contact form reaches the team.",
      };

      const sent = await request.post("/api/v1/contact", {
        headers: visitor,
        data: message,
      });
      expect(sent.status(), await sent.text()).toBe(201);
      const { id } = (await sent.json()).data as { id: string };
      stored.push(id);
      const [row] = await fixtureQuery<Record<string, unknown>>(
        owner,
        `select subject, sender_name, sender_email, body, profile_id
           from public.contact_messages where id = $2 and $1::uuid is not null`,
        [owner.id, id],
      );
      expect(row).toEqual({
        subject: "bug",
        sender_name: "E2E",
        sender_email: "e2e@uloggd-e2e.test",
        body: "The contact form reaches the team.",
        profile_id: null,
      });

      // The database refuses the address, and the answer names it.
      const badAddress = await request.post("/api/v1/contact", {
        headers: visitor,
        data: { ...message, email: "not an address" },
      });
      expect(badAddress.status()).toBe(400);
      expect((await badAddress.json()).error).toMatchObject({
        code: "invalid_request",
        reason: "fields_invalid",
        field: "email",
      });

      // A key is refused, whatever it holds.
      const key = await issueApiKey(owner, ["profile.write", "social.write"]);
      const keyed = await request.post("/api/v1/contact", {
        headers: { Authorization: `Bearer ${key.token}` },
        data: message,
      });
      expect(keyed.status()).toBe(403);
      expect((await keyed.json()).error.code).toBe("forbidden");

      // Signed in, the account is the sender, and it may send 3 in 10
      // minutes.
      await signIn(context, owner);
      for (let round = 0; round < 3; round += 1) {
        const mine = await context.request.post("/api/v1/contact", {
          data: { ...message, subject: "account" },
        });
        expect(mine.status(), await mine.text()).toBe(201);
        stored.push((await mine.json()).data.id);
      }
      const [own] = await fixtureQuery<{ profile_id: string }>(
        owner,
        "select profile_id from public.contact_messages where id = $2 and $1::uuid is not null",
        [owner.id, stored[1]],
      );
      expect(own.profile_id).toBe(owner.id);
      const fourth = await context.request.post("/api/v1/contact", {
        data: message,
      });
      expect(fourth.status()).toBe(429);
      const limited = (await fourth.json()).error;
      expect(limited.code).toBe("rate_limited");
      expect(limited.retry_after).toBeGreaterThan(0);
      expect(limited.retry_after).toBeLessThanOrEqual(600);
      // The sender's own limit, not the ceiling shared by everybody signed
      // out, which would say busy.
      expect(limited.reason).toBeUndefined();
    } finally {
      await context.close();
      // Each message with its ledger row, matched by the transaction that
      // wrote both: the signed-out send's row would otherwise count toward
      // the ceiling for everybody signed out for an hour, and repeated runs
      // would push contact.spec.ts toward a refusal.
      for (const id of stored) await forgetContactMessage(id);
      // Should a send's id never have been read, its row still goes.
      await fixtureQuery(
        owner,
        "delete from private.contact_rate_events where sender_key = 'profile:' || $1::text",
        [owner.id],
      );
      await destroyAccount(owner);
    }
  });
});
