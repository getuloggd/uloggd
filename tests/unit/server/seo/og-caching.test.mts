import assert from "node:assert/strict";
import test from "node:test";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * Why share cards were slow, in one rule.
 *
 * Every card read through the cookie-bound Supabase client. Link previewers
 * send no cookies, so that bought nothing in access, but a `cookies()` call
 * opts a route out of every cache Next has: each unfurl re-ran the queries,
 * re-fetched the avatar and re-encoded a PNG from scratch.
 *
 * What actually fixed it was a header. Next answers a dynamic route with
 * `max-age=0, must-revalidate`, which tells every cache in the path to keep
 * nothing, so each paste of a link redrew the card from scratch. Measured:
 * still 1.0s per request after the cookie was gone and the queries were
 * cached, because neither of those is what a link previewer talks to.
 *
 * So three things have to hold. Every card carries a shared-cache header. No
 * card route, and nothing it calls, touches cookies. And the card routes stay
 * reachable without an account, since a previewer arrives with no session.
 *
 * Since 2026-10-25 the finished card is kept in Redis (share-image.ts): every
 * route answers through `shareImage`, the one place that sets the headers,
 * and the one renderer (og-render.ts) is the only `ImageResponse` left. The
 * routes are `force-dynamic`, so Next never prerenders a card, and nothing
 * on their path swallows Next's own errors.
 */

const ROOT = process.cwd();

async function imageRoutes(): Promise<string[]> {
  const found: string[] = [];
  const stack = [path.join(ROOT, "src/app")];
  while (stack.length) {
    const dir = stack.pop()!;
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (/^(opengraph|twitter)-image\.tsx$/.test(entry.name))
        found.push(path.relative(ROOT, full));
    }
  }
  return found.sort();
}

test("every card answers with a shared-cache header", async () => {
  // One place sets it, so the assertion is that nothing builds an
  // `ImageResponse` or answers a card without going through it.
  const core = await readFile(
    path.join(ROOT, "src/server/seo/share-image-core.ts"),
    "utf8",
  );
  assert.match(
    core,
    /OG_CACHE_CONTROL =\s*"[^"]*s-maxage=\d+/,
    "the shared card no longer tells the CDN it may keep anything",
  );
  assert.match(
    core,
    /OG_CACHE_CONTROL =\s*"[^"]*stale-while-revalidate=\d+/,
    "the day boundary now costs somebody a full render",
  );
  assert.match(core, /"Cache-Control": image\.brief/);

  const drawers: string[] = [];
  for (const dir of ["src/app", "src/server", "src/features"]) {
    const stack = [path.join(ROOT, dir)];
    while (stack.length) {
      const current = stack.pop()!;
      for (const entry of await readdir(current, { withFileTypes: true })) {
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) stack.push(full);
        else if (/\.tsx?$/.test(entry.name)) {
          const source = await readFile(full, "utf8");
          if (source.includes("new ImageResponse"))
            drawers.push(path.relative(ROOT, full).split(path.sep).join("/"));
        }
      }
    }
  }
  assert.deepEqual(
    drawers,
    ["src/server/seo/og-render.ts"],
    "a card drawn outside the one renderer skips the Redis cache and its headers",
  );

  const unserved: string[] = [];
  for (const route of await imageRoutes()) {
    if (!route.endsWith("opengraph-image.tsx")) continue;
    const source = await readFile(path.join(ROOT, route), "utf8");
    if (!/return shareImage\(/.test(source)) unserved.push(route);
  }
  assert.deepEqual(
    unserved,
    [],
    `these answer without shareImage, so uncached and unguarded:\n${unserved.join("\n")}`,
  );
});

test("the card routes are reachable without an account", async () => {
  // A link previewer sends no cookies. The proxy answers anything outside its
  // public list with a redirect to the login page, and a card that redirects
  // is a link that unfurls as nothing.
  const proxy = await readFile(path.join(ROOT, "src/proxy.ts"), "utf8");
  const publicList = proxy.slice(
    proxy.indexOf("const publicSegments"),
    proxy.indexOf("const knownSegments"),
  );
  // There is no `twitter-image` route any more: Next fills twitter:image
  // from the card (og-cards.test.mts).
  assert.ok(
    publicList.includes(`"opengraph-image"`),
    "/opengraph-image is not public, so previewers get the login page",
  );
});

