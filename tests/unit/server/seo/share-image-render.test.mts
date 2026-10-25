import assert from "node:assert/strict";
import test from "node:test";
import { ImageResponse } from "next/og";
import { createElement } from "react";
import sharp from "sharp";
import { ogCard } from "@/server/seo/og-card.tsx";
import { characterRanges, ogFonts } from "@/server/seo/og-fonts.ts";
import { CARD_MAX_BYTES, renderCardJpeg } from "@/server/seo/og-render.ts";
import { cardText, drawableCard } from "@/server/seo/og-text.ts";
import { tierlistImage } from "@/server/seo/og-tierlist-card.tsx";

/**
 * A card is drawn from what is in the build, and nothing else.
 *
 * next/og downloads what its fonts lack during the render: emoji from
 * jsDelivr and a Google Fonts subset for Japanese, Arabic and the rest. A
 * bio with a coffee cup was enough for production cards to depend on a CDN
 * that could fail the card. These render real cards with `fetch` replaced
 * by one that throws and counts, so any download fails the test.
 */

let fetches: string[] = [];
const realFetch = globalThis.fetch;
test.beforeEach(() => {
  fetches = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    // The renderer loads its own layout engine from a data: URL, which is
    // in the build, not on the network.
    if (url.startsWith("data:")) return realFetch(input, init);
    fetches.push(url);
    throw new Error("a card render reached the network");
  }) as typeof fetch;
});
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

async function assertCard(bytes: Buffer) {
  assert.deepEqual([...bytes.subarray(0, 3)], [0xff, 0xd8, 0xff], "JPEG");
  assert.ok(
    bytes.length > 5_000,
    `${bytes.length} bytes is a card that failed quietly`,
  );
  assert.ok(bytes.length <= CARD_MAX_BYTES, `${bytes.length} bytes`);
  const meta = await sharp(bytes).metadata();
  assert.equal(meta.format, "jpeg");
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 630);
  assert.equal(meta.hasAlpha, false);
}

test("a card with emoji and Japanese renders without the network", async () => {
  const bytes = await renderCardJpeg(
    ogCard({
      eyebrow: "PERFIL",
      title: "ゼルダ 🎮 Player",
      subtitle: "@player",
      body: "Café ☕ e RPG ❤️ 🐦‍🔥 sempre. Привет. 日本語のテキスト.",
      stats: [{ value: "312", label: "JOGOS" }],
    }),
  );
  await assertCard(bytes);
  assert.deepEqual(fetches, []);
});

test("the tier list frame renders without the network, a row without covers included", async () => {
  const strip = await sharp({
    create: { width: 680, height: 136, channels: 4, background: "#5865f2" },
  })
    .png()
    .toBuffer();
  const bytes = await renderCardJpeg(
    tierlistImage({
      title: "Meus favoritos",
      body: "Do melhor ao pior 🏆",
      author: "Ana",
      authorHandle: "ana",
      verified: true,
      rows: [
        {
          label: "S",
          color: "#ff7f7f",
          covers: {
            image: `data:image/png;base64,${strip.toString("base64")}`,
            width: 340,
          },
        },
        { label: "A", color: "#ffbf7f", covers: null },
      ],
      gameCount: 6,
      gamesLabel: "JOGOS",
      emptyLabel: "vazia",
    }).element,
  );
  await assertCard(bytes);
  assert.deepEqual(fetches, []);
});

test("the cards draw in Inter at the weights they ask for", async () => {
  const { fonts } = ogFonts();
  assert.deepEqual(
    fonts.map((font) => [font.name, font.weight]),
    [
      ["Inter", 400],
      ["Inter", 600],
      ["Inter", 700],
      ["Inter", 800],
    ],
  );
  // Read once: the renderer keeps its parsed fonts against this array.
  assert.equal(ogFonts().fonts, fonts);
  // Bold is bold: the same words at 400 and 800 draw differently. With
  // next/og's own font they came out identical.
  const at = (fontWeight: number) =>
    renderCardJpeg(
      createElement(
        "div",
        {
          style: {
            display: "flex",
            width: "100%",
            height: "100%",
            background: "#17151b",
            color: "#fff",
            fontSize: 120,
            fontWeight,
          },
        },
        "Weight",
      ),
    );
  assert.notDeepEqual(await at(400), await at(800));
});

test("without the text pass the same card would have asked the network", async () => {
  // The control for the tests above: the stub does catch a download.
  const { fonts } = ogFonts();
  await assert.rejects(
    new ImageResponse(
      createElement(
        "div",
        { style: { display: "flex", fontSize: 40 } },
        "Café ☕",
      ),
      { width: 1200, height: 630, fonts },
    ).arrayBuffer(),
  );
  assert.ok(
    fetches.some((url) => url.includes("cdn.jsdelivr.net")),
    fetches.join("\n"),
  );
});

test("text the fonts lack is dropped or boxed, never fetched", () => {
  const { covers } = ogFonts();
  assert.equal(cardText("Café ☕", covers), "Café");
  assert.equal(cardText("I 🎮 games", covers), "I games");
  assert.equal(cardText("RPG ❤️", covers), "RPG ❤", "the text form stays");
  assert.equal(cardText("🐦‍🔥🇧🇷", covers), "");
  assert.equal(cardText("ゼルダ", covers), "□□□");
  assert.equal(cardText("Ж Ω Ạ é", covers), "Ж Ω Ạ é");
  assert.equal(
    cardText("half \ud83d", covers),
    "half",
    "a cut emoji leaves nothing",
  );
  assert.equal(cardText("zero‍width", covers), "zerowidth");
  assert.equal(cardText("two\nlines", covers), "two\nlines");
});

test("every piece of text in a card's tree passes through the text rule", () => {
  const { covers } = ogFonts();
  const tree = drawableCard(
    ogCard({ eyebrow: "☕", title: "日本 🎮", body: "ok ✨", stats: [] }),
    covers,
  );
  const text = JSON.stringify(tree);
  assert.ok(!/[☕🎮✨日本]/u.test(text), text);
  assert.ok(text.includes("□□"));
});

test("the cmap reader sees what Inter draws and what it does not", () => {
  const { fonts } = ogFonts();
  const ranges = characterRanges(fonts[0].data);
  const has = (character: string) =>
    ranges.some(
      ([first, last]) =>
        character.codePointAt(0)! >= first && character.codePointAt(0)! <= last,
    );
  for (const character of ["A", "é", "Ж", "Ω", "□", "…"])
    assert.ok(has(character), character);
  for (const character of ["中", "☕", "️"])
    assert.ok(!has(character), character);
});
