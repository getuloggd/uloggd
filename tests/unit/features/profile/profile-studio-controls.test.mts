import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { defaultLayout } from "@/features/profile/layout/default-layout.ts";
import {
  BLOCK_CATEGORIES,
  CATEGORY_NAMES,
} from "@/features/profile/layout/layout-blocks.ts";
import { DEFAULT_BACKGROUND } from "@/features/profile/layout/profile-layout.ts";
import {
  NOTICE_LAYER_CLASS,
  NoticeToast,
} from "@/features/profile/studio/studio-chrome.tsx";
import {
  BackgroundField,
  CornersField,
  SegmentedField,
} from "@/features/profile/studio/studio-controls.tsx";
import { InsertPanel } from "@/features/profile/studio/studio-insert.tsx";
import { StudioSkeleton } from "@/features/profile/studio/studio-skeleton.tsx";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * The editor's small controls as they are drawn: a segmented row that wraps
 * rather than overlap, or whose label is not drawn, the palette and its
 * skeleton with every category titled, the corners as icons with their
 * names, the background's tone, and the notice's layer.
 */

const noop = () => undefined;
const LANGS: UiLang[] = ["pt-BR", "en", "es"];

/** The buttons of a rendered group, as their opening tags. */
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

test("a segmented option never shrinks below its words: the row wraps instead", () => {
  const html = renderToStaticMarkup(
    h(SegmentedField, {
      label: "Altura",
      value: "a",
      options: [
        { value: "a", label: "Livre" },
        { value: "b", label: "Máxima" },
      ],
      onChange: noop,
    }),
  );
  assert.match(html, /role="group"[^>]*class="[^"]*\bflex-wrap\b/);
  for (const button of buttons(html)) {
    assert.match(button, /\bmin-w-fit\b/);
    assert.match(button, /\bflex-1\b/);
    assert.doesNotMatch(button, /\bmin-w-0\b/);
  }
});

test("a segmented row whose label is hidden is named by it and draws none", () => {
  const html = renderToStaticMarkup(
    h(SegmentedField, {
      label: "Adicionar",
      labelHidden: true,
      value: "blocks",
      options: [
        { value: "blocks", label: "Blocos" },
        { value: "images", label: "Imagens" },
      ],
      onChange: noop,
    }),
  );
  assert.match(html, /role="group" aria-label="Adicionar"/);
  assert.doesNotMatch(html, /aria-labelledby/);
  assert.doesNotMatch(html, />Adicionar</);
  // Drawn, by default, and the group named by it.
  const shown = renderToStaticMarkup(
    h(SegmentedField, {
      label: "Altura",
      value: "a",
      options: [{ value: "a", label: "Livre" }],
      onChange: noop,
    }),
  );
  assert.match(
    shown,
    /<span id="([^"]+)"[^>]*>Altura<\/span><div role="group" aria-labelledby="\1"/,
  );
});

test("the palette draws no label under its tab, and every category under its title", () => {
  for (const [index, lang, add, numbers] of [
    [0, "pt-BR", "Adicionar", "Números"],
    [1, "en", "Add", "Numbers"],
    [2, "es", "Añadir", "Números"],
  ] as const) {
    const html = renderToStaticMarkup(
      h(InsertPanel, {
        layout: defaultLayout(),
        lang,
        username: "ana",
        tab: "blocks",
        onTab: noop,
        targetLabel: null,
        onClearTarget: noop,
        onInsert: noop,
        onRefused: noop,
        onPickImage: noop,
      }),
    );
    // "Blocos / Imagens" is named "Adicionar" for a screen reader, under
    // the "Adicionar" tab (or the "Adicionar bloco" sheet) that says it.
    assert.match(html, new RegExp(`role="group" aria-label="${add}"`), lang);
    assert.doesNotMatch(html, new RegExp(`>${add}<`), lang);
    // Every category is titled, its title naming its section. None is left
    // untitled to read as more rows of the one above.
    const sections = html.match(/<section[^>]*>/g) ?? [];
    assert.equal(sections.length, BLOCK_CATEGORIES.length, lang);
    for (const category of BLOCK_CATEGORIES)
      assert.match(
        html,
        new RegExp(
          `<section aria-labelledby="studio-insert-${category}"[^>]*><h3 id="studio-insert-${category}"[^>]*>${CATEGORY_NAMES[category][index]}</h3>`,
        ),
        `${lang} ${category}`,
      );
    // The profile's counts, said once, with the profile's other facts
    // under "Identidade" rather than under a "Números" of their own.
    assert.equal(
      html.match(new RegExp(`>${numbers}<`, "g"))?.length,
      1,
      `${lang}: ${numbers} once`,
    );
    const identity = html.slice(
      html.indexOf('<section aria-labelledby="studio-insert-identity"'),
      html.indexOf('<section aria-labelledby="studio-insert-games"'),
    );
    assert.match(identity, /data-insert-type="stats"/, lang);
  }
});

