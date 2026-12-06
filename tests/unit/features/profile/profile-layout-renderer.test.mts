import assert from "node:assert/strict";
import test from "node:test";
import {
  BLOCK_TYPES,
  createBlock,
  type BlockOf,
  type FlowSection,
  type LayoutSection,
  type ProfileLayout,
} from "@/features/profile/layout/layout-blocks.ts";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCK_STYLE_ADDITIONS,
  resolveSectionGrid,
} from "@/features/profile/layout/profile-layout.ts";
import { blockedLayout } from "@/features/profile/layout/blocked-layout.ts";
import { validateLayout } from "@/features/profile/layout/layout-validation.ts";
import {
  BLOCK_DATA,
  HEADER_BADGES,
  achievementsRequest,
  blockRequests,
  loadBlockData,
  requestKey,
  shapeAchievements,
  shapeBlockData,
  shapeProfileBundle,
  type ProfileBundle,
} from "@/features/profile/layout/block-data.ts";
import {
  blockFrameClass,
  blockPlacement,
  blockVisibilityClass,
  drawnBlockPlacement,
  LAYOUT_GAP_VAR,
  SECTION_GAP_PX,
  layoutColumnClass,
  layoutColumnStyle,
  layoutOwnsPageBanner,
  layoutPageClass,
  layoutPageStyle,
  layoutSectionClass,
  layoutStackClass,
} from "@/features/profile/components/layout/layout-grid.tsx";

/**
 * The pure half of the profile renderer: which requests a block makes, how
 * their answers become what the view draws, and which classes a document
 * becomes. The public page and the Studio's canvas both go through these, so
 * a mistake here is a mistake in both.
 */

const PROFILE_ID = "8f9a2c7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";

function bundle(overrides: Partial<ProfileBundle> = {}): ProfileBundle {
  return {
    profile: {
      id: PROFILE_ID,
      username: "Ana Maria",
      display_name: "Ana",
      pronouns: null,
      bio: null,
      drawer: null,
      thought: null,
      avatar_url: null,
      banner_url: null,
      created_at: "2024-01-01T00:00:00Z",
      verified: false,
      verified_at: null,
      is_private: false,
      youtube_username: null,
      instagram_username: null,
      twitter_username: null,
      twitch_username: null,
      twitch_live_visible: false,
      steam_id: null,
      steam_username: null,
      steam_playing_visible: false,
      xbox_gamertag: null,
      xbox_playing_visible: true,
      profile_comment_scope: "EVERYONE",
      library_visibility: "PUBLIC",
    },
    summary: {
      library: 3,
      played: 1,
      playing: 1,
      backlog: 1,
      wishlist: 0,
      lists: 1,
      reviews: 2,
      diary: 0,
      journeys: 0,
      screenshots: 0,
      screenshot_games: 0,
      screenshot_spoilers: 0,
      followers: 0,
      following: 0,
      viewer_follows: false,
      follows_viewer: false,
    },
    social: {
      recent_mutual: false,
      block_state: { viewer_blocked: false, blocked_by_target: false },
      comments: [],
      viewer_wallet: [],
    },
    mineralCount: 0,
    viewerId: null,
    isOwner: false,
    viewerBlocked: false,
    blockedByTarget: false,
    interactionBlocked: false,
    ...overrides,
  };
}

function block<T extends Parameters<typeof createBlock>[0]>(
  type: T,
  config: Partial<BlockOf<T>["config"]> = {},
): BlockOf<T> {
  const made = createBlock(type, "blockid1");
  return { ...made, config: { ...made.config, ...config } } as BlockOf<T>;
}

const paths = (requests: ReturnType<typeof blockRequests>) =>
  Object.values(requests).map((request) => request.path);

/** The columns of a section that has them; these layouts are flow sections. */
function columnsOf(section: LayoutSection): FlowSection["columns"] {
  if (section.kind !== "flow") throw new Error(`${section.id} is a canvas`);
  return section.columns;
}

