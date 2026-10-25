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
