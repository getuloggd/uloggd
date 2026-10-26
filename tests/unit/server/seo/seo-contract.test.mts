import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { CARD_IMAGE_ID } from "@/server/seo/card-design.ts";

const ROOT = process.cwd();
const run = promisify(execFile);

test("localized social metadata keeps canonical, hreflang and cards aligned", async () => {
  const source = await readFile(
    path.join(ROOT, "src/server/seo/seo.ts"),
    "utf8",
  );
  assert.match(source, /alternates: localeAlternates\(lang, path\)/);
  assert.match(source, /const url = `\/\$\{lang\}\$\{suffix\}`/);
  assert.match(source, /url,\s*locale: socialLocale\(lang\)/);
  assert.match(source, /openGraph,\s*twitter:/);
});

test("a page without a card of its own gets the site's, and null leaves room for a colocated one", async () => {
  // Run for real: `seo.ts` sits behind the dictionaries' `server-only`
  // marker, which needs the react-server condition, so in a child process.
  const seo = pathToFileURL(path.join(ROOT, "src/server/seo/seo.ts")).href;
  const probe = `
    const { socialMetadata } = await import(${JSON.stringify(seo)});
    const page = { lang: "es", path: "/developers", title: "t", description: "d" };
    console.log(JSON.stringify({
      fallback: socialMetadata(page),
      colocated: socialMetadata({ ...page, image: null }),
      own: socialMetadata({
        ...page,
        image: "/es/developers/docs/card/index/opengraph-image/${CARD_IMAGE_ID}",
        imageAlt: "Documentación",
      }),
    }));
  `;
  const { stdout } = await run(
    process.execPath,
    [
      "--import",
      "tsx",
      "--conditions=react-server",
      "--no-warnings",
      "--input-type=module",
      "-e",
      probe,
    ],
    {
      cwd: ROOT,
      env: { ...process.env, NEXT_PUBLIC_SITE_URL: "https://uloggd.test" },
      timeout: 60_000,
    },
  );
  const { fallback, colocated, own } = JSON.parse(
    stdout.trim().split("\n").pop()!,
  );

  // Left out, the image is the site's card, named with its size, its type
  // and an alt in the page's language, and wide on Twitter as it is drawn.
  // Its address carries the design's id (card-design.ts): the bare
  // `/es/opengraph-image` outlived a redesign in every chat that had
  // unfurled the home before.
  const siteCard = `/es/opengraph-image/${CARD_IMAGE_ID}`;
  assert.deepEqual(fallback.openGraph.images, [
    {
      url: siteCard,
      width: 1200,
      height: 630,
      alt: "uloggd: diario y comunidad de juegos",
      type: "image/jpeg",
    },
  ]);
  assert.deepEqual(fallback.twitter.images, [
    { url: siteCard, alt: "uloggd: diario y comunidad de juegos" },
  ]);
  assert.equal(fallback.twitter.card, "summary_large_image");

  // Null names no image at all. Next keeps a colocated card only when the
  // page's own metadata has no `images` key, so even an empty one would hide
  // it; and it fills twitter:image from that card. Every card is wide.
  assert.equal("images" in colocated.openGraph, false);
  assert.equal("images" in colocated.twitter, false);
  assert.equal(colocated.twitter.card, "summary_large_image");

  // A card of the page's own at another address (the documentation's) is
  // named as given, with its alt.
  assert.deepEqual(own.openGraph.images, [
    {
      url: `/es/developers/docs/card/index/opengraph-image/${CARD_IMAGE_ID}`,
      width: 1200,
      height: 630,
      alt: "Documentación",
      type: "image/jpeg",
    },
  ]);
  assert.equal(own.twitter.card, "summary_large_image");
});