test("every card route is drawn on request, with no other cache option", async () => {
  // `generateImageMetadata` (the editorial redesign; every card route since
  // 2026-10-26, the site's and the documentation's included, for the
  // design's id in its address) makes Next emit each card's route with a
  // `generateStaticParams` of its own
  // (next-metadata-route-loader.js), so the route is prerendered on its
  // first request and kept by Next. Prerendered, the request the draw reads
  // (the API's address, `If-None-Match`) threw Next's DynamicServerError, the
  // draw fell back, and every card was the plain one, kept as the route's
  // answer. `force-dynamic` reaches the generated route (the loader
  // re-exports the route's config), takes it out of the prerender manifest,
  // and is the one option: the card is kept in Redis, not in Next's caches,
  // so no `revalidate` (whose first attempt, on Next 16.2, failed the build)
  // and no `fetchCache`.
  const routes = await imageRoutes();
  assert.ok(routes.length >= 20, `only found ${routes.length} card routes`);
  const offenders: string[] = [];
  for (const route of routes) {
    const source = await readFile(path.join(ROOT, route), "utf8");
    const options = [
      ...source.matchAll(
        /^export const (revalidate|dynamic|fetchCache)\b.*$/gm,
      ),
    ].map((match) => match[0]);
    if (
      options.length !== 1 ||
      options[0] !== `export const dynamic = "force-dynamic";`
    )
      offenders.push(`${route}: ${options.join(" ") || "none"}`);
  }
  assert.deepEqual(
    offenders,
    [],
    `these card routes are not exactly force-dynamic:\n${offenders.join("\n")}`,
  );
});

