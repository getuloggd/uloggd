import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ShotUnavailable,
  ShotViewer,
} from "@/features/screenshots/components/screenshot-lightbox";
import { ClipPlayer } from "@/features/screenshots/components/clip-player";
import {
  ShotRevealed,
  ShotRevealScope,
} from "@/features/screenshots/components/shot-reveal";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A spoiler shot's own page, and a spoiler clip's. A shot's picture used to
 * wait behind the short spoiler row, so the page opened on a strip where the
 * picture would be and everything under it jumped when it was opened. The
 * picture (a clip's poster) now keeps its place and its shape, blurred under
 * the veil that says what it covers, and a reveal changes nothing but the
 * blur, or puts the player where the poster was.
 */

const html = (node: ReactNode) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

const shotViewer = (spoilers: boolean, lang: UiLang = "pt-BR") =>
  createElement(ShotViewer, {
    id: "Shot234567",
    url: "https://cdn.example.com/shot.webp",
    width: 1920,
    height: 1080,
    alt: "Shot de Celeste",
    title: "Shot de Celeste",
    lang,
    spoilers,
  });

/**
 * The page's picture and its card's description under one reveal, as the
 * item's page draws them.
 */
const viewer = (
  spoilers: boolean,
  lang: UiLang = "pt-BR",
  covered: ReactNode = createElement("p", null, "o chefe cai"),
) =>
  html(
    createElement(
      ShotRevealScope,
      null,
      shotViewer(spoilers, lang),
      createElement(ShotRevealed, null, covered),
    ),
  );

const clipPlayer = (
  props: { spoilers?: boolean; gated?: boolean } = {},
  lang: UiLang = "pt-BR",
) =>
  html(
    createElement(
      ShotRevealScope,
      null,
      createElement(ClipPlayer, {
        url: "https://media.example.com/clips/a/b.webm",
        poster: "https://media.example.com/clips/a/c.avif",
        width: 1280,
        height: 720,
        container: "webm",
        alt: "Clip de Celeste",
        lang,
        ...props,
      }),
      createElement(ShotRevealed, null, "o chefe cai"),
    ),
  );

test("a spoiler shot's picture is veiled where it stands", () => {
  const veiled = viewer(true);
  // One button: it reveals first, kept from the context menu's "Ver
  // imagem" while covered.
  const button = /<button([^>]*)>/.exec(veiled)?.[1] ?? "";
  assert.match(button, /data-spoilers="true"/);
  assert.match(button, /aria-label="Revelar shot com spoiler"/);
  // The whole picture, blurred in its own box rather than swapped for a row.
  assert.match(
    veiled,
    /<img[^>]*class="[^"]*scale-110 blur-xl"[^>]*src="https:\/\/cdn\.example\.com\/shot\.webp"/,
  );
  assert.match(veiled, /width="1920" height="1080"/);
  // The veil: the pill, what is covered, and the hint for the pointer in hand.
  assert.match(
    veiled,
    /data-veil="spoiler"[\s\S]*>Spoiler<[\s\S]*Este shot contém spoilers[\s\S]*pointer-fine:hidden">Toque para revelar[\s\S]*pointer-fine:inline">Clique para revelar/,
  );
  // No cover row, and nothing the spoiler covers until it is revealed.
  assert.doesNotMatch(veiled, /<details/);
  assert.doesNotMatch(veiled, /o chefe cai/);
  assert.doesNotMatch(veiled, /Ocultar spoilers/);
  assert.match(viewer(true, "en"), /This shot contains spoilers/);
  assert.match(viewer(true, "en"), /Click to reveal/);
  assert.match(viewer(true, "es"), /Este shot contiene spoilers/);
  assert.match(viewer(true, "es"), /Toca para revelar/);
});

test("a shot without spoilers opens the viewer", () => {
  const open = html(shotViewer(false));
  const button = /<button([^>]*)>/.exec(open)?.[1] ?? "";
  assert.doesNotMatch(button, /data-spoilers/);
  assert.match(button, /aria-label="Abrir shot em tela cheia"/);
  assert.doesNotMatch(open, /data-veil|blur-xl/);
});

test("a clip plays on its page from its poster, and only when asked", () => {
  const plain = clipPlayer();
  // The 16:9 frame, whatever the clip's own shape.
  assert.match(plain, /^<div class="relative aspect-video w-full/);
  const video = /<video([^>]*)>/.exec(plain)?.[1] ?? "";
  assert.match(video, /src="https:\/\/media\.example\.com\/clips\/a\/b\.webm"/);
  assert.match(
    video,
    /poster="https:\/\/media\.example\.com\/clips\/a\/c\.avif"/,
  );
  // In the site's player, named by the clip, with its own controls rather
  // than the browser's.
  assert.match(
    plain,
    /<div role="region" aria-label="Player de vídeo: Clip de Celeste"[^>]*data-video-player/,
  );
  assert.doesNotMatch(video, /\bcontrols\b/);
  assert.match(video, /\bplaysinline=""/i);
  assert.match(video, /preload="metadata"/);
  assert.match(video, /aria-label="Clip de Celeste"/);
  // Nothing starts on its own, and the description has nothing to wait for.
  assert.doesNotMatch(video, /autoplay/i);
  assert.doesNotMatch(plain, /data-veil/);
});

test("a spoiler clip is its poster under the veil until revealed", () => {
  const veiled = clipPlayer({ spoilers: true });
  assert.doesNotMatch(veiled, /<video/);
  const button = /<button([^>]*)>/.exec(veiled)?.[1] ?? "";
  assert.match(button, /data-spoilers="true"/);
  assert.match(button, /aria-label="Revelar clip com spoiler"/);
  assert.match(
    veiled,
    /<img[^>]*class="[^"]*scale-110 blur-xl"[^>]*src="https:\/\/media\.example\.com\/clips\/a\/c\.avif"/,
  );
  assert.match(
    veiled,
    /data-veil="spoiler"[\s\S]*Este clip contém spoilers[\s\S]*Clique para revelar/,
  );
  assert.doesNotMatch(veiled, /o chefe cai/);
  assert.match(
    clipPlayer({ spoilers: true }, "en"),
    /This clip contains spoilers/,
  );
  assert.match(
    clipPlayer({ spoilers: true }, "es"),
    /Este clip contiene spoilers/,
  );
});

