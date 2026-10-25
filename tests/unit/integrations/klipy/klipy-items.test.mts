import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { isCommentGif } from "@/features/comments/comment-gif";
import {
  gifTitle,
  isKlipyMedia,
  tilesOf,
  toCommentGif,
  toTile,
  type KlipyItem,
  type KlipyPage,
} from "@/integrations/klipy/klipy-items";

/**
 * A KLIPY result becomes the GIF a comment stores from one rendition, the
 * medium one, with its addresses exactly as KLIPY returned them, and must
 * pass the same rule the routes and the database apply (`isCommentGif`).
 * The picker draws KLIPY's answers in KLIPY's order (docs/architecture/
 * rich-text.md, "GIFs in comments").
 */

const fixture = async (name: string) =>
  JSON.parse(
    await readFile(
      path.join(process.cwd(), "tests/e2e/fixtures/klipy", name),
      "utf8",
    ),
  ) as { data: KlipyPage };

function item(overrides: Partial<KlipyItem> = {}): KlipyItem {
  return {
    id: 8041071659142944,
    slug: "hello-hi-662",
    title: "Hello",
    type: "gif",
    file: {
      hd: {
        mp4: {
          url: "https://static.klipy.com/ii/935d/14/af/hd.mp4",
          width: 640,
          height: 360,
        },
      },
      md: {
        gif: {
          url: "https://static.klipy.com/ii/935d/14/af/um0L4dFH.gif",
          width: 498,
          height: 280,
        },
        webp: {
          url: "https://static1.klipy.com/ii/935d/14/af/eUbp2uNc.webp",
          width: 498,
          height: 280,
        },
        jpg: {
          url: "https://static2.klipy.com/ii/935d/14/af/LyWpim71.jpg?t=a%2Fb",
          width: 498,
          height: 280,
        },
        mp4: {
          url: "https://static.klipy.com/ii/935d/14/af/MCCBoQlZ.mp4",
          width: 496,
          height: 278,
        },
      },
      sm: {
        webp: {
          url: "https://static.klipy.com/ii/935d/14/af/JUYsGsrc.webp",
          width: 220,
          height: 124,
        },
        jpg: {
          url: "https://static.klipy.com/ii/935d/14/af/UsX8Vqtm.jpg",
          width: 220,
          height: 124,
        },
      },
    },
    ...overrides,
  };
}

test("a KLIPY item is stored from its medium MP4, WebP and JPG, addresses untouched", () => {
  const gif = toCommentGif(item());
  assert.ok(gif);
  assert.ok(isCommentGif(gif));
  assert.deepEqual(gif, {
    provider: "klipy",
    slug: "hello-hi-662",
    title: "Hello",
    // The MP4's own size: it is what plays.
    width: 496,
    height: 278,
    mp4: "https://static.klipy.com/ii/935d/14/af/MCCBoQlZ.mp4",
    webp: "https://static1.klipy.com/ii/935d/14/af/eUbp2uNc.webp",
    // Byte for byte, its query and escapes included.
    poster: "https://static2.klipy.com/ii/935d/14/af/LyWpim71.jpg?t=a%2Fb",
  });
});

test("every result the e2e fixtures answer maps to a GIF a comment can store", async () => {
  for (const name of ["trending.json", "search.json"]) {
    const answer = await fixture(name);
    for (const result of answer.data.data) {
      const gif = toCommentGif(result);
      assert.ok(gif && isCommentGif(gif), `${name}: ${result.slug}`);
    }
  }
});

test("a title is one line, well formed and at most 200 code points", () => {
  assert.equal(gifTitle(" Hello\nthere\u0000 "), "Hello there");
  assert.equal(gifTitle(null), "");
  assert.equal(gifTitle("Oi \ud83d"), `Oi ${String.fromCharCode(0xfffd)}`);
  const long = gifTitle("😀".repeat(250));
  assert.equal(Array.from(long).length, 200);
  const gif = toCommentGif(item({ title: `${"x".repeat(300)}\u0007` }));
  assert.ok(gif && isCommentGif(gif));
  assert.equal(gif.title.length, 200);
});

test("anything off KLIPY's media hosts, or missing a file, is not offered", () => {
  const md = item().file!.md!;
  for (const changed of [
    { mp4: { ...md.mp4!, url: "https://media.example/a.mp4" } },
    { webp: { ...md.webp!, url: "http://static.klipy.com/ii/a.webp" } },
    { jpg: { ...md.jpg!, url: "https://static3.klipy.com/ii/a.jpg" } },
    { jpg: { ...md.jpg!, url: "https://static.klipy.com/ii/a\u0001.jpg" } },
    { mp4: undefined },
    { jpg: undefined },
  ]) {
    const result = item({
      file: { ...item().file, md: { ...md, ...changed } },
    });
    assert.equal(toCommentGif(result), null, JSON.stringify(changed));
    assert.equal(toTile(result), null);
  }
  assert.equal(toCommentGif(item({ slug: "has space" })), null);
  assert.equal(
    toCommentGif(
      item({
        file: {
          ...item().file,
          md: { ...md, mp4: { ...md.mp4!, width: 5000 } },
        },
      }),
    ),
    null,
  );
  assert.equal(isKlipyMedia("https://static.klipy.com/ii/a.webp"), true);
  assert.equal(isKlipyMedia("https://static.klipy.com.evil/ii/a.webp"), false);
  assert.equal(isKlipyMedia("javascript:alert(1)"), false);
});

test("the picker shows the small WebP, its JPG still, and KLIPY's order", async () => {
  const tile = toTile(item());
  assert.ok(tile);
  assert.deepEqual(tile.preview, {
    url: "https://static.klipy.com/ii/935d/14/af/JUYsGsrc.webp",
    still: "https://static.klipy.com/ii/935d/14/af/UsX8Vqtm.jpg",
    width: 220,
    height: 124,
  });
  // Without a small size, the medium one.
  const { sm: _small, ...noSmall } = item().file!;
  void _small;
  assert.equal(
    toTile(item({ file: noSmall }))?.preview.url,
    "https://static1.klipy.com/ii/935d/14/af/eUbp2uNc.webp",
  );

  const answer = await fixture("search.json");
  assert.deepEqual(
    tilesOf(answer.data).map((one) => one.slug),
    answer.data.data.map((one) => one.slug),
  );
  // An ad (our key has them off) is the one thing never drawn.
  const page: KlipyPage = {
    data: [
      item({ slug: "a" }),
      item({ slug: "ad", type: "ad" }),
      item({ slug: "b" }),
    ],
    has_next: true,
  };
  assert.deepEqual(
    tilesOf(page).map((one) => one.slug),
    ["a", "b"],
  );
});