test("nothing on the card's path swallows Next's own errors", async () => {
  // A catch that takes Next's DynamicServerError (or a `notFound`, a
  // redirect) for a failed draw answers the plain card, and Next keeps it.
  // So every catch on the path binds what it caught and hands it to the
  // rethrow (`rethrow` in share-image-core.ts, `rethrowNextError` from
  // og-scope.ts elsewhere) before it answers anything. Not scanned:
  // og-data.ts, whose one catch keeps a 404 and throws the rest (held
  // below), share-image-cache.ts, whose catches see only the store's
  // failures, and a draw finished past its deadline, which has nobody left
  // to tell (share-image-core.ts). Not seen at all: the providers the routes
  // call (the catches in src/integrations/igdb/igdb.ts), and a rejection
  // handler given to `.then` or `Promise.allSettled`. None can meet Next's
  // errors while no card is a static render and nothing on the path calls
  // `notFound` or a redirect (share-images.md, "Never prerendered").
  const files = [...(await imageRoutes())];
  for (const entry of await readdir(path.join(ROOT, "src/server/seo"))) {
    if (/\.tsx?$/.test(entry) && entry !== "og-data.ts")
      files.push(path.join("src/server/seo", entry));
  }
  const offenders: string[] = [];
  for (const file of files) {
    const lines = (await readFile(path.join(ROOT, file), "utf8")).split(
      /\r?\n/,
    );
    lines.forEach((line, index) => {
      if (/^\s*(\/\/|\*)/.test(line) || !/\bcatch\b\s*[({]/.test(line)) return;
      const where = `${file.split(path.sep).join("/")}:${index + 1}`;
      const bound =
        /\bcatch \((\w+)\) \{$/.exec(line) ??
        /\.catch\(\((\w+)(?:: unknown)?\) => \{$/.exec(line);
      if (!bound) return offenders.push(`${where} does not bind the error`);
      const indent = /^\s*/.exec(line)![0];
      const body: string[] = [];
      for (const next of lines.slice(index + 1)) {
        if (next.startsWith(`${indent}}`)) break;
        if (!/^\s*\/\//.test(next)) body.push(next.trim());
      }
      const handed = body.findIndex((statement) =>
        new RegExp(`^(rethrow|rethrowNextError)\\(${bound[1]}\\);$`).test(
          statement,
        ),
      );
      const answered = body.findIndex((statement) =>
        /^(return|throw)\b/.test(statement),
      );
      if (handed < 0 || (answered >= 0 && answered < handed))
        offenders.push(`${where} answers before handing Next its error`);
    });
  }
  assert.deepEqual(offenders, [], offenders.join("\n"));

  const data = await readFile(
    path.join(ROOT, "src/server/seo/og-data.ts"),
    "utf8",
  );
  assert.equal(data.match(/\bcatch\b\s*[({]/g)?.length, 1);
  assert.match(
    data,
    /catch \(error\) \{\s*if \(error instanceof ApiError && error\.status === 404\) return null;\s*throw error;\s*\}/,
    "og-data.ts now keeps more than a 404, and may keep Next's errors",
  );
});

test("no card route reads cookies", async () => {
  const routes = await imageRoutes();
  const offenders: string[] = [];
  for (const route of routes) {
    const source = await readFile(path.join(ROOT, route), "utf8");
    // `getSupabase` and `createClient` from the server module both call
    // `cookies()`, and one call is enough to make the route uncacheable.
    if (/getSupabase|supabase\/server|next\/headers/.test(source))
      offenders.push(route);
  }
  assert.deepEqual(
    offenders,
    [],
    `these opt out of caching by reading cookies:\n${offenders.join("\n")}`,
  );
});

test("nothing the cards call reaches for cookies either", async () => {
  // The route can be clean while a helper it calls is not, which is how the
  // year card stayed uncacheable after its own file looked fine.
  for (const helper of [
    "src/server/seo/og-card.tsx",
    "src/server/seo/og-art.tsx",
    "src/server/seo/og-person-cards.tsx",
    "src/server/seo/og-content-cards.tsx",
    "src/server/seo/og-catalogue-cards.tsx",
    "src/server/seo/og-site-cards.tsx",
    "src/server/seo/og-route.ts",
    "src/server/seo/card-design.ts",
    // The site's card reads its alt from here (`siteCardAlt`).
    "src/server/seo/seo.ts",
    "src/server/seo/site-pages.ts",
    "src/server/seo/og-image-source.ts",
    "src/server/seo/og-workspace-card.tsx",
    "src/server/seo/og-screenshot-card.tsx",
    "src/server/seo/og-render.ts",
    "src/server/seo/share-image-core.ts",
    "src/server/cache/share-image-cache.ts",
    "src/features/stats/server/year-wrapped.ts",
  ]) {
    const source = await readFile(path.join(ROOT, helper), "utf8");
    assert.ok(
      !/getSupabase|supabase\/server|next\/headers/.test(source),
      `${helper} reads cookies, so every card that calls it is uncacheable`,
    );
  }
  // The entry point reads one request header, for the 304, and no cookie:
  // a previewer has none, and a card is the same for everybody.
  const entry = await readFile(
    path.join(ROOT, "src/server/seo/share-image.ts"),
    "utf8",
  );
  assert.doesNotMatch(entry, /cookies/);
  assert.deepEqual(
    [...entry.matchAll(/\.get\("([^"]+)"\)/g)].map((match) => match[1]),
    ["if-none-match"],
  );
});

test("the profile card shows the verified mark and no level", async () => {
  // A card is read at a glance in a group chat: the name with its mark, the
  // picture and the counts carry it. The mark is drawn for a verified
  // person on every card, the profile's included (the owner's choice,
  // 2026-10-25); the level also cost six table reads of its own and stays
  // off.
  const source = await readFile(
    path.join(
      ROOT,
      "src/app/[lang]/(platform)/u/[username]/opengraph-image.tsx",
    ),
    "utf8",
  );
  assert.ok(
    !/getProfileLevel|level:/.test(source),
    "the profile card is drawing a level again, and paying for it",
  );
  assert.match(source, /profileCard\(/);
  const cards = await readFile(
    path.join(ROOT, "src/server/seo/og-person-cards.tsx"),
    "utf8",
  );
  assert.match(
    cards,
    /profile\.verified \?[\s\S]*?src=\{VERIFIED_MARK\}/,
    "the profile card no longer draws the mark beside a verified name",
  );
});
