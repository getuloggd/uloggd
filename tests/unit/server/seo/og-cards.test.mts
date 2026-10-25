import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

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

test("every share card carries the brand mark", async () => {
  // Most go through `ogCard`, which draws it. The year retrospective has its
  // own layout and has to import the mark, which is how it ended up with its
  // own copy of the lettered placeholder and stayed on it after every other
  // card moved off.
  const routes = await ogRoutes(ROOT);
  assert.ok(routes.length >= 5, `only found ${routes.length} share cards`);
  // A route may delegate instead of drawing: the library, reviews and
  // gallery cards differ only in which word goes on top, so they share one
  // builder, and a shot's card and a clip's share another. The delegates are
  // checked below rather than trusted.
  for (const [file, name] of [
    ["src/server/seo/og-workspace-card.tsx", "workspace"],
    ["src/server/seo/og-screenshot-card.tsx", "shot and clip"],
  ]) {
    const builder = await readFile(path.join(process.cwd(), file), "utf8");
    assert.ok(
      builder.includes("ogImage("),
      `the shared ${name} card stopped using the shared card`,
    );
  }
  for (const route of routes) {
    const source = await readFile(route, "utf8");
    const relative = path.relative(process.cwd(), route);
    assert.ok(
      source.includes("ogImage(") ||
        source.includes("BRAND_MARK") ||
        source.includes("workspaceCard") ||
        source.includes("screenshotCard"),
      `${relative} neither uses the shared card nor draws the mark`,
    );
  }
});

test("every Open Graph card also serves the same image to Twitter", async () => {
  const routes = await ogRoutes(ROOT);
  for (const route of routes) {
    const twitterRoute = path.join(path.dirname(route), "twitter-image.tsx");
    const source = await readFile(twitterRoute, "utf8");
    assert.match(
      source,
      /from "\.\/opengraph-image"/,
      `${path.relative(process.cwd(), twitterRoute)} does not reuse its Open Graph card`,
    );
  }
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
  const card = await readFile(
    path.join(process.cwd(), "src/server/seo/og-screenshot-card.tsx"),
    "utf8",
  );
  assert.ok(
    /shot\.sensitive/.test(card),
    "the screenshot card does not consult the sensitive flag",
  );
  // Selecting the column and never branching on it is exactly the bug that
  // shipped, so the flag has to reach the image decision and not only the
  // query.
  assert.ok(
    /image:\s*shot\.sensitive/.test(card),
    "the sensitive flag does not gate the image",
  );
  // A covered item draws nothing of its own: not the picture (its thumbnail,
  // or the capture when it has none), and not a clip's poster, which is the
  // same column. Not even fetched.
  assert.match(
    card,
    /covered\s*\?\s*null\s*:\s*await renderableImage\(\s*getMediaUrl\(shot\.thumbnail_url \?\? shot\.image_url\)/,
  );
  // And a sensitive one does not fetch the game's cover either: it draws
  // neither.
  assert.match(
    card,
    /rendered \|\| shot\.sensitive \? null : await renderableImage\(game\?\.coverUrl\)/,
  );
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
      source.includes(`screenshotCard(id, lang, "${route}")`),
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
    /tierlistImage/,
    "the tierlist card does not preview its tier rows",
  );
  // Its covers reach the renderer as one picture per row, fetched first
  // with a time limit; the renderer was handed up to 24 remote addresses
  // and fetched them itself on every render.
  assert.match(route, /covers: await coverStrip\(/);
  const frame = await readFile(
    path.join(process.cwd(), "src/server/seo/og-tierlist-card.tsx"),
    "utf8",
  );
  assert.match(frame, /src=\{row\.covers\.image\}/);
  assert.doesNotMatch(frame, /row\.covers\.(slice|map)\(/);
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

test("the profile card is the name, the picture and the counts", async () => {
  // It used to carry the level and the check mark. A card is read at a glance
  // in somebody else's chat, where those two crowded the three things that
  // actually identify the account, and the level cost six table reads of its
  // own on every unfurl. The assertion is now the opposite of what it was.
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
  assert.ok(
    !/verified/.test(route),
    "the profile card draws a check mark again",
  );
  assert.match(route, /stats:/, "the profile card lost its counts");
});