const flow = (section: LayoutSection): FlowSection => {
  if (section.kind !== "flow") throw new Error(`${section.id} is a canvas`);
  return section;
};

test("every block type has a loader", () => {
  for (const type of BLOCK_TYPES) assert.ok(BLOCK_DATA[type], type);
});

test("the default layout asks exactly what the old profile asked", () => {
  const layout = defaultLayout();
  const asked = layout.sections
    .flatMap((section) => columnsOf(section))
    .flatMap((column) => column.blocks)
    .flatMap((one) => paths(blockRequests(one, bundle())));
  // The badges joined the default layout on 2026-12-05: their one read
  // sits between the games' and the activity's, as the block does.
  assert.deepEqual(asked, [
    "/profiles/Ana%20Maria/library?limit=12&games=1",
    "/profiles/Ana%20Maria/badges",
    `/activity?profile=${PROFILE_ID}&limit=20`,
    "/profiles/Ana%20Maria/lists?visibility=PUBLIC&limit=5",
  ]);
});

test("games ask the library by source, and picks by slug", () => {
  const ask = (config: Partial<BlockOf<"games">["config"]>) =>
    paths(blockRequests(block("games", config), bundle()));
  assert.deepEqual(ask({ source: "rated", count: 6 }), [
    "/profiles/Ana%20Maria/library?limit=6&sort=rating&games=1",
  ]);
  assert.deepEqual(ask({ source: "completed" }), [
    "/profiles/Ana%20Maria/library?limit=12&status=COMPLETED&games=1",
  ]);
  assert.deepEqual(ask({ source: "liked" }), [
    "/profiles/Ana%20Maria/library?limit=12&liked=1&games=1",
  ]);
  const picked = blockRequests(
    block("games", { source: "selected", slugs: ["a", "b", "c"], count: 2 }),
    bundle(),
  );
  assert.equal(picked.games.base, "site");
  assert.equal(
    picked.games.path,
    `/api/igdb/games?slugs=a%2Cb&coverOwner=${PROFILE_ID}`,
  );
  // Nothing picked yet: nothing to ask, and nothing to draw.
  const empty = block("games", { source: "selected", slugs: [] });
  assert.deepEqual(blockRequests(empty, bundle()), {});
  assert.equal(shapeBlockData(empty, {}, bundle()), null);
});

test("a visitor's cover preference is asked once per viewer, never for the owner", () => {
  const games = block("games");
  assert.equal(blockRequests(games, bundle()).viewer, undefined);
  assert.equal(
    blockRequests(games, bundle({ viewerId: PROFILE_ID, isOwner: true }))
      .viewer,
    undefined,
  );
  const visitor = blockRequests(games, bundle({ viewerId: "someone" }));
  assert.deepEqual(visitor.viewer, {
    path: "/profile",
    base: "v1",
    optional: true,
  });
  // Two shelves share the same request key, so the reader asks once.
  const other = blockRequests(
    block("games", { source: "liked" }),
    bundle({ viewerId: "someone" }),
  );
  assert.equal(requestKey(visitor.viewer), requestKey(other.viewer));
});

test("games keep custom covers only for those who see them", () => {
  const answers = {
    library: {
      data: [
        {
          igdb_id: 1,
          status: "PLAYING",
          playing: true,
          backlog: false,
          wishlist: false,
          liked: false,
          quick_rating: null,
          custom_cover_url: "mine.png",
          updated_at: "2024-01-01",
        },
        { igdb_id: 2, quick_rating: 80, custom_cover_url: null },
      ],
      games: [
        {
          id: 1,
          slug: "one",
          name: "One",
          coverUrl: "1.png",
          releaseYear: 2020,
          genres: [],
        },
      ],
    },
    viewer: null,
  };
  const visitor = shapeBlockData(block("games"), answers, bundle());
  assert.equal(visitor?.games.length, 1, "a row without a game is left out");
  assert.equal(visitor?.games[0].state?.custom_cover_url, null);
  assert.equal(visitor?.editable, false);
  const owner = shapeBlockData(
    block("games"),
    answers,
    bundle({ viewerId: PROFILE_ID, isOwner: true }),
  );
  assert.equal(owner?.games[0].state?.custom_cover_url, "mine.png");
  assert.equal(owner?.editable, true);
  const everyone = shapeBlockData(
    block("games"),
    { ...answers, viewer: { data: { custom_cover_scope: "EVERYONE" } } },
    bundle({ viewerId: "someone" }),
  );
  assert.equal(everyone?.games[0].state?.custom_cover_url, "mine.png");
  // Top rated leaves the unrated out.
  const rated = shapeBlockData(
    block("games", { source: "rated" }),
    answers,
    bundle(),
  );
  assert.equal(rated, null);
});

