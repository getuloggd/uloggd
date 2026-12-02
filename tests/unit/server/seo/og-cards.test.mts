import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { CARD_DESIGN, CARD_IMAGE_ID } from "@/server/seo/card-design.ts";

/**
 * What the share cards are allowed to say.
 *
 * An unfurl is the least consenting surface on the site: it renders into
 * somebody else's chat, at full size, for people who never chose to open it.
 * Two of these had shipped wrong. The screenshot card read the sensitive flag
 * and then drew the picture anyway, and the list card never selected `kind`,
 * so every tierlist unfurled claiming to be a plain list.
 */
const ROOT = path.join(process.cwd(), "src/app/[lang]");

async function ogRoutes(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const found: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...(await ogRoutes(full)));
    else if (entry.name === "opengraph-image.tsx") found.push(full);
  }
  return found;
}

test("every share card is drawn from the one frame", async () => {
  // The year retrospective and the tier list had layouts of their own, each
  // with a hand-copied header, and both drifted from the rest (one stayed on
  // the lettered placeholder after every other card moved off). Every kind
  // is built from og-card.tsx's spread now, whose head is the wordmark, and
  // no route draws a frame of its own.
  const routes = await ogRoutes(ROOT);
  assert.ok(routes.length >= 25, `only found ${routes.length} share cards`);
  const frame = await readFile(
    path.join(process.cwd(), "src/server/seo/og-card.tsx"),
    "utf8",
  );
  assert.match(frame, /export function Spread\(/);
  assert.match(frame, /brand \? <Brand key="brand" \/> : null/);
  for (const file of [
    "og-person-cards.tsx",
    "og-content-cards.tsx",
    "og-catalogue-cards.tsx",
    "og-site-cards.tsx",
  ]) {
    const builder = await readFile(
      path.join(process.cwd(), "src/server/seo", file),
      "utf8",
    );
    assert.match(builder, /<Spread/, `${file} draws outside the frame`);
    assert.doesNotMatch(builder, /BRAND_MARK|linear-gradient|radial-gradient/);
  }
  for (const route of routes) {
    const source = await readFile(route, "utf8");
    const relative = path.relative(process.cwd(), route);
    assert.doesNotMatch(
      source,
      /<div|BRAND_MARK|new ImageResponse/,
      `${relative} draws a frame of its own`,
    );
    assert.match(
      source,
      /from "@\/server\/seo\/og-(card|site-cards|person-cards|content-cards|catalogue-cards|workspace-card|screenshot-card)"/,
      `${relative} does not draw from the shared cards`,
    );
  }
});

test("no card names its kind over its title, and no fact went with it", async () => {
  // Every card opened on its kind in small tracked accent capitals
  // ("Perfil", "Jogo · 2025", "Premiação · 2026", "Empresa"), which a friend
  // of the owner read as filler (2026-10-26). What a card is, its art, title
  // and facts say; a year or a day such a line carried is on the line the
  // card already has. The drawn cards are held to it in
  // og-cards-render.test.mts; here, what the routes and the site's pages
  // hand to the frame.
  const seo = path.join(process.cwd(), "src/server/seo");
  const sources = [
    ...(await ogRoutes(ROOT)),
    ...(await readdir(seo))
      .filter((name) => /\.tsx?$/.test(name))
      .map((name) => path.join(seo, name)),
  ];
  for (const file of sources) {
    const source = await readFile(file, "utf8");
    const relative = path.relative(process.cwd(), file);
    assert.doesNotMatch(source, /Eyebrow|\beyebrow\??:/, relative);
    assert.doesNotMatch(source, /plainCard\(lang,/, relative);
  }
  const read = (file: string) => readFile(path.join(seo, file), "utf8");
  // A game's year leads its credits; a session's day joins its time; an
  // edition's year leads its facts; a list's count is a fact of its own.
  assert.match(
    await read("og-catalogue-cards.tsx"),
    /\[year \? String\(year\) : null, \.\.\.credit\]/,
  );
  const content = await read("og-content-cards.tsx");
  assert.match(
    content,
    /<Facts\s+items=\{\[\s*playedOn \? calendarDate\(playedOn, lang\) : null,/,
  );
  assert.match(
    content,
    /<Facts\s+items=\{\[\s*name\.includes\(String\(year\)\) \? null : String\(year\),/,
  );
  assert.equal(
    content.match(
      /<Facts items=\{\[count \? plural\(count, lang, \.\.\.GAMES\)/g,
    )?.length,
    2,
    "a list or a board lost its count",
  );
});

test("a card is one address: Next fills twitter:image from the card", async () => {
  // Each route had a `twitter-image.tsx` re-exporting its card, which gave
  // every page two image addresses for one picture (two edge cache keys).
  // Next fills `twitter:image` from `og:image` when the page names none
  // (resolve-metadata's postProcessMetadata), so the twins are gone, and
  // socialMetadata names a Twitter image only with the card it names.
  const found: string[] = [];
  const stack = [path.join(process.cwd(), "src/app")];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (/^twitter-image\./.test(entry.name))
        found.push(path.relative(process.cwd(), full));
    }
  }
  assert.deepEqual(found, []);
  const seo = await readFile(
    path.join(process.cwd(), "src/server/seo/seo.ts"),
    "utf8",
  );
  assert.match(
    seo,
    /\.\.\.\(card \? \{ images: \[\{ url: card, alt \}\] \} : \{\}\)/,
  );
});

test("every card's address carries the design's version", async () => {
  // A chat app keeps a preview by its picture's address. The site's card had
  // no id (`/pt-BR/opengraph-image`), kept that address through the
  // editorial redesign, and uloggd.com went on unfurling the old card where
  // it had been shared before; `/en`, never shared, showed the new one
  // (2026-10-26). So every route names its one picture with the design's id
  // (`card-<design>`), from the constant that is also the Redis namespace: a
  // new design is a new address and a new namespace at once.
  const read = (file: string) =>
    readFile(path.join(process.cwd(), file), "utf8");
  assert.match(CARD_DESIGN, /^v\d+$/);
  assert.equal(CARD_IMAGE_ID, `card-${CARD_DESIGN}`);
  const routes = await ogRoutes(ROOT);
  for (const route of routes) {
    const source = await readFile(route, "utf8");
    const relative = path.relative(process.cwd(), route);
    assert.match(
      source,
      /export function generateImageMetadata\([\s\S]*?return cardImageMetadata\(/,
      `${relative} names its picture without the design's id`,
    );
    // A static `alt`, `size` or `contentType` is what a route without
    // `generateImageMetadata` says; with it, they would be ignored.
    assert.doesNotMatch(
      source,
      /^export const (alt|size|contentType)\b/m,
      relative,
    );
  }
  // The two kinds that had no id: the site's card, inherited by the pages
  // without one, and the documentation's, which each page names.
  for (const route of [
    "src/app/[lang]/opengraph-image.tsx",
    "src/app/[lang]/developers/docs/card/[page]/opengraph-image.tsx",
  ])
    assert.ok(
      routes.includes(path.join(process.cwd(), route)),
      `${route} is not a card route any more`,
    );
  assert.match(await read("src/server/seo/og-route.ts"), /id: CARD_IMAGE_ID/);
  assert.match(
    await read("src/server/seo/seo.ts"),
    /return `\/\$\{lang\}\/opengraph-image\/\$\{CARD_IMAGE_ID\}`;/,
  );
  assert.match(
    await read("src/server/seo/site-pages.ts"),
    /\/opengraph-image\/\$\{CARD_IMAGE_ID\}`;/,
  );
  assert.match(
    await read("src/integrations/redis/redis-share-image-store.ts"),
    /namespace = `\{uloggd:og:\$\{CARD_DESIGN\}\}`/,
  );
  // The home names the site's card at the design's address, not the bare
  // one, which no longer answers.
  const home = await read("src/app/[lang]/(platform)/(home)/page.tsx");
  assert.match(home, /image: siteCardPath\(lang\)/);
  assert.doesNotMatch(home, /opengraph-image`/);

  // The proxy answers 404 under /developers for anything that is not a
  // section or a card, so it has to let any design's id through.
  const proxy = await read("src/proxy.ts");
  const literal = /const card =\s*\/(\^.+?\$)\/\.test\(/.exec(proxy)?.[1];
  assert.ok(literal, "the proxy's card address is not where it was");
  const card = new RegExp(literal);
  for (const rest of [
    `opengraph-image-1a2b3c/${CARD_IMAGE_ID}`,
    `docs/card/index/opengraph-image/${CARD_IMAGE_ID}`,
    "docs/card/resources~library/opengraph-image/card-v9",
  ])
    assert.ok(card.test(rest), `the proxy answers 404 for ${rest}`);
  assert.ok(!card.test("docs/card/index/opengraph-image/../../home"));
  // An address without the id is no card. Let through, the bare
  // documentation card fell to the docs catch-all, whose notFound() comes
  // after the layout has streamed, so old unfurls got a 200 page. `card` was
  // the landing's id before the design's.
  for (const rest of [
    "docs/card/index/opengraph-image",
    "opengraph-image",
    "opengraph-image-1a2b3c",
    "opengraph-image-1a2b3c/card",
  ])
    assert.ok(!card.test(rest), `the proxy lets ${rest} through`);
});

test("wallet metadata describes and localizes the public collection", async () => {
  const page = await readFile(
    path.join(
      process.cwd(),
      "src/app/[lang]/(platform)/wallet/[username]/page.tsx",
    ),
    "utf8",
  );
  assert.match(
    page,
    /socialMetadata\(\{[\s\S]*?path: `\/wallet\/\$\{profile\.username\}`/,
  );
  assert.match(page, /largeImage: true/);
});

test("the card header carries the real mark, not a placeholder", async () => {
  // It drew a blurple square with a letter in it for months. An unfurl is
  // often the first time somebody sees the site, and it was showing them a
  // logo that appears nowhere else on it.
  const card = await readFile(
    path.join(process.cwd(), "src/server/seo/og-card.tsx"),
    "utf8",
  );
  assert.ok(
    card.includes("data:image/png;base64,"),
    "the brand mark is not inlined in the card",
  );
  assert.ok(
    !/borderRadius: 10,\s*background: "#5865f2",\s*color: "white",\s*\}\}\s*>\s*u\s*</.test(
      card,
    ),
    "the lettered placeholder is still being drawn",
  );
});

test("a sensitive shot or clip never reaches an unfurl", async () => {
  // One card for both, drawn by the shot's and the clip's routes alike.
  const reader = await readFile(
    path.join(process.cwd(), "src/server/seo/og-screenshot-card.tsx"),
    "utf8",
  );
  assert.ok(
    /shot\.sensitive/.test(reader),
    "the screenshot card does not consult the sensitive flag",
  );
  // Selecting the column and never branching on it is exactly the bug that
  // shipped, so the flags have to reach the pictures handed to the drawing,
  // not only the query. A covered item hands over no picture of its own (the
  // capture, or a clip's poster, which is the same column), so it is never
  // fetched; a sensitive one hands over no cover either.
  assert.match(
    reader,
    /picture: covered \? null : \(shot\.image_url \?\? shot\.thumbnail_url\)/,
  );
  assert.match(reader, /cover: shot\.sensitive \? null :/);
  assert.match(
    reader,
    /covered = shot\.sensitive\s*\?\s*"sensitive"\s*:\s*shot\.contains_spoilers\s*\?\s*"spoiler"/,
  );
  // The drawing fetches only what it was given: the picture when there is
  // one, the cover in its place when there is not.
  const card = await readFile(
    path.join(process.cwd(), "src/server/seo/og-content-cards.tsx"),
    "utf8",
  );
  assert.match(card, /picture\s*\?\s*bleedArt\(picture/);
  assert.match(card, /cover && picture\s*\?\s*renderableImage/);
  for (const route of ["shot", "clip"]) {
    const source = await readFile(
      path.join(
        process.cwd(),
        `src/app/[lang]/(platform)/${route}/[id]/opengraph-image.tsx`,
      ),
      "utf8",
    );
    assert.match(source, /shareImage\(/, route);
    assert.ok(
      source.includes("screenshotCard(id, lang)"),
      `${route} draws another kind's card`,
    );
  }
});

test("a tierlist unfurls as a tierlist", async () => {
  const route = await readFile(
    path.join(
      process.cwd(),
      "src/app/[lang]/(platform)/lists/[id]/opengraph-image.tsx",
    ),
    "utf8",
  );
  assert.ok(
    /api\.optional<ListResponse>/.test(route),
    "the list card must read its kind from the public list API",
  );
  assert.ok(
    /kind === "TIERLIST"/.test(route),
    "the list card does not distinguish a tierlist",
  );
  assert.match(
    route,
    /api\.get<TierlistResponse>/,
    "the tierlist card still counts the collection item table",
  );
  assert.match(
    route,
    /tierlistCard\(/,
    "the tierlist card does not preview its tier rows",
  );
  // Its covers reach the renderer as one picture per row, fetched first
  // with a time limit; the renderer was handed up to 24 remote addresses
  // and fetched them itself on every render.
  const card = await readFile(
    path.join(process.cwd(), "src/server/seo/og-content-cards.tsx"),
    "utf8",
  );
  assert.match(card, /coverStrip\(row\.covers\.slice\(0, 6\)/);
  assert.match(card, /src=\{strips\[index\]!\.image\}/);
});

test("a pyramid unfurls as a pyramid, and a bingo card as its card", async () => {
  // Both came with migration 0142. A build that does not know them draws a
  // pyramid as a tier list of its first four rows and a card as a collection
  // of its first six covers, so each kind's layout is branched on here.
  const route = await readFile(
    path.join(
      process.cwd(),
      "src/app/[lang]/(platform)/lists/[id]/opengraph-image.tsx",
    ),
    "utf8",
  );
  // A pyramid is a tier list (kind TIERLIST) with its shape, read from the
  // list's own answer; its rows are the board's first five.
  assert.match(route, /tier && list\.tier_shape === "PYRAMID"/);
  assert.match(route, /pyramidCard\(/);
  assert.match(route, /tier\.tiers\.slice\(0, PYRAMID_ROWS\)/);
  // A card's games where they sit, by cell, never by position.
  assert.match(route, /list\.kind === "BINGO"/);
  assert.match(route, /cells\[item\.cell!\] =/);
  assert.match(route, /bingoCard\(/);
  // Nobody's marks: the card is one picture for every reader, read without
  // a session, and each reader's marks are theirs alone (0142).
  assert.doesNotMatch(route, /viewer_marks|list_bingo_marks|marked/);

  const card = await readFile(
    path.join(process.cwd(), "src/server/seo/og-content-cards.tsx"),
    "utf8",
  );
  const body = (name: string) => {
    const from = card.slice(card.indexOf(`export async function ${name}(`));
    return from.slice(0, from.indexOf("\n}\n"));
  };
  const pyramid = body("pyramidCard");
  // The k-th row holds k games, as save_tierlist counts them, each row's
  // covers one picture; an empty row asks for none.
  assert.match(pyramid, /row\.covers\.slice\(0, index \+ 1\)/);
  assert.match(
    pyramid,
    /row\.length \? coverStrip\(row, tile, 1\) : Promise\.resolve\(null\)/,
  );
  assert.match(pyramid, /tierColor\(row\.color\)/);
  const bingo = body("bingoCard");
  // One picture per row of five cells, an empty cell keeping its place; a
  // row with no game asks for none, and the centre is never fetched.
  assert.match(
    bingo,
    /row\.some\(Boolean\) \? coverStrip\(row, tile, 1\) : Promise\.resolve\(null\)/,
  );
  assert.match(bingo, /cell === BINGO_FREE_CELL \? null :/);
  assert.match(bingo, /tri\(lang, "Livre", "Free", "Libre"\)/);
  assert.match(bingo, /<Brand /);
  // The three boards share the head: name, words, count, author.
  for (const name of ["tierlistCard", "pyramidCard", "bingoCard"])
    assert.match(
      body(name),
      /return boardCard\(\{ lang, name, body, count, art, person, avatar \}\);/,
      name,
    );
});

test("share-card images are detected from bytes instead of filename", async () => {
  const source = await readFile(
    path.join(process.cwd(), "src/server/seo/og-image-source.ts"),
    "utf8",
  );
  assert.doesNotMatch(
    source,
    /DIRECTLY_RENDERABLE\.test\([^)]*\)\) return url/,
    "a misleading .jpg extension can still bypass image conversion",
  );
  assert.match(
    source,
    /source\[0\] === 0xff[\s\S]*source\[1\] === 0xd8/,
    "JPEG detection does not inspect the fetched bytes",
  );
  assert.match(
    source,
    /await fetch\(getMediaUrl\(url\)/,
    "remote profile images are not fetched before their format is decided",
  );
});

test("the profile card is the name with its mark, the picture and the counts", async () => {
  // It used to carry the level, which cost six table reads of its own on
  // every unfurl, and then nothing at all beside the name. The verified mark
  // is on every card now, the profile's included (the owner's choice,
  // 2026-10-25): it is the one thing about a name that cannot be
  // self-declared. The level stays off.
  const route = await readFile(
    path.join(
      process.cwd(),
      "src/app/[lang]/(platform)/u/[username]/opengraph-image.tsx",
    ),
    "utf8",
  );
  assert.ok(
    !/level:|getProfileLevel/.test(route),
    "the profile card draws a level again, and pays for it",
  );
  const cards = await readFile(
    path.join(process.cwd(), "src/server/seo/og-person-cards.tsx"),
    "utf8",
  );
  const from = cards.slice(cards.indexOf("export async function profileCard"));
  const profile = from.slice(0, from.indexOf("\n}\n"));
  assert.match(
    profile,
    /profile\.verified \?[\s\S]*VERIFIED_MARK/,
    "the profile card lost its verified mark",
  );
  assert.match(
    profile,
    /<Figures items=\{rows\} \/>/,
    "the profile card lost its counts",
  );
  // Every person on every card is drawn by the one component, mark included.
  const frame = await readFile(
    path.join(process.cwd(), "src/server/seo/og-card.tsx"),
    "utf8",
  );
  assert.match(frame, /export function Byline\([\s\S]*?<Verified/);
  assert.match(frame, /export function PersonTitle\([\s\S]*?<Verified/);
});