test("viewer-only pages use the shared noindex policy", async () => {
  const source = await readFile(
    path.join(ROOT, "src/server/seo/seo.ts"),
    "utf8",
  );
  assert.match(
    source,
    /privatePageMetadata = \{\s*robots: \{ index: false, follow: false \}/,
  );
});

test("every indexable public page owns a complete social metadata bundle", async () => {
  const pages = [
    "(home)/page.tsx",
    "game/[slug]/page.tsx",
    "publisher/[slug]/page.tsx",
    "entry/[id]/page.tsx",
    "journal/[id]/page.tsx",
    "lists/[id]/page.tsx",
    "review/[id]/page.tsx",
    "shot/[id]/page.tsx",
    "clip/[id]/page.tsx",
    "library/[username]/page.tsx",
    "reviews/[username]/page.tsx",
    "gallery/[username]/page.tsx",
    "wallet/[username]/page.tsx",
    "u/[username]/page.tsx",
    "u/[username]/connections/page.tsx",
    "u/[username]/year/[year]/page.tsx",
    "search/page.tsx",
    "verification/page.tsx",
    "contact/page.tsx",
    "legal/[document]/page.tsx",
    "developers/page.tsx",
    "arcade/page.tsx",
    "arcade/[slug]/page.tsx",
    "about/page.tsx",
    "branding/page.tsx",
    "safety/page.tsx",
    "qirvox/page.tsx",
    "u/[username]/stats/page.tsx",
  ];
  for (const page of pages) {
    const source = await readFile(
      path.join(ROOT, "src/app/[lang]/(platform)", page),
      "utf8",
    );
    assert.ok(
      source.includes("socialMetadata(") || source.includes("openGraph:"),
      `${page} has no Open Graph metadata`,
    );
    assert.ok(
      source.includes("socialMetadata(") || source.includes("twitter:"),
      `${page} has no Twitter metadata`,
    );
    assert.ok(
      source.includes("socialMetadata(") ||
        source.includes("localeAlternates("),
      `${page} has no canonical/hreflang metadata`,
    );
  }
});

test("private shortcuts and account flows cannot inherit index=true", async () => {
  // The sign-in pages are in `(access)`, outside the site's shell, since
  // 2026-10-21; the rest of the site is in `(platform)`.
  const pages = [
    "(access)/login/page.tsx",
    "(platform)/lists/page.tsx",
    "(platform)/library/page.tsx",
    "(platform)/reviews/page.tsx",
    "(platform)/gallery/page.tsx",
    "(platform)/wallet/page.tsx",
    "(access)/onboarding/username/page.tsx",
    "(platform)/moderation/page.tsx",
    "(platform)/settings/layout.tsx",
    "(access)/auth/layout.tsx",
  ];
  for (const page of pages) {
    const source = await readFile(
      path.join(ROOT, "src/app/[lang]", page),
      "utf8",
    );
    assert.match(
      source,
      /privatePageMetadata/,
      `${page} does not declare the private noindex policy`,
    );
  }
});

test("robots excludes every authenticated workspace shortcut", async () => {
  const source = await readFile(path.join(ROOT, "src/app/robots.ts"), "utf8");
  for (const segment of [
    "gallery",
    "library",
    "lists",
    "login",
    "reviews",
    "suspended",
    "wallet",
  ])
    assert.match(source, new RegExp(`\\"${segment}\\"`));
});

test("sitemap advertises each public profile collection and deduplicates URLs", async () => {
  const source = await readFile(path.join(ROOT, "src/app/sitemap.ts"), "utf8");
  for (const segment of ["library", "reviews", "lists", "gallery", "wallet"])
    assert.match(source, new RegExp("`/" + segment + "/\\$\\{username\\}`"));
  assert.match(source, /function uniqueEntries/);
  assert.match(source, /return uniqueEntries\(\[/);
});

test("every page with a share card beside it says so to socialMetadata", async () => {
  // socialMetadata falls back to the locale's card when `image` is left
  // undefined, and Next lets a page's named image win over the colocated
  // opengraph-image.tsx. A page beside its own card must pass `image`
  // (null, or a value that becomes null) so its card still answers.
  const { readdir } = await import("node:fs/promises");
  const app = path.join(ROOT, "src/app");
  const pages: string[] = [];
  async function walk(dir: string) {
    const entries = await readdir(dir, { withFileTypes: true });
    const names = new Set(entries.map((entry) => entry.name));
    if (names.has("opengraph-image.tsx") && names.has("page.tsx"))
      pages.push(path.join(dir, "page.tsx"));
    for (const entry of entries)
      if (entry.isDirectory()) await walk(path.join(dir, entry.name));
  }
  await walk(app);
  assert.ok(pages.length > 5, "no page with its own card was found");
  for (const page of pages) {
    const source = await readFile(page, "utf8");
    if (!source.includes("socialMetadata(")) continue;
    const call = source.slice(source.indexOf("socialMetadata("));
    const body = call.slice(0, call.indexOf("})") + 2);
    assert.match(
      body,
      /\bimage:/,
      `${path.relative(ROOT, page)} leaves image undefined, so the site-wide card replaces its own`,
    );
  }
});

/** The text between an opening bracket at `start` and its match. */
function balanced(source: string, start: number) {
  const open = source[start];
  const close = open === "(" ? ")" : "}";
  let depth = 0;
  for (let index = start; index < source.length; index++) {
    if (source[index] === open) depth++;
    else if (source[index] === close && --depth === 0)
      return source.slice(start, index + 1);
  }
  return source.slice(start);
}

test("no page names a third party's picture as its card", async () => {
  // Session and journey links unfurled as the game's raw IGDB cover or hero
  // (a portrait picture previewers crop to a strip), a company as its raw
  // logo (drawn for a white page, gone on a dark chat), an Arcade game as
  // its raw upload; their own cards were never seen. A page's card is a card
  // uloggd draws: null (its colocated card), or a path on this site, written
  // out or from the two helpers that name the site's and the documentation's
  // cards at the design's address.
  const { readdir } = await import("node:fs/promises");
  const files: string[] = [];
  async function walk(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/^(page|layout)\.tsx$/.test(entry.name)) files.push(full);
    }
  }
  await walk(path.join(ROOT, "src/app"));
  assert.ok(files.length > 30, `only ${files.length} pages found`);
  const RAW =
    /coverUrl|heroUrl|logoUrl|cover_url|tile_url|icon_url|avatar_url|banner_url|image_url|thumbnail_url|getMediaUrl|https?:|\/logo\.jpg/;
  const offenders: string[] = [];
  for (const file of files) {
    const source = await readFile(file, "utf8");
    const relative = path.relative(ROOT, file);
    const bodies: string[] = [];
    for (const match of source.matchAll(/socialMetadata\(/g))
      bodies.push(balanced(source, match.index! + "socialMetadata".length));
    for (const match of source.matchAll(/\b(openGraph|twitter):\s*\{/g))
      bodies.push(balanced(source, match.index! + match[0].length - 1));
    for (const body of bodies) {
      for (const field of body.matchAll(/\bimages?:\s*([^\n]+)/g)) {
        const value = field[1].trim();
        const named =
          /^null\b/.test(value) ||
          /^[`"]\//.test(value) ||
          /^(docsCardPath|siteCardPath)\(/.test(value);
        if (!named || RAW.test(value))
          offenders.push(`${relative}: ${field[0].trim()}`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    `these name a picture that is not one of uloggd's cards:\n${offenders.join("\n")}`,
  );
});