test("picked games keep the owner's order", () => {
  const shaped = shapeBlockData(
    block("games", { source: "selected", slugs: ["b", "a", "gone"] }),
    {
      games: {
        results: [
          {
            id: 1,
            slug: "a",
            name: "A",
            coverUrl: "",
            releaseYear: null,
            genres: [],
          },
          {
            id: 2,
            slug: "b",
            name: "B",
            coverUrl: "",
            releaseYear: null,
            genres: [],
          },
        ],
      },
    },
    bundle(),
  );
  assert.deepEqual(
    shaped?.games.map((entry) => entry.game.slug),
    ["b", "a"],
  );
});

test("reviews, lists and screenshots ask with their options", () => {
  assert.deepEqual(
    paths(
      blockRequests(block("reviews", { kinds: "both", count: 4 }), bundle()),
    ),
    [`/activity?profile=${PROFILE_ID}&limit=4&kinds=review,diary`],
  );
  assert.deepEqual(
    paths(
      blockRequests(
        block("lists", {
          mode: "TIERLIST",
          sort: "likes",
          folder: "AbCdEf123",
          count: 3,
        }),
        bundle(),
      ),
    ),
    [
      "/profiles/Ana%20Maria/lists?visibility=PUBLIC&limit=3&mode=TIERLIST&sort=likes&folder=AbCdEf123",
    ],
  );
  assert.deepEqual(
    paths(blockRequests(block("screenshots", { spoilers: "all" }), bundle())),
    ["/profiles/Ana%20Maria/screenshots?spoilers=all"],
  );
  const shots = shapeBlockData(
    block("screenshots", { count: 2 }),
    { shots: { data: [{ id: "1" }, { id: "2" }, { id: "3" }] } },
    bundle(),
  );
  assert.equal(shots?.length, 2);
});

test("an image is the owner's shot or nothing", async () => {
  const image = block("image", {
    source: { kind: "screenshot", id: "AbCdEf123" },
  });
  assert.deepEqual(blockRequests(image, bundle()), {
    source: { path: "/screenshots/AbCdEf123", base: "v1", optional: true },
  });
  assert.deepEqual(blockRequests(block("image"), bundle()), {});
  const theirs = { data: { profile_id: "someone", image_url: "x.png" } };
  assert.equal(shapeBlockData(image, { source: theirs }, bundle()), null);
  const mine = {
    data: {
      profile_id: PROFILE_ID,
      image_url: "x.png",
      public_id: "AbCdEf123",
      game_slug: "hollow-knight",
      description: null,
      contains_spoilers: true,
      sensitive: false,
      width: 1920,
      height: 1080,
    },
  };
  const shaped = shapeBlockData(image, { source: mine }, bundle());
  assert.ok(shaped);
  // The shot's own words, its page, and its veil.
  assert.equal(shaped.alt, "Hollow Knight");
  assert.equal(shaped.href, "/shot/AbCdEf123");
  assert.equal(shaped.veiled, true);
  assert.equal(shaped.width, 1920);
  // A clip named through the API is its poster, and leads to its own page;
  // a shot from a replica that says no kind is a shot.
  const clip = shapeBlockData(
    image,
    { source: { data: { ...mine.data, kind: "clip", image_url: "p.avif" } } },
    bundle(),
  );
  assert.equal(clip?.href, "/clip/AbCdEf123");
  assert.equal(clip?.url, "p.avif");
  const shot = shapeBlockData(
    image,
    { source: { data: { ...mine.data, kind: "shot" } } },
    bundle(),
  );
  assert.equal(shot?.href, "/shot/AbCdEf123");
  // The owner's alt wins over the shot's.
  const named = shapeBlockData(
    block("image", {
      source: { kind: "screenshot", id: "AbCdEf123" },
      alt: "Meu shot",
    }),
    { source: mine },
    bundle(),
  );
  assert.equal(named?.alt, "Meu shot");
  // A shot that is gone is an empty block, not a failed profile.
  const loaded = await loadBlockData(image, bundle(), async () => {
    throw new Error("not found");
  });
  assert.equal(loaded, null);
  // Any other failure is the caller's to show.
  await assert.rejects(
    loadBlockData(block("lists"), bundle(), async () => {
      throw new Error("down");
    }),
  );
});

