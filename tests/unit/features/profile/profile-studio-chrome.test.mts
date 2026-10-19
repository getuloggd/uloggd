import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_BACKGROUND } from "@/features/profile/layout/profile-layout.ts";
import {
  panelHandleLabel,
  settledBackground,
  shortcutGroups,
  workingBackground,
} from "@/features/profile/studio/studio-chrome-text.ts";
import { SidePanel } from "@/features/profile/studio/studio-chrome.tsx";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * The editor's chrome apart from the browser: the words of the panel
 * handles and the shortcuts in every language, the rule the
 * background field settles by, and the markup the panel's handle is drawn
 * with.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

test("chrome text exists in the three languages, without an em dash", () => {
  const seen = new Set<string>();
  for (const lang of LANGS) {
    const words = [
      panelHandleLabel(lang, "insert"),
      panelHandleLabel(lang, "properties"),
      ...shortcutGroups(lang, "Ctrl+").flatMap((group) => [
        group.title,
        ...group.rows.flatMap((row) => [row.label, ...row.keys]),
      ]),
    ];
    for (const word of words) {
      assert.ok(word.length > 0);
      assert.ok(!word.includes(EM_DASH), word);
    }
    seen.add(panelHandleLabel(lang, "insert"));
  }
  // Three languages, three different sentences.
  assert.equal(seen.size, 3);
});

test("the shortcuts list is the editor's and its blocks', keyed for this keyboard", () => {
  const groups = shortcutGroups("en", "Ctrl+");
  // One group: the canvas elements' keys went with the canvases.
  assert.equal(groups.length, 1);
  const rows = groups[0].rows;
  const keys = rows.flatMap((row) => row.keys);
  for (const listed of ["Ctrl+Z", "Ctrl+Shift+Z", "Ctrl+Y", "Alt+↑", "Enter"])
    assert.ok(keys.includes(listed), listed);
  assert.ok(keys.includes("Home"), "the panel handle's keys are listed");
  // A pasted image still lands, as an image block.
  const paste = rows.find((row) => row.keys.includes("Ctrl+V"));
  assert.match(paste?.label ?? "", /image block/);
  // Nothing in it is about elements any more, in any language.
  for (const lang of LANGS)
    assert.doesNotMatch(
      shortcutGroups(lang, "Ctrl+")
        .flatMap((group) => [
          group.title,
          ...group.rows.map((row) => row.label),
        ])
        .join(" | "),
      /canvas|lienzo|elemento|element|camada|layer|capa/i,
      lang,
    );
  const mac = shortcutGroups("en", "⌘").flatMap((group) =>
    group.rows.flatMap((row) => row.keys),
  );
  assert.ok(mac.includes("⌘Z"));
  assert.ok(mac.includes("⌥↑"), "Alt is Option on Apple");
  assert.ok(!mac.some((key) => key.includes("Ctrl")));
});

test("a background without a picture is no background", () => {
  assert.equal(settledBackground(DEFAULT_BACKGROUND), null);
  // Its settings alone are nothing to draw, so the picture's removal (or a
  // tone chosen before one) takes the background away.
  assert.equal(
    settledBackground({ ...DEFAULT_BACKGROUND, dim: 40, position: "top" }),
    null,
  );
  const pictured = {
    ...DEFAULT_BACKGROUND,
    media: { kind: "media" as const, id: "abcdefgh" },
  };
  assert.deepEqual(settledBackground(pictured), pictured);
  assert.deepEqual(workingBackground(null), DEFAULT_BACKGROUND);
  assert.equal(workingBackground(pictured), pictured);
  // There is no colour to keep any more.
  assert.equal("color" in DEFAULT_BACKGROUND, false);
});

test("an open panel draws its handle as a separator carrying the width", () => {
  const html = renderToStaticMarkup(
    h(SidePanel, {
      side: "insert",
      state: "open",
      label: "Blocos",
      lang: "pt-BR",
      width: 300,
      rail: null,
      children: "conteúdo",
    }),
  );
  assert.match(html, /role="separator"/);
  assert.match(html, /aria-orientation="vertical"/);
  assert.match(html, /aria-valuenow="300"/);
  assert.match(html, /aria-valuemin="240"/);
  assert.match(html, /aria-valuemax="560"/);
  assert.match(html, /aria-label="Largura do painel de blocos e camadas"/);
  assert.match(html, /tabindex="0"/);
  assert.match(html, /cursor-col-resize/);
  // The stored width rides on the panel as the custom property the width
  // classes read, so the first paint has it.
  assert.match(html, /--panel-width:\s*300px/);
  assert.match(html, /w-\[var\(--panel-width,17rem\)\]/);
});

test("without a stored width the panel keeps the stylesheet's, and folded it has no handle", () => {
  const open = renderToStaticMarkup(
    h(SidePanel, {
      side: "properties",
      state: "open",
      label: "Propriedades",
      lang: "en",
      rail: null,
      children: "content",
    }),
  );
  // The classes read the property; only a stored width writes it inline.
  assert.doesNotMatch(open, /style="[^"]*--panel-width/);
  assert.match(open, /aria-valuenow="320"/);
  assert.match(open, /aria-label="Width of the properties panel"/);
  const closed = renderToStaticMarkup(
    h(SidePanel, {
      side: "properties",
      state: "closed",
      label: "Propriedades",
      lang: "en",
      rail: "rail",
      children: "content",
    }),
  );
  assert.doesNotMatch(closed, /role="separator"/);
  // Before the script knows the window, the handle hides with the content
  // below xl, where the panel is its rail.
  const auto = renderToStaticMarkup(
    h(SidePanel, {
      side: "insert",
      state: "auto",
      label: "Blocos",
      lang: "es",
      rail: "rail",
      children: "content",
    }),
  );
  assert.match(auto, /role="separator"[^>]*class="[^"]*max-xl:hidden/);
});
