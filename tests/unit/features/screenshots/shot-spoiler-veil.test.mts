import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShotViewer } from "@/features/screenshots/components/screenshot-lightbox";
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

const viewer = (
  spoilers: boolean,
  lang: UiLang = "pt-BR",
  covered: ReactNode = createElement("p", null, "o chefe cai"),
) =>
  html(
    createElement(ShotViewer, {
      id: "Shot234567",
      url: "https://cdn.example.com/shot.webp",
      width: 1920,
      height: 1080,
      alt: "Captura de Celeste",
      title: "Captura de Celeste",
      lang,
      spoilers,
      covered,
    }),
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

test("a capture without spoilers opens the viewer and shows its words", () => {
  const open = viewer(false);
  const button = /<button([^>]*)>/.exec(open)?.[1] ?? "";
  assert.doesNotMatch(button, /data-spoilers/);
  assert.match(button, /aria-label="Abrir captura em tela cheia"/);
  assert.doesNotMatch(open, /data-veil|blur-xl/);
  assert.match(open, /o chefe cai/);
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
  assert.match(
    page,
    /covered=\{spoilerVeil \? coveredDescription : undefined\}/,
  );
  // The spoiler row is left for a capture whose file is gone, where there is
  // no picture to veil.
  assert.match(page, /\) : spoilerVeil && !imageUrl \? \(\s*<SpoilerCover/);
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