test("blocks with nothing to show say so with null", () => {
  assert.equal(shapeBlockData(block("showcase"), {}, bundle()), null);
  assert.equal(
    shapeBlockData(
      block("showcase"),
      {},
      bundle({ profile: { ...bundle().profile, drawer: "## Hi" } }),
    ),
    "## Hi",
  );
  assert.equal(
    shapeBlockData(block("text", { body: "  " }), {}, bundle()),
    null,
  );
  assert.equal(
    shapeBlockData(block("heading", { text: "" }), {}, bundle()),
    null,
  );
  assert.equal(shapeBlockData(block("social"), {}, bundle()), null);
  assert.equal(
    shapeBlockData(
      block("social"),
      {},
      bundle({ profile: { ...bundle().profile, steam_id: "1" } }),
    ),
    true,
  );
  assert.equal(
    shapeBlockData(block("activity"), { entries: { data: [] } }, bundle()),
    null,
  );
  assert.equal(
    shapeBlockData(block("lists"), { lists: { data: [] } }, bundle()),
    null,
  );
  // The header and the comment wall are always drawn.
  assert.equal(shapeBlockData(block("identity"), {}, bundle()), true);
  assert.equal(shapeBlockData(block("comments"), {}, bundle()), true);
});

const withStreak = (streak: { current: number; best: number } | null) =>
  bundle({ profile: { ...bundle().profile, mission_streak: streak } });

/** A badges answer, newest first, with the slugs moderation hid. */
function badgesAnswer(slugs: string[], hidden: string[] = []) {
  return {
    data: {
      earned: slugs.map((slug, index) => ({
        slug,
        earned_at: new Date(Date.UTC(2026, 10, 30 - index)).toISOString(),
        hidden: hidden.includes(slug),
      })),
      holders: {},
      progress: null,
    },
  };
}

const EARNED = [
  "followers-100",
  "played-250",
  "likes-received-100",
  "followers-25",
  "played-50",
  "mutuals-3",
  "followers-3",
];

test("the badge block leaves the mission streak to the header", () => {
  const none = { badges: { data: { earned: [] } } };
  // A streak alone no longer draws the block: the header carries it.
  assert.equal(
    shapeBlockData(block("badges"), none, withStreak({ current: 3, best: 9 })),
    null,
  );
  assert.equal(
    shapeBlockData(
      block("badges"),
      { badges: null },
      withStreak({ current: 0, best: 4 }),
    ),
    null,
  );
  const shown = shapeBlockData(
    block("badges", { count: 4 }),
    { badges: badgesAnswer(EARNED, ["played-250"]) },
    withStreak({ current: 3, best: 9 }),
  );
  assert.deepEqual(Object.keys(shown ?? {}).sort(), ["badges", "total"]);
  assert.deepEqual(
    shown?.badges.map((entry) => entry.badge.slug),
    ["followers-100", "likes-received-100", "followers-25", "played-50"],
  );
  assert.equal(shown?.total, 6);
});

