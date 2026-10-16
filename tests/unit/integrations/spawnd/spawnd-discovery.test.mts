import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  SPAWND_DISCOVERY_USER_AGENT,
  SpawndDiscoveryError,
  decodeSvelteKitData,
  discoverSpawndCatalogue,
  embedFromRecord,
  embedsFromListings,
  sitemapGameSlugs,
  unflatten,
} from "@/integrations/spawnd/spawnd-discovery";
import { listingIsTrustworthy } from "@/features/catalog/sync/embeds";

/**
 * The fixtures are spawnd.gg's own answers, recorded on 2026-10-16 with six
 * polite GETs (one at a time, User-Agent uloggd-spawnd-discovery/1.0):
 * /en/games/__data.json, /en/__data.json, a game page's __data.json and the
 * sitemap, kept here as the English game pages it lists.
 */
const fixture = (name: string) =>
  readFileSync(`tests/fixtures/spawnd/${name}`, "utf8");
const LISTING = fixture("games-data.json");
const HOME = fixture("home-data.json");
const SITEMAP = fixture("sitemap-en-games.xml");
const GAME_PAGE = fixture("game-page-data.json");

test("the recordings hold no long dash, the one edit made to them", () => {
  // spawnd writes U+2014 in descriptions and the repository holds none
  // (spawnd-catalogue.md, Tests); a new recording gets the same edit.
  for (const [name, body] of Object.entries({
    LISTING,
    HOME,
    SITEMAP,
    GAME_PAGE,
  }))
    assert(!body.includes("\u2014"), name);
});

type Answer = {
  status?: number;
  type?: string;
  body: string;
  headers?: Record<string, string>;
};

/** A fetch that serves answers by path and records every request. */
function origin(answers: Record<string, Answer>) {
  const requests: { url: string; headers: Record<string, string> }[] = [];
  let open = 0;
  let most = 0;
  const fetcher = (async (url: string, init?: RequestInit) => {
    open++;
    most = Math.max(most, open);
    requests.push({ url, headers: init?.headers as Record<string, string> });
    await new Promise((resolve) => setTimeout(resolve, 1));
    open--;
    const path = new URL(url).pathname;
    const answer = answers[path];
    if (!answer) return new Response("missing", { status: 404 });
    return new Response(answer.body, {
      status: answer.status ?? 200,
      headers: {
        "content-type": answer.type ?? "application/json",
        ...answer.headers,
      },
    });
  }) as typeof fetch;
  return { fetcher, requests, concurrency: () => most };
}

const LIVE = {
  "/en/games/__data.json": { body: LISTING },
  "/en/__data.json": { body: HOME },
  "/sitemap.xml": { body: SITEMAP, type: "application/xml" },
};

test("the recorded listings decode into every demo, playable and announced", () => {
  const { games, published, comingSoon } = embedsFromListings(
    decodeSvelteKitData(LISTING),
    decodeSvelteKitData(HOME),
  );
  assert.equal(published, 69);
  assert.equal(comingSoon, 11);
  assert.equal(games.length, 80);
  assert.equal(new Set(games.map((game) => game.spawnd_id)).size, 80);
  const alien = games.find((game) => game.slug === "alien-strike");
  assert.deepEqual(alien, {
    spawnd_id: 54,
    igdb_id: 305974,
    steam_app_id: 2876150,
    name: "Alien Strike: Blasting the Intruders",
    slug: "alien-strike",
    description:
      "Slide, jump and shoot in 8 directions in this explosive Run 'n Gun for up to 3 players! Swap weapons in real time, activate insane specials and take on alien bosses in an action-packed invasion of retro mayhem!",
    embed_description: "Take on alien bosses in this explosive run 'n gun.",
    game_type: "demo",
    status: "published",
    released: null,
    release_date: null,
    platforms: ["windows"],
    game_url: "https://www.spawnd.gg/en/games/alien-strike",
    embed_url: "https://www.spawnd.gg/-/games/embed/54?description=true",
    stores: {
      steam:
        "https://store.steampowered.com/app/2876150/Alien_Strike_Blasting_the_Intruders",
    },
    wishlist_url:
      "https://store.steampowered.com/app/2876150/Alien_Strike_Blasting_the_Intruders",
  });
  // Announced, not playable: 9 Kings left the published list for "coming
  // soon" since the packaged file was made.
  assert.equal(
    games.find((game) => game.slug === "9-kings")?.status,
    "coming_soon",
  );
  // Every demo carries a Steam id, and the ones without an IGDB id are the
  // ones the Steam id matches to a game.
  assert(games.every((game) => game.steam_app_id !== null));
  assert.equal(games.filter((game) => game.igdb_id === null).length, 17);
  // Release state is the catalogue's, never the provider's.
  assert(games.every((game) => game.released === null));
});

test("the packaged file's demos are all still listed, under the same ids", () => {
  const packaged = JSON.parse(
    readFileSync("src/integrations/spawnd/data/spawnd-games.json", "utf8"),
  ) as {
    games: {
      spawnd_id: number;
      igdb_id: number | null;
      steam_app_id: number;
      embed_url: string;
    }[];
  };
  const { games } = embedsFromListings(
    decodeSvelteKitData(LISTING),
    decodeSvelteKitData(HOME),
  );
  for (const old of packaged.games) {
    const now = games.find((game) => game.spawnd_id === old.spawnd_id);
    assert(now, String(old.spawnd_id));
    assert.equal(now.igdb_id, old.igdb_id);
    assert.equal(now.steam_app_id, old.steam_app_id);
    assert.equal(now.embed_url, old.embed_url);
  }
});