test("behind the sensitive cover a clip loads nothing until it is opened", () => {
  // The page's cover is around it; inside, no player and no poster.
  const gated = clipPlayer({ gated: true });
  assert.doesNotMatch(gated, /<video|<img/);
  assert.match(gated, /^<div class="relative aspect-video w-full/);
});

test("what a cover also hides waits for the reveal, and nothing shows it otherwise", () => {
  // Not revealed: not in the markup at all, so neither the page's text nor a
  // screen reader has it before the reader asks.
  assert.doesNotMatch(viewer(true), /o chefe cai/);
  assert.equal(
    html(
      createElement(
        ShotRevealScope,
        null,
        createElement(ShotRevealed, null, "o chefe cai"),
      ),
    ),
    "",
  );
  // Left without its switch, it stays hidden rather than spilling.
  assert.equal(html(createElement(ShotRevealed, null, "o chefe cai")), "");
});

test("an item whose file is gone says so, in every language", () => {
  const gone = (lang: UiLang, clip = false) =>
    html(createElement(ShotUnavailable, { lang, clip }));
  assert.match(gone("pt-BR"), /Esta imagem não está mais disponível\./);
  assert.match(gone("en"), /This image is no longer available\./);
  assert.match(gone("es"), /Esta imagen ya no está disponible\./);
  assert.match(gone("pt-BR", true), /Este clip não está mais disponível\./);
  assert.match(gone("en", true), /This clip is no longer available\./);
  assert.match(gone("es", true), /Este clip ya no está disponible\./);
  // In the picture's frame, and no picture or alt text with it.
  assert.match(gone("pt-BR"), /^<div class="grid min-h-60 [^"]*bg-page/);
  assert.doesNotMatch(gone("pt-BR"), /<img/);
});

test("the item's page veils a spoiler on the picture, and asks once", async () => {
  // A shot's page and a clip's are one post (`ScreenshotPost`) with the
  // picture or the player at the top.
  const page = await readFile(
    path.join(
      process.cwd(),
      "src/features/screenshots/components/screenshot-post.tsx",
    ),
    "utf8",
  );
  // A spoiler alone is the picture's veil; with the sensitive cover around
  // it, that cover is the one ask and the picture is not veiled again.
  assert.match(
    page,
    /const spoilerVeil = shot\.contains_spoilers && !sensitive;/,
  );
  assert.equal(page.match(/spoilers=\{spoilerVeil\}/g)?.length, 2);
  // The player waits for the sensitive cover to be opened.
  assert.match(page, /<ClipPlayer[\s\S]*?gated=\{sensitive\}/);
  // The row asks for a sensitive item, and for a spoiler whose file is
  // gone, where there is no picture to veil.
  assert.match(
    page,
    /\{sensitive \|\| \(spoilerVeil && !mediaUrl\) \? \(\s*<ShotCover\s+sensitive=\{sensitive\}\s+spoilers=\{shot\.contains_spoilers\}/,
  );
  assert.match(
    page,
    /const picture = !mediaUrl \? \(\s*<ShotUnavailable lang=\{lang\} clip=\{clip\} \/>/,
  );
  // One place for the description, covered or not: the card under the game,
  // where a covered one waits for the reveal the picture and the card share.
  // Its Markdown is read in the caption dialect, drawn on the server.
  assert.equal(
    page.match(/<RichText\s+text=\{shot\.description\}\s+dialect="caption"/g)
      ?.length,
    1,
  );
  assert.doesNotMatch(page, /MentionText|whitespace-pre-wrap/);
  assert.match(
    page,
    /\{covered \? <ShotRevealed>\{description\}<\/ShotRevealed> : description\}/,
  );
  assert.match(
    page,
    /<ShotRevealScope>[\s\S]*<article[\s\S]*\{picture\}[\s\S]*<\/article>[\s\S]*<ShotRevealed>[\s\S]*<\/ShotRevealScope>/,
  );
  // The description is never the picture's alt under a spoiler, and
  // otherwise its words, never its Markdown.
  assert.match(
    page,
    /\(!shot\.contains_spoilers && descriptionWords\(shot\)\) \|\| neutralAlt/,
  );
  // The like and the share are the touch size under a finger, past the
  // unlayered sheets that size them.
  assert.match(page, /const touchActionClass = "pointer-coarse:min-h-10!";/);
  assert.match(page, /<LikeButton[\s\S]*?className=\{touchActionClass\}/);
  assert.match(
    page,
    /<ShareButton\s+className=\{cn\("content-share-action", touchActionClass\)\}/,
  );
  // And their placeholders, so the row does not jump on a phone.
  const skeleton = await readFile(
    path.join(
      process.cwd(),
      "src/components/shared/content-detail-skeleton.tsx",
    ),
    "utf8",
  );
  assert.match(skeleton, /h-8 w-13 rounded-8 pointer-coarse:h-10/);
  assert.match(skeleton, /h-8 w-28 rounded-8 pointer-coarse:h-10/);
});