test("the header's strip asks the badge block's own request, once", () => {
  const strip = achievementsRequest(bundle());
  assert.ok(strip);
  assert.equal(strip.optional, true);
  assert.equal(
    requestKey(strip),
    requestKey(blockRequests(block("badges"), bundle()).badges),
  );
  // The header itself still reads nothing and draws in the first pass.
  assert.deepEqual(blockRequests(block("identity"), bundle()), {});
});

test("the header's strip shows the latest badges, none moderation hid", () => {
  const strip = shapeAchievements(
    badgesAnswer(EARNED, ["played-250", "followers-25"]),
    bundle(),
  );
  assert.equal(HEADER_BADGES, 5);
  assert.deepEqual(
    strip?.badges.map((entry) => entry.badge.slug),
    [
      "followers-100",
      "likes-received-100",
      "played-50",
      "mutuals-3",
      "followers-3",
    ],
  );
  assert.ok(strip?.badges.every((entry) => !entry.hidden));
  assert.equal(strip?.streak, null);
  // Fewer than five: all of them, newest first. Slugs this build does not
  // know are left out rather than drawn blank.
  assert.deepEqual(
    shapeAchievements(
      badgesAnswer(["played-10", "no-such-badge", "followers-3"]),
      bundle(),
    )?.badges.map((entry) => entry.badge.slug),
    ["played-10", "followers-3"],
  );
});

test("the header's strip carries the streak only when shown and begun", () => {
  const none = badgesAnswer([]);
  // Begun, with badges or without.
  assert.deepEqual(
    shapeAchievements(none, withStreak({ current: 3, best: 9 })),
    { badges: [], streak: { current: 3, best: 9 } },
  );
  assert.deepEqual(
    shapeAchievements(
      badgesAnswer(["played-10"]),
      withStreak({ current: 0, best: 4 }),
    )?.streak,
    { current: 0, best: 4 },
  );
  // The switch off (or a reader who may not see it) answers null; a replica
  // before 0161 answers no field; a best of 0 never began. Badges stay.
  for (const hidden of [
    withStreak(null),
    bundle(),
    withStreak({ current: 0, best: 0 }),
  ]) {
    assert.equal(shapeAchievements(none, hidden), null);
    assert.deepEqual(
      shapeAchievements(badgesAnswer(["played-10"]), hidden)?.streak,
      null,
    );
  }
  // The badges read failed (a replica before badges): the streak alone.
  assert.deepEqual(
    shapeAchievements(null, withStreak({ current: 5, best: 5 })),
    { badges: [], streak: { current: 5, best: 5 } },
  );
});

test("a profile with nothing to show, or behind a block, has no strip", () => {
  assert.equal(shapeAchievements(badgesAnswer([]), bundle()), null);
  assert.equal(shapeAchievements(null, withStreak(null)), null);
  assert.equal(
    shapeAchievements(badgesAnswer(["played-10"], ["played-10"]), bundle()),
    null,
  );
  const blocked = bundle({
    profile: { ...bundle().profile, mission_streak: { current: 3, best: 9 } },
    viewerBlocked: true,
    interactionBlocked: true,
  });
  assert.equal(achievementsRequest(blocked), null);
  assert.equal(shapeAchievements(badgesAnswer(EARNED), blocked), null);
});

test("the shared profile data is shaped once for every block", () => {
  const shaped = shapeProfileBundle(
    {
      profile: { data: bundle().profile, suspension: [] },
      summary: { data: bundle().summary },
      social: {
        data: {
          ...bundle().social,
          block_state: { viewer_blocked: false, blocked_by_target: true },
        },
      },
      minerals: {
        data: [
          { mineral: "quartz", amount: 2 },
          { mineral: "ruby", amount: 3 },
        ] as never,
        standing: null,
        grants: [],
      },
    },
    PROFILE_ID,
  );
  assert.equal(shaped.mineralCount, 5);
  assert.equal(shaped.isOwner, true);
  assert.equal(shaped.interactionBlocked, true);
});