test("a game page's own data is empty, which is why nothing is read per game", () => {
  const nodes = decodeSvelteKitData(GAME_PAGE);
  assert.equal(nodes.length, 4);
  assert.deepEqual(nodes.slice(2), [null, null]);
});

test("the sitemap names the same eighty game pages", () => {
  const slugs = sitemapGameSlugs(SITEMAP);
  assert.equal(slugs.length, 80);
  const { games } = embedsFromListings(
    decodeSvelteKitData(LISTING),
    decodeSvelteKitData(HOME),
  );
  assert.deepEqual(slugs, games.map((game) => game.slug).sort());
});

test("devalue references resolve, cycles included, and sentinels read as null", () => {
  const value = unflatten([
    { a: 1, b: 2, self: 0, gone: -1 },
    [3, 3],
    ["Date", "2026-10-16T00:00:00.000Z"],
    "x",
  ]) as Record<string, unknown>;
  assert.deepEqual(value.a, ["x", "x"]);
  assert.equal(value.b, "2026-10-16T00:00:00.000Z");
  assert.equal(value.self, value);
  assert.equal(value.gone, null);
});

test("a record without what an embed needs is skipped", () => {
  assert.equal(embedFromRecord({ id: "0", slug: "a", name: "A" }), null);
  assert.equal(embedFromRecord({ id: "7", slug: "../x", name: "A" }), null);
  assert.equal(embedFromRecord({ id: "7", slug: "a" }), null);
  const odd = embedFromRecord({
    id: 7,
    slug: "a-game",
    name: "A Game",
    status: "draft",
    platforms: ["Mac", "linux", "toaster"],
    stores: {
      Steam: "https://store.steampowered.com/app/1",
      bad: "javascript:x",
    },
    description: "Click and play A Game on spawnd: A good game.",
  });
  assert.equal(
    odd?.status,
    "coming_soon",
    "anything not published is not playable",
  );
  assert.deepEqual(odd?.platforms, ["mac_os", "steam_os"]);
  assert.deepEqual(odd?.stores, {
    steam: "https://store.steampowered.com/app/1",
  });
  assert.equal(odd?.description, "A good game.");
  assert.equal(odd?.wishlist_url, "https://store.steampowered.com/app/1");
});

test("discovery asks one thing at a time, politely, and the sitemap only when asked", async () => {
  const live = origin(LIVE);
  const pauses: number[] = [];
  const quiet = await discoverSpawndCatalogue({
    fetcher: live.fetcher,
    sleep: async (ms) => void pauses.push(ms),
  });
  assert.equal(quiet.requests, 2);
  assert.equal(quiet.unlisted, null);
  assert.equal(quiet.games.length, 80);
  assert.deepEqual(pauses, [2000], "a pause between the two requests");
  assert.equal(live.concurrency(), 1);
  for (const request of live.requests)
    assert.equal(request.headers["User-Agent"], SPAWND_DISCOVERY_USER_AGENT);

  const daily = await discoverSpawndCatalogue({
    fetcher: origin(LIVE).fetcher,
    sitemap: true,
    sleep: async () => {},
  });
  assert.equal(daily.requests, 3);
  assert.deepEqual(daily.unlisted, []);
});

test("a page that is not what spawnd serves refuses the whole run", async () => {
  const refused = async (
    answers: Record<string, Answer>,
    reason: SpawndDiscoveryError["reason"],
    options: Parameters<typeof discoverSpawndCatalogue>[0] = {},
  ) =>
    assert.rejects(
      discoverSpawndCatalogue({
        fetcher: origin({ ...LIVE, ...answers }).fetcher,
        sleep: async () => {},
        ...options,
      }),
      (error: unknown) =>
        error instanceof SpawndDiscoveryError && error.reason === reason,
    );
  await refused(
    {
      "/en/games/__data.json": {
        status: 403,
        type: "text/html",
        body: "<html>Just a moment...</html>",
        headers: { "cf-mitigated": "challenge" },
      },
    },
    "challenge",
  );
  await refused(
    { "/en/__data.json": { type: "text/html", body: "<html></html>" } },
    "challenge",
  );
  await refused(
    { "/en/games/__data.json": { status: 503, body: "busy" } },
    "status",
  );
  await refused({ "/en/games/__data.json": { body: "{not json" } }, "not_json");
  await refused(
    {
      "/en/games/__data.json": {
        body: JSON.stringify({
          type: "data",
          nodes: [{ type: "data", data: [{}] }],
        }),
      },
    },
    "shape",
  );
  await refused({}, "too_large", { maxBytes: 1000 });
  await assert.rejects(
    discoverSpawndCatalogue({
      fetcher: (async () => {
        const error = new Error("The operation was aborted due to timeout");
        error.name = "TimeoutError";
        throw error;
      }) as typeof fetch,
    }),
    (error: unknown) =>
      error instanceof SpawndDiscoveryError && error.reason === "timeout",
  );
});

test("a listing is trusted with the registry only with half of what it serves", () => {
  assert.equal(
    listingIsTrustworthy(0, 0),
    false,
    "nothing parsed is never right",
  );
  assert.equal(listingIsTrustworthy(1, 0), true);
  assert.equal(listingIsTrustworthy(40, 80), true);
  assert.equal(listingIsTrustworthy(39, 80), false);
  assert.equal(listingIsTrustworthy(80, 79), true);
});
