import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { PictureDownload } from "@/components/shared/picture/picture-download";

/**
 * "Baixar imagem" (`PictureDownload`): the share row's button in three
 * languages, nothing drawn until it opens, and where the awards and the
 * year pages put it: after their share button, only where that is.
 */

const render = async () => {
  throw new Error("not drawn while closed");
};

test("the button reads in the page's language and draws nothing while closed", () => {
  for (const [lang, word] of [
    ["pt-BR", "Baixar imagem"],
    ["en", "Download image"],
    ["es", "Descargar imagen"],
  ] as const) {
    const html = renderToStaticMarkup(
      createElement(PictureDownload, {
        name: "TGA 2026",
        fileName: () => "tga.png",
        lang,
        description: "",
        render,
        className: "content-share-action",
      }),
    );
    assert.match(
      html,
      new RegExp(
        `<button[^>]*class="share-action-button content-share-action"[^>]*>[\\s\\S]*?<span class="max-sm:sr-only">${word}</span></button>`,
      ),
      lang,
    );
    assert.doesNotMatch(html, /\stitle=/);
    assert.doesNotMatch(html, /<img/);
  }
});

test("an edition's picture is offered after its share, only on a published edition", async () => {
  const source = await readFile(
    "src/features/awards/components/award-detail.tsx",
    "utf8",
  );
  const published = source.slice(
    source.indexOf('{saved.status === "PUBLISHED" && ('),
    source.indexOf(
      "{initial.owned && (",
      source.indexOf('{saved.status === "PUBLISHED" && ('),
    ),
  );
  const share = published.indexOf("<ShareButton");
  const download = published.indexOf("<AwardImageDownload");
  assert.ok(share > 0 && download > share);
  assert.equal(source.split("<AwardImageDownload").length - 1, 1);
});

test("a year's picture is offered after its share, and not for an empty year", async () => {
  const source = await readFile(
    "src/app/[lang]/(platform)/u/[username]/year/[year]/page.tsx",
    "utf8",
  );
  const share = source.indexOf("<ShareButton");
  const download = source.indexOf("<YearImageDownload");
  assert.ok(share > 0 && download > share);
  assert.match(
    source.slice(source.lastIndexOf("{", download), download),
    /!isEmpty &&/,
  );
});
