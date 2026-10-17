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
import {
  ShotRevealed,
  ShotRevealScope,
} from "@/features/screenshots/components/shot-reveal";
import type { UiLang } from "@/shared/i18n/ui-text";

/**
 * A spoiler capture's own page. Its picture used to wait behind the short
 * spoiler row, so the page opened on a strip where the picture would be and
 * everything under it jumped when it was opened. The picture now keeps its
 * place and its shape, blurred under the veil that says what it covers, and
 * a reveal changes nothing but the blur.
 */

const html = (node: ReactNode) =>
  renderToStaticMarkup(node).replace(/<!-- -->/g, "");

const shotViewer = (spoilers: boolean, lang: UiLang = "pt-BR") =>
  createElement(ShotViewer, {
    id: "Shot234567",
    url: "https://cdn.example.com/shot.webp",
    width: 1920,
    height: 1080,
    alt: "Captura de Celeste",
    title: "Captura de Celeste",
    lang,
    spoilers,
  });

/**
 * The page's picture and its card's description under one reveal, as the
 * capture's page draws them.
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

test("a spoiler capture's picture is veiled where it stands", () => {
  const veiled = viewer(true);
  // One button: it reveals first, kept from the context menu's "Ver
  // imagem" while covered.
  const button = /<button([^>]*)>/.exec(veiled)?.[1] ?? "";
  assert.match(button, /data-spoilers="true"/);
  assert.match(button, /aria-label="Revelar captura com spoiler"/);
  // The whole picture, blurred in its own box rather than swapped for a row.
  assert.match(
    veiled,
    /<img[^>]*class="[^"]*scale-110 blur-xl"[^>]*src="https:\/\/cdn\.example\.com\/shot\.webp"/,
  );
  assert.match(veiled, /width="1920" height="1080"/);
  // The veil: the pill, what is covered, and the hint for the pointer in hand.
  assert.match(
    veiled,
    /data-veil="spoiler"[\s\S]*>Spoiler<[\s\S]*Esta captura contém spoilers[\s\S]*pointer-fine:hidden">Toque para revelar[\s\S]*pointer-fine:inline">Clique para revelar/,
  );
  // No cover row, and nothing the spoiler covers until it is revealed.
  assert.doesNotMatch(veiled, /<details/);
  assert.doesNotMatch(veiled, /o chefe cai/);
  assert.doesNotMatch(veiled, /Ocultar spoilers/);
  assert.match(viewer(true, "en"), /This screenshot contains spoilers/);
  assert.match(viewer(true, "en"), /Click to reveal/);
  assert.match(viewer(true, "es"), /Esta captura contiene spoilers/);
  assert.match(viewer(true, "es"), /Toca para revelar/);
});

test("a capture without spoilers opens the viewer", () => {
  const open = html(shotViewer(false));
  const button = /<button([^>]*)>/.exec(open)?.[1] ?? "";
  assert.doesNotMatch(button, /data-spoilers/);
  assert.match(button, /aria-label="Abrir captura em tela cheia"/);
  assert.doesNotMatch(open, /data-veil|blur-xl/);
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

test("a capture whose file is gone says so, in every language", () => {
  const gone = (lang: UiLang) => html(createElement(ShotUnavailable, { lang }));
  assert.match(gone("pt-BR"), /Esta imagem não está mais disponível\./);
  assert.match(gone("en"), /This image is no longer available\./);
  assert.match(gone("es"), /Esta imagen ya no está disponible\./);
  // In the picture's frame, and no picture or alt text with it.
  assert.match(gone("pt-BR"), /^<div class="grid min-h-60 [^"]*bg-page/);
  assert.doesNotMatch(gone("pt-BR"), /<img/);
});

test("the capture's page veils a spoiler on the picture, and asks once", async () => {
  const page = await readFile(
    path.join(process.cwd(), "src/app/[lang]/(platform)/shot/[id]/page.tsx"),
    "utf8",
  );
  // A spoiler alone is the picture's veil; with the sensitive cover around
  // it, that cover is the one ask and the picture is not veiled again.
  assert.match(
    page,
    /const spoilerVeil = shot\.contains_spoilers && !sensitive;/,
  );
  assert.match(page, /spoilers=\{spoilerVeil\}/);
  // The row asks for a sensitive capture, and for a spoiler whose file is
  // gone, where there is no picture to veil.
  assert.match(
    page,
    /\{sensitive \|\| \(spoilerVeil && !imageUrl\) \? \(\s*<ShotCover\s+sensitive=\{sensitive\}\s+spoilers=\{shot\.contains_spoilers\}/,
  );
  assert.match(
    page,
    /const picture = !imageUrl \? \(\s*<ShotUnavailable lang=\{lang\} \/>/,
  );
  // One place for the description, covered or not: the card under the game,
  // where a covered one waits for the reveal the picture and the card share.
  assert.equal(
    page.match(/<MentionText text=\{shot\.description\}/g)?.length,
    1,
  );
  assert.match(
    page,
    /\{covered \? <ShotRevealed>\{description\}<\/ShotRevealed> : description\}/,
  );
  assert.match(
    page,
    /<ShotRevealScope>[\s\S]*<article[\s\S]*\{picture\}[\s\S]*<\/article>[\s\S]*<ShotRevealed>[\s\S]*<\/ShotRevealScope>/,
  );
  // The description is never the picture's alt under a spoiler.
  assert.match(
    page,
    /\(!shot\.contains_spoilers && shot\.description\) \|\| neutralAlt/,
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
