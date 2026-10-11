import assert from "node:assert/strict";
import test from "node:test";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppearanceSettings } from "@/features/settings/components/appearance-settings";
import { ContentPreferences } from "@/features/settings/components/content-preferences";
import { ThemeSwitch } from "@/features/settings/components/theme-switch";

const root = new URL("../../../../", import.meta.url);

/**
 * The quick theme switch on the developer pages wore the radio roles on three
 * buttons: three tab stops, and arrow keys that did nothing. It is the shared
 * radio group now, whose items are one tab stop the arrows move within.
 */
test("the quick theme switch is a real radio group", () => {
  const html = renderToStaticMarkup(createElement(ThemeSwitch, { lang: "en" }));
  assert.match(html, /role="radiogroup"[^>]*aria-label="Theme"/);
  assert.equal(html.match(/role="radio"/g)?.length, 3);
  assert.doesNotMatch(html, /<button[^>]*role="radio"/);
  // 32px to hit, 40px on a touch screen.
  assert.match(html, /size-8[^"]*pointer-coarse:size-10/);
});

/**
 * Themes are one choice of five, so they read as radios: a round mark, the
 * card's heading as the group's name, and a description of the gray theme
 * that says what it looks like rather than naming somebody's app.
 */
test("the theme picker is a single choice with a round mark", () => {
  for (const lang of ["pt-BR", "en", "es"] as const) {
    const html = renderToStaticMarkup(
      createElement(AppearanceSettings, { lang }),
    );
    assert.match(
      html,
      /role="radiogroup"[^>]*aria-labelledby="appearance-title"/,
    );
    assert.match(html, /id="appearance-title"/);
    assert.doesNotMatch(html, /Ash/);
    assert.doesNotMatch(html, /theme-option-check/);
    assert.match(html, /rounded-full border-\[1\.5px\]/);
  }
});

/**
 * Font, reading size and motion moved from Preferências to Aparência, where
 * people look for them. The heading keeps its id, which the settings search
 * links to.
 */
test("text and accessibility live in the appearance tab", () => {
  const appearance = renderToStaticMarkup(
    createElement(AppearanceSettings, { lang: "pt-BR" }),
  );
  assert.match(appearance, /id="interface-title"[^>]*>Texto e acessibilidade/);
  assert.match(appearance, /aria-label="Reduzir movimento"/);
  const preferences = renderToStaticMarkup(
    createElement(ContentPreferences, { initialScope: "OWN", lang: "pt-BR" }),
  );
  assert.doesNotMatch(preferences, /interface-title/);
  assert.match(preferences, /id="covers-title"/);
});

/**
 * Every clear, one category or all eight, goes through one request in one
 * handler, so a step that must come before any removal (proving it is really
 * the owner) is added once and covers both.
 */
test("clearing data has a single path to the server", async () => {
  const source = await readFile(
    new URL("src/features/settings/components/data-settings.tsx", root),
    "utf8",
  );
  assert.equal(source.match(/api\.delete/g)?.length, 1);
  assert.match(source, /async function erase\(category: string\)/);
  // "Limpar tudo" asks for the handle, the way deleting the account does.
  assert.match(source, /typed\.trim\(\) === expected/);
});

/**
 * The Backloggd import was the last settings card on a look of its own: no
 * icon tile, black inset boxes, its own stylesheet. It is `SettingsCard` and
 * the shared settings classes now, with the hooks the specs find it by.
 */
test("the Backloggd import is a settings card like the others", async () => {
  const source = await readFile(
    new URL(
      "src/features/settings/components/backloggd-import-settings.tsx",
      root,
    ),
    "utf8",
  );
  assert.match(
    source,
    /<SettingsCard\s+id="backloggd-import-title"\s+icon=\{CloudDownload\}/,
  );
  // The heading discovery.spec finds on the onboarding page, and the field.
  assert.match(source, /"Trazer jogos do Backloggd"/);
  assert.match(source, /htmlFor="backloggd-profile"/);
  assert.match(source, /id="backloggd-profile"/);
  // Its behaviour: the guard, the preview's expiry, the confirmation.
  assert.match(source, /<UnsavedChangesGuard/);
  assert.match(
    source,
    /useSettingsTabDirty\(pending !== null \|\| preview !== null\)/,
  );
  assert.match(source, /"Sim, importar agora"/);
  // The "backloggd.com/u/" prefix reads as the start of the address typed
  // after it, so it is the field's own size: at 11px beside the 13px text
  // the two read as different things side by side.
  const prefix = source.match(
    /<span\s+className="([^"]*)"\s+aria-hidden\s*>\s*backloggd\.com\/u\//,
  );
  const field = source.match(
    /id="backloggd-profile"[\s\S]*?className="([^"]*)"/,
  );
  assert.ok(prefix && field, "the prefix or the field moved");
  const size = (classes: string) => classes.match(/\btext-\d+\b/g);
  assert.deepEqual(size(prefix[1]), size(field[1]));
  assert.deepEqual(size(field[1]), ["text-13"]);
  // No class that only points at a stylesheet, and no stylesheet left.
  assert.doesNotMatch(source, /className="backloggd-/);
  // The import was the last thing settings.css styled, so the file is gone,
  // and neither page that draws the card brings it back.
  assert.equal(
    existsSync(new URL("src/features/settings/styles/settings.css", root)),
    false,
  );
  for (const page of [
    "src/app/[lang]/(platform)/settings/layout.tsx",
    "src/app/[lang]/(platform)/onboarding/library/page.tsx",
  ]) {
    const imports = await readFile(new URL(page, root), "utf8");
    assert.doesNotMatch(imports, /settings\/styles\/settings\.css/, page);
  }
});

/**
 * The profile's Vitrine editor (Profile tab): on a phone the pinned "+" sat
 * over the ordered-list icon, its divider through the icon, with a cut glyph
 * to its right where the strip's padding let the scrolling buttons show.
 */
test("the Vitrine toolbar's pinned insert button sits flush and opaque", async () => {
  const css = await readFile(
    new URL("src/components/shared/markdown/styles/editor.css", root),
    "utf8",
  );
  // Flush with the strip's edge, opaque, and fading what goes beneath it.
  assert.match(
    css,
    /\.md-editor-toolbar:has\(> \.md-editor-toolbar-end\) \{\s*padding-right: 0;/,
  );
  assert.match(
    css,
    /\.md-editor-toolbar > \.md-editor-toolbar-end \{[^}]*padding-right: 8px;[^}]*background: var\(--console-raised\);/,
  );
  assert.match(css, /\.md-editor-toolbar-end::before \{[^}]*right: 100%;/);
  assert.doesNotMatch(
    css,
    /linear-gradient\(90deg, transparent, var\(--console-raised\) 8px\)/,
  );
});
