import assert from "node:assert/strict";
import test from "node:test";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEFAULT_BACKGROUND } from "@/features/profile/layout/profile-layout.ts";
import {
  OPACITY_CHOICES,
  canvasAidText,
  elementMenuText,
  normalizeHex,
  panelHandleLabel,
  settleNumber,
  settledBackground,
  shortcutGroups,
  workingBackground,
} from "@/features/profile/studio/studio-chrome-text.ts";
import {
  DEFAULT_CANVAS_AIDS,
  parseCanvasAids,
} from "@/features/profile/studio/canvas-aids.ts";
import { SidePanel } from "@/features/profile/studio/studio-chrome.tsx";
import { ElementContextMenu } from "@/features/profile/studio/studio-menus.tsx";
import { refusalMessage } from "@/features/profile/studio/studio-text.ts";
import type { UiLang } from "@/shared/i18n/ui-text.ts";

/**
 * The editor's chrome apart from the browser: the words of the panel
 * handles, the aids, the element menu and the shortcuts in every language,
 * the rules the colour and number fields settle a typed value by, and the
 * markup the panel's handle is drawn with.
 */

const LANGS: UiLang[] = ["pt-BR", "en", "es"];
const EM_DASH = String.fromCharCode(0x2014);

test("chrome text exists in the three languages, without an em dash", () => {
  const seen = new Set<string>();
  for (const lang of LANGS) {
    const words = [
      panelHandleLabel(lang, "insert"),
      panelHandleLabel(lang, "properties"),
      ...Object.values(canvasAidText(lang)),
      ...Object.values(elementMenuText(lang, { count: 1, locked: false })),
      ...Object.values(elementMenuText(lang, { count: 3, locked: true })),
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

test("the element menu says how many it acts on, and lock reads as unlock", () => {
  const one = elementMenuText("pt-BR", { count: 1, locked: false });
  assert.equal(one.duplicate, "Duplicar");
  assert.equal(one.remove, "Remover");
  assert.equal(one.lock, "Bloquear");
  const three = elementMenuText("pt-BR", { count: 3, locked: true });
  assert.equal(three.duplicate, "Duplicar 3 elementos");
  assert.equal(three.remove, "Remover 3 elementos");
  assert.equal(three.lock, "Desbloquear 3 elementos");
  // Paste puts the clipboard down, whatever is selected.
  assert.equal(three.paste, "Colar");
  assert.equal(
    elementMenuText("en", { count: 2, locked: false }).remove,
    "Remove 2 elements",
  );
  assert.equal(
    elementMenuText("es", { count: 2, locked: false }).remove,
    "Quitar 2 elementos",
  );
  assert.deepEqual([...OPACITY_CHOICES], [1, 0.75, 0.5, 0.25]);
});

test("each element action has one name: menu, toolbar, shortcuts and refusals", () => {
  const pt = elementMenuText("pt-BR", { count: 1, locked: false });
  assert.equal(pt.forward, "Avançar uma camada");
  assert.equal(pt.backward, "Recuar uma camada");
  assert.equal(pt.front, "Trazer para a frente");
  assert.equal(pt.back, "Enviar para trás");
  const es = elementMenuText("es", { count: 1, locked: false });
  assert.equal(es.forward, "Subir una capa");
  assert.equal(es.backward, "Bajar una capa");
  assert.equal(es.back, "Enviar al fondo");
  // The old words are gone from every list and message.
  for (const lang of LANGS) {
    const words = [
      ...Object.values(elementMenuText(lang, { count: 1, locked: true })),
      ...shortcutGroups(lang, "Ctrl+").flatMap((group) =>
        group.rows.map((row) => row.label),
      ),
      refusalMessage(lang, "locked"),
    ].join(" | ");
    assert.doesNotMatch(
      words,
      /(Travar|travar|Destravar|travado|destrave|Excluir|excluir|Eliminar|eliminar|Delete|Adelantar|Retroceder|Enviar atrás)/,
      lang,
    );
  }
  assert.match(refusalMessage("pt-BR", "locked"), /bloqueado/);
});

test("the shortcuts list has the block group and the element group, keyed for this keyboard", () => {
  const groups = shortcutGroups("en", "Ctrl+");
  assert.equal(groups.length, 2);
  const keys = groups.flatMap((group) => group.rows.flatMap((row) => row.keys));
  assert.ok(keys.includes("Ctrl+D"), "duplicate");
  assert.ok(keys.includes("Ctrl+V"), "paste");
  // Every key `elementCommand` answers to is listed.
  for (const listed of ["Ctrl+A", "Ctrl+L", "Ctrl+]", "Ctrl+[", "Shift+Tab"])
    assert.ok(keys.includes(listed), listed);
  assert.ok(keys.includes("Alt"), "snapping off while held");
  // What Shift and Alt do to a handle is said where the keys are listed.
  const rows = groups.flatMap((group) => group.rows);
  const alt = rows.find((row) => row.keys.includes("Alt"));
  assert.match(alt?.label ?? "", /from the centre/);
  const shift = rows.find((row) => row.keys.includes("Shift"));
  assert.match(shift?.label ?? "", /proportions/);
  assert.match(shift?.label ?? "", /15 degrees/);
  for (const lang of LANGS) {
    const own = shortcutGroups(lang, "Ctrl+").flatMap((group) => group.rows);
    assert.match(
      own.find((row) => row.keys.includes("Alt"))?.label ?? "",
      /centro|centre/,
    );
  }
  assert.ok(keys.includes("Home"), "the panel handle's keys are listed");
  const mac = shortcutGroups("en", "⌘").flatMap((group) =>
    group.rows.flatMap((row) => row.keys),
  );
  assert.ok(mac.includes("⌘D"));
  assert.ok(mac.includes("⌥"), "Alt is Option on Apple");
  assert.ok(!mac.some((key) => key.includes("Ctrl")));
});

test("the guides and the grid are kept on this device, defaults otherwise", () => {
  assert.deepEqual(parseCanvasAids(null), DEFAULT_CANVAS_AIDS);
  assert.deepEqual(DEFAULT_CANVAS_AIDS, { snapping: true, grid: false });
  assert.deepEqual(parseCanvasAids('{"snapping":false}'), {
    snapping: false,
    grid: false,
  });
  assert.deepEqual(parseCanvasAids('{"snapping":true,"grid":true}'), {
    snapping: true,
    grid: true,
  });
  // Anything unreadable is the defaults, never an error.
  assert.deepEqual(parseCanvasAids("{"), DEFAULT_CANVAS_AIDS);
  assert.deepEqual(parseCanvasAids('{"grid":"yes"}'), DEFAULT_CANVAS_AIDS);
  assert.deepEqual(parseCanvasAids("[]"), DEFAULT_CANVAS_AIDS);
});

test("a colour reaches the document only as #rrggbb, lowercase", () => {
  assert.equal(normalizeHex("#AABBCC"), "#aabbcc");
  assert.equal(normalizeHex("aabbcc"), "#aabbcc");
  assert.equal(normalizeHex("  #123abc "), "#123abc");
  assert.equal(normalizeHex("#abc"), null);
  assert.equal(normalizeHex("#aabbc"), null);
  assert.equal(normalizeHex("#aabbccdd"), null);
  assert.equal(normalizeHex("red"), null);
  assert.equal(normalizeHex(""), null);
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

test("a typed number settles to the field's bounds and step", () => {
  const bounds = { min: 0, max: 80, step: 5 };
  assert.equal(settleNumber("42", bounds), 40);
  assert.equal(settleNumber("95", bounds), 80);
  assert.equal(settleNumber("-3", bounds), 0);
  assert.equal(settleNumber("", bounds), null);
  assert.equal(settleNumber("abc", bounds), null);
  assert.equal(settleNumber("12.34", { min: 0, max: 100, step: 0.1 }), 12.3);
  assert.equal(settleNumber(7, { min: 1, max: 5 }), 5);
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

test("the element menu's button mode draws a labelled kebab", () => {
  const noop = () => undefined;
  const html = renderToStaticMarkup(
    h(ElementContextMenu, {
      trigger: "button",
      lang: "es",
      locked: false,
      canPaste: false,
      count: 1,
      onDuplicate: noop,
      onCopy: noop,
      onCut: noop,
      onPaste: noop,
      onLock: noop,
      onBringToFront: noop,
      onBringForward: noop,
      onSendBackward: noop,
      onSendToBack: noop,
      onOpacity: noop,
      onDelete: noop,
    }),
  );
  assert.match(html, /aria-label="Más acciones"/);
  assert.match(html, /aria-haspopup="menu"/);
});