test("the palette's skeleton draws what the palette draws: no label over Blocos / Imagens, a title over every category", () => {
  const html = renderToStaticMarkup(h(StudioSkeleton));
  // The "Blocos / Imagens" row straight away, with no label's line over it.
  assert.match(
    html,
    /<span class="mx-3 mt-3"><span class="flex min-w-0 flex-col gap-1\.5"><span class="flex min-w-0 gap-1 rounded-9 border border-line bg-inset p-0\.75">/,
  );
  // Each category opens on its title's bar, then its rows.
  for (const category of BLOCK_CATEGORIES)
    assert.match(
      html,
      new RegExp(
        `data-skeleton-category="${category}"[^>]*><span class="px-1 pb-1"><span class="flex h-\\[1\\.5em\\] items-center text-11"><span class="skeleton-block rounded-4 h-2 w-18">`,
      ),
      category,
    );
});

test("the corners are icons, named in every language, the current one pressed", () => {
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      h(CornersField, {
        value: "md",
        corners: ["none", "sm", "md", "lg", "xl"] as const,
        lang,
        onChange: noop,
      }),
    );
    const rendered = buttons(html);
    assert.equal(rendered.length, 5, lang);
    for (const button of rendered) assert.match(button, /aria-label="[^"]+"/);
    // Each draws a corner and no words of its own.
    assert.equal(html.match(/<svg/g)?.length, 5, lang);
    assert.doesNotMatch(html, /<button[^>]*>[^<]+</, lang);
    assert.match(
      html,
      lang === "pt-BR"
        ? /aria-pressed="true"[^>]*aria-label="Médios"|aria-label="Médios"[^>]*aria-pressed="true"/
        : lang === "en"
          ? /aria-label="Medium"/
          : /aria-label="Medias"/,
      lang,
    );
    assert.match(
      html,
      lang === "pt-BR" ? /Cantos/ : lang === "en" ? /Corners/ : /Esquinas/,
    );
  }
  // An image's set ends in a circle.
  const image = renderToStaticMarkup(
    h(CornersField, {
      value: "full",
      corners: ["none", "sm", "md", "lg", "full"] as const,
      lang: "en",
      onChange: noop,
    }),
  );
  assert.match(image, /aria-label="Circle"/);
  assert.match(image, /lucide-circle/);
});

test("a background is a picture: its tone once there is one, and no colour", () => {
  const pickImage = noop;
  const without = renderToStaticMarkup(
    h(BackgroundField, {
      value: null,
      lang: "pt-BR",
      pickImage,
      onChange: noop,
    }),
  );
  assert.doesNotMatch(without, /Tom do fundo/);
  assert.doesNotMatch(without, /Cor de fundo|type="color"/);
  // Waiting for its picture (a template's): only the picking, and the way
  // out; a tone would change nothing yet.
  const waiting = renderToStaticMarkup(
    h(BackgroundField, {
      value: { ...DEFAULT_BACKGROUND, dim: 60 },
      lang: "pt-BR",
      pickImage,
      onChange: noop,
    }),
  );
  assert.doesNotMatch(waiting, /Tom do fundo|Escurecer/);
  assert.match(waiting, /Escolher/);
  assert.match(waiting, /data-studio-no-background/);
  const names: Record<UiLang, string[]> = {
    "pt-BR": ["Tom do fundo", "Automático", "Claro", "Escuro"],
    en: ["Background tone", "Automatic", "Light", "Dark"],
    es: ["Tono del fondo", "Automático", "Claro", "Oscuro"],
  };
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      h(BackgroundField, {
        value: {
          ...DEFAULT_BACKGROUND,
          media: { kind: "cover", slug: "celeste" },
          tone: "dark",
        },
        lang,
        pickImage,
        onChange: noop,
      }),
    );
    for (const name of names[lang]) assert.match(html, new RegExp(name), lang);
    assert.doesNotMatch(html, /type="color"/, lang);
    // The owner's choice is the pressed one.
    assert.match(
      html,
      new RegExp(`aria-pressed="true"[^>]*>${names[lang][3]}<`),
      lang,
    );
  }
});

test("the notice sits under the dialogs, and above a phone's sheet alone", () => {
  assert.ok(NOTICE_LAYER_CLASS.split(" ").includes("z-(--layer-toast)"));
  assert.ok(!NOTICE_LAYER_CLASS.split(" ").includes("z-(--layer-float)"));
  // Raised only while a sheet is open and no other dialog is, to the layer
  // over the popups: the sheet is a dialog, on the popups' one.
  assert.match(
    NOTICE_LAYER_CLASS,
    /\[body:has\(\[data-studio-sheet\]\):not\(:has\(\[role=dialog\]:not\(\[data-studio-sheet\]\)\)\)_&\]:z-\(--layer-float\)/,
  );
  const html = renderToStaticMarkup(
    h(NoticeToast, {
      notice: { n: 1, text: "Desfeito.", tone: "info" } as never,
    }),
  );
  assert.ok(html.includes("z-(--layer-toast)"));
  assert.match(html, /role="status"/);
  // The sheets carry the mark the layer looks for.
  const source = readFileSync(
    "src/features/profile/studio/studio-controls.tsx",
    "utf8",
  );
  assert.match(
    source,
    /<Dialog\.Content\s+className=\{sheetClass\}[^>]*data-studio-sheet=""/,
  );
});