test("columns are placed through variables read by fixed classes", () => {
  const section = {
    tablet: "columns" as const,
    stackOrder: "reverse" as const,
    columns: [{ span: 4 }, { span: 8 }],
  };
  const [side, main] = resolveSectionGrid(section);
  assert.deepEqual(layoutColumnStyle(side), {
    "--span-m": 12,
    "--span-t": 4,
    "--span-d": 4,
    "--order-m": 1,
    "--order-t": 0,
    "--order-d": 0,
  });
  assert.equal(layoutColumnStyle(main)["--order-m" as never], 0);
  const classes = layoutColumnClass({ gap: "md" });
  for (const token of [
    "col-span-full",
    "@3xl/profile:col-span-(--span-t)",
    "@5xl/profile:col-span-(--span-d)",
    "order-(--order-m)",
    "@5xl/profile:order-(--order-d)",
    "@lg/profile:[--layout-gap:30px]",
    "gap-(--layout-gap)",
  ])
    assert.ok(classes.split(" ").includes(token), token);
});

test("pages and sections map their settings to classes", () => {
  // The container and the stack are two elements: a container query never
  // applies to the container itself, so a gap on it could not widen.
  assert.equal(layoutPageClass(), "@container/profile min-w-0");
  assert.match(
    layoutStackClass({ width: "standard", density: "comfortable" }),
    /flex-col gap-8 @lg\/profile:gap-10/,
  );
  assert.match(
    layoutStackClass({ width: "wide", density: "compact" }),
    /gap-6/,
  );
  assert.equal(
    layoutPageStyle({ width: "standard", density: "compact" }),
    undefined,
  );
  assert.deepEqual(layoutPageStyle({ width: "wide", density: "compact" }), {
    paddingInline: 12,
    "--profile-page-gutter": "12px",
  });
  const plain = layoutSectionClass({
    gap: "lg",
    valign: "start",
    surface: "none",
  });
  assert.match(plain, /grid-cols-1 @3xl\/profile:grid-cols-12/);
  assert.match(plain, /\[--layout-gap:40px\] gap-\(--layout-gap\)/);
  assert.match(plain, /items-start/);
  assert.doesNotMatch(plain, /bg-panel/);
  assert.match(
    layoutSectionClass({ gap: "sm", valign: "stretch", surface: "panel" }),
    /items-stretch.*bg-panel/,
  );
});

test("visibility writes only the devices that change", () => {
  const all = { mobile: true, tablet: true, desktop: true };
  assert.equal(blockVisibilityClass(all), "");
  assert.equal(
    blockVisibilityClass({ mobile: false, tablet: true, desktop: true }),
    "hidden @3xl/profile:block",
  );
  assert.equal(
    blockVisibilityClass({ mobile: true, tablet: true, desktop: false }),
    "@5xl/profile:hidden",
  );
  assert.equal(
    blockVisibilityClass({ mobile: true, tablet: false, desktop: true }),
    "@3xl/profile:hidden @5xl/profile:block",
  );
  assert.equal(
    blockVisibilityClass({ mobile: false, tablet: false, desktop: false }),
    "hidden",
  );
});

test("a block's frame carries its style", () => {
  const all = { mobile: true, tablet: true, desktop: true };
  const plain = blockFrameClass(
    {
      surface: "none",
      padding: "none",
      align: "start",
      height: "auto",
      ...BLOCK_STYLE_ADDITIONS,
    },
    all,
  );
  assert.equal(plain, "@container/block min-w-0");
  const framed = blockFrameClass(
    {
      surface: "panel",
      padding: "md",
      align: "center",
      height: "lg",
      ...BLOCK_STYLE_ADDITIONS,
    },
    { ...all, mobile: false },
  );
  for (const token of ["bg-panel", "p-4", "text-center", "min-h-64", "hidden"])
    assert.ok(framed.split(" ").includes(token), token);
});

