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
 * rather than overlap, the corners as icons with their names, the text
 * colour's "automatic", the background's tone, and the notice's layer.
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

test("an automatic colour is named as such, with the theme's letter as its swatch", () => {
  const words: Record<UiLang, [string, string]> = {
    "pt-BR": ["Automática", "Usar a cor automática"],
    en: ["Automatic", "Use the automatic colour"],
    es: ["Automático", "Usar el color automático"],
  };
  for (const lang of LANGS) {
    const [placeholder, clear] = words[lang];
    const empty = renderToStaticMarkup(
      h(ColorField, {
        label: "Cor",
        value: null,
        auto: true,
        lang,
        onChange: noop,
      }),
    );
    assert.match(empty, new RegExp(`placeholder="${placeholder}"`), lang);
    assert.match(empty, /lucide-baseline/, lang);
    assert.match(empty, /\bbg-panel\b/, lang);
    assert.doesNotMatch(empty, /repeating-conic-gradient/, lang);
    // Nothing to clear while it is automatic.
    assert.doesNotMatch(empty, new RegExp(`aria-label="${clear}"`), lang);
    const set = renderToStaticMarkup(
      h(ColorField, {
        label: "Cor",
        value: "#ff0000",
        auto: true,
        lang,
        onChange: noop,
      }),
    );
    assert.match(set, new RegExp(`aria-label="${clear}"`), lang);
  }
  // A plain nullable colour is still "none", on a checkerboard.
  const none = renderToStaticMarkup(
    h(ColorField, {
      label: "Cor de fundo",
      value: null,
      nullable: true,
      lang: "pt-BR",
      onChange: noop,
    }),
  );
  assert.match(none, /placeholder="Nenhuma"/);
  assert.match(none, /repeating-conic-gradient/);
});

test("a background offers its tone once there is one", () => {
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
  const names: Record<UiLang, string[]> = {
    "pt-BR": ["Tom do fundo", "Automático", "Claro", "Escuro"],
    en: ["Background tone", "Automatic", "Light", "Dark"],
    es: ["Tono del fondo", "Automático", "Claro", "Oscuro"],
  };
  for (const lang of LANGS) {
    const html = renderToStaticMarkup(
      h(BackgroundField, {
        value: { ...DEFAULT_BACKGROUND, color: "#101010", tone: "dark" },
        lang,
        pickImage,
        onChange: noop,
      }),
    );
    for (const name of names[lang]) assert.match(html, new RegExp(name), lang);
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
