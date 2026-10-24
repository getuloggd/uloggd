import assert from "node:assert/strict";
import test from "node:test";
import { access, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import {
  emojiImageUrl,
  emojiSheetUrl,
  pickerLocale,
  pickerPerLine,
  pickerTheme,
  pickerWidth,
  rgbTriplet,
} from "@/components/shared/rich-text/emoji-picker-options";
import { findEmoji } from "@/shared/text/emoji-match";
import { siteContentSecurityPolicy } from "@/shared/security/content-security-policy";

/**
 * The emoji picker's options (docs/architecture/rich-text.md, section 4):
 * emoji-mart's look and words for the site's theme and language, the
 * Twemoji 17 art it draws, its colours from the tokens and its size on a
 * phone. The picker itself is a web component, checked in the browser.
 */

const ROOT = process.cwd();
const read = (file: string) => readFile(path.join(ROOT, file), "utf8");
const require = createRequire(import.meta.url);

type Skin = { unified: string; native: string };
const data = JSON.parse(
  await readFile(
    require.resolve("@emoji-mart/data/sets/15/twitter.json"),
    "utf8",
  ),
) as { emojis: Record<string, { skins: Skin[] }> };
const skins = Object.values(data.emojis).flatMap((emoji) => emoji.skins);

// emoji-mart's CommonJS build hides its names behind `default` in Node.
const mart = (await import("emoji-mart")) as unknown as {
  default: {
    Picker: {
      Props: {
        emojiButtonSize: { value: number };
        locale: { choices: string[] };
        theme: { choices: string[] };
      };
    };
  };
};
const Props = mart.default.Picker.Props;

test("the dark themes take emoji-mart's dark look, everything else its light one", () => {
  for (const theme of ["gray", "dark", "onyx"])
    assert.equal(pickerTheme(theme), "dark", theme);
  for (const theme of ["light", undefined, null, "", "auto", "sepia"])
    assert.equal(pickerTheme(theme), "light", String(theme));
  assert.ok(Props.theme.choices.includes("dark"));
  assert.ok(Props.theme.choices.includes("light"));
});

test("each site language has emoji-mart's words, English built in", async () => {
  assert.equal(pickerLocale("pt-BR"), "pt");
  assert.equal(pickerLocale("en"), "en");
  assert.equal(pickerLocale("es"), "es");
  for (const locale of ["pt", "en", "es"])
    assert.ok(Props.locale.choices.includes(locale), locale);
  for (const locale of ["pt", "es"]) {
    const words = JSON.parse(
      await readFile(
        require.resolve(`@emoji-mart/data/i18n/${locale}.json`),
        "utf8",
      ),
    );
    assert.equal(typeof words.search, "string", locale);
    assert.equal(typeof words.categories.frequent, "string", locale);
  }
});

test("the grid draws from our sheets, 32 px cells at 1x and 64 on denser screens", async () => {
  assert.equal(emojiSheetUrl(1), "/emoji/twemoji-17-32.webp");
  for (const ratio of [1.25, 1.5, 2, 3])
    assert.equal(emojiSheetUrl(ratio), "/emoji/twemoji-17-64.webp", `${ratio}`);
  for (const ratio of [1, 2])
    await access(path.join(ROOT, "public", emojiSheetUrl(ratio)));
});

test("an emoji drawn alone is the page's own Twemoji, for every emoji in the set", () => {
  const base = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@17.0.3/assets/svg/";
  assert.equal(emojiImageUrl("1f600"), `${base}1f600.svg`);
  assert.equal(emojiImageUrl("2764-fe0f"), `${base}2764.svg`);
  assert.equal(emojiImageUrl("0023-fe0f-20e3"), `${base}23-20e3.svg`);
  assert.equal(emojiImageUrl("1f44b-1f3ff"), `${base}1f44b-1f3ff.svg`);
  // The one joined sequence Twemoji names without its U+FE0F.
  assert.equal(
    emojiImageUrl("1f441-fe0f-200d-1f5e8-fe0f"),
    `${base}1f441-200d-1f5e8.svg`,
  );
  // Every emoji the picker can write is found whole by the page's matcher,
  // and drawn with the image the picker showed.
  const differ: string[] = [];
  for (const skin of skins) {
    const found = findEmoji(skin.native);
    if (
      found.length !== 1 ||
      found[0].raw !== skin.native ||
      found[0].src !== emojiImageUrl(skin.unified)
    )
      differ.push(skin.unified);
  }
  assert.deepEqual(differ, []);
});

test("the bases twemoji's pattern misses outside the first plane are drawn whole too", () => {
  // 🖐️ came back as nothing and 🕵🏽 as a bare swatch after a plain 🕵.
  for (const base of [0x1f3cb, 0x1f3cc, 0x1f574, 0x1f575, 0x1f590]) {
    const glyph = String.fromCodePoint(base);
    for (const after of ["\uFE0F", "\u{1F3FD}"]) {
      const found = findEmoji(`a ${glyph}${after} b`);
      assert.deepEqual(
        found.map((match) => [match.raw, match.offset]),
        [[`${glyph}${after}`, 2]],
        `${base.toString(16)} ${after.codePointAt(0)?.toString(16)}`,
      );
    }
  }
  // A skin tone alone is still its own swatch, and the plain base is text.
  assert.equal(findEmoji("\u{1F3FD}")[0]?.raw, "\u{1F3FD}");
  assert.equal(findEmoji("\u{1F590}").length, 0);
});

test("token colours become emoji-mart's r, g, b channels", () => {
  assert.equal(rgbTriplet("#5865f2"), "88, 101, 242");
  assert.equal(rgbTriplet("#FFF"), "255, 255, 255");
  assert.equal(rgbTriplet("#15131880"), "21, 19, 24");
  assert.equal(rgbTriplet("rgb(21, 19, 24)"), "21, 19, 24");
  assert.equal(rgbTriplet("rgba(255, 255, 255, 0.07)"), "255, 255, 255");
  assert.equal(rgbTriplet("rgb(88 101 242 / 13%)"), "88, 101, 242");
  assert.equal(rgbTriplet("rgb(100% 0% 50%)"), "255, 0, 128");
  assert.equal(rgbTriplet("rgb(88.4, 101.6, 242)"), "88, 102, 242");
  assert.equal(rgbTriplet("color(srgb 0.5 0 1)"), "128, 0, 255");
  assert.equal(rgbTriplet("color(srgb 0.5 0 1 / 0.5)"), "128, 0, 255");
  for (const unreadable of [
    "oklch(0.5 0.1 200)",
    "color(display-p3 1 0 0)",
    "transparent",
    "var(--color-fg)",
    "rgb(1, 2)",
    "#12",
    "",
  ])
    assert.equal(rgbTriplet(unreadable), null, unreadable);
});

test("the picker fits the window: fewer emoji per row on a phone, emoji-mart's nine on a wide screen", async () => {
  const styles = await read("node_modules/emoji-mart/dist/module.js");
  // pickerWidth repeats emoji-mart's layout: perLine buttons beside its
  // padding and its scrollbar's strip.
  assert.match(styles, /--padding: 12px;/);
  assert.match(styles, /--sidebar-width: 16px;/);
  assert.equal(Props.emojiButtonSize.value, 36);
  assert.equal(pickerWidth(9), 9 * 36 + 12 + 16);

  assert.equal(pickerPerLine(320), 7);
  assert.equal(pickerPerLine(360), 8);
  assert.equal(pickerPerLine(390), 9);
  assert.equal(pickerPerLine(1440), 9);
  assert.equal(pickerPerLine(200), 6);
  // A popup keeps 12 px from each edge of the window and has a 1 px edge.
  for (let width = 320; width <= 1920; width += 1)
    assert.ok(
      pickerWidth(pickerPerLine(width)) + 2 <= width - 24,
      `${width}px`,
    );
});

test("the picker needs nothing new from the content security policy", () => {
  // Its stylesheet is a <style> in its shadow root, its sheets come from
  // /public and its data and words are our own chunks: a policy that named
  // styles, images or scripts would have to allow each of those.
  const policy = siteContentSecurityPolicy("https://media.uloggd.com");
  for (const directive of ["default-src", "style-src", "img-src", "script-src"])
    assert.doesNotMatch(policy, new RegExp(`(^|; )${directive} `), directive);
  assert.match(policy, /connect-src 'self'/);
});

test("the picker loads its data and words itself, so emoji-mart never reaches its CDN", async () => {
  const source = await read("src/components/shared/rich-text/emoji-picker.tsx");
  // The data through the `:` list's loader, so both share one download.
  assert.match(source, /const loadData = loadEmojiData;/);
  assert.match(
    await read("src/components/shared/rich-text/emoji-data.ts"),
    /import\("@emoji-mart\/data\/sets\/15\/twitter\.json"\)/,
  );
  assert.match(source, /import\("@emoji-mart\/data\/i18n\/pt\.json"\)/);
  assert.match(source, /import\("@emoji-mart\/data\/i18n\/es\.json"\)/);
  assert.match(source, /\bdata,\s*\n\s*i18n: words,/);
  assert.match(source, /set: "twitter"/);
  assert.match(source, /getSpritesheetURL: \(\) => emojiSheetUrl\(/);
  assert.doesNotMatch(source, /from "@emoji-mart\/react"/);
});

test("the button is the shared icon button, opening the shared popover with a tooltip", async () => {
  const source = await read("src/components/shared/rich-text/emoji-button.tsx");
  assert.match(source, /from "@\/components\/ui\/popover"/);
  assert.match(source, /<Tooltip label=\{label\}>/);
  assert.match(
    source,
    /className=\{iconButtonClass\(\{ size, className \}\)\}\s*\n\s*data-ui/,
  );
  // The picker is its own chunk, loaded on the client only.
  assert.match(source, /dynamic\(\s*\(\) => loadPicker\(\)/);
  assert.match(source, /ssr: false/);
  for (const words of [
    "Inserir emoji",
    "Insert emoji",
    "Insertar emoji",
    "Carregando os emojis…",
    "Loading the emoji…",
    "Cargando los emojis…",
  ])
    assert.ok(source.includes(`"${words}"`), words);
});