test("only a header opening the page owns the page banner", () => {
  const layout = defaultLayout();
  assert.deepEqual(blockPlacement(layout, "identity"), {
    fullWidth: true,
    pageBanner: true,
  });
  assert.deepEqual(blockPlacement(layout, "shortcuts"), {
    fullWidth: true,
    pageBanner: false,
  });
  const sidebar: ProfileLayout = {
    ...layout,
    sections: [
      {
        ...flow(layout.sections[0]),
        columns: [
          {
            id: "sidecolumn",
            span: 4,
            blocks: [createBlock("identity", "identity")],
          },
          { id: "maincolumn", span: 8, blocks: [] },
        ],
      },
    ],
  };
  assert.deepEqual(blockPlacement(sidebar, "identity"), {
    fullWidth: false,
    pageBanner: false,
  });
});

test("only a hero header with its banner pulls the page up under the site header", () => {
  const layout = defaultLayout();
  assert.equal(layoutOwnsPageBanner(layout), true);
  const withHeader = (
    identity: BlockOf<"identity">,
    surface: "none" | "panel" = "none",
  ): ProfileLayout => ({
    ...layout,
    sections: [
      {
        ...flow(layout.sections[0]),
        surface,
        columns: [{ ...columnsOf(layout.sections[0])[0], blocks: [identity] }],
      },
    ],
  });
  const header = (config: Partial<BlockOf<"identity">["config"]>) => {
    const made = createBlock("identity", "identity");
    return { ...made, config: { ...made.config, ...config } };
  };
  // A card or a centred header sits in the flow, banner inside it.
  assert.equal(
    layoutOwnsPageBanner(withHeader(header({ variant: "card" }))),
    false,
  );
  assert.equal(
    layoutOwnsPageBanner(withHeader(header({ variant: "centered" }))),
    false,
  );
  // A hero without its banner has nothing to put behind the site header.
  assert.equal(
    layoutOwnsPageBanner(withHeader(header({ banner: false }))),
    false,
  );
  // A section with a surface frames its header, so the banner stays inside.
  assert.equal(layoutOwnsPageBanner(withHeader(header({}), "panel")), false);
  assert.equal(
    blockPlacement(withHeader(header({}), "panel"), "identity").pageBanner,
    false,
  );
  // A hero in a sidebar does not own the page either.
  const sidebar: ProfileLayout = {
    ...layout,
    sections: [
      {
        ...flow(layout.sections[0]),
        columns: [
          { id: "sidecolumn", span: 4, blocks: [header({})] },
          { id: "maincolumn", span: 8, blocks: [] },
        ],
      },
    ],
  };
  assert.equal(layoutOwnsPageBanner(sidebar), false);
});

