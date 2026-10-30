import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loadRichText } from "@/components/shared/rich-text/lazy-rich-text";
import type { CommentGif } from "@/features/comments/comment-types";
import { CommentGifView } from "@/features/comments/components/comment-gif";
import { CommentArticle } from "@/features/comments/components/comment-parts";
import { GifAttachment } from "@/features/comments/components/gif-button";
import { GifPicker } from "@/features/comments/components/gif-picker";
import { themePreferences } from "@/features/settings/theme";

// The comment's words are drawn through the lazy boundary, whose renderer
// the server loads as the module is read; here it is waited for.
await loadRichText();

/**
 * KLIPY's attribution (docs/architecture/rich-text.md, "GIFs in comments";
 * KLIPY's attribution guideline, which makes it a condition of the
 * production key): "Search KLIPY" in the picker's box, required, said in
 * the reader's language with KLIPY in capitals; the
 * "Powered by KLIPY" mark by the search box, in sight while the picker is
 * open; and KLIPY's watermark in the bottom-left corner of a GIF a comment
 * carries. The marks are KLIPY's own files in public/klipy, as drawn.
 */

const root = process.cwd();
const clean = (html: string) => html.replace(/<!-- -->/g, "");

const VICTORY: CommentGif = {
  provider: "klipy",
  slug: "e2e-victory-dance",
  title: "Victory dance",
  width: 480,
  height: 270,
  mp4: "https://static.klipy.com/ii/e2e0victory/md/victory.mp4",
  webp: "https://static1.klipy.com/ii/e2e0victory/md/victory.webp",
  poster: "https://static2.klipy.com/ii/e2e0victory/md/victory.jpg",
};

const MARK = {
  white: "/klipy/powered-by-klipy-white.svg",
  black: "/klipy/powered-by-klipy-black.svg",
  watermark: "/klipy/klipy-watermark.svg",
};

/** The `<img>` tags in `html` whose source is `src`. */
function images(html: string, src: string) {
  return (html.match(/<img\b[^>]*>/g) ?? []).filter((tag) =>
    tag.includes(`src="${src}"`),
  );
}

/** One attribute of a tag, unescaped. */
function attribute(tag: string, name: string) {
  const value = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
  return value?.replace(/&amp;/g, "&");
}

const classes = (tag: string) => (attribute(tag, "class") ?? "").split(/\s+/);

/** An SVG's view box, as width over height. */
async function viewBoxRatio(src: string) {
  const svg = await readFile(path.join(root, "public", src), "utf8");
  const box = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg);
  assert.ok(box, `${src} has a view box`);
  return Number(box[1]) / Number(box[2]);
}

function picker(lang: "pt-BR" | "en" | "es" = "pt-BR") {
  return clean(
    renderToStaticMarkup(
      createElement(GifPicker, {
        lang,
        autoFocus: false,
        onPick: () => {},
        onReady: () => {},
      }),
    ),
  );
}

