import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_BACKGROUND } from "@/features/profile/layout/profile-layout.ts";
import {
  NOTICE_LAYER_CLASS,
  NoticeToast,
} from "@/features/profile/studio/studio-chrome.tsx";
import {
  BackgroundField,
  ColorField,
  CornersField,
  SegmentedField,
} from "@/features/profile/studio/studio-controls.tsx";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * The editor's small controls as they are drawn: a segmented row that wraps
 * rather than overlap, the corners as icons with their names, a shape's
 * colour, the background's tone, and the notice's layer.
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

test("a shape's colour is a hex or none, on a checkerboard when none", () => {
  for (const lang of LANGS) {
    const clear = { "pt-BR": "Sem cor", en: "No colour", es: "Sin color" }[
      lang
    ];
    const none = renderToStaticMarkup(
      h(ColorField, {
        label: "Preenchimento",
        value: null,
        nullable: true,
        lang,
        onChange: noop,
      }),
    );
    assert.match(none, /repeating-conic-gradient/, lang);
    assert.match(none, /lucide-minus/, lang);
    // Nothing to clear while there is none.
    assert.doesNotMatch(none, new RegExp(`aria-label="${clear}"`), lang);
    const set = renderToStaticMarkup(
      h(ColorField, {
        label: "Preenchimento",
        value: "#ff0000",
        nullable: true,
        lang,
        onChange: noop,
      }),
    );
    assert.match(set, new RegExp(`aria-label="${clear}"`), lang);
    assert.match(set, /background-color:#ff0000/, lang);
  }
  const named = renderToStaticMarkup(
    h(ColorField, {
      label: "Preenchimento",
      value: null,
      nullable: true,
      lang: "pt-BR",
      onChange: noop,
    }),
  );
  assert.match(named, /placeholder="Nenhuma"/);
  // There is no "automatic" colour any more: text is always the theme's.
  assert.doesNotMatch(named, /Automátic|lucide-baseline/);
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
  assert.ok(!NOTICE_LAYER_CLASS.split(" ").includes("z-(--layer-popover)"));
  // Raised only while a sheet is open and no other dialog is.
  assert.match(
    NOTICE_LAYER_CLASS,
    /\[body:has\(\[data-studio-sheet\]\):not\(:has\(\[role=dialog\]:not\(\[data-studio-sheet\]\)\)\)_&\]:z-\(--layer-popover\)/,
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