test("a blocked viewer gets the header and the shortcuts, in a layout that still draws", () => {
  const base = defaultLayout();
  const section = (id: string, columns: FlowSection["columns"]) => ({
    ...flow(base.sections[0]),
    id,
    columns,
  });
  const layout: ProfileLayout = {
    ...base,
    sections: [
      section("topsection", [
        {
          id: "topcolumn",
          span: 12,
          blocks: [
            createBlock("identity", "identity"),
            createBlock("showcase", "showcase"),
          ],
        },
      ]),
      section("splitsection", [
        {
          id: "sidecolumn",
          span: 3,
          blocks: [
            createBlock("shortcuts", "shortcuts"),
            createBlock("text", "sidetext"),
          ],
        },
        {
          id: "middlecolumn",
          span: 6,
          blocks: [createBlock("comments", "comments")],
        },
        { id: "endcolumn", span: 3, blocks: [createBlock("text", "endtext")] },
      ]),
      section("lastsection", [
        {
          id: "lastcolumn",
          span: 12,
          blocks: [createBlock("text", "lasttext")],
        },
      ]),
    ],
  };
  assert.equal(validateLayout(layout).ok, true);
  const shown = blockedLayout(layout);
  const outline = shown.sections.map((each) => ({
    id: each.id,
    columns: columnsOf(each).map((column) => ({
      id: column.id,
      span: column.span,
      blocks: column.blocks.map((block) => block.type),
    })),
  }));
  // Empty columns and sections are gone, and the lone column that is left
  // takes its whole row instead of a quarter of it.
  assert.deepEqual(outline, [
    {
      id: "topsection",
      columns: [{ id: "topcolumn", span: 12, blocks: ["identity"] }],
    },
    {
      id: "splitsection",
      columns: [{ id: "sidecolumn", span: 12, blocks: ["shortcuts"] }],
    },
  ]);
  assert.equal(validateLayout(shown).ok, true);
  // The original is not touched: the page still reads it for the banner.
  assert.equal(layout.sections.length, 3);
  // Two columns that are left widen in proportion to what they had.
  const pair = blockedLayout({
    ...layout,
    sections: [
      section("pairsection", [
        {
          id: "leftcolumn",
          span: 3,
          blocks: [createBlock("identity", "identity")],
        },
        {
          id: "middlecolumn",
          span: 3,
          blocks: [createBlock("comments", "comments")],
        },
        {
          id: "rightcolumn",
          span: 6,
          blocks: [createBlock("shortcuts", "shortcuts")],
        },
      ]),
    ],
  });
  assert.deepEqual(
    columnsOf(pair.sections[0]).map((column) => column.span),
    [4, 8],
  );
  assert.equal(validateLayout(pair).ok, true);
});

test("a header after a heading a blocked viewer does not see draws no page banner", () => {
  const base = defaultLayout();
  const layout: ProfileLayout = {
    ...base,
    sections: [
      {
        ...flow(base.sections[0]),
        columns: [
          {
            ...columnsOf(base.sections[0])[0],
            blocks: [
              createBlock("heading", "heading"),
              createBlock("identity", "identity"),
              createBlock("shortcuts", "shortcuts"),
            ],
          },
        ],
      },
    ],
  };
  // The page does not pull itself up under the site header for this layout.
  assert.equal(layoutOwnsPageBanner(layout), false);
  const shown = blockedLayout(layout);
  // Without the heading the header opens the drawn layout, which on its own
  // would claim the page banner the page never painted.
  assert.equal(columnsOf(shown.sections[0])[0].blocks[0].type, "identity");
  assert.equal(blockPlacement(shown, "identity").pageBanner, true);
  assert.deepEqual(drawnBlockPlacement(shown, layout, "identity"), {
    fullWidth: true,
    pageBanner: false,
  });
  // The default layout is unchanged by the block: its header keeps the top.
  const fallback = defaultLayout();
  assert.deepEqual(
    drawnBlockPlacement(blockedLayout(fallback), fallback, "identity"),
    { fullWidth: true, pageBanner: true },
  );
});

test("stretched columns grow their last block to the row's height", () => {
  assert.ok(
    layoutColumnClass({ gap: "md", valign: "stretch" })
      .split(" ")
      .includes("[&>:last-child]:grow"),
  );
  assert.ok(
    !layoutColumnClass({ gap: "md", valign: "start" }).includes("grow"),
  );
  assert.ok(!layoutColumnClass({ gap: "md" }).includes("grow"));
});

test("the gap classes and the exported gap sizes agree", () => {
  for (const [gap, px] of Object.entries(SECTION_GAP_PX)) {
    const classes = layoutSectionClass({
      gap: gap as keyof typeof SECTION_GAP_PX,
      valign: "start",
      surface: "none",
    }).split(" ");
    assert.ok(classes.includes(`[${LAYOUT_GAP_VAR}:${px.narrow}px]`), gap);
    if (px.wide !== px.narrow)
      assert.ok(
        classes.includes(`@lg/profile:[${LAYOUT_GAP_VAR}:${px.wide}px]`),
        gap,
      );
    assert.ok(classes.includes(`gap-(${LAYOUT_GAP_VAR})`), gap);
  }
});