test("KLIPY's marks are its own files, as drawn, with nothing that runs or reaches out", async () => {
  for (const src of Object.values(MARK)) {
    const svg = await readFile(path.join(root, "public", src), "utf8");
    assert.match(svg, /<svg\b/, `${src} is an SVG`);
    assert.doesNotMatch(svg, /<script|<foreignObject|\son\w+=/i, src);
    assert.doesNotMatch(svg, /\bhref=|url\(|@import/i, src);
    // Illustrator's comment and metadata are the only things taken out.
    assert.doesNotMatch(svg, /<!--|<metadata/i, src);
  }
  const white = await readFile(path.join(root, "public", MARK.white), "utf8");
  const black = await readFile(path.join(root, "public", MARK.black), "utf8");
  assert.match(white, /fill:\s*#fff\b/i);
  // KLIPY's black mark is its paths unfilled, which SVG draws black.
  assert.doesNotMatch(black, /fill/i);
  const watermark = await readFile(
    path.join(root, "public", MARK.watermark),
    "utf8",
  );
  // The semi-transparent white word of KLIPY's "Watermark for GIF Card".
  assert.match(watermark, /opacity:0\.65/);
  assert.match(watermark, /fill:#FFFFFF/);
});

test("the picker shows KLIPY's mark at the end of the search row, not words in a footer", async () => {
  const html = picker();
  // The search box keeps KLIPY's required words, in the reader's language
  // with KLIPY always in capitals (the owner's choice, 2026-10-30); the
  // box's name is ours.
  assert.match(html, /placeholder="Buscar no KLIPY"/);
  assert.match(html, /aria-label="Buscar GIFs no KLIPY"/);
  assert.match(picker("en"), /placeholder="Search KLIPY"/);
  assert.match(picker("es"), /placeholder="Buscar en KLIPY"/);
  // The box, then the mark, then the results (the scroller): the mark is
  // outside what scrolls, so it stays in sight.
  const box = html.indexOf('placeholder="Buscar no KLIPY"');
  // The scroller, not the picker's frame, which also holds the focus.
  const results = html.search(
    /<div tabindex="-1" class="[^"]*\boverflow-y-auto\b/,
  );
  assert.ok(results > 0, "the results scroll");
  const white = images(html, MARK.white);
  const black = images(html, MARK.black);
  assert.equal(white.length, 1);
  assert.equal(black.length, 1);
  for (const tag of [white[0], black[0]]) {
    const at = html.indexOf(tag);
    assert.ok(box < at && at < results, "the mark sits by the search box");
    assert.equal(attribute(tag, "alt"), "Powered by KLIPY");
    // Small (16px tall), its own width from its proportions, never
    // squeezed, and at the row's end on a row of its own.
    for (const name of ["h-4", "w-auto", "flex-none", "ml-auto"])
      assert.ok(classes(tag).includes(name), `the mark has ${name}`);
    const ratio =
      Number(attribute(tag, "width")) / Number(attribute(tag, "height"));
    const drawn = await viewBoxRatio(attribute(tag, "src") ?? "");
    assert.ok(
      Math.abs(ratio - drawn) / drawn < 0.005,
      "in KLIPY's proportions",
    );
  }
  // In the search row, beside the box's own frame, which keeps 12rem
  // (192px) of it: the mark goes under the box when the row has less, so
  // the placeholder is never cut (a narrow phone, a larger reading size).
  assert.match(
    html,
    /<div class="flex flex-none flex-wrap items-center gap-2\.5 p-2\.5"><div class="relative min-w-0 grow basis-48">[\s\S]*?placeholder="Buscar no KLIPY"[\s\S]*?<\/div><img\b[^>]*powered-by-klipy-white\.svg[^>]*><img\b[^>]*powered-by-klipy-black\.svg[^>]*><\/div>/,
  );
  // With nothing to clear the box keeps no room for the clear button, which
  // the placeholder has instead.
  const field = /<input\b[^>]*placeholder="Buscar no KLIPY"[^>]*>/.exec(
    html,
  )?.[0];
  assert.ok(field && classes(field).includes("pl-9"));
  assert.ok(!classes(field).includes("pr-10"));
  // The old footer, KLIPY's name as text, is gone.
  assert.doesNotMatch(html, />\s*Powered by KLIPY\s*</);
  assert.doesNotMatch(html, /border-t/);
});

test("the picker's mark follows the theme: black on light, white on every other", async () => {
  const html = picker();
  const white = classes(images(html, MARK.white)[0] ?? "");
  const black = classes(images(html, MARK.black)[0] ?? "");
  assert.ok(!white.includes("hidden"), "the white mark shows by default");
  assert.ok(white.includes("[[data-theme=light]_&]:hidden"));
  assert.ok(black.includes("hidden"), "the black mark hides by default");
  assert.ok(black.includes("[[data-theme=light]_&]:block"));
  // That is right only while light is the one light theme: every other
  // theme the site resolves to is dark.
  const tokens = await readFile(
    path.join(root, "src/styles/tokens.css"),
    "utf8",
  );
  for (const theme of themePreferences) {
    if (theme === "auto") continue;
    const rule = new RegExp(
      `:root\\[data-theme="${theme}"\\]\\s*(?:,[^{]*)?\\{([^}]*)\\}`,
    ).exec(tokens);
    assert.ok(rule, `tokens.css has a rule of its own for ${theme}`);
    const scheme = /color-scheme:\s*(\w+)/.exec(rule[1])?.[1];
    assert.equal(scheme, theme === "light" ? "light" : "dark", theme);
  }
});

test("the picker's skeleton keeps a place for the mark at the end of the search row", async () => {
  const button = await readFile(
    path.join(root, "src/features/comments/components/gif-button.tsx"),
    "utf8",
  );
  const skeleton =
    /function GifPickerSkeleton\([\s\S]*?\r?\n\}\r?\n/.exec(button)?.[0] ?? "";
  assert.match(
    skeleton,
    /flex flex-none flex-wrap items-center gap-2\.5 p-2\.5[\s\S]*?skeleton-block block h-10 min-w-0 grow basis-48 [\s\S]*?skeleton-block ml-auto block h-4 w-23\.5 flex-none/,
  );
  // The box's basis is the picker's own, or the mark would sit beside the
  // box in the placeholder and drop under it once the picker draws (a 320px
  // window), and the row would jump.
  const box = /class="relative min-w-0 grow (basis-[\w.]+)"/.exec(
    picker(),
  )?.[1];
  assert.ok(box, "the picker's search box has a basis");
  assert.ok(skeleton.includes(` grow ${box} `), `the placeholder keeps ${box}`);
  // 16px tall in KLIPY's proportions is the 94px the placeholder holds.
  assert.equal(Math.round(16 * (await viewBoxRatio(MARK.white))), 94);
  assert.doesNotMatch(skeleton, /border-t/);
});

/** The watermark's tag in `html`, of which there is exactly one. */
function watermark(html: string) {
  const found = images(html, MARK.watermark);
  assert.equal(found.length, 1, "one watermark");
  return found[0];
}

test("a comment's GIF carries KLIPY's watermark in its bottom-left corner, as decoration", async () => {
  const html = clean(
    renderToStaticMarkup(
      createElement(CommentGifView, { gif: VICTORY, lang: "pt-BR" }),
    ),
  );
  const tag = watermark(html);
  assert.equal(attribute(tag, "alt"), "");
  assert.equal(attribute(tag, "aria-hidden"), "true");
  const list = classes(tag);
  for (const name of [
    "pointer-events-none",
    "absolute",
    "bottom-1.5",
    "left-1.5",
    "h-2.75",
    "w-auto",
    // Smaller, never cut, in a GIF narrower than the word.
    "max-w-[calc(100%-0.75rem)]",
    "object-contain",
    "object-left",
  ])
    assert.ok(list.includes(name), `the watermark has ${name}`);
  assert.ok(!list.some((name) => /^(?:top|right)-/.test(name)));
  // As KLIPY drew it: no opacity of ours over the file's own.
  assert.ok(!list.some((name) => name.startsWith("opacity-")));
  const ratio =
    Number(attribute(tag, "width")) / Number(attribute(tag, "height"));
  const drawn = await viewBoxRatio(MARK.watermark);
  assert.ok(Math.abs(ratio - drawn) / drawn < 0.01, "in KLIPY's proportions");
  // Inside the GIF's box, after the still and the clip, so it is drawn
  // over both, and under the play button of a reader asking for less motion.
  const box = html.indexOf('data-comment-gif=""');
  assert.ok(box >= 0 && box < html.indexOf(tag));
  assert.ok(html.indexOf("<video") < html.indexOf(tag));
  assert.ok(html.indexOf(VICTORY.poster) < html.indexOf(tag));
  // Never a second image a screen reader names.
  assert.equal(html.match(/<img\b[^>]*\salt="GIF[^"]*"/g)?.length, 1);
});

test("the GIF attached in a form carries the watermark too", () => {
  const html = clean(
    renderToStaticMarkup(
      createElement(GifAttachment, {
        lang: "pt-BR",
        gif: VICTORY,
        onRemove: () => {},
      }),
    ),
  );
  watermark(html);
});

test("the watermark waits behind the spoiler cover with the GIF, and a removed comment has none", () => {
  const article = (props: Record<string, unknown>) =>
    clean(
      renderToStaticMarkup(
        createElement(CommentArticle, {
          id: "Com12345",
          deleted: false,
          lang: "pt-BR",
          username: "ana",
          name: "Ana",
          avatarUrl: null,
          createdAt: "2026-10-01T12:00:00.000Z",
          body: "",
          media: createElement(CommentGifView, {
            gif: VICTORY,
            lang: "pt-BR",
          }),
          ...props,
        } as Parameters<typeof CommentArticle>[0]),
      ),
    );
  const covered = article({ spoiler: true });
  const tag = watermark(covered);
  const opens = covered.indexOf('data-cover="spoiler"');
  const closes = covered.indexOf("</details>", opens);
  const at = covered.indexOf(tag);
  assert.ok(opens >= 0 && opens < at && at < closes, "inside the cover");
  assert.equal(images(article({ deleted: true }), MARK.watermark).length, 0);
});
