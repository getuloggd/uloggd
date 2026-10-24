import { expect, test } from "@playwright/test";
import {
  canSignIn,
  createAccount,
  destroyAccount,
  giveScreenshot,
  issueApiKey,
} from "./fixtures/account";

/**
 * The fields phase 3 of docs/architecture/rich-text.md made Markdown, over
 * the wire against the real database: each caption is taken at its limit in
 * code points (as the database counts it, not as UTF-16 units) and stored
 * whole and trimmed, is refused one code point past it by the route with
 * the field's own words, and a shot's description can be taken away. The
 * plain words answered beside a rich field come back without their markers.
 * tests/unit/server/api/caption-fields.test.mts holds the same routes against
 * a recording database; this is what PostgreSQL then does with the texts.
 */
test.describe("api v1 caption fields", () => {
  test.skip(!canSignIn, "needs a direct PostgreSQL fixture connection");
  test.describe.configure({ mode: "serial" });
  test.setTimeout(90_000);
  test.skip(({ isMobile }) => isMobile, "requests only: one project is enough");

  const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
  const emoji = "\u{1F3AE}";
  /** At a limit in code points, two UTF-16 units each, with whitespace
   * around that is not counted. */
  const at = (max: number) => `\n  ${emoji.repeat(max)}  \n`;
  const past = (max: number) => "a".repeat(max + 1);

  test("a list's description and an item's note hold their database's limit", async ({
    request,
  }) => {
    const owner = await createAccount("caplist");
    try {
      const key = await issueApiKey(owner, ["lists.read", "lists.write"]);
      const made = await request.post("/api/v1/lists", {
        headers: bearer(key.token),
        data: { name: "Legendas", description: at(500) },
      });
      expect(made.status(), await made.text()).toBe(201);
      const list = (await made.json()).data;
      expect(list.description).toBe(emoji.repeat(500));

      const tooLong = await request.patch(`/api/v1/lists/${list.id}`, {
        headers: bearer(key.token),
        data: { description: past(500) },
      });
      expect(tooLong.status()).toBe(400);
      expect((await tooLong.json()).error.message).toBe(
        "description must be text of at most 500 characters.",
      );

      const emptied = await request.patch(`/api/v1/lists/${list.id}`, {
        headers: bearer(key.token),
        data: { description: "  " },
      });
      expect(emptied.status(), await emptied.text()).toBe(200);
      expect((await emptied.json()).data.description).toBeNull();

      // A new name, counted as update_game_list counts it: 100 emoji are 200
      // UTF-16 units, which the route used to refuse past 120.
      const renamed = await request.patch(`/api/v1/lists/${list.id}`, {
        headers: bearer(key.token),
        data: { name: at(100) },
      });
      expect(renamed.status(), await renamed.text()).toBe(200);
      expect((await renamed.json()).data.name).toBe(emoji.repeat(100));

      const longName = await request.patch(`/api/v1/lists/${list.id}`, {
        headers: bearer(key.token),
        data: { name: past(100) },
      });
      expect(longName.status()).toBe(400);
      expect((await longName.json()).error.message).toBe(
        "name must be text of at most 100 characters.",
      );

      const added = await request.post(`/api/v1/lists/${list.id}/items`, {
        headers: bearer(key.token),
        data: { igdb_id: 900_012, game_slug: "e2e-game-12" },
      });
      expect(added.status()).toBe(201);
      const itemId = (await added.json()).data.id as string;
      const itemPath = `/api/v1/lists/${list.id}/items/${itemId}`;

      // 300 emoji are 600 UTF-16 units, which the route used to refuse.
      const noted = await request.patch(itemPath, {
        headers: bearer(key.token),
        data: { note: at(300) },
      });
      expect(noted.status(), await noted.text()).toBe(200);
      expect((await noted.json()).data.note).toBe(emoji.repeat(300));

      const longNote = await request.patch(itemPath, {
        headers: bearer(key.token),
        data: { note: past(300) },
      });
      expect(longNote.status()).toBe(400);
      expect((await longNote.json()).error.message).toBe(
        "note must be text of at most 300 characters.",
      );
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a review aspect's note is refused past 240, never cut", async ({
    request,
  }) => {
    const owner = await createAccount("capaspect");
    try {
      const key = await issueApiKey(owner, ["reviews.read", "reviews.write"]);
      const review = (note: string) =>
        request.post("/api/v1/reviews", {
          headers: bearer(key.token),
          data: {
            igdb_id: 900_037,
            game_slug: "e2e-game-37",
            rating: 80,
            rating_mode: "score_100",
            aspects: [{ label: "História", rating: 80, note }],
          },
        });

      const tooLong = await review(past(240));
      expect(tooLong.status()).toBe(400);
      expect((await tooLong.json()).error.message).toBe(
        "every aspect's note must be text of at most 240 characters.",
      );

      const written = await review(at(240));
      expect(written.status(), await written.text()).toBe(201);
      const id = (await written.json()).data.id as string;
      const read = await request.get(`/api/v1/reviews/${id}`, {
        headers: bearer(key.token),
      });
      expect(read.status()).toBe(200);
      const [aspect] = (await read.json()).data.aspect_ratings;
      expect(aspect.note).toBe(emoji.repeat(240));
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a shot's description can be taken away, and its words are answered plain", async ({
    request,
  }) => {
    const owner = await createAccount("capshot");
    try {
      const key = await issueApiKey(owner, [
        "screenshots.read",
        "screenshots.write",
        "profile.read",
      ]);
      const shot = await giveScreenshot(owner, {
        game: 1,
        description: "Antes",
      });
      const patch = (data: Record<string, unknown>) =>
        request.patch(`/api/v1/screenshots/${shot.id}`, {
          headers: bearer(key.token),
          data,
        });

      // null, as everywhere in this API, is "unchanged".
      const nulled = await patch({ description: null, visibility: "PUBLIC" });
      expect(nulled.status(), await nulled.text()).toBe(200);
      expect((await nulled.json()).data.description).toBe("Antes");
      // An empty text, which the edit dialog sends for one emptied, takes
      // it away: it used to reach the column's check and be refused.
      const cleared = await patch({ description: "  " });
      expect(cleared.status(), await cleared.text()).toBe(200);
      expect((await cleared.json()).data.description).toBeNull();

      const rewritten = await patch({ description: at(2200) });
      expect(rewritten.status(), await rewritten.text()).toBe(200);
      expect((await rewritten.json()).data.description).toBe(
        emoji.repeat(2200),
      );
      const tooLong = await patch({ description: past(2200) });
      expect(tooLong.status()).toBe(400);

      const marked = await patch({ description: "**O chefe** final" });
      expect((await marked.json()).data.description).toBe("**O chefe** final");
      // Left out, it stays.
      const kept = await patch({ contains_spoilers: false });
      expect((await kept.json()).data.description).toBe("**O chefe** final");

      const one = await request.get(`/api/v1/screenshots/${shot.public_id}`, {
        headers: bearer(key.token),
      });
      expect((await one.json()).data.description_text).toBe("O chefe final");
      const gallery = await request.get(
        `/api/v1/profiles/${owner.username}/screenshots`,
        { headers: bearer(key.token) },
      );
      const [tile] = (await gallery.json()).data;
      expect(tile.description_text).toBe("O chefe final");
      const feed = await request.get(
        `/api/v1/activity?kinds=screenshot&profile=${owner.id}`,
        { headers: bearer(key.token) },
      );
      const [entry] = (await feed.json()).data;
      expect(entry.contentText).toBe("O chefe final");

      const emptied = await patch({ description: "" });
      expect(emptied.status(), await emptied.text()).toBe(200);
      expect((await emptied.json()).data.description).toBeNull();
    } finally {
      await destroyAccount(owner);
    }
  });

  test("a bio's words are answered plain beside it", async ({ request }) => {
    const owner = await createAccount("capbio");
    try {
      const key = await issueApiKey(owner, ["profile.read", "profile.write"]);
      const saved = await request.patch("/api/v1/profile", {
        headers: bearer(key.token),
        data: { bio: "**Joga** _RPG_ de madrugada" },
      });
      expect(saved.status(), await saved.text()).toBe(200);
      const found = await request.get(
        `/api/v1/search/people?q=${encodeURIComponent(owner.username)}`,
        { headers: bearer(key.token) },
      );
      const person = (
        (await found.json()).data as { username: string; bio_text: string }[]
      ).find((one) => one.username === owner.username);
      expect(person?.bio_text).toBe("Joga RPG de madrugada");
    } finally {
      await destroyAccount(owner);
    }
  });
});
