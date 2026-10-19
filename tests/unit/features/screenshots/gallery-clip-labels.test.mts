import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ScreenshotLightbox } from "@/features/screenshots/components/screenshot-lightbox";
import { uiText, type UiLang } from "@/shared/i18n/ui-text";

/**
 * What a clip's poster says to a screen reader, what the Galeria's tabs hold
 * when an old replica answers, and the words the member's gallery no longer
 * borrows.
 *
 * The length pill reads "Duração 0:42" to a screen reader, but both places
 * that draw it sit inside a button with its own label, and a label replaces
 * the content: the length was never read out. It is in the label now.
 */

const read = (file: string) => readFile(path.join(process.cwd(), file), "utf8");

const card = (
  lang: UiLang,
  extra: {
    spoilers?: boolean;
    durationMs?: number | null;
    clip?: boolean;
  } = {},
) => {
  const html = renderToStaticMarkup(
    createElement(ScreenshotLightbox, {
      id: "Clip234567",
      url: "https://media.example.com/clips/a/c.avif",
      width: 1280,
      height: 720,
      spoilers: extra.spoilers ?? false,
      alt: "Celeste",
      video:
        extra.clip === false
          ? null
          : {
              url: "https://media.example.com/clips/a/b.webm",
              durationMs: "durationMs" in extra ? extra.durationMs : 42_000,
            },
      lang,
    }),
  ).replace(/<!-- -->/g, "");
  return /<button[^>]*aria-label="([^"]*)"/.exec(html)?.[1] ?? "";
};

test("the feed's clip says its length in its name, in every language", () => {
  assert.equal(card("pt-BR"), "Assistir ao clip em tela cheia, duração 0:42");
  assert.equal(card("en"), "Watch the clip full screen, duration 0:42");
  assert.equal(card("es"), "Ver el clip a pantalla completa, duración 0:42");
  // Over its veil too, where the pill stays.
  assert.equal(
    card("pt-BR", { spoilers: true }),
    "Revelar clip com spoiler, duração 0:42",
  );
  // No length, no words for one; and a shot has none.
  assert.equal(
    card("pt-BR", { durationMs: null }),
    "Assistir ao clip em tela cheia",
  );
  assert.equal(card("pt-BR", { clip: false }), "Abrir shot em tela cheia");
});

test("the gallery's clip tile says its length in its name", async () => {
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  assert.match(
    gallery,
    /const duration = clip \? clipDurationText\(shot\.duration_ms\) : "";\s*const length = duration\s*\? tri\(\s*lang,\s*`, duração \$\{duration\}`,\s*`, duration \$\{duration\}`,\s*`, duración \$\{duration\}`,\s*\)\s*: "";/,
  );
  // After what the tile is, before who it is shown to.
  assert.match(gallery, /\}\$\{length\}\$\{visibility\}`\}/);
});

test("an answer without the per-kind counts keeps each tab to its own kind", async () => {
  const gallery = await read(
    "src/features/screenshots/components/shots-gallery.tsx",
  );
  // An old replica ignores `kind` and says neither count.
  assert.match(
    gallery,
    /const unsorted =\s*typeof gallery\.payload\?\.shot_count !== "number" &&\s*typeof gallery\.payload\?\.clip_count !== "number";/,
  );
  // A missing kind is a shot (`isClip`), so the Clips tab keeps only clips.
  assert.match(
    gallery,
    /const list = unsorted\s*\? answered\.filter\(\(shot\) => isClip\(shot\) === clips\)\s*: answered;/,
  );
  // Its total counts every kind: said only when nothing was left out.
  assert.match(
    gallery,
    /const known =\s*!unsorted \|\| list\.length === answered\.length\s*\? \(gallery\.payload\?\.matching \?\? 0\)\s*: null;\s*const matching = known \?\? list\.length;/,
  );
  // And the heading names the tab without a number it does not have.
  assert.match(
    gallery,
    /\{known === null\s*\? clips\s*\? t\.clips\s*: t\.shots\s*: clips/,
  );
});

test("the member's gallery has no plural of the game page's pictures to borrow", () => {
  for (const lang of ["pt-BR", "en", "es"] as const) {
    assert.equal("screenshots" in uiText(lang), false);
  }
  // The IGDB pictures keep theirs ("Captura 1").
  assert.equal(uiText("pt-BR").screenshot, "Captura");
  assert.equal(uiText("en").screenshot, "Screenshot");
  assert.equal(uiText("es").screenshot, "Captura");
  assert.equal(uiText("pt-BR").gallery, "Galeria");
  assert.equal(uiText("es").gallery, "Galería");
});
