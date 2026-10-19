import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { GalleryUploadItem } from "@/features/screenshots/components/gallery-upload-item.tsx";
import {
  newGalleryItem,
  type GalleryItem,
} from "@/features/screenshots/components/gallery-upload-model.ts";

/**
 * A card of the upload form, drawn the way the dialog first draws it: what
 * an item is published with is what its card says, also after the other
 * items are removed.
 */

const LANGS = ["pt-BR", "en", "es"] as const;
const OWN = {
  "pt-BR": "Só deste item",
  en: "This item only",
  es: "Solo de este",
};
const SAME = {
  "pt-BR": "Igual aos outros",
  en: "Same as the rest",
  es: "Igual que el resto",
};

const shot = () =>
  newGalleryItem(
    new File([new Uint8Array(8)], "boss.png", { type: "image/png" }),
    "shot",
    "blob:boss",
  );

function card(item: GalleryItem, several: boolean, lang = "pt-BR") {
  const noop = () => {};
  return renderToStaticMarkup(
    createElement(GalleryUploadItem, {
      item,
      index: 0,
      lang: lang as (typeof LANGS)[number],
      shared: { visibility: "PRIVATE", commentsScope: "EVERYONE" },
      several,
      canTrim: true,
      onEdit: noop,
      onRemove: noop,
      onRetry: noop,
      onRead: noop,
      onTrim: noop,
      onRemoveAudio: noop,
    }),
  );
}

test("one item that follows the batch has no line of its own", () => {
  const html = card(shot(), false);
  assert.doesNotMatch(html, /Só deste item|Igual aos outros/);
});

test("with several items each card says whether it follows the batch", () => {
  for (const lang of LANGS) {
    const html = card(shot(), true, lang);
    assert.match(html, new RegExp(SAME[lang]), lang);
    assert.doesNotMatch(html, new RegExp(OWN[lang]), lang);
  }
});

test("an item left alone with its own setting still shows it, as it will be published", () => {
  // Two items, the batch private, this one public; the other removed.
  const item: GalleryItem = { ...shot(), visibility: "PUBLIC" };
  for (const lang of LANGS) {
    const html = card(item, false, lang);
    assert.match(html, new RegExp(OWN[lang]), lang);
  }
  const html = card(item, false);
  // The public mark and label, not the batch's private one.
  assert.match(html, /Público/);
  assert.doesNotMatch(html, /Privado/);
  const comments: GalleryItem = { ...shot(), commentsScope: "NOBODY" };
  assert.match(card(comments, false), /Comentários fechados/);
});
